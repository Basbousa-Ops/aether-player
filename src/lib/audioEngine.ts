import type { LoopyConfig, Track } from '../types/aether';
import { analyzeFromAnalyser, type TrackAnalysis } from './audioAnalyzer';
import { powerManager } from './powerManager';

export const EQ_FREQUENCIES = [
  32, 64, 125, 250, 500, 1000, 2000, 4000, 6000, 8000, 12000, 16000,
] as const;

export const EQ_LABELS = [
  '32', '64', '125', '250', '500', '1k', '2k', '4k', '6k', '8k', '12k', '16k',
] as const;

/** Maps 6-band Basic mode controls onto the 12-band parametric engine (64, 250, 1k, 4k, 8k, 16k). */
export const BASIC_EQ_INDICES = [1, 3, 5, 7, 9, 11] as const;

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6, 5.5, 4, 2, 0.5, 0, 0, 0.5, 0.5, 1, 1.5, 1.5],
  'Vocal Clarity': [-2, -1.5, -0.5, 1, 3.5, 4.5, 4, 2.5, 1.5, 1, 0.5, 0],
  'Late Night': [3, 2.5, 1, 0, -1, -1, 0, 1, 1.5, 2, 1.5, 1.5],
  Electronic: [5, 4.5, 2, 0, -1.5, 1.5, 3, 4, 4, 4.5, 5, 5],
  Acoustic: [1.5, 2, 1.5, 1, 2, 2.5, 2, 2.5, 2.5, 3, 2.5, 2],
  Rock: [4, 3, 1.5, -0.5, -1, 1, 2.5, 3.5, 3.5, 4, 4, 4.5],
  Pop: [-1, 1, 2.5, 3.5, 2.5, 1, -0.5, 1, 2, 2.5, 2, 1.5],
  'Hip-Hop': [5.5, 5, 3.5, 1.5, -1, -0.5, 1, 1.5, 2, 2.5, 3, 2.5],
  Classical: [3, 2.5, 1.5, 0.5, -0.5, -1, 0, 1.5, 2, 2.5, 3, 3.5],
  Jazz: [2.5, 2, 1, 1.5, -1, -1, 0.5, 1.5, 2, 2.5, 3, 2.5],
  'R&B': [4.5, 4, 2.5, 0.5, -1.5, 0, 1.5, 2, 2.5, 3, 2.5, 2],
  Loudness: [5, 4, 1.5, 0, -1.5, -1, 0, 1.5, 3, 4, 4.5, 4],
  'Treble Boost': [-1, -0.5, 0, 0, 0.5, 1, 2, 3.5, 4.5, 5, 5.5, 6],
  'Deep Bass': [7, 6, 4.5, 2, 0, -0.5, -0.5, 0, 0.5, 0.5, 1, 1],
  Studio: [1, 1, 0.5, 0, 0, 0.5, 1, 1.5, 1.5, 1.5, 1, 1],
};

export type AudioFxMode =
  | 'none'
  | '8d'
  | 'underwater'
  | 'underwater_wave'
  | 'lofi'
  | 'telephone'
  | 'echo'
  | 'chorus'
  | 'reverb';

export type NormalizationMode = 'off' | 'quiet' | 'normal' | 'loud';

export interface AudioTelemetry {
  sampleRate: number;
  activeFx: AudioFxMode;
  eqEnabled: boolean;
  autoPreamp: boolean;
  normalization: NormalizationMode;
  playbackRate: number;
  preservesPitch: boolean;
}

export interface AudioEngineCallbacks {
  onTimeUpdate?: (positionMs: number, durationMs: number) => void;
  onEnded?: () => void;
  onPlayingChange?: (isPlaying: boolean) => void;
  onError?: (message: string) => void;
  onLoadedMetadata?: (durationMs: number) => void;
  onMediaNext?: () => void;
  onMediaPrev?: () => void;
  onTrackAnalysis?: (analysis: TrackAnalysis) => void;
}

function createEqualPowerCurve(
  from: number,
  to: number,
  fadeOut: boolean,
  steps = 32
): Float32Array {
  const curve = new Float32Array(steps);
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const val = fadeOut
      ? to + (from - to) * Math.cos(t * Math.PI * 0.5)
      : from + (to - from) * Math.sin(t * Math.PI * 0.5);
    curve[i] = Math.max(0.0001, val);
  }
  return curve;
}

type TimeSubscriber = (positionMs: number) => void;

function normalizeEqBands(gains: number[]): number[] {
  const targetLen = EQ_FREQUENCIES.length;
  if (gains.length === targetLen) {
    return gains.map((g) => Math.max(-12, Math.min(12, Number.isFinite(g) ? g : 0)));
  }
  // Backward-compatible 10-band -> 12-band mapping (insert interpolated 6k & 12k)
  if (gains.length === 10) {
    const mapped = [
      gains[0],
      gains[1],
      gains[2],
      gains[3],
      gains[4],
      gains[5],
      gains[6],
      gains[7],
      (gains[7] + gains[8]) / 2,
      gains[8],
      (gains[8] + gains[9]) / 2,
      gains[9],
    ];
    return mapped.map((g) => Math.max(-12, Math.min(12, Number.isFinite(g) ? g : 0)));
  }
  const out = gains.slice(0, targetLen).map((g) => Math.max(-12, Math.min(12, Number.isFinite(g) ? g : 0)));
  while (out.length < targetLen) out.push(0);
  return out;
}

class AudioEngine {
  private audio: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private bypassGain: GainNode | null = null;
  private dspGain: GainNode | null = null;
  private branchMix: GainNode | null = null;
  private preampNode: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private analyser: AnalyserNode | null = null;
  private analysisAnalyser: AnalyserNode | null = null;
  private automixFilter: BiquadFilterNode | null = null;
  private gainNode: GainNode | null = null;
  private fxFilter: BiquadFilterNode | null = null;
  private fxPanner: StereoPannerNode | null = null;
  private fxDelay: DelayNode | null = null;
  private fxFeedback: GainNode | null = null;
  private fxWet: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private fxMode: AudioFxMode = 'none';
  private normMode: NormalizationMode = 'off';
  private panTimer: number | null = null;
  private panPhase = 0;
  private auto8dSpeed = false;
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(128);

  private eqBands: number[] = new Array<number>(EQ_FREQUENCIES.length).fill(0);
  private eqEnabled = false;
  private autoPreamp = true;
  private volume = 0.85;
  private muted = false;
  private crossfadeSec = 0;
  private automixEnabled = false;
  private analysisAbort: AbortController | null = null;
  private playbackRate = 1.0;
  private lastMediaTimeSec = 0;
  private lastMediaPerfMs = 0;
  private preservesPitch = true;

  private loopy: LoopyConfig | null = null;
  private lastJumpAt = 0;
  private replayGainEnabled = true;
  private trackReplayGainDb: number | null = null;
  private introEndMs = 0;
  private outroStartMs = 0;
  private introTrimApplied = false;
  private outroTrimTriggered = false;

  private currentBaseUrl: string | null = null;
  private retryCount = 0;
  private lastRetryPosSec = 0;
  private wantPlayOnRetry = false;

  private callbacks: AudioEngineCallbacks = {};
  private timeSubscribers = new Set<TimeSubscriber>();
  private highFreqSubscribers = new Set<TimeSubscriber>();
  private monitorTimerId: number | null = null;
  private monitorIntervalMs = 0;
  private monitorSleepMode = false;
  private lastStoreEmitAt = 0;
  private unsubPower: (() => void) | null = null;
  private dspAttached = false;
  private bypassConnected = false;
  private dspConnected = false;
  private dspBranchActive = false;
  private dspDisconnectTimer: number | null = null;
  private analyserConnected = false;
  private analysisAnalyserConnected = false;
  private visualizerIdleTimer: number | null = null;
  private idleSuspendTimer: number | null = null;
  private suspendPromise: Promise<void> | null = null;
  private mediaKeysEnabled = true;

  constructor() {
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';
    this.audio.volume = this.volume;
    this.applyPlaybackRate();

    this.audio.addEventListener('play', () => {
      void this.resumeAudioContext();
      if (this.fxMode !== 'none') {
        this.applyAudioFx();
      }
      this.callbacks.onPlayingChange?.(true);
      this.startMonitor();
    });

    this.audio.addEventListener('pause', () => {
      this.stopMonitor();
      this.clearPanTimer();
      this.disconnectVisualizerTap();
      this.scheduleIdleSuspend();
      this.callbacks.onPlayingChange?.(false);
    });

    this.audio.addEventListener('ended', () => {
      this.stopMonitor();
      this.clearPanTimer();
      this.disconnectVisualizerTap();
      this.cancelTrackAnalysis();
      this.scheduleIdleSuspend();
      this.callbacks.onPlayingChange?.(false);
      this.callbacks.onEnded?.();
    });

    // Background fallback: enforce Loopy & store sync when window is minimized/hidden
    this.audio.addEventListener('timeupdate', () => {
      if (this.audio.paused) return;
      if (Number.isFinite(this.audio.currentTime) && this.audio.currentTime > 0.5) {
        this.lastRetryPosSec = this.audio.currentTime;
      }
      const now = performance.now();
      this.enforceLoopy(now);
      this.enforceTrimCues();
      if (powerManager.isSleeping()) {
        if (now - this.lastStoreEmitAt >= 1000) {
          this.lastStoreEmitAt = now;
          this.callbacks.onTimeUpdate?.(this.getCurrentTimeMs(), this.getDurationMs());
        }
      }
    });

    this.audio.addEventListener('loadedmetadata', () => {
      this.applyPlaybackRate();
      const dur = Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : 0;
      this.callbacks.onLoadedMetadata?.(dur);
    });

    this.audio.addEventListener('error', () => {
      this.stopMonitor();
      const code = this.audio.error?.code;

      // Auto-retry up to 2 times with ?retry=<n> so audio_proxy.rs bypasses cached IOS URL and resolves fresh via yt-dlp
      if (
        this.currentBaseUrl &&
        this.currentBaseUrl.includes('/stream/') &&
        this.retryCount < 2 &&
        code !== 1
      ) {
        this.retryCount += 1;
        const resumeSec = Number.isFinite(this.audio.currentTime) && this.audio.currentTime > 0
          ? this.audio.currentTime
          : this.lastRetryPosSec;
        this.lastRetryPosSec = resumeSec;
        const sep = this.currentBaseUrl.includes('?') ? '&' : '?';
        const retryUrl = `${this.currentBaseUrl}${sep}retry=${this.retryCount}`;
        const shouldPlay = this.wantPlayOnRetry;
        window.setTimeout(() => {
          void this.loadUrlInternal(retryUrl, shouldPlay, resumeSec, true).catch(() => {});
        }, 250);
        return;
      }

      const reason =
        code === 1
          ? 'Playback aborted'
          : code === 2
            ? 'Network error while streaming audio'
            : code === 3
              ? 'Audio decoding error'
              : code === 4
                ? 'Audio stream unavailable or unsupported'
                : 'Audio playback error';
      this.callbacks.onError?.(reason);
    });

    this.unsubPower = powerManager.subscribe((st) => {
      if (st.sleeping) {
        this.disconnectVisualizerTap();
        if (!this.audio.paused && this.hasActiveLoopy()) {
          this.startMonitor();
        } else {
          this.stopMonitor();
        }
      } else {
        const posMs = this.getCurrentTimeMs();
        this.lastStoreEmitAt = performance.now();
        this.timeSubscribers.forEach((fn) => fn(posMs));
        this.callbacks.onTimeUpdate?.(posMs, this.getDurationMs());
        if (!this.audio.paused) {
          this.startMonitor();
        }
      }
    });

    this.setupMediaSessionHandlers();
  }

  private needsDsp(): boolean {
    return (
      this.eqEnabled ||
      this.fxMode !== 'none' ||
      this.normMode !== 'off' ||
      this.automixEnabled ||
      (this.replayGainEnabled &&
        this.trackReplayGainDb !== null &&
        Math.abs(this.trackReplayGainDb) > 0.05)
    );
  }

  private clearIdleSuspendTimer(): void {
    if (this.idleSuspendTimer !== null) {
      window.clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
  }

  private scheduleIdleSuspend(): void {
    this.clearIdleSuspendTimer();
    if (!this.ctx || !this.audio.paused) return;
    this.idleSuspendTimer = window.setTimeout(() => {
      this.idleSuspendTimer = null;
      if (this.ctx && this.ctx.state === 'running' && this.audio.paused && !this.suspendPromise) {
        const ctx = this.ctx;
        const p = ctx
          .suspend()
          .then(() => {
            if (!this.audio.paused && ctx.state === 'suspended') {
              void ctx.resume().catch(() => {});
            }
          })
          .catch(() => {})
          .finally(() => {
            if (this.suspendPromise === p) {
              this.suspendPromise = null;
            }
          });
        this.suspendPromise = p;
      }
    }, 2000);
  }

  private async resumeAudioContext(): Promise<void> {
    this.clearIdleSuspendTimer();
    if (this.suspendPromise) {
      await this.suspendPromise.catch(() => {});
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
  }

  private clearPanTimer(): void {
    if (this.panTimer !== null) {
      window.clearInterval(this.panTimer);
      this.panTimer = null;
    }
  }

  private connectVisualizerTap(): void {
    if (!this.dspAttached || !this.branchMix || !this.analyser || this.audio.paused) {
      return;
    }
    if (!this.analyserConnected) {
      this.branchMix.connect(this.analyser);
      this.analyserConnected = true;
    }
    if (this.visualizerIdleTimer !== null) {
      window.clearTimeout(this.visualizerIdleTimer);
    }
    this.visualizerIdleTimer = window.setTimeout(() => {
      this.visualizerIdleTimer = null;
      this.disconnectVisualizerTap();
    }, 1500);
  }

  private disconnectVisualizerTap(): void {
    if (this.visualizerIdleTimer !== null) {
      window.clearTimeout(this.visualizerIdleTimer);
      this.visualizerIdleTimer = null;
    }
    if (this.analyserConnected && this.branchMix && this.analyser) {
      try {
        this.branchMix.disconnect(this.analyser);
      } catch {
        // ignore if already disconnected
      }
      this.analyserConnected = false;
    }
  }

  private connectAnalysisTap(): void {
    if (this.branchMix && this.analysisAnalyser && !this.analysisAnalyserConnected) {
      this.branchMix.connect(this.analysisAnalyser);
      this.analysisAnalyserConnected = true;
    }
  }

  private disconnectAnalysisTap(): void {
    if (this.analysisAnalyserConnected && this.branchMix && this.analysisAnalyser) {
      try {
        this.branchMix.disconnect(this.analysisAnalyser);
      } catch {
        // ignore if already disconnected
      }
      this.analysisAnalyserConnected = false;
    }
  }

  private ensureDspNodes(): void {
    if (!this.ctx || this.preampNode) return;
    const ctx = this.ctx;

    const preamp = ctx.createGain();
    preamp.gain.value = 1.0;

    const filters: BiquadFilterNode[] = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = freq;
      if (idx === 0) {
        filter.type = 'lowshelf';
      } else if (idx === EQ_FREQUENCIES.length - 1) {
        filter.type = 'highshelf';
      } else {
        filter.type = 'peaking';
        filter.Q.value = 1.4;
      }
      filter.gain.value = this.eqEnabled ? (this.eqBands[idx] ?? 0) : 0;
      return filter;
    });

    const automixFilter = ctx.createBiquadFilter();
    automixFilter.type = 'lowshelf';
    automixFilter.frequency.value = 220;
    automixFilter.gain.value = 0;

    const fxFilter = ctx.createBiquadFilter();
    fxFilter.type = 'allpass';

    const fxPanner = ctx.createStereoPanner();
    fxPanner.pan.value = 0;

    const fxDelay = ctx.createDelay(1.0);
    fxDelay.delayTime.value = 0.24;
    const fxFeedback = ctx.createGain();
    fxFeedback.gain.value = 0.0;
    const fxWet = ctx.createGain();
    fxWet.gain.value = 0.0;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 30;
    compressor.ratio.value = 1;

    let prev: AudioNode = preamp;
    for (const f of filters) {
      prev.connect(f);
      prev = f;
    }
    prev.connect(fxFilter);
    fxFilter.connect(fxPanner);

    // Dry path
    fxPanner.connect(compressor);
    // Wet echo/reverb/chorus feedback path
    fxPanner.connect(fxDelay);
    fxDelay.connect(fxFeedback);
    fxFeedback.connect(fxDelay);
    fxDelay.connect(fxWet);
    fxWet.connect(compressor);

    compressor.connect(automixFilter);

    this.preampNode = preamp;
    this.filters = filters;
    this.fxFilter = fxFilter;
    this.fxPanner = fxPanner;
    this.fxDelay = fxDelay;
    this.fxFeedback = fxFeedback;
    this.fxWet = fxWet;
    this.compressor = compressor;
    this.automixFilter = automixFilter;

    this.applyPreamp();
    this.applyAudioFx();
    this.applyNormalization();
  }

  private syncDspRouting(): void {
    if (
      !this.dspAttached ||
      !this.ctx ||
      !this.sourceNode ||
      !this.bypassGain ||
      !this.dspGain ||
      !this.branchMix
    ) {
      return;
    }

    if (this.dspDisconnectTimer !== null) {
      window.clearTimeout(this.dspDisconnectTimer);
      this.dspDisconnectTimer = null;
    }

    const wantDsp = this.needsDsp();
    const isSettled =
      wantDsp === this.dspBranchActive &&
      (wantDsp ? this.dspConnected && !this.bypassConnected : this.bypassConnected && !this.dspConnected);
    if (isSettled) return;

    if (wantDsp) {
      this.ensureDspNodes();
      if (!this.dspConnected && this.preampNode && this.automixFilter) {
        this.sourceNode.connect(this.preampNode);
        this.automixFilter.connect(this.dspGain);
        this.dspConnected = true;
      }
    } else if (!this.bypassConnected) {
      this.sourceNode.connect(this.bypassGain);
      this.bypassConnected = true;
    }

    const now = this.ctx.currentTime;
    const targetBypass = wantDsp ? 0 : 1;
    const targetDsp = wantDsp ? 1 : 0;

    this.bypassGain.gain.cancelScheduledValues(now);
    this.bypassGain.gain.setValueAtTime(this.bypassGain.gain.value, now);
    this.bypassGain.gain.linearRampToValueAtTime(targetBypass, now + 0.02);

    this.dspGain.gain.cancelScheduledValues(now);
    this.dspGain.gain.setValueAtTime(this.dspGain.gain.value, now);
    this.dspGain.gain.linearRampToValueAtTime(targetDsp, now + 0.02);

    this.dspBranchActive = wantDsp;

    this.dspDisconnectTimer = window.setTimeout(() => {
      this.dspDisconnectTimer = null;
      if (!this.sourceNode || !this.bypassGain || !this.dspGain) return;
      if (this.dspBranchActive) {
        if (this.bypassConnected) {
          try {
            this.sourceNode.disconnect(this.bypassGain);
          } catch {
            // ignore if already disconnected
          }
          this.bypassConnected = false;
        }
      } else if (this.dspConnected) {
        try {
          if (this.preampNode) {
            this.sourceNode.disconnect(this.preampNode);
          }
        } catch {
          // ignore if already disconnected
        }
        try {
          if (this.automixFilter) {
            this.automixFilter.disconnect(this.dspGain);
          }
        } catch {
          // ignore if already disconnected
        }
        this.dspConnected = false;
      }
    }, 30);
  }

  private ensureAudioGraph(): void {
    if (this.dspAttached) {
      if (!this.audio.paused) {
        void this.resumeAudioContext();
      } else if (this.ctx && this.ctx.state === 'running') {
        this.scheduleIdleSuspend();
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(this.audio);

      const bypassGain = ctx.createGain();
      const dspGain = ctx.createGain();
      const branchMix = ctx.createGain();
      branchMix.gain.value = 1.0;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.35;
      analyser.minDecibels = -95;
      analyser.maxDecibels = -18;

      const analysisAnalyser = ctx.createAnalyser();
      analysisAnalyser.fftSize = 4096;
      analysisAnalyser.smoothingTimeConstant = 0.5;

      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : this.volume;

      bypassGain.connect(branchMix);
      dspGain.connect(branchMix);
      branchMix.connect(gain);
      gain.connect(ctx.destination);

      this.ctx = ctx;
      this.sourceNode = source;
      this.bypassGain = bypassGain;
      this.dspGain = dspGain;
      this.branchMix = branchMix;
      this.analyser = analyser;
      this.analysisAnalyser = analysisAnalyser;
      this.gainNode = gain;
      this.freqData = new Uint8Array(analyser.frequencyBinCount);
      this.audio.volume = 1;
      this.dspAttached = true;

      const wantDsp = this.needsDsp();
      bypassGain.gain.value = wantDsp ? 0 : 1;
      dspGain.gain.value = wantDsp ? 1 : 0;

      if (wantDsp) {
        this.ensureDspNodes();
        if (this.preampNode && this.automixFilter) {
          source.connect(this.preampNode);
          this.automixFilter.connect(dspGain);
          this.dspConnected = true;
        }
        this.bypassConnected = false;
        this.dspBranchActive = true;
      } else {
        source.connect(bypassGain);
        this.bypassConnected = true;
        this.dspConnected = false;
        this.dspBranchActive = false;
      }

      if (this.audio.paused) {
        this.scheduleIdleSuspend();
      } else {
        this.clearIdleSuspendTimer();
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
      }
    } catch {
      this.dspAttached = false;
      this.audio.volume = this.muted ? 0 : this.volume;
    }
  }

  private applyPreamp(): void {
    if (!this.ctx || !this.preampNode) return;
    let targetGain = 1.0;
    if (this.eqEnabled && this.autoPreamp) {
      const maxPositive = Math.max(0, ...this.eqBands);
      if (maxPositive > 0) {
        targetGain *= Math.pow(10, -maxPositive / 20);
      }
    }
    if (
      this.replayGainEnabled &&
      this.trackReplayGainDb !== null &&
      Number.isFinite(this.trackReplayGainDb)
    ) {
      const clampedDb = Math.max(-12, Math.min(6, this.trackReplayGainDb));
      targetGain *= Math.pow(10, clampedDb / 20);
    }
    if (this.ctx.state !== 'running') {
      this.preampNode.gain.value = targetGain;
    } else {
      this.preampNode.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.025);
    }
  }

  setTrackReplayGainDb(gainDb: number | null): void {
    this.trackReplayGainDb =
      gainDb !== null && Number.isFinite(gainDb) ? gainDb : null;
    this.syncDspRouting();
    this.applyPreamp();
  }

  setReplayGainEnabled(enabled: boolean): void {
    this.replayGainEnabled = enabled;
    this.syncDspRouting();
    this.applyPreamp();
  }

  setTrimCues(introEndMs: number, outroStartMs: number): void {
    this.introEndMs = Number.isFinite(introEndMs) && introEndMs > 0 ? introEndMs : 0;
    this.outroStartMs = Number.isFinite(outroStartMs) && outroStartMs > 0 ? outroStartMs : 0;
    this.introTrimApplied = false;
    this.outroTrimTriggered = false;
    this.enforceTrimCues();
  }

  setAutoPreamp(enabled: boolean): void {
    this.autoPreamp = enabled;
    this.applyPreamp();
  }

  getAutoPreamp(): boolean {
    return this.autoPreamp;
  }

  setCallbacks(callbacks: AudioEngineCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  subscribeTime(fn: TimeSubscriber, options?: { highFreq?: boolean }): () => void {
    this.timeSubscribers.add(fn);
    if (options?.highFreq) {
      this.highFreqSubscribers.add(fn);
    }
    this.updateMonitorCadence();
    return () => {
      this.timeSubscribers.delete(fn);
      this.highFreqSubscribers.delete(fn);
      this.updateMonitorCadence();
    };
  }

  getCurrentTimeMs(): number {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime * 1000 : 0;
  }

  /**
   * High-precision, latency-compensated track position in ms for beat-map sync.
   * Interpolates between HTMLAudioElement.currentTime ticks at the active playbackRate
   * and subtracts Web Audio output/base latency so visuals stay locked to speaker audio
   * across speed changes (Slowed/Nightcore) and DSP effects (Reverb/Echo/EQ).
   */
  getSyncedPlaybackTimeMs(): number {
    const rawSec = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
    const nowPerf = performance.now();
    const rate = Math.max(0.25, this.playbackRate);

    if (this.audio.paused) {
      this.lastMediaTimeSec = rawSec;
      this.lastMediaPerfMs = nowPerf;
      return rawSec * 1000;
    }

    // Re-anchor whenever the browser updates audio.currentTime or on seek/jump
    if (Math.abs(rawSec - this.lastMediaTimeSec) > 0.0005 || this.lastMediaPerfMs === 0) {
      this.lastMediaTimeSec = rawSec;
      this.lastMediaPerfMs = nowPerf;
    }

    // Smooth 60 FPS interpolation capped at 120ms so stalled/buffering audio never drifts
    const elapsedSec = Math.min(0.12, Math.max(0, (nowPerf - this.lastMediaPerfMs) / 1000));
    let syncedSec = this.lastMediaTimeSec + elapsedSec * rate;

    // Compensate for Web Audio output + base latency (in track-time seconds)
    if (this.ctx && this.dspAttached) {
      const outputLat = Number.isFinite(this.ctx.outputLatency) ? this.ctx.outputLatency : 0;
      const baseLat = Number.isFinite(this.ctx.baseLatency) ? this.ctx.baseLatency : 0;
      const totalLatSec = Math.min(0.25, Math.max(0, outputLat + baseLat));
      syncedSec -= totalLatSec * rate;
    }

    return Math.max(0, syncedSec * 1000);
  }

  getDurationMs(): number {
    return Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : 0;
  }

  isPaused(): boolean {
    return this.audio.paused;
  }

  getAudioFx(): AudioFxMode {
    return this.fxMode;
  }

  setAudioFx(mode: AudioFxMode): void {
    this.fxMode = mode;
    if (mode !== 'none') this.ensureAudioGraph();
    if (this.dspAttached) {
      this.syncDspRouting();
    }
    this.applyAudioFx();
  }

  setAuto8dSpeed(enabled: boolean): void {
    this.auto8dSpeed = enabled;
    if (enabled && this.fxMode === '8d' && !this.audio.paused) {
      this.connectVisualizerTap();
    }
  }

  getAuto8dSpeed(): boolean {
    return this.auto8dSpeed;
  }

  getAudioTelemetry(): AudioTelemetry {
    return {
      sampleRate: this.ctx?.sampleRate ?? 48000,
      activeFx: this.fxMode,
      eqEnabled: this.eqEnabled,
      autoPreamp: this.autoPreamp,
      normalization: this.normMode,
      playbackRate: this.playbackRate,
      preservesPitch: this.preservesPitch,
    };
  }

  private applyAudioFx(): void {
    this.clearPanTimer();
    if (!this.fxFilter || !this.fxPanner || !this.fxDelay || !this.fxFeedback || !this.fxWet) return;

    this.fxFilter.type = 'allpass';
    this.fxFilter.Q.value = 1;
    this.fxPanner.pan.value = 0;
    this.fxFeedback.gain.value = 0;
    this.fxWet.gain.value = 0;

    const isPlaying = !this.audio.paused;

    switch (this.fxMode) {
      case '8d':
        this.fxDelay.delayTime.value = 0.04;
        this.fxWet.gain.value = 0.14;
        if (isPlaying) {
          if (this.auto8dSpeed) {
            this.connectVisualizerTap();
          }
          this.panTimer = window.setInterval(() => {
            if (this.audio.paused) {
              this.clearPanTimer();
              return;
            }
            const step = this.auto8dSpeed ? 0.035 + this.getBassEnergy() * 0.12 : 0.06;
            this.panPhase += step;
            if (this.fxPanner) {
              this.fxPanner.pan.value = Math.sin(this.panPhase) * 0.88;
            }
          }, 40);
        }
        break;
      case 'underwater':
        this.fxFilter.type = 'lowpass';
        this.fxFilter.frequency.value = 460;
        this.fxFilter.Q.value = 2.2;
        break;
      case 'underwater_wave':
        this.fxFilter.type = 'lowpass';
        this.fxFilter.frequency.value = 580;
        this.fxFilter.Q.value = 2.6;
        if (isPlaying) {
          this.panTimer = window.setInterval(() => {
            if (this.audio.paused) {
              this.clearPanTimer();
              return;
            }
            this.panPhase += 0.045;
            if (this.fxFilter && this.ctx) {
              // Oscillate smoothly between ~260 Hz and ~900 Hz
              const cutoff = 580 + Math.sin(this.panPhase) * 320;
              this.fxFilter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.03);
            }
          }, 40);
        }
        break;
      case 'lofi':
        this.fxFilter.type = 'bandpass';
        this.fxFilter.frequency.value = 1150;
        this.fxFilter.Q.value = 0.85;
        this.fxDelay.delayTime.value = 0.09;
        this.fxWet.gain.value = 0.12;
        break;
      case 'telephone':
        this.fxFilter.type = 'bandpass';
        this.fxFilter.frequency.value = 1600;
        this.fxFilter.Q.value = 2.4;
        break;
      case 'echo':
        this.fxDelay.delayTime.value = 0.28;
        this.fxFeedback.gain.value = 0.42;
        this.fxWet.gain.value = 0.36;
        break;
      case 'chorus':
        this.fxDelay.delayTime.value = 0.021;
        this.fxFeedback.gain.value = 0.14;
        this.fxWet.gain.value = 0.42;
        if (isPlaying) {
          this.panTimer = window.setInterval(() => {
            if (this.audio.paused) {
              this.clearPanTimer();
              return;
            }
            this.panPhase += 0.08;
            if (this.fxDelay && this.ctx) {
              // Short modulated delay between 15 ms and 28 ms
              const delaySec = 0.0215 + Math.sin(this.panPhase) * 0.0065;
              this.fxDelay.delayTime.setTargetAtTime(delaySec, this.ctx.currentTime, 0.02);
            }
          }, 40);
        }
        break;
      case 'reverb':
        this.fxDelay.delayTime.value = 0.075;
        this.fxFeedback.gain.value = 0.52;
        this.fxWet.gain.value = 0.32;
        break;
      default:
        break;
    }
  }

  getNormalization(): NormalizationMode {
    return this.normMode;
  }

  setNormalization(mode: NormalizationMode): void {
    this.normMode = mode;
    if (mode !== 'off') this.ensureAudioGraph();
    if (this.dspAttached) {
      this.syncDspRouting();
    }
    this.applyNormalization();
  }

  private applyNormalization(): void {
    if (!this.compressor) return;
    switch (this.normMode) {
      case 'quiet':
        this.compressor.threshold.value = -28;
        this.compressor.ratio.value = 4;
        break;
      case 'normal':
        this.compressor.threshold.value = -20;
        this.compressor.ratio.value = 6;
        break;
      case 'loud':
        this.compressor.threshold.value = -14;
        this.compressor.ratio.value = 10;
        break;
      default:
        this.compressor.threshold.value = 0;
        this.compressor.ratio.value = 1;
        break;
    }
  }

  async setOutputDevice(deviceId: string): Promise<void> {
    const el = this.audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof el.setSinkId === 'function') {
      await el.setSinkId(deviceId);
    }
  }

  setEqBands(gains: number[], enabled: boolean): void {
    this.eqBands = normalizeEqBands(gains);
    this.eqEnabled = enabled;
    if (enabled) this.ensureAudioGraph();
    if (this.dspAttached) {
      this.syncDspRouting();
    }

    if (this.ctx && this.filters.length === EQ_FREQUENCIES.length) {
      const now = this.ctx.currentTime;
      const isRunning = this.ctx.state === 'running';
      this.filters.forEach((filter, idx) => {
        const target = enabled ? (this.eqBands[idx] ?? 0) : 0;
        if (isRunning) {
          filter.gain.setTargetAtTime(target, now, 0.025);
        } else {
          filter.gain.value = target;
        }
      });
    }
    this.applyPreamp();
  }

  setCrossfadeSec(sec: number): void {
    this.crossfadeSec = Math.max(0, Math.min(12, sec));
  }

  setAutomixEnabled(enabled: boolean): void {
    this.automixEnabled = enabled;
    if (this.dspAttached) {
      this.syncDspRouting();
    }
    if (!enabled && this.ctx && this.automixFilter) {
      const now = this.ctx.currentTime;
      this.automixFilter.gain.cancelScheduledValues(now);
      this.automixFilter.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  getAutomixEnabled(): boolean {
    return this.automixEnabled;
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.analysisAnalyser ?? this.analyser;
  }

  cancelTrackAnalysis(): void {
    if (this.analysisAbort) {
      this.analysisAbort.abort();
      this.analysisAbort = null;
    }
    this.disconnectAnalysisTap();
  }

  analyzeCurrentTrack(trackId: string): void {
    this.cancelTrackAnalysis();
    if (!trackId) return;
    this.ensureAudioGraph();
    const analyser = this.getAnalyserNode();
    if (!analyser) return;

    this.connectAnalysisTap();

    const controller = new AbortController();
    this.analysisAbort = controller;

    void analyzeFromAnalyser(analyser, trackId, controller.signal, {
      isPlaying: () => !this.audio.paused,
    }).then((result) => {
      if (this.analysisAbort === controller) {
        this.analysisAbort = null;
        this.disconnectAnalysisTap();
      }
      if (controller.signal.aborted) return;
      if (result) {
        this.callbacks.onTrackAnalysis?.(result);
      }
    });
  }

  setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(2.0, Math.round(rate * 100) / 100));
    this.playbackRate = clamped;
    this.lastMediaTimeSec = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
    this.lastMediaPerfMs = performance.now();
    this.applyPlaybackRate();
  }

  setPreservesPitch(preserve: boolean): void {
    this.preservesPitch = preserve;
    this.applyPlaybackRate();
  }

  getPlaybackRate(): number {
    return this.playbackRate;
  }

  getPreservesPitch(): boolean {
    return this.preservesPitch;
  }

  private applyPlaybackRate(): void {
    try {
      this.audio.defaultPlaybackRate = this.playbackRate;
      this.audio.playbackRate = this.playbackRate;
      const el = this.audio as HTMLAudioElement & {
        preservesPitch?: boolean;
        mozPreservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      el.preservesPitch = this.preservesPitch;
      el.mozPreservesPitch = this.preservesPitch;
      el.webkitPreservesPitch = this.preservesPitch;
    } catch {
      // ignore unsupported rate/pitch property
    }
  }

  setLoopyConfig(config: LoopyConfig | null): void {
    this.loopy = config;
    this.updateMonitorCadence();
  }

  async loadUrl(url: string, autoplay: boolean, startAtSec = 0): Promise<void> {
    this.cancelTrackAnalysis();
    this.introEndMs = 0;
    this.outroStartMs = 0;
    this.introTrimApplied = false;
    this.outroTrimTriggered = false;
    this.currentBaseUrl = url;
    this.retryCount = 0;
    this.lastRetryPosSec = startAtSec;
    this.wantPlayOnRetry = autoplay;
    return this.loadUrlInternal(url, autoplay, startAtSec, false);
  }

  private async loadUrlInternal(
    url: string,
    autoplay: boolean,
    startAtSec = 0,
    isRetry = false
  ): Promise<void> {
    this.clearIdleSuspendTimer();
    this.ensureAudioGraph();
    await this.resumeAudioContext();

    if (
      !isRetry &&
      (this.automixEnabled || this.crossfadeSec > 0) &&
      !this.audio.paused &&
      this.ctx &&
      this.gainNode
    ) {
      const now = this.ctx.currentTime;
      if (this.automixEnabled) {
        const effectiveSec = Math.max(this.crossfadeSec, 4);
        const fade = Math.min(effectiveSec * 0.35, 1.2);
        const startGain = Math.max(0.001, this.gainNode.gain.value);
        this.gainNode.gain.cancelScheduledValues(now);
        this.gainNode.gain.setValueCurveAtTime(
          createEqualPowerCurve(startGain, 0.001, true),
          now,
          fade
        );
        if (this.automixFilter) {
          this.automixFilter.gain.cancelScheduledValues(now);
          this.automixFilter.gain.setValueAtTime(this.automixFilter.gain.value, now);
          this.automixFilter.gain.linearRampToValueAtTime(-9, now + fade);
        }
        await new Promise((r) => window.setTimeout(r, fade * 1000));
      } else {
        const fade = Math.min(this.crossfadeSec * 0.35, 0.6);
        this.gainNode.gain.cancelScheduledValues(now);
        this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
        this.gainNode.gain.linearRampToValueAtTime(0.001, now + fade);
        await new Promise((r) => window.setTimeout(r, fade * 1000));
      }
    }

    this.stopMonitor();
    this.audio.pause();
    this.audio.src = url;
    this.audio.load();
    this.applyPlaybackRate();

    if (startAtSec > 0) {
      await new Promise<void>((resolve) => {
        const onMeta = () => {
          this.audio.removeEventListener('loadedmetadata', onMeta);
          try {
            this.audio.currentTime = startAtSec;
          } catch {
            // ignore seek failure before ready
          }
          resolve();
        };
        this.audio.addEventListener('loadedmetadata', onMeta);
        window.setTimeout(() => {
          this.audio.removeEventListener('loadedmetadata', onMeta);
          resolve();
        }, 2500);
      });
    }

    if (autoplay) {
      await Promise.race([
        this.play(true),
        new Promise<never>((_, reject) => {
          window.setTimeout(() => {
            if (this.audio.paused && this.audio.currentTime === 0) {
              reject(new Error('Audio playback start timed out'));
            }
          }, 10000);
        }),
      ]);
    } else {
      if (this.ctx && this.gainNode) {
        const target = this.muted ? 0 : this.volume;
        this.gainNode.gain.setValueAtTime(target, this.ctx.currentTime);
      }
      this.scheduleIdleSuspend();
    }
  }

  async play(fadeIn = false): Promise<void> {
    this.clearIdleSuspendTimer();
    this.ensureAudioGraph();
    await this.resumeAudioContext();

    if (this.ctx && this.gainNode) {
      const now = this.ctx.currentTime;
      const target = this.muted ? 0 : this.volume;
      this.gainNode.gain.cancelScheduledValues(now);
      if (fadeIn && this.automixEnabled) {
        const effectiveSec = Math.max(this.crossfadeSec, 4);
        const dur = Math.min(effectiveSec * 0.65, 2.4);
        if (target > 0.001) {
          this.gainNode.gain.setValueCurveAtTime(
            createEqualPowerCurve(0.001, target, false),
            now,
            dur
          );
        } else {
          this.gainNode.gain.setValueAtTime(0, now);
        }
        if (this.automixFilter) {
          this.automixFilter.gain.cancelScheduledValues(now);
          this.automixFilter.gain.setValueAtTime(-9, now);
          this.automixFilter.gain.linearRampToValueAtTime(0, now + dur);
        }
      } else if (fadeIn && this.crossfadeSec > 0) {
        const dur = Math.min(this.crossfadeSec * 0.65, 2.2);
        this.gainNode.gain.setValueAtTime(0.001, now);
        this.gainNode.gain.linearRampToValueAtTime(target, now + dur);
        if (this.automixFilter) {
          this.automixFilter.gain.cancelScheduledValues(now);
          this.automixFilter.gain.setTargetAtTime(0, now, 0.03);
        }
      } else {
        this.gainNode.gain.setTargetAtTime(target, now, 0.02);
        if (this.automixFilter) {
          this.automixFilter.gain.cancelScheduledValues(now);
          this.automixFilter.gain.setTargetAtTime(0, now, 0.03);
        }
      }
    } else {
      this.audio.volume = this.muted ? 0 : this.volume;
    }

    this.applyPlaybackRate();
    await this.audio.play();
    this.startMonitor();
  }

  pause(): void {
    this.stopMonitor();
    this.clearPanTimer();
    this.disconnectVisualizerTap();
    this.audio.pause();
    this.scheduleIdleSuspend();
  }

  dispose(): void {
    this.unsubPower?.();
    this.unsubPower = null;
    this.pause();
    this.clearIdleSuspendTimer();
    try {
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch {
      // ignore teardown errors
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
  }

  seek(sec: number): void {
    if (!Number.isFinite(sec)) return;
    const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : Infinity;
    const clamped = Math.max(0, Math.min(sec, dur));
    try {
      this.audio.currentTime = clamped;
    } catch {
      // ignore if stream not ready
    }
    const ms = clamped * 1000;
    this.timeSubscribers.forEach((fn) => fn(ms));
    this.callbacks.onTimeUpdate?.(ms, this.getDurationMs());
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyVolume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyVolume();
  }

  private applyVolume(): void {
    const target = this.muted ? 0 : this.volume;
    if (this.ctx && this.gainNode) {
      if (this.ctx.state !== 'running') {
        this.gainNode.gain.value = target;
      } else {
        this.gainNode.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
      }
    } else {
      this.audio.volume = target;
    }
  }

  getBassEnergy(): number {
    if (this.audio.paused || powerManager.isSleeping()) return 0;
    if (!this.dspAttached || !this.analyser) {
      this.ensureDspNodes();
    }
    if (!this.analyser) return 0;
    this.connectVisualizerTap();
    this.analyser.getByteFrequencyData(this.freqData);
    let sum = 0;
    const bins = Math.min(10, this.freqData.length);
    for (let i = 0; i < bins; i++) {
      sum += this.freqData[i];
    }
    return Math.min(1, sum / (bins * 255));
  }

  getSpectrum(barCount: number): number[] {
    const count = Math.max(1, barCount);
    if (this.audio.paused || powerManager.isSleeping()) {
      return new Array<number>(count).fill(0);
    }
    if (!this.dspAttached || !this.analyser) {
      this.ensureDspNodes();
    }
    if (!this.analyser) {
      return new Array<number>(count).fill(0);
    }
    this.connectVisualizerTap();
    this.analyser.getByteFrequencyData(this.freqData);
    const len = this.freqData.length;
    const out: number[] = new Array(count);

    for (let i = 0; i < count; i++) {
      const t0 = i / count;
      const t1 = (i + 1) / count;
      const startIdx = Math.floor(Math.pow(t0, 1.45) * (len - 1));
      const endIdx = Math.max(startIdx + 1, Math.floor(Math.pow(t1, 1.45) * len));
      let peak = 0;
      for (let b = startIdx; b < Math.min(endIdx, len); b++) {
        if (this.freqData[b] > peak) peak = this.freqData[b];
      }
      out[i] = peak / 255;
    }
    return out;
  }

  private enforceLoopy(now: number): void {
    const loopy = this.loopy;
    if (!loopy || now - this.lastJumpAt <= 120) return;
    if (!Number.isFinite(this.audio.currentTime)) return;
    const currentSec = this.audio.currentTime;

    let jumped = false;
    if (loopy.skip_zones && loopy.skip_zones.length > 0) {
      for (const zone of loopy.skip_zones) {
        if (
          zone.end_sec > zone.start_sec + 0.1 &&
          currentSec >= zone.start_sec &&
          currentSec < zone.end_sec - 0.1
        ) {
          const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : zone.end_sec;
          this.audio.currentTime = Math.min(zone.end_sec, Math.max(0, dur - 0.05));
          this.lastJumpAt = now;
          jumped = true;
          break;
        }
      }
    }

    if (
      !jumped &&
      loopy.loop_enabled &&
      loopy.start_sec != null &&
      loopy.end_sec != null &&
      loopy.end_sec > loopy.start_sec + 0.2 &&
      currentSec >= loopy.end_sec
    ) {
      this.audio.currentTime = loopy.start_sec;
      this.lastJumpAt = now;
    }
  }

  private enforceTrimCues(): void {
    if (this.loopy?.loop_enabled) return;
    if (!Number.isFinite(this.audio.currentTime)) return;

    if (
      !this.introTrimApplied &&
      this.introEndMs >= 400 &&
      this.audio.currentTime < 0.15
    ) {
      this.introTrimApplied = true;
      const targetSec = this.introEndMs / 1000;
      if (!Number.isFinite(this.audio.duration) || targetSec < this.audio.duration - 1.0) {
        this.audio.currentTime = targetSec;
      }
      return;
    }

    if (
      !this.outroTrimTriggered &&
      this.outroStartMs > 0 &&
      Number.isFinite(this.audio.duration) &&
      this.audio.duration > 0
    ) {
      const durMs = this.audio.duration * 1000;
      if (this.outroStartMs < durMs - 400 && this.audio.currentTime * 1000 >= this.outroStartMs) {
        this.outroTrimTriggered = true;
        this.stopMonitor();
        this.clearPanTimer();
        this.disconnectVisualizerTap();
        this.cancelTrackAnalysis();
        this.scheduleIdleSuspend();
        this.audio.pause();
        this.callbacks.onPlayingChange?.(false);
        this.callbacks.onEnded?.();
      }
    }
  }

  private hasActiveLoopy(): boolean {
    return Boolean(this.loopy?.loop_enabled || (this.loopy?.skip_zones?.length ?? 0) > 0);
  }

  private getMonitorIntervalMs(): number {
    const hasHighFreqConsumer =
      this.highFreqSubscribers.size > 0 ||
      this.timeSubscribers.size > 1 ||
      Boolean(this.loopy?.loop_enabled) ||
      Boolean(this.loopy?.skip_zones?.length);
    return hasHighFreqConsumer ? 80 : 250;
  }

  private updateMonitorCadence(): void {
    if (this.audio.paused) return;
    if (powerManager.isSleeping()) {
      if (this.hasActiveLoopy()) {
        this.startMonitor();
      } else {
        this.stopMonitor();
      }
      return;
    }
    if (this.monitorTimerId !== null) {
      const desiredMs = this.getMonitorIntervalMs();
      if (desiredMs !== this.monitorIntervalMs || this.monitorSleepMode) {
        this.startMonitor();
      }
    }
  }

  private stopMonitor(): void {
    if (this.monitorTimerId !== null) {
      window.clearInterval(this.monitorTimerId);
      this.monitorTimerId = null;
      this.monitorIntervalMs = 0;
      this.monitorSleepMode = false;
    }
  }

  private startMonitor(): void {
    if (this.audio.paused) return;
    const sleeping = powerManager.isSleeping();
    if (sleeping && !this.hasActiveLoopy()) {
      this.stopMonitor();
      return;
    }

    const desiredMs = sleeping ? 250 : this.getMonitorIntervalMs();
    if (this.monitorTimerId !== null) {
      if (this.monitorIntervalMs === desiredMs && this.monitorSleepMode === sleeping) {
        return;
      }
      this.stopMonitor();
    }

    this.monitorIntervalMs = desiredMs;
    this.monitorSleepMode = sleeping;
    this.monitorTimerId = window.setInterval(() => {
      const nowSleeping = powerManager.isSleeping();
      if (this.audio.paused || (nowSleeping && !this.hasActiveLoopy())) {
        this.stopMonitor();
        return;
      }
      if (nowSleeping !== this.monitorSleepMode) {
        this.startMonitor();
        return;
      }

      if (Number.isFinite(this.audio.currentTime)) {
        const now = performance.now();
        this.enforceLoopy(now);
        this.enforceTrimCues();

        const posMs = this.audio.currentTime * 1000;
        if (!nowSleeping) {
          this.timeSubscribers.forEach((fn) => fn(posMs));
        }

        // 1Hz (1000ms) store updates to avoid app-wide Zustand churn (kept alive during sleep for stats/fade/SMTC)
        if (now - this.lastStoreEmitAt >= 1000) {
          this.lastStoreEmitAt = now;
          this.callbacks.onTimeUpdate?.(posMs, this.getDurationMs());
        }
      }
    }, desiredMs);
  }

  setMediaKeysEnabled(enabled: boolean): void {
    this.mediaKeysEnabled = enabled;
    if (enabled) {
      this.setupMediaSessionHandlers();
    } else {
      this.clearMediaSessionHandlers();
    }
  }

  getMediaKeysEnabled(): boolean {
    return this.mediaKeysEnabled;
  }

  private clearMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const actions: MediaSessionAction[] = [
      'play',
      'pause',
      'previoustrack',
      'nexttrack',
      'seekto',
      'seekbackward',
      'seekforward',
    ];
    for (const action of actions) {
      try {
        ms.setActionHandler(action, null);
      } catch {
        // Ignore unsupported handlers
      }
    }
  }

  private setupMediaSessionHandlers(): void {
    if (!this.mediaKeysEnabled) return;
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.setActionHandler('play', () => {
        void this.play();
      });
      ms.setActionHandler('pause', () => {
        this.pause();
      });
      ms.setActionHandler('previoustrack', () => {
        this.callbacks.onMediaPrev?.();
      });
      ms.setActionHandler('nexttrack', () => {
        this.callbacks.onMediaNext?.();
      });
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          this.seek(details.seekTime);
        }
      });
      ms.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset ?? 5;
        this.seek(Math.max(0, this.audio.currentTime - offset));
      });
      ms.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset ?? 5;
        this.seek(this.audio.currentTime + offset);
      });
    } catch {
      // Ignore unsupported handlers
    }
  }

  updateMediaSession(
    track: Track | null,
    isPlaying: boolean,
    positionMs: number,
    durationMs: number
  ): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      if (track) {
        ms.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album || 'Aether',
          artwork: track.artwork_url
            ? [
                { src: track.artwork_url, sizes: '256x256', type: 'image/jpeg' },
                { src: track.artwork_url, sizes: '512x512', type: 'image/jpeg' },
              ]
            : [],
        });
      } else {
        ms.metadata = null;
      }
      ms.playbackState = isPlaying ? 'playing' : 'paused';
      if (durationMs > 0 && typeof ms.setPositionState === 'function') {
        const durSec = durationMs / 1000;
        const posSec = Math.max(0, Math.min(durSec, positionMs / 1000));
        ms.setPositionState({
          duration: durSec,
          playbackRate: this.playbackRate,
          position: posSec,
        });
      }
    } catch {
      // Ignore MediaSession errors
    }
  }
}

export const audioEngine = new AudioEngine();

const viteHot = (import.meta as ImportMeta & { hot?: { dispose: (cb: () => void) => void } }).hot;
if (viteHot) {
  viteHot.dispose(() => {
    try {
      audioEngine.dispose();
    } catch {
      // ignore HMR teardown errors
    }
  });
}
