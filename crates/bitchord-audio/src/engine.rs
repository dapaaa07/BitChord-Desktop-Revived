use crate::{
    dsp::{DspSettings, ParametricEq, SharedDspParams, SpatialAudio, StereoResampler},
    source::HttpProgressiveSource,
};
use bitchord_core::AudioOutputMode;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use ringbuf::{
    traits::{Consumer, Observer, Producer, Split},
    HeapRb,
};
use serde::{Deserialize, Serialize};
use std::{
    fs::File,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use symphonia::core::{
    audio::SampleBuffer,
    codecs::{
        DecoderOptions, CODEC_TYPE_AAC, CODEC_TYPE_ALAC, CODEC_TYPE_FLAC, CODEC_TYPE_MP3,
        CODEC_TYPE_OPUS, CODEC_TYPE_VORBIS,
    },
    errors::Error as SymphoniaError,
    formats::{FormatOptions, SeekMode, SeekTo},
    io::{MediaSource, MediaSourceStream},
    meta::MetadataOptions,
    probe::Hint,
    units::Time,
};
use tokio::runtime::Handle;
use tracing::{info, warn};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PlayTarget {
    Url { url: String },
    File { path: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayRequest {
    pub target: PlayTarget,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub loudness_db: Option<f32>,
    pub duration_hint_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioPipelineState {
    pub is_playing: bool,
    pub is_paused: bool,
    pub is_buffering: bool,
    pub title: Option<String>,
    pub artist: Option<String>,
    pub position_ms: u64,
    pub duration_ms: Option<u64>,
    pub source_codec: Option<String>,
    pub source_sample_rate_hz: Option<u32>,
    pub source_channels: Option<usize>,
    pub source_bits_per_sample: Option<u32>,
    pub source_is_lossless: Option<bool>,
    pub output_sample_rate_hz: Option<u32>,
    pub output_bits_per_sample: Option<u16>,
    pub output_is_float: Option<bool>,
    pub device_name: Option<String>,
    pub requested_mode: AudioOutputMode,
    pub effective_mode: AudioOutputMode,
    pub bit_perfect_requested: bool,
    pub bit_perfect_active: bool,
    pub dsp_bypass: bool,
    pub resampling: bool,
    pub loudness_gain_db: f32,
    pub fallback_reason: Option<String>,
    pub last_error: Option<String>,
}

impl Default for AudioPipelineState {
    fn default() -> Self {
        Self {
            is_playing: false,
            is_paused: false,
            is_buffering: false,
            title: None,
            artist: None,
            position_ms: 0,
            duration_ms: None,
            source_codec: None,
            source_sample_rate_hz: None,
            source_channels: None,
            source_bits_per_sample: None,
            source_is_lossless: None,
            output_sample_rate_hz: None,
            output_bits_per_sample: None,
            output_is_float: None,
            device_name: None,
            requested_mode: AudioOutputMode::Shared,
            effective_mode: AudioOutputMode::Shared,
            bit_perfect_requested: false,
            bit_perfect_active: false,
            dsp_bypass: false,
            resampling: false,
            loudness_gain_db: 0.0,
            fallback_reason: None,
            last_error: None,
        }
    }
}

struct ActiveSession {
    stop_flag: Arc<AtomicBool>,
    paused_flag: Arc<AtomicBool>,
    seek_request_ms: Arc<AtomicU64>,
    join_handle: Option<thread::JoinHandle<()>>,
}

impl ActiveSession {
    fn stop(mut self) {
        self.stop_flag.store(true, Ordering::Release);
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

pub struct AudioEngine {
    rt: Handle,
    dsp_params: Arc<SharedDspParams>,
    state: Arc<Mutex<AudioPipelineState>>,
    requested_mode: Mutex<AudioOutputMode>,
    selected_device: Mutex<Option<String>>,
    active: Mutex<Option<ActiveSession>>,
}

impl AudioEngine {
    pub fn new(rt: Handle) -> Self {
        let initial_dsp = DspSettings::default();
        Self {
            rt,
            dsp_params: SharedDspParams::new(&initial_dsp),
            state: Arc::new(Mutex::new(AudioPipelineState::default())),
            requested_mode: Mutex::new(AudioOutputMode::Shared),
            selected_device: Mutex::new(None),
            active: Mutex::new(None),
        }
    }

    pub fn play(&self, req: PlayRequest) {
        self.stop();

        let requested_mode = *self.requested_mode.lock().unwrap();
        let selected_device = self.selected_device.lock().unwrap().clone();
        self.dsp_params.set_track_loudness(req.loudness_db);

        let stop_flag = Arc::new(AtomicBool::new(false));
        let paused_flag = Arc::new(AtomicBool::new(false));
        let seek_request_ms = Arc::new(AtomicU64::new(u64::MAX));

        {
            let mut st = self.state.lock().unwrap();
            *st = AudioPipelineState {
                is_playing: true,
                is_paused: false,
                is_buffering: true,
                title: req.title.clone(),
                artist: req.artist.clone(),
                duration_ms: req.duration_hint_ms,
                requested_mode,
                effective_mode: requested_mode,
                bit_perfect_requested: self.dsp_params.bit_perfect.load(Ordering::Relaxed),
                loudness_gain_db: self.dsp_params.compute_loudness_gain_db(),
                ..AudioPipelineState::default()
            };
        }

        let rt = self.rt.clone();
        let dsp_params = Arc::clone(&self.dsp_params);
        let state = Arc::clone(&self.state);
        let stop_clone = Arc::clone(&stop_flag);
        let paused_clone = Arc::clone(&paused_flag);
        let seek_clone = Arc::clone(&seek_request_ms);

        let handle = thread::Builder::new()
            .name("bitchord-audio-decoder".to_string())
            .spawn(move || {
                run_playback_thread(
                    rt,
                    req,
                    requested_mode,
                    selected_device,
                    dsp_params,
                    state,
                    stop_clone,
                    paused_clone,
                    seek_clone,
                );
            })
            .expect("failed to spawn audio decoder thread");

        *self.active.lock().unwrap() = Some(ActiveSession {
            stop_flag,
            paused_flag,
            seek_request_ms,
            join_handle: Some(handle),
        });
    }

    pub fn pause(&self) {
        if let Some(session) = self.active.lock().unwrap().as_ref() {
            session.paused_flag.store(true, Ordering::Release);
            let mut st = self.state.lock().unwrap();
            st.is_paused = true;
        }
    }

    pub fn resume(&self) {
        if let Some(session) = self.active.lock().unwrap().as_ref() {
            session.paused_flag.store(false, Ordering::Release);
            let mut st = self.state.lock().unwrap();
            st.is_paused = false;
        }
    }

    pub fn stop(&self) {
        if let Some(session) = self.active.lock().unwrap().take() {
            session.stop();
        }
        let mut st = self.state.lock().unwrap();
        st.is_playing = false;
        st.is_paused = false;
        st.is_buffering = false;
        st.position_ms = 0;
    }

    pub fn seek_ms(&self, ms: u64) {
        if let Some(session) = self.active.lock().unwrap().as_ref() {
            session.seek_request_ms.store(ms, Ordering::Release);
        }
    }

    pub fn set_output_config(&self, device_name: Option<String>, mode: AudioOutputMode) {
        *self.selected_device.lock().unwrap() = device_name;
        *self.requested_mode.lock().unwrap() = mode;
        let mut st = self.state.lock().unwrap();
        st.requested_mode = mode;
    }

    pub fn update_dsp(&self, settings: DspSettings) {
        self.dsp_params.apply(&settings);
        let mut st = self.state.lock().unwrap();
        st.bit_perfect_requested = settings.bit_perfect;
        st.loudness_gain_db = self.dsp_params.compute_loudness_gain_db();
        recompute_bit_perfect_status(&mut st, &self.dsp_params);
    }

    pub fn get_dsp(&self) -> DspSettings {
        self.dsp_params.snapshot()
    }

    pub fn get_pipeline_state(&self) -> AudioPipelineState {
        let mut st = self.state.lock().unwrap().clone();
        st.loudness_gain_db = self.dsp_params.compute_loudness_gain_db();
        recompute_bit_perfect_status(&mut st, &self.dsp_params);
        st
    }
}

impl Drop for AudioEngine {
    fn drop(&mut self) {
        self.stop();
    }
}

fn recompute_bit_perfect_status(st: &mut AudioPipelineState, dsp: &SharedDspParams) {
    let bp_req = dsp.bit_perfect.load(Ordering::Relaxed);
    let vol = f32::from_bits(dsp.volume_bits.load(Ordering::Relaxed));
    let muted = dsp.muted.load(Ordering::Relaxed);
    let exclusive = st.effective_mode == AudioOutputMode::WasapiExclusive;
    st.bit_perfect_requested = bp_req;
    st.dsp_bypass = bp_req;
    st.bit_perfect_active =
        bp_req && exclusive && !st.resampling && !muted && vol >= 0.999;
}

fn codec_info(codec: symphonia::core::codecs::CodecType) -> (&'static str, bool) {
    match codec {
        CODEC_TYPE_FLAC => ("FLAC", true),
        CODEC_TYPE_ALAC => ("ALAC", true),
        CODEC_TYPE_AAC => ("AAC", false),
        CODEC_TYPE_OPUS => ("Opus", false),
        CODEC_TYPE_MP3 => ("MP3", false),
        CODEC_TYPE_VORBIS => ("Vorbis", false),
        _ => ("PCM/Other", false),
    }
}

fn open_media_source(
    rt: &Handle,
    target: &PlayTarget,
    cancelled: &Arc<AtomicBool>,
) -> Result<(Box<dyn MediaSource>, Hint), String> {
    let mut hint = Hint::new();
    match target {
        PlayTarget::File { path } => {
            let pb = PathBuf::from(path);
            if let Some(ext) = pb.extension().and_then(|e| e.to_str()) {
                hint.with_extension(ext);
            }
            let file = File::open(&pb).map_err(|e| format!("failed to open file: {e}"))?;
            Ok((Box::new(file), hint))
        }
        PlayTarget::Url { url } => {
            let src = HttpProgressiveSource::open(rt.clone(), url.clone(), Arc::clone(cancelled))
                .map_err(|e| format!("failed to open HTTP stream: {e}"))?;
            Ok((Box::new(src), hint))
        }
    }
}

enum OutputSinkHandle {
    Cpal(#[allow(dead_code)] cpal::Stream),
    #[cfg(target_os = "windows")]
    WasapiExclusive {
        stop_out: Arc<AtomicBool>,
        join: Option<thread::JoinHandle<()>>,
    },
}

impl Drop for OutputSinkHandle {
    fn drop(&mut self) {
        match self {
            Self::Cpal(_) => {}
            #[cfg(target_os = "windows")]
            Self::WasapiExclusive { stop_out, join } => {
                stop_out.store(true, Ordering::Release);
                if let Some(h) = join.take() {
                    let _ = h.join();
                }
            }
        }
    }
}

struct OpenedOutput {
    #[allow(dead_code)]
    sink: OutputSinkHandle,
    sample_rate_hz: u32,
    bits_per_sample: u16,
    is_float: bool,
    device_name: String,
    effective_mode: AudioOutputMode,
    fallback_reason: Option<String>,
}

fn open_audio_output(
    requested_mode: AudioOutputMode,
    selected_device: Option<&str>,
    preferred_rate_hz: u32,
    consumer: ringbuf::HeapCons<f32>,
    paused_flag: Arc<AtomicBool>,
    played_frames: Arc<AtomicU64>,
) -> Result<OpenedOutput, String> {
    #[cfg(target_os = "windows")]
    if requested_mode == AudioOutputMode::WasapiExclusive {
        match open_wasapi_exclusive(
            selected_device,
            preferred_rate_hz,
            consumer,
            Arc::clone(&paused_flag),
            Arc::clone(&played_frames),
        ) {
            Ok(opened) => return Ok(opened),
            Err((err_msg, returned_cons)) => {
                warn!("WASAPI Exclusive unavailable ({err_msg}); falling back to Shared");
                let mut opened = open_cpal_shared(
                    selected_device,
                    returned_cons,
                    paused_flag,
                    played_frames,
                )?;
                opened.fallback_reason = Some(err_msg);
                return Ok(opened);
            }
        }
    }

    let mut opened = open_cpal_shared(selected_device, consumer, paused_flag, played_frames)?;
    if requested_mode == AudioOutputMode::Asio {
        opened.fallback_reason =
            Some("ASIO backend queued for Fase 1.5; using WASAPI Shared".to_string());
    }
    Ok(opened)
}

fn open_cpal_shared(
    selected_device: Option<&str>,
    mut consumer: ringbuf::HeapCons<f32>,
    paused_flag: Arc<AtomicBool>,
    played_frames: Arc<AtomicU64>,
) -> Result<OpenedOutput, String> {
    let host = cpal::default_host();
    let device = if let Some(name) = selected_device {
        host.output_devices()
            .ok()
            .and_then(|mut devs| devs.find(|d| d.name().ok().as_deref() == Some(name)))
            .or_else(|| host.default_output_device())
    } else {
        host.default_output_device()
    }
    .ok_or_else(|| "no audio output device available".to_string())?;

    let device_name = device.name().unwrap_or_else(|_| "Default Output".to_string());
    let supported = device
        .default_output_config()
        .map_err(|e| format!("failed to read default output config: {e}"))?;

    let channels = supported.channels().max(1) as usize;
    let sample_rate_hz = supported.sample_rate().0;
    let config: cpal::StreamConfig = supported.into();

    let stream = device
        .build_output_stream(
            &config,
            move |data: &mut [f32], _| {
                if paused_flag.load(Ordering::Acquire) {
                    data.fill(0.0);
                    return;
                }
                let frames = data.len() / channels;
                if channels == 2 {
                    let read = consumer.pop_slice(data);
                    if read < data.len() {
                        data[read..].fill(0.0);
                    }
                    played_frames.fetch_add((read / 2) as u64, Ordering::Relaxed);
                } else {
                    let mut got_frames = 0u64;
                    for frame in data.chunks_exact_mut(channels) {
                        let l = consumer.try_pop().unwrap_or(0.0);
                        let r = consumer.try_pop().unwrap_or(l);
                        frame[0] = l;
                        if channels > 1 {
                            frame[1] = r;
                        }
                        for ch in frame.iter_mut().skip(2) {
                            *ch = (l + r) * 0.5;
                        }
                        got_frames += 1;
                    }
                    played_frames.fetch_add(got_frames, Ordering::Relaxed);
                    let _ = frames;
                }
            },
            |err| warn!("cpal output stream error: {err}"),
            None,
        )
        .map_err(|e| format!("failed to build cpal output stream: {e}"))?;

    stream
        .play()
        .map_err(|e| format!("failed to start cpal output stream: {e}"))?;

    Ok(OpenedOutput {
        sink: OutputSinkHandle::Cpal(stream),
        sample_rate_hz,
        bits_per_sample: 32,
        is_float: true,
        device_name,
        effective_mode: AudioOutputMode::Shared,
        fallback_reason: None,
    })
}

#[cfg(target_os = "windows")]
fn open_wasapi_exclusive(
    selected_device: Option<&str>,
    preferred_rate_hz: u32,
    consumer: ringbuf::HeapCons<f32>,
    paused_flag: Arc<AtomicBool>,
    played_frames: Arc<AtomicU64>,
) -> Result<OpenedOutput, (String, ringbuf::HeapCons<f32>)> {
    use wasapi::*;

    struct ExclusiveReady {
        sample_rate_hz: u32,
        bits_per_sample: u16,
        is_float: bool,
        device_name: String,
    }

    let (ready_tx, ready_rx) =
        std::sync::mpsc::sync_channel::<Result<ExclusiveReady, (String, ringbuf::HeapCons<f32>)>>(1);

    let selected_owned = selected_device.map(|s| s.to_string());
    let stop_out = Arc::new(AtomicBool::new(false));
    let stop_clone = Arc::clone(&stop_out);

    let join = thread::Builder::new()
        .name("bitchord-wasapi-exclusive".to_string())
        .spawn(move || {
            let mut consumer = consumer;
            let _ = initialize_mta();

            let enumerator = match DeviceEnumerator::new() {
                Ok(e) => e,
                Err(e) => {
                    let _ = ready_tx.send(Err((format!("DeviceEnumerator failed: {e}"), consumer)));
                    return;
                }
            };

            let device = if let Some(ref name) = selected_owned {
                let mut found = None;
                if let Ok(coll) = enumerator.get_device_collection(Direction::Render) {
                    for dev in (&coll).into_iter().flatten() {
                        if dev.get_friendlyname().ok().as_deref() == Some(name.as_str()) {
                            found = Some(dev);
                            break;
                        }
                    }
                }
                found.or_else(|| enumerator.get_default_device(Direction::Render).ok())
            } else {
                enumerator.get_default_device(Direction::Render).ok()
            };

            let Some(device) = device else {
                let _ = ready_tx.send(Err(("no WASAPI render device found".to_string(), consumer)));
                return;
            };

            let device_name = device
                .get_friendlyname()
                .unwrap_or_else(|_| "WASAPI Exclusive".to_string());

            let mut audio_client = match device.get_iaudioclient() {
                Ok(c) => c,
                Err(e) => {
                    let _ = ready_tx.send(Err((format!("get_iaudioclient failed: {e}"), consumer)));
                    return;
                }
            };

            let rate = preferred_rate_hz as usize;
            let candidates = [
                WaveFormat::new(32, 32, SampleType::Float, rate, 2, None),
                WaveFormat::new(24, 24, SampleType::Int, rate, 2, None),
                WaveFormat::new(16, 16, SampleType::Int, rate, 2, None),
                WaveFormat::new(24, 24, SampleType::Int, 48_000, 2, None),
                WaveFormat::new(16, 16, SampleType::Int, 48_000, 2, None),
            ];

            let mut negotiated = None;
            for cand in &candidates {
                if let Ok(fmt) = audio_client.is_supported_exclusive_with_quirks(cand) {
                    negotiated = Some(fmt);
                    break;
                }
            }

            let Some(format) = negotiated else {
                let _ = ready_tx.send(Err((
                    format!("exclusive mode unsupported at {preferred_rate_hz} Hz"),
                    consumer,
                )));
                return;
            };

            let (_def_period, min_period) = match audio_client.get_device_period() {
                Ok(p) => p,
                Err(e) => {
                    let _ = ready_tx.send(Err((format!("get_device_period failed: {e}"), consumer)));
                    return;
                }
            };

            let desired_period = audio_client
                .calculate_aligned_period_near((3 * min_period / 2).max(100_000), Some(128), &format)
                .unwrap_or(min_period);

            let mode = StreamMode::EventsExclusive {
                period_hns: desired_period,
            };

            if let Err(err) = audio_client.initialize_client(&format, Direction::Render, mode, None) {
                let _ = ready_tx.send(Err((
                    format!("exclusive initialize_client failed: {err}"),
                    consumer,
                )));
                return;
            }

            let h_event = match audio_client.set_get_eventhandle() {
                Ok(h) => h,
                Err(e) => {
                    let _ = ready_tx.send(Err((format!("set_get_eventhandle failed: {e}"), consumer)));
                    return;
                }
            };

            let render_client = match audio_client.get_audiorenderclient() {
                Ok(r) => r,
                Err(e) => {
                    let _ = ready_tx.send(Err((format!("get_audiorenderclient failed: {e}"), consumer)));
                    return;
                }
            };

            let sample_rate_hz = format.get_samplespersec();
            let bits_per_sample = format.get_bitspersample();
            let valid_bits = format.get_validbitspersample();
            let is_float = format.get_subformat().ok() == Some(SampleType::Float);
            let blockalign = format.get_blockalign() as usize;

            if let Ok(frames) = audio_client.get_available_space_in_frames() {
                let zeros = vec![0u8; frames as usize * blockalign];
                let _ = render_client.write_to_device(&zeros, None);
            }

            if let Err(e) = audio_client.start_stream() {
                let _ = ready_tx.send(Err((format!("exclusive start_stream failed: {e}"), consumer)));
                return;
            }

            info!(
                "WASAPI Exclusive started on '{}' @ {} Hz ({}-bit {})",
                device_name,
                sample_rate_hz,
                bits_per_sample,
                if is_float { "float" } else { "PCM" }
            );

            let _ = ready_tx.send(Ok(ExclusiveReady {
                sample_rate_hz,
                bits_per_sample,
                is_float,
                device_name,
            }));

            let mut scratch_f32 = Vec::<f32>::with_capacity(4096);
            let mut scratch_bytes = Vec::<u8>::with_capacity(16384);

            while !stop_clone.load(Ordering::Acquire) {
                if h_event.wait_for_event(500).is_err() {
                    continue;
                }
                if stop_clone.load(Ordering::Acquire) {
                    break;
                }
                let Ok(avail_frames) = audio_client.get_available_space_in_frames() else {
                    break;
                };
                let frames = avail_frames as usize;
                if frames == 0 {
                    continue;
                }

                let needed_samples = frames * 2;
                scratch_f32.resize(needed_samples, 0.0);
                if paused_flag.load(Ordering::Acquire) {
                    scratch_f32.fill(0.0);
                } else {
                    let read = consumer.pop_slice(&mut scratch_f32);
                    if read < needed_samples {
                        scratch_f32[read..].fill(0.0);
                    }
                    played_frames.fetch_add((read / 2) as u64, Ordering::Relaxed);
                }

                pack_stereo_samples(
                    &scratch_f32,
                    bits_per_sample,
                    valid_bits,
                    is_float,
                    &mut scratch_bytes,
                );
                if render_client.write_to_device(&scratch_bytes, None).is_err() {
                    break;
                }
            }
            let _ = audio_client.stop_stream();
        })
        .expect("failed to spawn WASAPI exclusive thread");

    match ready_rx.recv() {
        Ok(Ok(meta)) => Ok(OpenedOutput {
            sink: OutputSinkHandle::WasapiExclusive {
                stop_out,
                join: Some(join),
            },
            sample_rate_hz: meta.sample_rate_hz,
            bits_per_sample: meta.bits_per_sample,
            is_float: meta.is_float,
            device_name: meta.device_name,
            effective_mode: AudioOutputMode::WasapiExclusive,
            fallback_reason: None,
        }),
        Ok(Err((msg, cons))) => {
            let _ = join.join();
            Err((msg, cons))
        }
        Err(_) => unreachable!("wasapi thread dropped sender unexpectedly"),
    }
}

#[cfg(target_os = "windows")]
fn pack_stereo_samples(
    samples: &[f32],
    bits_per_sample: u16,
    valid_bits: u16,
    is_float: bool,
    out: &mut Vec<u8>,
) {
    out.clear();
    if is_float && bits_per_sample == 32 {
        out.reserve(samples.len() * 4);
        for &s in samples {
            out.extend_from_slice(&s.clamp(-1.0, 1.0).to_le_bytes());
        }
    } else if bits_per_sample == 32 {
        let shift = if valid_bits == 24 { 23 } else { 31 };
        let scale = ((1i64 << shift) - 1) as f32;
        out.reserve(samples.len() * 4);
        for &s in samples {
            let v = (s.clamp(-1.0, 1.0) * scale).round() as i32;
            let shifted = if valid_bits == 24 { v << 8 } else { v };
            out.extend_from_slice(&shifted.to_le_bytes());
        }
    } else if bits_per_sample == 24 {
        out.reserve(samples.len() * 3);
        for &s in samples {
            let v = (s.clamp(-1.0, 1.0) * 8_388_607.0).round() as i32;
            let bytes = v.to_le_bytes();
            out.extend_from_slice(&bytes[0..3]);
        }
    } else {
        out.reserve(samples.len() * 2);
        for &s in samples {
            let v = (s.clamp(-1.0, 1.0) * 32_767.0).round() as i16;
            out.extend_from_slice(&v.to_le_bytes());
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn run_playback_thread(
    rt: Handle,
    req: PlayRequest,
    requested_mode: AudioOutputMode,
    selected_device: Option<String>,
    dsp_params: Arc<SharedDspParams>,
    state: Arc<Mutex<AudioPipelineState>>,
    stop_flag: Arc<AtomicBool>,
    paused_flag: Arc<AtomicBool>,
    seek_request_ms: Arc<AtomicU64>,
) {
    let fail = |msg: String| {
        warn!("audio playback failed: {msg}");
        let mut st = state.lock().unwrap();
        st.is_playing = false;
        st.is_buffering = false;
        st.last_error = Some(msg);
    };

    let (source, hint) = match open_media_source(&rt, &req.target, &stop_flag) {
        Ok(res) => res,
        Err(msg) => {
            if !stop_flag.load(Ordering::Acquire) {
                fail(msg);
            }
            return;
        }
    };

    let mss = MediaSourceStream::new(source, Default::default());
    let mut probed = match symphonia::default::get_probe().format(
        &hint,
        mss,
        &FormatOptions::default(),
        &MetadataOptions::default(),
    ) {
        Ok(p) => p,
        Err(err) => {
            fail(format!("symphonia probe failed: {err}"));
            return;
        }
    };

    let Some(track) = probed.format.default_track() else {
        fail("no default audio track found".to_string());
        return;
    };

    let track_id = track.id;
    let codec_params = track.codec_params.clone();
    let (codec_label, is_lossless) = codec_info(codec_params.codec);
    let source_rate = codec_params.sample_rate.unwrap_or(48_000);
    let source_channels = codec_params.channels.map(|c| c.count()).unwrap_or(2);
    let source_bits = codec_params.bits_per_sample;
    let duration_ms = match (codec_params.n_frames, codec_params.sample_rate) {
        (Some(n), Some(sr)) if sr > 0 => Some((n as u128 * 1000 / sr as u128) as u64),
        _ => req.duration_hint_ms,
    };

    let mut decoder = match symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
    {
        Ok(d) => d,
        Err(err) => {
            fail(format!("unsupported audio codec ({codec_label}): {err}"));
            return;
        }
    };

    let rb_samples = (source_rate as usize).max(44_100) * 2 / 2; // ~500ms stereo ring buffer
    let rb = HeapRb::<f32>::new(rb_samples);
    let (mut producer, consumer) = rb.split();
    let played_frames = Arc::new(AtomicU64::new(0));
    let base_position_ms = Arc::new(AtomicU64::new(0));

    let opened = match open_audio_output(
        requested_mode,
        selected_device.as_deref(),
        source_rate,
        consumer,
        Arc::clone(&paused_flag),
        Arc::clone(&played_frames),
    ) {
        Ok(res) => res,
        Err(msg) => {
            fail(msg);
            return;
        }
    };

    let output_rate = opened.sample_rate_hz;
    let resampling = source_rate != output_rate;

    {
        let mut st = state.lock().unwrap();
        st.is_buffering = false;
        st.duration_ms = duration_ms;
        st.source_codec = Some(codec_label.to_string());
        st.source_sample_rate_hz = Some(source_rate);
        st.source_channels = Some(source_channels);
        st.source_bits_per_sample = source_bits;
        st.source_is_lossless = Some(is_lossless);
        st.output_sample_rate_hz = Some(output_rate);
        st.output_bits_per_sample = Some(opened.bits_per_sample);
        st.output_is_float = Some(opened.is_float);
        st.device_name = Some(opened.device_name.clone());
        st.effective_mode = opened.effective_mode;
        st.fallback_reason = opened.fallback_reason.clone();
        st.resampling = resampling;
        recompute_bit_perfect_status(&mut st, &dsp_params);
    }

    let mut resampler = StereoResampler::new(source_rate, output_rate);
    let mut eq = ParametricEq::standard_10_band(output_rate as f32);
    let mut spatial = SpatialAudio::new(output_rate);
    let mut last_dsp_rev = 0u64;

    let mut sample_buf: Option<SampleBuffer<f32>> = None;
    let mut stereo_scratch = Vec::<f32>::with_capacity(8192);
    let mut resampled_scratch = Vec::<f32>::with_capacity(8192);

    while !stop_flag.load(Ordering::Acquire) {
        // Update playback clock position from frames actually consumed by the output device.
        let elapsed_ms = played_frames.load(Ordering::Relaxed) * 1000 / output_rate as u64;
        let current_pos_ms = base_position_ms.load(Ordering::Relaxed) + elapsed_ms;
        {
            let mut st = state.lock().unwrap();
            st.position_ms = current_pos_ms;
        }

        // Handle pending seek request.
        let pending_seek = seek_request_ms.swap(u64::MAX, Ordering::AcqRel);
        if pending_seek != u64::MAX {
            let target_time = Time::from(pending_seek as f64 / 1000.0);
            if probed
                .format
                .seek(
                    SeekMode::Coarse,
                    SeekTo::Time {
                        time: target_time,
                        track_id: Some(track_id),
                    },
                )
                .is_ok()
            {
                decoder.reset();
                resampler.reset();
                base_position_ms.store(pending_seek, Ordering::Relaxed);
                played_frames.store(0, Ordering::Relaxed);
                let mut st = state.lock().unwrap();
                st.position_ms = pending_seek;
            }
        }

        let packet = match probed.format.next_packet() {
            Ok(p) => p,
            Err(SymphoniaError::IoError(err)) if err.kind() == std::io::ErrorKind::UnexpectedEof => {
                break;
            }
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(err) => {
                if !stop_flag.load(Ordering::Acquire) {
                    warn!("audio packet read ended: {err}");
                }
                break;
            }
        };

        if packet.track_id() != track_id {
            continue;
        }

        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(_) => break,
        };

        let spec = *decoded.spec();
        let frames = decoded.frames();
        if frames == 0 {
            continue;
        }

        let sb = sample_buf.get_or_insert_with(|| SampleBuffer::<f32>::new(decoded.capacity() as u64, spec));
        if sb.capacity() < decoded.capacity() {
            *sb = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        }
        sb.copy_interleaved_ref(decoded);
        let raw = sb.samples();

        // Normalize channel count to interleaved stereo.
        stereo_scratch.clear();
        let ch = spec.channels.count();
        if ch == 2 {
            stereo_scratch.extend_from_slice(raw);
        } else if ch == 1 {
            stereo_scratch.reserve(raw.len() * 2);
            for &s in raw {
                stereo_scratch.push(s);
                stereo_scratch.push(s);
            }
        } else if ch > 2 {
            stereo_scratch.reserve(frames * 2);
            for f in raw.chunks_exact(ch) {
                stereo_scratch.push(f[0]);
                stereo_scratch.push(f[1]);
            }
        }

        // Resample if source_rate != output_rate.
        resampler.process(&stereo_scratch, &mut resampled_scratch);

        // Refresh lock-free DSP parameters if changed.
        let rev = dsp_params.revision.load(Ordering::Acquire);
        if rev != last_dsp_rev {
            last_dsp_rev = rev;
            let snap = dsp_params.snapshot();
            let bypass = snap.bit_perfect;
            eq.update_10_band(&snap.band_gains_db, snap.preamp_db, snap.eq_enabled && !bypass);
            spatial.enabled = snap.spatial_enabled && !bypass;
        }

        let bp = dsp_params.bit_perfect.load(Ordering::Relaxed);
        let muted = dsp_params.muted.load(Ordering::Relaxed);
        if muted {
            resampled_scratch.fill(0.0);
        } else if !bp {
            eq.process_interleaved_stereo(&mut resampled_scratch);
            spatial.process_interleaved_stereo(&mut resampled_scratch);
            let vol = f32::from_bits(dsp_params.volume_bits.load(Ordering::Relaxed));
            let loud_db = dsp_params.compute_loudness_gain_db();
            let total_gain = vol * 10.0_f32.powf(loud_db / 20.0);
            if (total_gain - 1.0).abs() > 0.001 {
                for s in &mut resampled_scratch {
                    *s = (*s * total_gain).clamp(-1.0, 1.0);
                }
            }
        }

        // Push samples into lock-free ring buffer, yielding briefly when full.
        let mut offset = 0;
        while offset < resampled_scratch.len() && !stop_flag.load(Ordering::Acquire) {
            let written = producer.push_slice(&resampled_scratch[offset..]);
            offset += written;
            if offset < resampled_scratch.len() {
                thread::sleep(Duration::from_millis(5));
            }
        }
    }

    // Wait briefly for remaining ring-buffer samples to drain at natural EOF.
    if !stop_flag.load(Ordering::Acquire) {
        while producer.occupied_len() > 0 && !stop_flag.load(Ordering::Acquire) {
            let elapsed_ms = played_frames.load(Ordering::Relaxed) * 1000 / output_rate as u64;
            let pos = base_position_ms.load(Ordering::Relaxed) + elapsed_ms;
            state.lock().unwrap().position_ms = pos;
            thread::sleep(Duration::from_millis(20));
        }
    }

    drop(opened);
    let mut st = state.lock().unwrap();
    st.is_playing = false;
    st.is_paused = false;
    st.is_buffering = false;
}
