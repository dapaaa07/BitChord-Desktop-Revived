use bitchord_core::TrackProbeResult;
use std::{fs::File, path::Path};
use symphonia::core::{
    codecs::{
        CodecType, CODEC_TYPE_AAC, CODEC_TYPE_ALAC, CODEC_TYPE_FLAC, CODEC_TYPE_MP3,
        CODEC_TYPE_OPUS, CODEC_TYPE_VORBIS,
    },
    formats::FormatOptions,
    io::MediaSourceStream,
    meta::MetadataOptions,
    probe::Hint,
};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AudioDecoderError {
    #[error("unable to open audio file: {0}")]
    Io(#[from] std::io::Error),
    #[error("unsupported or invalid audio container: {0}")]
    Probe(#[from] symphonia::core::errors::Error),
    #[error("no audio track found in file")]
    NoAudioTrack,
}

fn codec_label(codec: CodecType) -> (&'static str, bool) {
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

/// Probes a local audio file using pure-Rust `symphonia` (zero FFmpeg dependency).
pub fn probe_audio_file(path: &Path) -> Result<TrackProbeResult, AudioDecoderError> {
    let file = File::open(path)?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe().format(
        &hint,
        mss,
        &FormatOptions::default(),
        &MetadataOptions::default(),
    )?;

    let track = probed
        .format
        .default_track()
        .ok_or(AudioDecoderError::NoAudioTrack)?;

    let params = &track.codec_params;
    let (codec_name, is_lossless) = codec_label(params.codec);

    let duration_secs = match (params.n_frames, params.sample_rate) {
        (Some(frames), Some(sr)) if sr > 0 => Some(frames as f64 / sr as f64),
        _ => None,
    };

    Ok(TrackProbeResult {
        codec: codec_name.to_string(),
        sample_rate_hz: params.sample_rate,
        channels: params.channels.map(|c| c.count()),
        bits_per_sample: params.bits_per_sample,
        duration_secs,
        is_lossless,
    })
}
