use std::f32::consts::PI;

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

/// State-variable filter (SVF) section matching BitChord's `DesktopEqualizer` topology,
/// avoiding allocation and flushing denormals on the real-time audio thread.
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
            sections_left: left,
            sections_right: right,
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
}
