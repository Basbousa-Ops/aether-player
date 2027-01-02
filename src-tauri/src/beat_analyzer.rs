use std::collections::HashMap;
use std::f64::consts::PI;
use std::fs::File;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use futures_util::StreamExt;
use image::imageops::FilterType;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::{MediaSource, MediaSourceStream};
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

use crate::audio_proxy::ProxyState;
use crate::db::Database;

pub const STEP_MS: u32 = 20;
const WAVEFORM_BARS: usize = 180;
const MAX_FETCH_BYTES: usize = 50 * 1024 * 1024; // 50 MiB cap
const MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024; // 10 MiB cap
const REFRACTORY_FRAMES: usize = 7; // 140 ms at 20 ms step (handles 180+ BPM double-kicks)

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackBeatMap {
    pub track_id: String,
    pub step_ms: u32,
    pub envelope: Vec<u8>,
    pub beats_ms: Vec<u32>,
    pub beat_strengths: Vec<u8>,
    #[serde(default)]
    pub waveform: Vec<u8>,
    #[serde(default)]
    pub lufs: f32,
    #[serde(default)]
    pub gain_db: f32,
    #[serde(default)]
    pub bpm: f32,
    #[serde(default)]
    pub key_name: String,
    #[serde(default)]
    pub camelot: String,
    #[serde(default)]
    pub intro_end_ms: u32,
    #[serde(default)]
    pub outro_start_ms: u32,
    pub updated_at: i64,
}

static INFLIGHT_ANALYSES: Lazy<tokio::sync::Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> =
    Lazy::new(|| tokio::sync::Mutex::new(HashMap::new()));

async fn acquire_track_lock(track_id: &str) -> Arc<tokio::sync::Mutex<()>> {
    let mut map = INFLIGHT_ANALYSES.lock().await;
    map.entry(track_id.to_string())
        .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
        .clone()
}

/// Standard 2nd-order biquad filter (Direct Form II Transposed).
struct Biquad {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    z1: f64,
    z2: f64,
}

impl Biquad {
    fn highpass(sample_rate: f64, cutoff_hz: f64) -> Self {
        let sr = sample_rate.max(1000.0);
        let fc = cutoff_hz.clamp(1.0, sr * 0.45);
        let w0 = 2.0 * PI * fc / sr;
        let cos_w0 = w0.cos();
        let alpha = w0.sin() / std::f64::consts::SQRT_2;
        let a0 = 1.0 + alpha;
        Self {
            b0: ((1.0 + cos_w0) * 0.5) / a0,
            b1: -(1.0 + cos_w0) / a0,
            b2: ((1.0 + cos_w0) * 0.5) / a0,
            a1: (-2.0 * cos_w0) / a0,
            a2: (1.0 - alpha) / a0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    fn lowpass(sample_rate: f64, cutoff_hz: f64) -> Self {
        let sr = sample_rate.max(1000.0);
        let fc = cutoff_hz.clamp(1.0, sr * 0.45);
        let w0 = 2.0 * PI * fc / sr;
        let cos_w0 = w0.cos();
        let alpha = w0.sin() / std::f64::consts::SQRT_2;
        let a0 = 1.0 + alpha;
        Self {
            b0: ((1.0 - cos_w0) * 0.5) / a0,
            b1: (1.0 - cos_w0) / a0,
            b2: ((1.0 - cos_w0) * 0.5) / a0,
            a1: (-2.0 * cos_w0) / a0,
            a2: (1.0 - alpha) / a0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    /// High-shelf biquad for ITU-R BS.1770 K-weighting stage 1 (+4 dB @ 1681 Hz).
    fn high_shelf(sample_rate: f64, cutoff_hz: f64, gain_db: f64) -> Self {
        let sr = sample_rate.max(1000.0);
        let fc = cutoff_hz.clamp(10.0, sr * 0.45);
        let a = 10.0f64.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * fc / sr;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / std::f64::consts::SQRT_2;
        let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;

        let a0 = (a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha;
        let b0 = a * ((a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha);
        let b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha);
        let a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha;

        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
            z1: 0.0,
            z2: 0.0,
        }
    }

    #[inline]
    fn process(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

fn percentile(values: &[f64], p: f64) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted: Vec<f64> = values.iter().copied().filter(|v| v.is_finite()).collect();
    if sorted.is_empty() {
        return 0.0;
    }
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let idx = ((sorted.len() - 1) as f64 * p.clamp(0.0, 1.0)).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn estimate_bpm_from_beats(beats_ms: &[u32]) -> f32 {
    if beats_ms.len() < 4 {
        return 0.0;
    }
    // 1-BPM histogram over [70, 185] (indices 0..=115)
    let mut hist = [0.0f64; 116];
    let n = beats_ms.len();
    for i in 0..n {
        // Look at immediate and next-2 neighbors to be resilient to missed beats
        let max_j = (i + 3).min(n);
        for j in (i + 1)..max_j {
            let dt = beats_ms[j].saturating_sub(beats_ms[i]) as f64;
            if dt < 150.0 || dt > 2500.0 {
                continue;
            }
            let mut bpm = 60000.0 / dt;
            while bpm < 70.0 {
                bpm *= 2.0;
            }
            while bpm > 185.0 {
                bpm *= 0.5;
            }
            let weight = if j == i + 1 { 1.0 } else { 0.45 };
            let bin = (bpm.round() as isize - 70).clamp(0, 115) as usize;
            hist[bin] += weight;
            if bin > 0 {
                hist[bin - 1] += weight * 0.35;
            }
            if bin + 1 < hist.len() {
                hist[bin + 1] += weight * 0.35;
            }
        }
    }

    let mut best_bin = 0usize;
    let mut best_val = 0.0f64;
    for (idx, &v) in hist.iter().enumerate() {
        if v > best_val {
            best_val = v;
            best_bin = idx;
        }
    }
    if best_val <= 0.0 {
        return 0.0;
    }

    // Weighted average around peak (±1 bin)
    let lo = best_bin.saturating_sub(1);
    let hi = (best_bin + 1).min(hist.len() - 1);
    let mut wsum = 0.0f64;
    let mut vsum = 0.0f64;
    for idx in lo..=hi {
        wsum += hist[idx];
        vsum += hist[idx] * (70 + idx) as f64;
    }
    if wsum > 0.0 {
        ((vsum / wsum) * 10.0).round() as f32 / 10.0
    } else {
        (70 + best_bin) as f32
    }
}

/// Lightweight Goertzel chromagram (octaves 2..5) + Krumhansl-Schmuckler key detection.
fn detect_key_and_camelot(samples: &[f32], sample_rate: u32) -> (String, String) {
    if samples.len() < sample_rate as usize / 2 || sample_rate == 0 {
        return (String::new(), String::new());
    }

    // Decimate to ~8 kHz for fast Goertzel evaluation (covers up to ~4 kHz, well above B5 = 987.8 Hz)
    let decim = (sample_rate / 8000).max(1) as usize;
    let eff_sr = sample_rate as f64 / decim as f64;
    let mut decimated = Vec::with_capacity(samples.len() / decim + 1);
    let mut idx = 0usize;
    while idx < samples.len() {
        decimated.push(samples[idx] as f64);
        idx += decim;
    }

    // Analyze up to 60 evenly-spaced windows of 2048 samples (~256 ms each)
    let win_len = 2048usize.min(decimated.len());
    if win_len < 512 {
        return (String::new(), String::new());
    }
    let max_windows = 60usize;
    let step = if decimated.len() <= win_len {
        win_len
    } else {
        ((decimated.len() - win_len) / max_windows).max(win_len / 2)
    };

    // Precompute Goertzel coefficients for 12 pitch classes across octaves 2..=5 (C2=65.41 Hz .. B5=987.77 Hz)
    let mut coeffs = [[0.0f64; 4]; 12];
    for pc in 0..12 {
        for oct_idx in 0..4 {
            let midi = 36 + (oct_idx as i32) * 12 + (pc as i32); // MIDI 36 = C2
            let freq = 440.0 * 2.0f64.powf((midi as f64 - 69.0) / 12.0);
            let w = 2.0 * PI * freq / eff_sr;
            coeffs[pc][oct_idx] = 2.0 * w.cos();
        }
    }

    // Hann window
    let hann: Vec<f64> = (0..win_len)
        .map(|i| 0.5 * (1.0 - (2.0 * PI * i as f64 / (win_len - 1) as f64).cos()))
        .collect();

    let mut chroma = [0.0f64; 12];
    let mut pos = 0usize;
    let mut win_count = 0usize;
    while pos + win_len <= decimated.len() && win_count < max_windows {
        let slice = &decimated[pos..pos + win_len];
        for pc in 0..12 {
            let mut pc_energy = 0.0f64;
            for oct_idx in 0..4 {
                let c = coeffs[pc][oct_idx];
                let mut s1 = 0.0f64;
                let mut s2 = 0.0f64;
                for i in 0..win_len {
                    let s0 = slice[i] * hann[i] + c * s1 - s2;
                    s2 = s1;
                    s1 = s0;
                }
                let power = (s1 * s1 + s2 * s2 - c * s1 * s2).max(0.0);
                pc_energy += power.sqrt();
            }
            chroma[pc] += pc_energy;
        }
        pos += step;
        win_count += 1;
    }

    let chroma_sum: f64 = chroma.iter().sum();
    if chroma_sum <= 1e-6 {
        return (String::new(), String::new());
    }

    // Krumhansl-Schmuckler major & minor key profiles
    const MAJOR_PROFILE: [f64; 12] = [
        6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
    ];
    const MINOR_PROFILE: [f64; 12] = [
        6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
    ];
    const NOTE_NAMES: [&str; 12] = [
        "C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B",
    ];
    const CAMELOT_MAJOR: [&str; 12] = [
        "8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B",
    ];
    const CAMELOT_MINOR: [&str; 12] = [
        "5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A",
    ];

    let pearson = |x: &[f64; 12], y: &[f64; 12], shift: usize| -> f64 {
        let mx: f64 = x.iter().sum::<f64>() / 12.0;
        let my: f64 = y.iter().sum::<f64>() / 12.0;
        let mut num = 0.0f64;
        let mut dx2 = 0.0f64;
        let mut dy2 = 0.0f64;
        for i in 0..12 {
            let a = x[(i + shift) % 12] - mx;
            let b = y[i] - my;
            num += a * b;
            dx2 += a * a;
            dy2 += b * b;
        }
        let denom = (dx2 * dy2).sqrt();
        if denom > 1e-12 {
            num / denom
        } else {
            -1.0
        }
    };

    let mut best_corr = f64::NEG_INFINITY;
    let mut best_key = String::new();
    let mut best_cam = String::new();

    for root in 0..12 {
        let maj = pearson(&chroma, &MAJOR_PROFILE, root);
        if maj > best_corr {
            best_corr = maj;
            best_key = format!("{} Major", NOTE_NAMES[root]);
            best_cam = CAMELOT_MAJOR[root].to_string();
        }
        let min = pearson(&chroma, &MINOR_PROFILE, root);
        if min > best_corr {
            best_corr = min;
            best_key = format!("{} Minor", NOTE_NAMES[root]);
            best_cam = CAMELOT_MINOR[root].to_string();
        }
    }

    (best_key, best_cam)
}

/// Unified single-pass DSP: sub-bass envelope, beat onsets, 180-bar waveform, LUFS/ReplayGain,
/// BPM, Musical Key (Camelot), and intro/outro silence trim cues.
pub fn analyze_samples(track_id: &str, samples: &[f32], sample_rate: u32) -> TrackBeatMap {
    let updated_at = Utc::now().timestamp();
    if samples.is_empty() || sample_rate == 0 {
        return TrackBeatMap {
            track_id: track_id.to_string(),
            step_ms: STEP_MS,
            envelope: Vec::new(),
            beats_ms: Vec::new(),
            beat_strengths: Vec::new(),
            waveform: Vec::new(),
            lufs: -14.0,
            gain_db: 0.0,
            bpm: 0.0,
            key_name: String::new(),
            camelot: String::new(),
            intro_end_ms: 0,
            outro_start_ms: 0,
            updated_at,
        };
    }

    let sr = sample_rate as f64;
    let mut hpf = Biquad::highpass(sr, 20.0);
    let mut lpf1 = Biquad::lowpass(sr, 120.0);
    let mut lpf2 = Biquad::lowpass(sr, 120.0);

    // ITU-R BS.1770 K-weighting cascade: +4 dB high-shelf @ 1681 Hz -> high-pass @ 38 Hz
    let mut k_shelf = Biquad::high_shelf(sr, 1681.0, 4.0);
    let mut k_hpf = Biquad::highpass(sr, 38.0);

    let hop = (sr * (STEP_MS as f64 / 1000.0)).round().max(1.0) as usize;
    let num_frames = (samples.len() + hop - 1) / hop;
    let mut rms_env = Vec::with_capacity(num_frames);
    let mut full_rms = Vec::with_capacity(num_frames);
    let mut full_peaks = Vec::with_capacity(num_frames);
    let mut k_frame_msq = Vec::with_capacity(num_frames);

    for chunk in samples.chunks(hop) {
        let mut sub_sq = 0.0f64;
        let mut full_sq = 0.0f64;
        let mut peak = 0.0f64;
        let mut k_sq = 0.0f64;
        for &s in chunk {
            let x = s as f64;
            let abs_x = x.abs();
            if abs_x > peak {
                peak = abs_x;
            }
            full_sq += x * x;

            let y_sub = lpf2.process(lpf1.process(hpf.process(x)));
            sub_sq += y_sub * y_sub;

            let y_k = k_hpf.process(k_shelf.process(x));
            k_sq += y_k * y_k;
        }
        let len = chunk.len() as f64;
        rms_env.push((sub_sq / len).sqrt());
        full_rms.push((full_sq / len).sqrt());
        full_peaks.push(peak);
        k_frame_msq.push(k_sq / len);
    }

    // 1. Sub-bass 50 Hz envelope (0..255)
    let p98_env = percentile(&rms_env, 0.98);
    let p98_full = percentile(&full_rms, 0.98);
    let env_scale = p98_env.max(p98_full * 0.35).max(1e-3);
    let envelope: Vec<u8> = rms_env
        .iter()
        .map(|&v| ((v / env_scale) * 255.0).clamp(0.0, 255.0).round() as u8)
        .collect();

    // 2. Waveform peaks (180 normalized bars, 0..255)
    let peak_scale = percentile(&full_peaks, 0.99).max(1e-4);
    let mut waveform = Vec::with_capacity(WAVEFORM_BARS);
    if !full_peaks.is_empty() {
        for b in 0..WAVEFORM_BARS {
            let start = (b * full_peaks.len()) / WAVEFORM_BARS;
            let end = (((b + 1) * full_peaks.len()) / WAVEFORM_BARS).max(start + 1).min(full_peaks.len());
            let mut max_p = 0.0f64;
            for &p in &full_peaks[start..end] {
                if p > max_p {
                    max_p = p;
                }
            }
            waveform.push(((max_p / peak_scale) * 255.0).clamp(0.0, 255.0).round() as u8);
        }
    }

    // 3. Integrated K-weighted LUFS (400 ms blocks = 20 frames, gated at -70 LUFS) + ReplayGain
    let block_frames = 20usize; // 400 ms
    let gate_threshold = 10.0f64.powf((-70.0 + 0.691) / 10.0);
    let mut gated_sum = 0.0f64;
    let mut gated_count = 0usize;
    if k_frame_msq.len() >= block_frames {
        let mut idx = 0usize;
        while idx + block_frames <= k_frame_msq.len() {
            let block_mean: f64 = k_frame_msq[idx..idx + block_frames].iter().sum::<f64>()
                / (block_frames as f64);
            if block_mean > gate_threshold {
                gated_sum += block_mean;
                gated_count += 1;
            }
            idx += 5; // 100 ms overlap step
        }
    } else if !k_frame_msq.is_empty() {
        let mean = k_frame_msq.iter().sum::<f64>() / (k_frame_msq.len() as f64);
        if mean > gate_threshold {
            gated_sum = mean;
            gated_count = 1;
        }
    }
    let (lufs, gain_db) = if gated_count > 0 {
        let mean_sq = gated_sum / (gated_count as f64);
        let l = (-0.691 + 10.0 * mean_sq.log10()) as f32;
        let g = (-14.0 - l).clamp(-12.0, 6.0);
        ((l * 100.0).round() / 100.0, (g * 100.0).round() / 100.0)
    } else {
        (-70.0f32, 0.0f32)
    };

    // 4. Intro/Outro silence trim cues (-42 dBFS = 0.008 linear RMS)
    let silence_thresh = 0.008f64;
    let total_ms = (full_rms.len() as u32) * STEP_MS;
    let first_active = full_rms.iter().position(|&r| r >= silence_thresh);
    let last_active = full_rms.iter().rposition(|&r| r >= silence_thresh);
    let intro_end_ms = match first_active {
        Some(f) => {
            let ms = (f as u32) * STEP_MS;
            if ms >= 250 && ms <= 15_000 {
                ms
            } else {
                0
            }
        }
        None => 0,
    };
    let outro_start_ms = match last_active {
        Some(l) => {
            let ms = ((l + 1) as u32) * STEP_MS;
            if total_ms > 300 && ms < total_ms - 300 {
                ms
            } else {
                0
            }
        }
        None => 0,
    };

    // 5. Sub-bass onset flux + peak picking (140-180+ BPM capable, zero adaptation)
    let n = rms_env.len();
    let mut flux = vec![0.0f64; n];
    for i in 1..n {
        let d1 = (rms_env[i] - rms_env[i - 1]).max(0.0);
        let d2 = if i >= 2 {
            0.5 * (rms_env[i] - rms_env[i - 2]).max(0.0)
        } else {
            0.0
        };
        flux[i] = d1 + d2;
    }

    let positive_flux: Vec<f64> = flux.iter().copied().filter(|&v| v > 0.0).collect();
    let global_p95_flux = percentile(&positive_flux, 0.95);

    let mut beats_ms = Vec::new();
    let mut beat_strengths = Vec::new();

    let sub_to_full_ratio = if p98_full > 1e-6 { p98_env / p98_full } else { 0.0 };
    if p98_env >= 2e-3 && sub_to_full_ratio >= 0.03 && global_p95_flux >= 1e-4 {
        let global_floor = (0.06 * global_p95_flux).max(1e-4);
        let win_radius: usize = 12; // ±240 ms
        let k_std = 1.15f64;
        let mut last_beat_frame: Option<usize> = None;

        for i in 1..n.saturating_sub(1) {
            let f = flux[i];
            if f <= global_floor {
                continue;
            }
            if !(f >= flux[i - 1] && f > flux[i + 1]) {
                continue;
            }

            let start = i.saturating_sub(win_radius);
            let end = (i + win_radius + 1).min(n);
            let count = (end - start) as f64;
            let mut sum = 0.0f64;
            for &v in &flux[start..end] {
                sum += v;
            }
            let mean = sum / count;
            let mut var = 0.0f64;
            for &v in &flux[start..end] {
                let diff = v - mean;
                var += diff * diff;
            }
            let std = (var / count).sqrt();
            let thresh = (mean + k_std * std).max(global_floor);

            if f <= thresh {
                continue;
            }

            if let Some(prev) = last_beat_frame {
                if i - prev < REFRACTORY_FRAMES {
                    continue;
                }
            }

            last_beat_frame = Some(i);
            beats_ms.push((i as u32) * STEP_MS);

            let norm = (f / global_p95_flux).clamp(0.0, 1.0);
            let strength = (128.0 + norm * 127.0).round().clamp(128.0, 255.0) as u8;
            beat_strengths.push(strength);
        }
    }

    // 6. BPM & Musical Key (Camelot)
    let bpm = estimate_bpm_from_beats(&beats_ms);
    let (key_name, camelot) = detect_key_and_camelot(samples, sample_rate);

    TrackBeatMap {
        track_id: track_id.to_string(),
        step_ms: STEP_MS,
        envelope,
        beats_ms,
        beat_strengths,
        waveform,
        lufs,
        gain_db,
        bpm,
        key_name,
        camelot,
        intro_end_ms,
        outro_start_ms,
        updated_at,
    }
}

fn decode_media_source_to_mono(
    source: Box<dyn MediaSource>,
    ext_hint: Option<&str>,
) -> Result<(Vec<f32>, u32), String> {
    let mss = MediaSourceStream::new(source, Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = ext_hint {
        let clean = ext.trim().trim_start_matches('.');
        if !clean.is_empty() {
            hint.with_extension(clean);
        }
    }

    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|e| format!("Failed to probe audio format: {e}"))?;

    let mut format = probed.format;
    let track = format
        .default_track()
        .filter(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .or_else(|| {
            format
                .tracks()
                .iter()
                .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        })
        .ok_or_else(|| "No supported audio track found".to_string())?;

    let track_id = track.id;
    let sample_rate = track.codec_params.sample_rate.unwrap_or(44100);

    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| format!("Failed to create audio decoder: {e}"))?;

    let mut mono_samples: Vec<f32> = Vec::new();
    let mut sample_buf: Option<SampleBuffer<f32>> = None;

    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymphoniaError::IoError(err))
                if err.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break;
            }
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(_) => break,
        };

        if packet.track_id() != track_id {
            continue;
        }

        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(SymphoniaError::IoError(_)) => break,
            Err(_) => break,
        };

        let spec = *decoded.spec();
        let channels = spec.channels.count().max(1);
        let frames = decoded.frames();
        if frames == 0 {
            continue;
        }

        let buf = sample_buf.get_or_insert_with(|| {
            SampleBuffer::<f32>::new(decoded.capacity() as u64, spec)
        });
        if buf.capacity() < decoded.capacity() * channels {
            *buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        }
        buf.copy_interleaved_ref(decoded);

        let interleaved = buf.samples();
        mono_samples.reserve(frames);
        if channels == 1 {
            mono_samples.extend_from_slice(interleaved);
        } else {
            let inv_ch = 1.0f32 / (channels as f32);
            for frame in interleaved.chunks_exact(channels) {
                let mut acc = 0.0f32;
                for &s in frame {
                    acc += s;
                }
                mono_samples.push(acc * inv_ch);
            }
        }
    }

    if mono_samples.is_empty() {
        return Err("Decoded 0 audio samples".to_string());
    }

    Ok((mono_samples, sample_rate))
}

pub fn analyze_file(track_id: &str, path: &Path) -> Result<TrackBeatMap, String> {
    let file = File::open(path)
        .map_err(|e| format!("Failed to open audio file {}: {e}", path.display()))?;
    let ext = path.extension().and_then(|e| e.to_str());
    let (samples, sr) = decode_media_source_to_mono(Box::new(file), ext)?;
    Ok(analyze_samples(track_id, &samples, sr))
}

pub fn analyze_bytes(
    track_id: &str,
    bytes: Vec<u8>,
    ext_hint: Option<&str>,
) -> Result<TrackBeatMap, String> {
    let (samples, sr) = decode_media_source_to_mono(Box::new(Cursor::new(bytes)), ext_hint)?;
    Ok(analyze_samples(track_id, &samples, sr))
}

fn candidate_cache_keys_for_track(db: &Database, track_id: &str) -> Vec<String> {
    let mut keys = Vec::new();
    if let Ok(Some(rec)) = db.get_audio_match(track_id) {
        if !rec.ytm_video_id.trim().is_empty() {
            keys.push(rec.ytm_video_id);
        }
    }
    if let Some(sc_id) = track_id
        .strip_prefix("soundcloud:")
        .or_else(|| track_id.strip_prefix("sc:"))
    {
        let trimmed = sc_id.trim();
        if !trimmed.is_empty() {
            keys.push(format!("sc_{trimmed}"));
        }
    }
    if let Some(ytm_id) = track_id.strip_prefix("ytm:") {
        let trimmed = ytm_id.trim();
        if !trimmed.is_empty() {
            keys.push(trimmed.to_string());
        }
    }
    if !track_id.trim().is_empty() {
        keys.push(track_id.trim().to_string());
    }
    keys
}

fn sanitize_cache_key(key: &str) -> String {
    key.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect()
}

fn find_cached_audio_for_track(
    db: &Database,
    proxy_state: &ProxyState,
    track_id: &str,
) -> Option<PathBuf> {
    for key in candidate_cache_keys_for_track(db, track_id) {
        if let Some((path, _)) = proxy_state.find_cached_file(&key) {
            return Some(path);
        }
    }
    None
}

fn has_inflight_tmp_for_track(
    db: &Database,
    proxy_state: &ProxyState,
    track_id: &str,
) -> bool {
    const EXTS: &[&str] = &["m4a", "mp3", "webm", "ogg", "opus", "aac", "flac", "wav"];
    for key in candidate_cache_keys_for_track(db, track_id) {
        let safe = sanitize_cache_key(&key);
        if safe.is_empty() {
            continue;
        }
        for ext in EXTS {
            let tmp_path = proxy_state.disk_cache_dir.join(format!("{safe}.{ext}.tmp"));
            if tmp_path.is_file() {
                return true;
            }
        }
    }
    false
}

fn guess_ext_from_content_type_or_url(content_type: Option<&str>, url: &str) -> Option<&'static str> {
    if let Some(ct) = content_type {
        let lower = ct.to_ascii_lowercase();
        if lower.contains("mp4") || lower.contains("m4a") || lower.contains("aac") {
            return Some("m4a");
        }
        if lower.contains("mpeg") || lower.contains("mp3") {
            return Some("mp3");
        }
        if lower.contains("ogg") || lower.contains("vorbis") {
            return Some("ogg");
        }
        if lower.contains("flac") {
            return Some("flac");
        }
        if lower.contains("wav") {
            return Some("wav");
        }
    }
    let lower_url = url.to_ascii_lowercase();
    for ext in ["m4a", "mp3", "ogg", "flac", "wav"] {
        if lower_url.contains(&format!(".{ext}")) {
            return Some(ext);
        }
    }
    None
}

async fn fetch_audio_bytes(
    http: &reqwest::Client,
    url: &str,
) -> Result<(Vec<u8>, Option<&'static str>), String> {
    let resp = http
        .get(url)
        .timeout(Duration::from_secs(25))
        .send()
        .await
        .map_err(|e| format!("HTTP fetch failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP status {}", resp.status()));
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let ext_hint = guess_ext_from_content_type_or_url(content_type.as_deref(), url);

    let mut buf = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Stream read error: {e}"))?;
        if buf.len() + chunk.len() > MAX_FETCH_BYTES {
            return Err(format!("Audio exceeds {} MiB cap", MAX_FETCH_BYTES / (1024 * 1024)));
        }
        buf.extend_from_slice(&chunk);
    }

    if buf.is_empty() {
        return Err("Empty audio response".to_string());
    }
    Ok((buf, ext_hint))
}

/// Main entry point for the `get_track_beat_map` Tauri command.
pub async fn get_or_analyze_beat_map(
    db: &Arc<Database>,
    proxy_state: &Arc<ProxyState>,
    http: &reqwest::Client,
    track_id: &str,
    audio_url: Option<&str>,
    local_path: Option<&str>,
) -> Result<Option<TrackBeatMap>, String> {
    // 1. Fast cache-hit path (<2ms)
    if let Some(cached) = db.get_track_beat_map(track_id)? {
        tracing::info!(
            "[BeatAnalyzer] Cache hit for track_id={} (beats={}, env_len={}, bpm={}, key={})",
            track_id,
            cached.beats_ms.len(),
            cached.envelope.len(),
            cached.bpm,
            cached.key_name
        );
        return Ok(Some(cached));
    }

    // 2. Per-track in-flight deduplication
    let lock = acquire_track_lock(track_id).await;
    let _guard = lock.lock().await;

    // Re-check SQLite after acquiring lock
    if let Some(cached) = db.get_track_beat_map(track_id)? {
        tracing::info!(
            "[BeatAnalyzer] Cache hit for track_id={} (beats={}, env_len={}, bpm={}, key={})",
            track_id,
            cached.beats_ms.len(),
            cached.envelope.len(),
            cached.bpm,
            cached.key_name
        );
        return Ok(Some(cached));
    }

    // 3. Resolve audio source without blocking playback
    enum AudioSource {
        File(PathBuf, &'static str),
        Bytes(Vec<u8>, Option<&'static str>),
    }

    let source = if let Some(p) = local_path.map(str::trim).filter(|s| !s.is_empty()) {
        let pb = PathBuf::from(p);
        if pb.is_file() {
            Some(AudioSource::File(pb, "local_path"))
        } else {
            None
        }
    } else {
        None
    };

    let source = match source {
        Some(s) => Some(s),
        None => {
            if let Some(pb) = find_cached_audio_for_track(db, proxy_state, track_id) {
                Some(AudioSource::File(pb, "disk_cache"))
            } else {
                // If the track is currently downloading into audio_cache/*.tmp (or about to start),
                // poll briefly until the final cached file appears rather than failing immediately.
                const POLL_INTERVAL_MS: u64 = 500;
                const MAX_POLL_ATTEMPTS: usize = 30; // ~15s max while .tmp exists
                const INITIAL_GRACE_ATTEMPTS: usize = 4; // ~2s grace before .tmp appears
                let mut saw_tmp = has_inflight_tmp_for_track(db, proxy_state, track_id);
                let mut cached_found = None;

                for attempt in 0..MAX_POLL_ATTEMPTS {
                    if !saw_tmp && attempt >= INITIAL_GRACE_ATTEMPTS {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(POLL_INTERVAL_MS)).await;
                    if let Some(pb) = find_cached_audio_for_track(db, proxy_state, track_id) {
                        cached_found = Some(pb);
                        break;
                    }
                    let tmp_now = has_inflight_tmp_for_track(db, proxy_state, track_id);
                    if tmp_now {
                        saw_tmp = true;
                    } else if saw_tmp {
                        // .tmp disappeared without producing a final file; fall back to proxy fetch.
                        break;
                    }
                }

                cached_found.map(|pb| AudioSource::File(pb, "disk_cache"))
            }
        }
    };

    let source = match source {
        Some(s) => Some(s),
        None => {
            if let Some(url) = audio_url.map(str::trim).filter(|s| !s.is_empty()) {
                match fetch_audio_bytes(http, url).await {
                    Ok((bytes, ext)) => Some(AudioSource::Bytes(bytes, ext)),
                    Err(e) => {
                        tracing::warn!(
                            "[BeatAnalyzer] Failed to fetch audio_url for track_id={}: {}",
                            track_id,
                            e
                        );
                        find_cached_audio_for_track(db, proxy_state, track_id)
                            .map(|pb| AudioSource::File(pb, "disk_cache"))
                    }
                }
            } else {
                None
            }
        }
    };

    let Some(source) = source else {
        return Ok(None);
    };

    let source_label = match &source {
        AudioSource::File(_, label) => *label,
        AudioSource::Bytes(_, _) => "audio_url",
    };

    tracing::info!(
        "[BeatAnalyzer] Starting analysis for track_id={} source={}",
        track_id,
        source_label
    );

    let started = Instant::now();
    let tid = track_id.to_string();
    let decode_res = tokio::task::spawn_blocking(move || match source {
        AudioSource::File(path, _) => analyze_file(&tid, &path),
        AudioSource::Bytes(bytes, ext) => analyze_bytes(&tid, bytes, ext),
    })
    .await
    .map_err(|e| format!("BeatAnalyzer task join error: {e}"))?;

    match decode_res {
        Ok(map) => {
            let elapsed_ms = started.elapsed().as_millis();
            if let Err(e) = db.save_track_beat_map(&map) {
                tracing::warn!(
                    "[BeatAnalyzer] Failed to persist beat map for track_id={}: {}",
                    track_id,
                    e
                );
            }
            tracing::info!(
                "[BeatAnalyzer] Completed track_id={} in {}ms (beats={}, env_len={}, bpm={}, key={}, lufs={:.1}, gain_db={:+.1})",
                track_id,
                elapsed_ms,
                map.beats_ms.len(),
                map.envelope.len(),
                map.bpm,
                map.key_name,
                map.lufs,
                map.gain_db
            );
            Ok(Some(map))
        }
        Err(e) => {
            tracing::warn!("[BeatAnalyzer] Failed for track_id={}: {}", track_id, e);
            Ok(None)
        }
    }
}

// ─── Album Art Palette Extraction ─────────────────────────────────────────────

fn rgb_to_hsl(r: u8, g: u8, b: u8) -> (f32, f32, f32) {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let l = (max + min) * 0.5;
    let d = max - min;
    if d < 1e-5 {
        return (0.0, 0.0, l);
    }
    let s = if l > 0.5 {
        d / (2.0 - max - min)
    } else {
        d / (max + min)
    };
    let mut h = if (max - rf).abs() < 1e-5 {
        (gf - bf) / d + if gf < bf { 6.0 } else { 0.0 }
    } else if (max - gf).abs() < 1e-5 {
        (bf - rf) / d + 2.0
    } else {
        (rf - gf) / d + 4.0
    };
    h /= 6.0;
    (h * 360.0, s, l)
}

fn quantize_rgb_palette(rgb_bytes: &[u8]) -> Vec<String> {
    #[derive(Default, Clone)]
    struct Bucket {
        r_sum: f64,
        g_sum: f64,
        b_sum: f64,
        weight_sum: f64,
        score: f64,
    }

    const NUM_BUCKETS: usize = 18;
    let mut buckets = vec![Bucket::default(); NUM_BUCKETS];
    let mut fallback_r = 0.0f64;
    let mut fallback_g = 0.0f64;
    let mut fallback_b = 0.0f64;
    let mut fallback_cnt = 0.0f64;

    for px in rgb_bytes.chunks_exact(3) {
        let (r, g, b) = (px[0], px[1], px[2]);
        fallback_r += r as f64;
        fallback_g += g as f64;
        fallback_b += b as f64;
        fallback_cnt += 1.0;

        let (h, s, l) = rgb_to_hsl(r, g, b);
        if l < 0.08 || l > 0.92 {
            continue;
        }
        let idx = ((h / 20.0).floor() as usize).min(NUM_BUCKETS - 1);
        let lightness_pref = 1.0 - (l - 0.52).abs() * 1.4;
        let vibrancy = (s as f64 * 1.6 + 0.15) * (lightness_pref.max(0.15) as f64);
        let bkt = &mut buckets[idx];
        bkt.r_sum += r as f64 * vibrancy;
        bkt.g_sum += g as f64 * vibrancy;
        bkt.b_sum += b as f64 * vibrancy;
        bkt.weight_sum += vibrancy;
        bkt.score += vibrancy;
    }

    let mut ranked: Vec<(usize, &Bucket)> = buckets
        .iter()
        .enumerate()
        .filter(|(_, b)| b.weight_sum > 0.0)
        .collect();
    ranked.sort_by(|a, b| {
        b.1.score
            .partial_cmp(&a.1.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut chosen_indices: Vec<usize> = Vec::new();
    let mut colors: Vec<String> = Vec::new();
    for (idx, bkt) in ranked {
        // Encourage hue separation between chosen palette colors
        let too_close = chosen_indices.iter().any(|&prev| {
            let diff = idx.abs_diff(prev);
            diff.min(NUM_BUCKETS - diff) < 2
        });
        if too_close && colors.len() >= 1 {
            continue;
        }
        let r = (bkt.r_sum / bkt.weight_sum).round().clamp(0.0, 255.0) as u8;
        let g = (bkt.g_sum / bkt.weight_sum).round().clamp(0.0, 255.0) as u8;
        let b = (bkt.b_sum / bkt.weight_sum).round().clamp(0.0, 255.0) as u8;
        colors.push(format!("#{r:02x}{g:02x}{b:02x}"));
        chosen_indices.push(idx);
        if colors.len() >= 4 {
            break;
        }
    }

    if colors.is_empty() && fallback_cnt > 0.0 {
        let r = (fallback_r / fallback_cnt).round().clamp(0.0, 255.0) as u8;
        let g = (fallback_g / fallback_cnt).round().clamp(0.0, 255.0) as u8;
        let b = (fallback_b / fallback_cnt).round().clamp(0.0, 255.0) as u8;
        colors.push(format!("#{r:02x}{g:02x}{b:02x}"));
    }

    colors
}

pub async fn extract_art_palette(
    db: &Arc<Database>,
    http: &reqwest::Client,
    image_url: &str,
) -> Result<Vec<String>, String> {
    let trimmed = image_url.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    if let Some(cached) = db.get_art_palette(trimmed)? {
        tracing::info!("[ArtPalette] Cache hit for {}", trimmed);
        return Ok(cached);
    }

    let started = Instant::now();
    let resp = http
        .get(trimmed)
        .timeout(Duration::from_secs(12))
        .send()
        .await
        .map_err(|e| format!("Failed to fetch artwork: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Artwork HTTP status {}", resp.status()));
    }

    let mut bytes = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Artwork stream read error: {e}"))?;
        if bytes.len() + chunk.len() > MAX_IMAGE_BYTES {
            return Err("Artwork exceeds 10 MiB cap".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }

    let colors = tokio::task::spawn_blocking(move || -> Result<Vec<String>, String> {
        let img = image::load_from_memory(&bytes)
            .map_err(|e| format!("Failed to decode artwork image: {e}"))?;
        let small = img.resize_exact(48, 48, FilterType::Triangle).to_rgb8();
        Ok(quantize_rgb_palette(small.as_raw()))
    })
    .await
    .map_err(|e| format!("ArtPalette task join error: {e}"))??;

    if !colors.is_empty() {
        let _ = db.save_art_palette(trimmed, &colors);
    }
    let elapsed_ms = started.elapsed().as_millis();
    tracing::info!(
        "[ArtPalette] Extracted {} colors in {}ms for {}",
        colors.len(),
        elapsed_ms,
        trimmed
    );
    Ok(colors)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_160_bpm_kick_train_without_adaptation() {
        let sr = 44100u32;
        let duration_sec = 8.0f64;
        let total_samples = (sr as f64 * duration_sec) as usize;
        let mut samples = vec![0.0f32; total_samples];

        // 160 BPM -> 375 ms per beat, starting at 500 ms (gives 500 ms intro silence)
        let beat_interval_ms = 375.0f64;
        let mut expected_beats_ms = Vec::new();
        let mut t_ms = 500.0f64;
        while t_ms < duration_sec * 1000.0 - 400.0 {
            expected_beats_ms.push(t_ms);
            let start_sample = ((t_ms / 1000.0) * sr as f64) as usize;
            let kick_len = (0.09 * sr as f64) as usize; // 90 ms 60 Hz kick burst
            for k in 0..kick_len {
                let idx = start_sample + k;
                if idx >= total_samples {
                    break;
                }
                let t = k as f64 / sr as f64;
                let env = (-t * 28.0).exp();
                samples[idx] += (env * (2.0 * PI * 60.0 * t).sin()) as f32;
            }
            t_ms += beat_interval_ms;
        }

        let map = analyze_samples("test:160bpm", &samples, sr);
        assert_eq!(map.step_ms, 20);
        assert!(!map.envelope.is_empty());
        assert_eq!(map.waveform.len(), WAVEFORM_BARS);
        assert_eq!(map.beats_ms.len(), map.beat_strengths.len());
        assert!(map.lufs.is_finite() && map.lufs < 0.0);
        assert!(map.gain_db >= -12.0 && map.gain_db <= 6.0);
        assert!((map.bpm - 160.0).abs() <= 2.5, "Expected ~160 BPM, got {}", map.bpm);
        assert!(map.intro_end_ms >= 460 && map.intro_end_ms <= 540, "Expected intro_end_ms ~500, got {}", map.intro_end_ms);

        for &exp_ms in &expected_beats_ms {
            let closest = map
                .beats_ms
                .iter()
                .min_by_key(|&&b| ((b as f64) - exp_ms).abs() as u32)
                .copied()
                .expect("Expected at least one beat");
            let err = ((closest as f64) - exp_ms).abs();
            assert!(
                err <= 20.0,
                "Beat near {exp_ms}ms missed: closest was {closest}ms (err={err}ms)"
            );
        }

        assert!(map.beat_strengths.len() >= expected_beats_ms.len());
        let min_strength = *map.beat_strengths.iter().min().unwrap();
        assert!(
            min_strength >= 180,
            "Expected consistently high beat strength without adaptation, got min={min_strength}"
        );
    }

    #[test]
    fn rejects_high_frequency_only_signal() {
        let sr = 44100u32;
        let duration_sec = 4.0f64;
        let total_samples = (sr as f64 * duration_sec) as usize;
        let mut samples = vec![0.0f32; total_samples];

        let mut t_ms = 300.0f64;
        while t_ms < duration_sec * 1000.0 - 300.0 {
            let start_sample = ((t_ms / 1000.0) * sr as f64) as usize;
            let burst_len = (0.05 * sr as f64) as usize;
            for k in 0..burst_len {
                let idx = start_sample + k;
                if idx >= total_samples {
                    break;
                }
                let t = k as f64 / sr as f64;
                let env = (-t * 40.0).exp();
                samples[idx] += (env * (2.0 * PI * 4000.0 * t).sin()) as f32;
            }
            t_ms += 300.0;
        }

        let map = analyze_samples("test:hf_only", &samples, sr);
        assert_eq!(map.beats_ms.len(), 0);
        let max_env = map.envelope.iter().copied().max().unwrap_or(0);
        assert!(max_env <= 10);
    }

    #[test]
    fn detects_c_major_key_and_camelot() {
        let sr = 44100u32;
        let total_samples = sr as usize * 2;
        let mut samples = vec![0.0f32; total_samples];
        // C4 (261.63), E4 (329.63), G4 (392.00)
        for i in 0..total_samples {
            let t = i as f64 / sr as f64;
            let s = 0.4 * (2.0 * PI * 261.63 * t).sin()
                + 0.3 * (2.0 * PI * 329.63 * t).sin()
                + 0.3 * (2.0 * PI * 392.00 * t).sin();
            samples[i] = s as f32;
        }
        let (key_name, camelot) = detect_key_and_camelot(&samples, sr);
        assert_eq!(key_name, "C Major");
        assert_eq!(camelot, "8B");
    }

    #[test]
    fn quantizes_vibrant_art_palette() {
        // Synthetic 48x48 RGB buffer with vibrant red, green, and blue blocks
        let mut rgb = Vec::with_capacity(48 * 48 * 3);
        for y in 0..48 {
            for x in 0..48 {
                if x < 16 {
                    rgb.extend_from_slice(&[230, 40, 60]);
                } else if x < 32 {
                    rgb.extend_from_slice(&[40, 210, 90]);
                } else if y < 24 {
                    rgb.extend_from_slice(&[50, 110, 240]);
                } else {
                    rgb.extend_from_slice(&[240, 190, 30]);
                }
            }
        }
        let colors = quantize_rgb_palette(&rgb);
        assert!(colors.len() >= 3 && colors.len() <= 4, "Expected 3-4 colors, got {:?}", colors);
        for c in &colors {
            assert!(c.starts_with('#') && c.len() == 7);
        }
    }
}
