use serde::{Deserialize, Serialize};
use std::{
    f32::consts::PI,
    sync::{
        atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
        Arc,
    },
};

pub const EQ_FREQUENCIES_HZ: [f32; 10] = [
    31.0, 62.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FilterKind {
    Bell,
    LowShelf,
    HighShelf,
}

#[derive(Debug, Clone, Copy)]
pub struct EqBandSpec {
    pub frequency_hz: f32,
    pub gain_db: f32,
    pub q: f32,
    pub kind: FilterKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DspSettings {
    pub volume: f32,
    pub muted: bool,
    pub bit_perfect: bool,
    pub eq_enabled: bool,
    pub preamp_db: f32,
    pub band_gains_db: [f32; 10],
    pub spatial_enabled: bool,
    pub loudness_norm_enabled: bool,
    pub target_lufs: f32,
}

impl Default for DspSettings {
    fn default() -> Self {
        Self {
            volume: 1.0,
            muted: false,
            bit_perfect: false,
            eq_enabled: false,
            preamp_db: 0.0,
            band_gains_db: [0.0; 10],
            spatial_enabled: false,
            loudness_norm_enabled: true,
            target_lufs: -14.0,
        }
    }
}

/// Lock-free atomic bridge between UI controls and the audio decoder/DSP thread.
pub struct SharedDspParams {
    pub volume_bits: AtomicU32,
    pub muted: AtomicBool,
    pub bit_perfect: AtomicBool,
    pub eq_enabled: AtomicBool,
    pub preamp_db_bits: AtomicU32,
    pub band_gains_bits: [AtomicU32; 10],
    pub spatial_enabled: AtomicBool,
    pub loudness_norm_enabled: AtomicBool,
    pub target_lufs_bits: AtomicU32,
    pub track_loudness_db_bits: AtomicU32,
    pub revision: AtomicU64,
}

impl SharedDspParams {
    pub fn new(initial: &DspSettings) -> Arc<Self> {
        let s = Self {
            volume_bits: AtomicU32::new(initial.volume.to_bits()),
            muted: AtomicBool::new(initial.muted),
            bit_perfect: AtomicBool::new(initial.bit_perfect),
            eq_enabled: AtomicBool::new(initial.eq_enabled),
            preamp_db_bits: AtomicU32::new(initial.preamp_db.to_bits()),
            band_gains_bits: initial.band_gains_db.map(|g| AtomicU32::new(g.to_bits())),
            spatial_enabled: AtomicBool::new(initial.spatial_enabled),
            loudness_norm_enabled: AtomicBool::new(initial.loudness_norm_enabled),
            target_lufs_bits: AtomicU32::new(initial.target_lufs.to_bits()),
            track_loudness_db_bits: AtomicU32::new(f32::NAN.to_bits()),
            revision: AtomicU64::new(1),
        };
        Arc::new(s)
    }

    pub fn apply(&self, settings: &DspSettings) {
        self.volume_bits
            .store(settings.volume.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
        self.muted.store(settings.muted, Ordering::Relaxed);
        self.bit_perfect
            .store(settings.bit_perfect, Ordering::Relaxed);
        self.eq_enabled
            .store(settings.eq_enabled, Ordering::Relaxed);
        self.preamp_db_bits
            .store(settings.preamp_db.clamp(-12.0, 12.0).to_bits(), Ordering::Relaxed);
        for (i, g) in settings.band_gains_db.iter().enumerate() {
            self.band_gains_bits[i].store(g.clamp(-12.0, 12.0).to_bits(), Ordering::Relaxed);
        }
        self.spatial_enabled
            .store(settings.spatial_enabled, Ordering::Relaxed);
        self.loudness_norm_enabled
            .store(settings.loudness_norm_enabled, Ordering::Relaxed);
        self.target_lufs_bits
            .store(settings.target_lufs.clamp(-24.0, -6.0).to_bits(), Ordering::Relaxed);
        self.revision.fetch_add(1, Ordering::Release);
    }

    pub fn set_track_loudness(&self, loudness_db: Option<f32>) {
        let v = loudness_db.unwrap_or(f32::NAN);
        self.track_loudness_db_bits
            .store(v.to_bits(), Ordering::Relaxed);
        self.revision.fetch_add(1, Ordering::Release);
    }

    pub fn snapshot(&self) -> DspSettings {
        let mut band_gains_db = [0.0; 10];
        for (i, b) in self.band_gains_bits.iter().enumerate() {
            band_gains_db[i] = f32::from_bits(b.load(Ordering::Relaxed));
        }
        DspSettings {
            volume: f32::from_bits(self.volume_bits.load(Ordering::Relaxed)),
            muted: self.muted.load(Ordering::Relaxed),
            bit_perfect: self.bit_perfect.load(Ordering::Relaxed),
            eq_enabled: self.eq_enabled.load(Ordering::Relaxed),
            preamp_db: f32::from_bits(self.preamp_db_bits.load(Ordering::Relaxed)),
            band_gains_db,
            spatial_enabled: self.spatial_enabled.load(Ordering::Relaxed),
            loudness_norm_enabled: self.loudness_norm_enabled.load(Ordering::Relaxed),
            target_lufs: f32::from_bits(self.target_lufs_bits.load(Ordering::Relaxed)),
        }
    }

    pub fn compute_loudness_gain_db(&self) -> f32 {
        if self.bit_perfect.load(Ordering::Relaxed)
            || !self.loudness_norm_enabled.load(Ordering::Relaxed)
        {
            return 0.0;
        }
        let track_loudness = f32::from_bits(self.track_loudness_db_bits.load(Ordering::Relaxed));
        if !track_loudness.is_finite() {
            return 0.0;
        }
        // InnerTube `loudnessDb` is relative to -14 LUFS reference; positive means track is louder.
        let target_offset = f32::from_bits(self.target_lufs_bits.load(Ordering::Relaxed)) - (-14.0);
        (target_offset - track_loudness).clamp(-12.0, 6.0)
    }
}

/// State-variable filter (SVF) section matching BitChord's `DesktopEqualizer` topology,
/// avoiding allocation and flushing denormals on the audio path.
#[derive(Debug, Clone, Copy, Default)]
pub struct BiquadSection {
    a1: f32,
    a2: f32,
    a3: f32,
    m0: f32,
    m1: f32,
    m2: f32,
    ic1: f32,
    ic2: f32,
    active: bool,
}

impl BiquadSection {
    pub fn update(&mut self, spec: EqBandSpec, sample_rate: f32) {
        if spec.gain_db.abs() < 0.01 || sample_rate <= 0.0 {
            self.active = false;
            self.ic1 = 0.0;
            self.ic2 = 0.0;
            return;
        }

        let a = 10.0_f32.powf(spec.gain_db / 40.0);
        let q = spec.q.max(0.05);
        let fc = spec.frequency_hz.clamp(10.0, sample_rate * 0.45);
        let base = (PI * fc / sample_rate).tan();

        let (g, k, m0, m1, m2) = match spec.kind {
            FilterKind::Bell => {
                let k = 1.0 / (q * a);
                (base, k, 1.0, k * (a * a - 1.0), 0.0)
            }
            FilterKind::LowShelf => {
                let k = 1.0 / q;
                (base / a.sqrt(), k, 1.0, k * (a - 1.0), a * a - 1.0)
            }
            FilterKind::HighShelf => {
                let k = 1.0 / q;
                (base * a.sqrt(), k, a * a, k * (1.0 - a) * a, 1.0 - a * a)
            }
        };

        let d = 1.0 / (1.0 + g * (g + k));
        self.a1 = d;
        self.a2 = g * d;
        self.a3 = g * self.a2;
        self.m0 = m0;
        self.m1 = m1;
        self.m2 = m2;
        self.active = true;
    }

    #[inline]
    pub fn process_sample(&mut self, input: f32) -> f32 {
        if !self.active {
            return input;
        }
        let v3 = input - self.ic2;
        let v1 = self.a1 * self.ic1 + self.a2 * v3;
        let v2 = self.ic2 + self.a2 * self.ic1 + self.a3 * v3;
        self.ic1 = 2.0 * v1 - self.ic1;
        self.ic2 = 2.0 * v2 - self.ic2;

        if self.ic1.abs() < 1e-12 {
            self.ic1 = 0.0;
        }
        if self.ic2.abs() < 1e-12 {
            self.ic2 = 0.0;
        }

        self.m0 * input + self.m1 * v1 + self.m2 * v2
    }
}

/// Multi-band parametric EQ processor for interleaved stereo PCM frames.
pub struct ParametricEq {
    pub enabled: bool,
    pub preamp_db: f32,
    sample_rate: f32,
    sections_left: Vec<BiquadSection>,
    sections_right: Vec<BiquadSection>,
}

impl ParametricEq {
    pub fn new(bands: &[EqBandSpec], sample_rate: f32) -> Self {
        let mut left = vec![BiquadSection::default(); bands.len()];
        let mut right = vec![BiquadSection::default(); bands.len()];
        for (i, band) in bands.iter().enumerate() {
            left[i].update(*band, sample_rate);
            right[i].update(*band, sample_rate);
        }
        Self {
            enabled: false,
            preamp_db: 0.0,
            sample_rate,
            sections_left: left,
            sections_right: right,
        }
    }

    pub fn standard_10_band(sample_rate: f32) -> Self {
        let specs: Vec<EqBandSpec> = EQ_FREQUENCIES_HZ
            .iter()
            .enumerate()
            .map(|(i, &freq)| EqBandSpec {
                frequency_hz: freq,
                gain_db: 0.0,
                q: 1.41,
                kind: match i {
                    0 => FilterKind::LowShelf,
                    9 => FilterKind::HighShelf,
                    _ => FilterKind::Bell,
                },
            })
            .collect();
        Self::new(&specs, sample_rate)
    }

    pub fn update_10_band(&mut self, gains_db: &[f32; 10], preamp_db: f32, enabled: bool) {
        self.enabled = enabled;
        self.preamp_db = preamp_db;
        for (i, &gain) in gains_db.iter().enumerate() {
            if i < self.sections_left.len() {
                let spec = EqBandSpec {
                    frequency_hz: EQ_FREQUENCIES_HZ[i],
                    gain_db: gain,
                    q: 1.41,
                    kind: match i {
                        0 => FilterKind::LowShelf,
                        9 => FilterKind::HighShelf,
                        _ => FilterKind::Bell,
                    },
                };
                self.sections_left[i].update(spec, self.sample_rate);
                self.sections_right[i].update(spec, self.sample_rate);
            }
        }
    }

    pub fn process_interleaved_stereo(&mut self, samples: &mut [f32]) {
        if !self.enabled {
            return;
        }
        let preamp = 10.0_f32.powf(self.preamp_db / 20.0);
        for frame in samples.chunks_exact_mut(2) {
            let mut l = frame[0] * preamp;
            let mut r = frame[1] * preamp;
            for sec in &mut self.sections_left {
                l = sec.process_sample(l);
            }
            for sec in &mut self.sections_right {
                r = sec.process_sample(r);
            }
            frame[0] = l;
            frame[1] = r;
        }
    }
}

/// Stereo widener & 15ms crossfeed, ported from BitChord's `DesktopSpatialAudio`.
pub struct SpatialAudio {
    pub enabled: bool,
    delay_left: Vec<f32>,
    delay_right: Vec<f32>,
    delay_index: usize,
    lowpass_left: f32,
    lowpass_right: f32,
}

impl SpatialAudio {
    pub fn new(sample_rate: u32) -> Self {
        let delay_frames = ((sample_rate as f32 * 15.0 / 1000.0).round() as usize).max(1);
        Self {
            enabled: false,
            delay_left: vec![0.0; delay_frames],
            delay_right: vec![0.0; delay_frames],
            delay_index: 0,
            lowpass_left: 0.0,
            lowpass_right: 0.0,
        }
    }

    pub fn process_interleaved_stereo(&mut self, samples: &mut [f32]) {
        if !self.enabled {
            return;
        }
        const WIDTH_GAIN: f32 = 2.5;
        const OUTPUT_GAIN: f32 = 0.82;
        const CROSSFEED_GAIN: f32 = 0.2;
        const LOWPASS_COEFF: f32 = 0.3;

        let delay_len = self.delay_left.len();
        for frame in samples.chunks_exact_mut(2) {
            let left = frame[0];
            let right = frame[1];
            let mid = (left + right) * 0.5;
            let side = (left - right) * 0.5 * WIDTH_GAIN;
            let mut wl = mid + side;
            let mut wr = mid - side;

            self.lowpass_left += LOWPASS_COEFF * (self.delay_right[self.delay_index] - self.lowpass_left);
            self.lowpass_right += LOWPASS_COEFF * (self.delay_left[self.delay_index] - self.lowpass_right);
            wl += self.lowpass_left * CROSSFEED_GAIN;
            wr += self.lowpass_right * CROSSFEED_GAIN;

            self.delay_left[self.delay_index] = left;
            self.delay_right[self.delay_index] = right;
            self.delay_index = (self.delay_index + 1) % delay_len;

            frame[0] = wl * OUTPUT_GAIN;
            frame[1] = wr * OUTPUT_GAIN;
        }
    }
}

/// Catmull-Rom cubic resampler for interleaved stereo `f32` PCM frames when
/// `source_rate != output_rate`. Returns newly resampled interleaved stereo frames.
pub struct StereoResampler {
    in_rate: u32,
    out_rate: u32,
    phase: f64,
    prev: [[f32; 2]; 4],
    primed: usize,
}

impl StereoResampler {
    pub fn new(in_rate: u32, out_rate: u32) -> Self {
        Self {
            in_rate,
            out_rate,
            phase: 0.0,
            prev: [[0.0; 2]; 4],
            primed: 0,
        }
    }

    pub fn is_passthrough(&self) -> bool {
        self.in_rate == self.out_rate || self.in_rate == 0 || self.out_rate == 0
    }

    pub fn reset(&mut self) {
        self.phase = 0.0;
        self.prev = [[0.0; 2]; 4];
        self.primed = 0;
    }

    pub fn process(&mut self, input: &[f32], output: &mut Vec<f32>) {
        output.clear();
        if self.is_passthrough() {
            output.extend_from_slice(input);
            return;
        }
        let step = self.in_rate as f64 / self.out_rate as f64;
        for frame in input.chunks_exact(2) {
            self.prev[0] = self.prev[1];
            self.prev[1] = self.prev[2];
            self.prev[2] = self.prev[3];
            self.prev[3] = [frame[0], frame[1]];
            if self.primed < 4 {
                self.primed += 1;
                if self.primed < 4 {
                    continue;
                }
            }
            while self.phase < 1.0 {
                let t = self.phase as f32;
                let l = catmull_rom(self.prev[0][0], self.prev[1][0], self.prev[2][0], self.prev[3][0], t);
                let r = catmull_rom(self.prev[0][1], self.prev[1][1], self.prev[2][1], self.prev[3][1], t);
                output.push(l);
                output.push(r);
                self.phase += step;
            }
            self.phase -= 1.0;
        }
    }
}

#[inline]
fn catmull_rom(p0: f32, p1: f32, p2: f32, p3: f32, t: f32) -> f32 {
    let t2 = t * t;
    let t3 = t2 * t;
    0.5 * ((2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flat_eq_is_transparent() {
        let bands = [EqBandSpec {
            frequency_hz: 1000.0,
            gain_db: 0.0,
            q: 1.0,
            kind: FilterKind::Bell,
        }];
        let mut eq = ParametricEq::new(&bands, 48_000.0);
        eq.enabled = true;
        let mut buf = [0.25_f32, -0.5_f32, 0.75_f32, -0.125_f32];
        let orig = buf;
        eq.process_interleaved_stereo(&mut buf);
        assert_eq!(buf, orig);
    }

    #[test]
    fn loudness_normalizer_respects_bit_perfect_bypass() {
        let mut settings = DspSettings::default();
        settings.loudness_norm_enabled = true;
        settings.bit_perfect = false;
        let params = SharedDspParams::new(&settings);
        params.set_track_loudness(Some(4.0));
        assert!((params.compute_loudness_gain_db() - (-4.0)).abs() < 0.001);

        settings.bit_perfect = true;
        params.apply(&settings);
        assert_eq!(params.compute_loudness_gain_db(), 0.0);
    }

    #[test]
    fn stereo_resampler_converts_44100_to_48000() {
        let mut resampler = StereoResampler::new(44_100, 48_000);
        assert!(!resampler.is_passthrough());
        let input = vec![0.5_f32; 4410 * 2]; // 0.1s stereo
        let mut output = Vec::new();
        resampler.process(&input, &mut output);
        let out_frames = output.len() / 2;
        assert!(
            (4780..=4820).contains(&out_frames),
            "expected ~4800 frames, got {out_frames}"
        );
    }
}
