import type { LoopyConfig, Track } from '../types/aether';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6, 5.5, 4, 2, 0.5, 0, 0, 0.5, 1, 1.5],
  'Vocal Clarity': [-2, -1.5, -0.5, 1, 3.5, 4.5, 4, 2.5, 1, 0],
  'Late Night': [3, 2.5, 1, 0, -1, -1, 0, 1, 2, 1.5],
  Electronic: [5, 4.5, 2, 0, -1.5, 1.5, 3, 4, 4.5, 5],
  Acoustic: [1.5, 2, 1.5, 1, 2, 2.5, 2, 2.5, 3, 2],
  Rock: [4, 3, 1.5, -0.5, -1, 1, 2.5, 3.5, 4, 4.5],
};

export interface AudioEngineCallbacks {
  onTimeUpdate?: (positionMs: number, durationMs: number) => void;
  onEnded?: () => void;
  onPlayingChange?: (isPlaying: boolean) => void;
  onError?: (message: string) => void;
  onLoadedMetadata?: (durationMs: number) => void;
  onMediaNext?: () => void;
  onMediaPrev?: () => void;
}

type TimeSubscriber = (positionMs: number) => void;

class AudioEngine {
  private audio: HTMLAudioElement;
  private ctx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(128);

  private eqBands: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  private eqEnabled = false;
  private volume = 0.85;
  private muted = false;
  private crossfadeSec = 0;
  private playbackRate = 1.0;
  private preservesPitch = true;

  private loopy: LoopyConfig | null = null;
  private lastJumpAt = 0;

  private currentBaseUrl: string | null = null;
  private retryCount = 0;
  private lastRetryPosSec = 0;
  private wantPlayOnRetry = false;

  private callbacks: AudioEngineCallbacks = {};
  private timeSubscribers = new Set<TimeSubscriber>();
  private rafId: number | null = null;
  private lastSubEmitAt = 0;
  private lastStoreEmitAt = 0;
  private dspAttached = false;

  constructor() {
    this.audio = new Audio();
    this.audio.crossOrigin = 'anonymous';
    this.audio.preload = 'auto';
    this.audio.volume = this.volume;
    this.applyPlaybackRate();

    this.audio.addEventListener('play', () => {
      this.callbacks.onPlayingChange?.(true);
      this.startMonitor();
    });

    this.audio.addEventListener('pause', () => {
      this.stopMonitor();
      this.callbacks.onPlayingChange?.(false);
    });

    this.audio.addEventListener('ended', () => {
      this.stopMonitor();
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
      if (typeof document !== 'undefined' && document.hidden) {
        if (now - this.lastStoreEmitAt >= 250) {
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

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          this.stopMonitor();
        } else if (!this.audio.paused) {
          this.startMonitor();
        }
      });
    }

    this.setupMediaSessionHandlers();
  }

  private ensureAudioGraph(): void {
    if (this.dspAttached) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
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

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;

      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : this.volume;

      let prev: AudioNode = source;
      for (const f of filters) {
        prev.connect(f);
        prev = f;
      }
      prev.connect(analyser);
      analyser.connect(gain);
      gain.connect(ctx.destination);

      this.ctx = ctx;
      this.sourceNode = source;
      this.filters = filters;
      this.analyser = analyser;
      this.gainNode = gain;
      this.freqData = new Uint8Array(analyser.frequencyBinCount);
      this.audio.volume = 1;
      this.dspAttached = true;

      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
    } catch {
      this.dspAttached = false;
      this.audio.volume = this.muted ? 0 : this.volume;
    }
  }

  setCallbacks(callbacks: AudioEngineCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  subscribeTime(fn: TimeSubscriber): () => void {
    this.timeSubscribers.add(fn);
    return () => {
      this.timeSubscribers.delete(fn);
    };
  }

  getCurrentTimeMs(): number {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime * 1000 : 0;
  }

  getDurationMs(): number {
    return Number.isFinite(this.audio.duration) ? this.audio.duration * 1000 : 0;
  }

  isPaused(): boolean {
    return this.audio.paused;
  }

  setEqBands(gains: number[], enabled: boolean): void {
    this.eqBands = gains.slice(0, EQ_FREQUENCIES.length);
    while (this.eqBands.length < EQ_FREQUENCIES.length) this.eqBands.push(0);
    this.eqEnabled = enabled;

    if (this.ctx && this.filters.length === EQ_FREQUENCIES.length) {
      const now = this.ctx.currentTime;
      this.filters.forEach((filter, idx) => {
        const target = enabled ? (this.eqBands[idx] ?? 0) : 0;
        filter.gain.setTargetAtTime(target, now, 0.025);
      });
    }
  }

  setCrossfadeSec(sec: number): void {
    this.crossfadeSec = Math.max(0, Math.min(12, sec));
  }

  setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(2.0, Math.round(rate * 100) / 100));
    this.playbackRate = clamped;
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
  }

  async loadUrl(url: string, autoplay: boolean, startAtSec = 0): Promise<void> {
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
    this.ensureAudioGraph();

    if (!isRetry && this.crossfadeSec > 0 && !this.audio.paused && this.ctx && this.gainNode) {
      const fade = Math.min(this.crossfadeSec * 0.35, 0.6);
      const now = this.ctx.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      this.gainNode.gain.setValueAtTime(this.gainNode.gain.value, now);
      this.gainNode.gain.linearRampToValueAtTime(0.001, now + fade);
      await new Promise((r) => window.setTimeout(r, fade * 1000));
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
      await this.play(true);
    } else if (this.ctx && this.gainNode) {
      const target = this.muted ? 0 : this.volume;
      this.gainNode.gain.setValueAtTime(target, this.ctx.currentTime);
    }
  }

  async play(fadeIn = false): Promise<void> {
    this.ensureAudioGraph();
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }

    if (this.ctx && this.gainNode) {
      const now = this.ctx.currentTime;
      const target = this.muted ? 0 : this.volume;
      this.gainNode.gain.cancelScheduledValues(now);
      if (fadeIn && this.crossfadeSec > 0) {
        const dur = Math.min(this.crossfadeSec * 0.65, 2.2);
        this.gainNode.gain.setValueAtTime(0.001, now);
        this.gainNode.gain.linearRampToValueAtTime(target, now + dur);
      } else {
        this.gainNode.gain.setTargetAtTime(target, now, 0.02);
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
    this.audio.pause();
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
      this.gainNode.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
    } else {
      this.audio.volume = target;
    }
  }

  getBassEnergy(): number {
    if (!this.analyser || this.audio.paused) return 0;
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
    if (!this.analyser || this.audio.paused) {
      return new Array<number>(count).fill(0);
    }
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

  private stopMonitor(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private startMonitor(): void {
    if (this.rafId !== null) return;
    if (this.audio.paused) return;
    if (typeof document !== 'undefined' && document.hidden) return;

    const tick = (now: number) => {
      this.rafId = null;

      if (this.audio.paused || (typeof document !== 'undefined' && document.hidden)) {
        return;
      }

      if (Number.isFinite(this.audio.currentTime)) {
        this.enforceLoopy(now);

        const posMs = this.audio.currentTime * 1000;

        // 20Hz (50ms) subscriber updates for silky lyrics/seekbar without 60fps React thrashing
        if (now - this.lastSubEmitAt >= 50) {
          this.lastSubEmitAt = now;
          this.timeSubscribers.forEach((fn) => fn(posMs));
        }

        // 4Hz (250ms) store updates
        if (now - this.lastStoreEmitAt >= 250) {
          this.lastStoreEmitAt = now;
          this.callbacks.onTimeUpdate?.(posMs, this.getDurationMs());
        }
      }

      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  private setupMediaSessionHandlers(): void {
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
