import { powerManager } from './powerManager';

export interface TrackAnalysis {
  trackId: string;
  bpm: number | null;
  camelotKey: string | null;
  musicalKey: string | null;
  analyzedAt: number;
}

export interface AnalyzeOptions {
  /** Target active (non-silent) sampling duration in ms (default: 7000ms). */
  sampleDurationMs?: number;
  /** Max wall-clock time to wait before giving up on silent/paused tracks (default: 18000ms). */
  maxWaitMs?: number;
  /** Optional predicate returning whether audio is currently playing. */
  isPlaying?: () => boolean;
}

// Krumhansl-Schmuckler tonal hierarchy profiles (C, C#, D, D#, E, F, F#, G, G#, A, A#, B)
const KS_MAJOR_PROFILE = [
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
] as const;

const KS_MINOR_PROFILE = [
  6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
] as const;

const PITCH_NAMES = [
  'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B',
] as const;

// Standard Camelot Wheel mapping indexed by pitch class (0 = C .. 11 = B)
const CAMELOT_MAJOR = [
  '8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B',
] as const;

const CAMELOT_MINOR = [
  '5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A',
] as const;

const TICK_MS = 25; // 40 Hz onset envelope sampling
const MIN_BPM = 70;
const MAX_BPM = 180;
const MIN_ACTIVE_FRAMES = 120; // ~3s minimum active audio for a valid estimate
const SILENCE_ENERGY_THRESHOLD = 4.5; // Average byte magnitude (0-255) below which a frame is considered silent

function pearsonCorrelation(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA * denB);
  return denom > 1e-9 ? num / denom : 0;
}

function estimateKeyFromChroma(chroma: Float64Array): {
  camelotKey: string | null;
  musicalKey: string | null;
} {
  let total = 0;
  for (let i = 0; i < 12; i++) {
    total += chroma[i];
  }
  if (total <= 1e-6) {
    return { camelotKey: null, musicalKey: null };
  }

  const norm = new Array<number>(12);
  for (let i = 0; i < 12; i++) {
    norm[i] = chroma[i] / total;
  }

  let bestScore = -Infinity;
  let bestPc = 0;
  let bestIsMajor = true;

  const rotated = new Array<number>(12);
  for (let pc = 0; pc < 12; pc++) {
    for (let i = 0; i < 12; i++) {
      rotated[i] = norm[(pc + i) % 12];
    }
    const majScore = pearsonCorrelation(rotated, KS_MAJOR_PROFILE);
    if (majScore > bestScore) {
      bestScore = majScore;
      bestPc = pc;
      bestIsMajor = true;
    }
    const minScore = pearsonCorrelation(rotated, KS_MINOR_PROFILE);
    if (minScore > bestScore) {
      bestScore = minScore;
      bestPc = pc;
      bestIsMajor = false;
    }
  }

  if (bestScore < 0.2) {
    return { camelotKey: null, musicalKey: null };
  }

  return {
    camelotKey: bestIsMajor ? CAMELOT_MAJOR[bestPc] : CAMELOT_MINOR[bestPc],
    musicalKey: `${PITCH_NAMES[bestPc]} ${bestIsMajor ? 'Major' : 'Minor'}`,
  };
}

function estimateBpmFromOnsets(onsets: number[], sampleRateHz: number): number | null {
  const n = onsets.length;
  if (n < MIN_ACTIVE_FRAMES || sampleRateHz <= 0) return null;

  let mean = 0;
  for (let i = 0; i < n; i++) mean += onsets[i];
  mean /= n;

  const centered = new Float64Array(n);
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const v = onsets[i] - mean;
    centered[i] = v;
    variance += v * v;
  }
  if (variance <= 1e-6) return null;

  const minLag = Math.max(2, Math.floor((60 / MAX_BPM) * sampleRateHz));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil((60 / MIN_BPM) * sampleRateHz));
  if (maxLag <= minLag) return null;

  const scores = new Float64Array(maxLag + 1);
  let bestLag = -1;
  let bestWeighted = -Infinity;
  let bestRawCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const count = n - lag;
    for (let i = 0; i < count; i++) {
      sum += centered[i] * centered[i + lag];
    }
    const rawCorr = sum / (variance * (count / n));
    // Gentle perceptual tempo prior centered at 120 BPM to discourage octave errors
    const bpmAtLag = (60 * sampleRateHz) / lag;
    const logDist = Math.log2(bpmAtLag / 120);
    const prior = Math.exp(-0.5 * (logDist / 0.65) * (logDist / 0.65));
    const weighted = rawCorr * (0.7 + 0.3 * prior);
    scores[lag] = weighted;

    if (weighted > bestWeighted) {
      bestWeighted = weighted;
      bestLag = lag;
      bestRawCorr = rawCorr;
    }
  }

  if (bestLag < 0 || bestRawCorr < 0.08) return null;

  // Parabolic interpolation around bestLag for sub-frame precision
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y0 = scores[bestLag - 1];
    const y1 = scores[bestLag];
    const y2 = scores[bestLag + 1];
    const denom = 2 * (y0 - 2 * y1 + y2);
    if (Math.abs(denom) > 1e-9) {
      const delta = (y0 - y2) / denom;
      if (delta > -0.5 && delta < 0.5) {
        refinedLag = bestLag + delta;
      }
    }
  }

  let bpm = (60 * sampleRateHz) / refinedLag;
  while (bpm < MIN_BPM) bpm *= 2;
  while (bpm > MAX_BPM) bpm /= 2;
  return Math.round(bpm);
}

/**
 * Non-blocking local BPM (70-180 BPM via onset-envelope autocorrelation) and
 * Camelot Key (1A-12B via FFT 12-bin chromagram correlated against
 * Krumhansl-Schmuckler major/minor profiles) estimator.
 *
 * Samples ~6-8 seconds of active playback from an AnalyserNode without
 * blocking the UI or requiring any network downloads.
 */
export function analyzeFromAnalyser(
  analyser: AnalyserNode,
  trackId: string,
  signal?: AbortSignal,
  options?: AnalyzeOptions
): Promise<TrackAnalysis | null> {
  const targetDurationMs = Math.max(4000, Math.min(10000, options?.sampleDurationMs ?? 7000));
  const maxWaitMs = Math.max(targetDurationMs + 4000, options?.maxWaitMs ?? 18000);
  const targetFrames = Math.ceil(targetDurationMs / TICK_MS);

  return new Promise<TrackAnalysis | null>((resolve) => {
    if (signal?.aborted) {
      resolve(null);
      return;
    }

    const binCount = analyser.frequencyBinCount;
    const sampleRate = analyser.context?.sampleRate || 48000;
    const fftSize = analyser.fftSize || binCount * 2;
    const binHz = sampleRate / fftSize;

    const freqBuf = new Uint8Array(binCount);
    const prevBuf = new Uint8Array(binCount);
    let hasPrev = false;

    // Precompute bin -> pitch class mapping for 65 Hz (C2) .. 2100 Hz (C7)
    const minChromaBin = Math.max(1, Math.floor(65 / binHz));
    const maxChromaBin = Math.min(binCount - 1, Math.ceil(2100 / binHz));
    const binPitchClass = new Int8Array(binCount).fill(-1);
    for (let b = minChromaBin; b <= maxChromaBin; b++) {
      const freq = b * binHz;
      const midi = 69 + 12 * Math.log2(freq / 440);
      binPitchClass[b] = ((Math.round(midi) % 12) + 12) % 12;
    }

    // Onset flux range: 40 Hz .. 4000 Hz
    const minFluxBin = Math.max(1, Math.floor(40 / binHz));
    const maxFluxBin = Math.min(binCount - 1, Math.ceil(4000 / binHz));

    const onsets: number[] = [];
    const chroma = new Float64Array(12);
    const startedAt = performance.now();
    let firstActiveAt: number | null = null;
    let lastActiveAt = startedAt;
    let settled = false;
    let timerId: number | null = null;

    const finish = (cancelled: boolean) => {
      if (settled) return;
      settled = true;
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      signal?.removeEventListener('abort', onAbort);

      if (cancelled || onsets.length < MIN_ACTIVE_FRAMES) {
        resolve(null);
        return;
      }

      const activeSpanSec =
        firstActiveAt !== null && lastActiveAt > firstActiveAt
          ? (lastActiveAt - firstActiveAt) / 1000
          : (onsets.length * TICK_MS) / 1000;
      const measuredFps = activeSpanSec > 0.5 ? onsets.length / activeSpanSec : 1000 / TICK_MS;

      const bpm = estimateBpmFromOnsets(onsets, measuredFps);
      const { camelotKey, musicalKey } = estimateKeyFromChroma(chroma);

      if (bpm === null && camelotKey === null) {
        resolve(null);
        return;
      }

      resolve({
        trackId,
        bpm,
        camelotKey,
        musicalKey,
        analyzedAt: Date.now(),
      });
    };

    const onAbort = () => finish(true);
    signal?.addEventListener('abort', onAbort, { once: true });

    timerId = window.setInterval(() => {
      if (settled) return;
      const now = performance.now();

      if (now - startedAt >= maxWaitMs) {
        finish(false);
        return;
      }

      if (
        powerManager.isSleeping() ||
        (options?.isPlaying && !options.isPlaying())
      ) {
        hasPrev = false;
        return;
      }

      analyser.getByteFrequencyData(freqBuf);

      // Compute average energy across flux band to detect silence
      let energySum = 0;
      const fluxSpan = Math.max(1, maxFluxBin - minFluxBin + 1);
      for (let b = minFluxBin; b <= maxFluxBin; b++) {
        energySum += freqBuf[b];
      }
      const avgEnergy = energySum / fluxSpan;
      if (avgEnergy < SILENCE_ENERGY_THRESHOLD) {
        hasPrev = false;
        return;
      }

      if (firstActiveAt === null) firstActiveAt = now;
      lastActiveAt = now;

      // Spectral flux (positive half-wave rectified difference)
      if (hasPrev) {
        let flux = 0;
        for (let b = minFluxBin; b <= maxFluxBin; b++) {
          const diff = freqBuf[b] - prevBuf[b];
          if (diff > 0) flux += diff;
        }
        onsets.push(flux / fluxSpan);
      } else {
        onsets.push(0);
        hasPrev = true;
      }
      prevBuf.set(freqBuf);

      // Accumulate 12-bin chromagram (squared magnitude emphasizes tonal peaks)
      for (let b = minChromaBin; b <= maxChromaBin; b++) {
        const pc = binPitchClass[b];
        if (pc >= 0) {
          const mag = freqBuf[b] / 255;
          chroma[pc] += mag * mag;
        }
      }

      if (onsets.length >= targetFrames) {
        finish(false);
      }
    }, TICK_MS);
  });
}
