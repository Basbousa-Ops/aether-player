import { api, isTauriEnv } from './tauri';
import { powerManager } from './powerManager';

const SPOTIFY_SDK_URL = 'https://sdk.scdn.co/spotify-player.js';
const SDK_TIMEOUT_MS = 7000;
const PLAY_TIMEOUT_MS = 4500;

interface SpotifyPlaybackState {
  paused: boolean;
  position: number;
  duration: number;
  track_window?: {
    current_track?: {
      id?: string | null;
      uri?: string;
    } | null;
    previous_tracks?: Array<{ id?: string | null; uri?: string }>;
  };
}

interface SpotifyPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (event: string, cb: (payload: unknown) => void) => boolean;
  removeListener: (event: string, cb?: (payload: unknown) => void) => boolean;
  getCurrentState: () => Promise<SpotifyPlaybackState | null>;
  setName: (name: string) => Promise<void>;
  getVolume: () => Promise<number>;
  setVolume: (volume: number) => Promise<void>;
  activateElement?: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  togglePlay: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
}

interface SpotifySDKNamespace {
  Player: new (options: {
    name: string;
    getOAuthToken: (cb: (token: string) => void) => void;
    volume?: number;
  }) => SpotifyPlayerInstance;
}

declare global {
  interface Window {
    Spotify?: SpotifySDKNamespace;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

export interface SpotifyPlayerCallbacks {
  onTimeUpdate?: (positionMs: number, durationMs: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onEnded?: () => void;
  onError?: (reason: string) => void;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

class SpotifyWebPlayerController {
  private player: SpotifyPlayerInstance | null = null;
  private deviceId: string | null = null;
  private initPromise: Promise<string> | null = null;
  private sdkScriptPromise: Promise<void> | null = null;
  private unavailable = false;
  private unavailableReason: string | null = null;
  private callbacks: SpotifyPlayerCallbacks = {};
  private pollTimer: number | null = null;
  private pollIntervalMs = 0;
  private lastPlaying = false;
  private lastPositionMs = 0;
  private lastDurationMs = 0;
  private lastStateAt = 0;
  private activeSpotifyTrackId: string | null = null;
  private endedFiredForTrack: string | null = null;

  constructor() {
    powerManager.subscribe((st) => {
      if (!this.lastPlaying) return;
      if (!st.sleeping) {
        const elapsed = Math.max(0, performance.now() - this.lastStateAt);
        const estPos = Math.min(
          this.lastDurationMs > 0 ? this.lastDurationMs : Infinity,
          this.lastPositionMs + elapsed
        );
        this.callbacks.onTimeUpdate?.(estPos, this.lastDurationMs);
      }
      if (this.pollTimer !== null) {
        this.startPositionPolling();
      }
    });
  }

  setCallbacks(cb: SpotifyPlayerCallbacks): void {
    this.callbacks = { ...this.callbacks, ...cb };
  }

  isUnavailable(): boolean {
    return this.unavailable;
  }

  getUnavailableReason(): string | null {
    return this.unavailableReason;
  }

  resetUnavailable(): void {
    this.unavailable = false;
    this.unavailableReason = null;
  }

  private markUnavailable(reason: string): void {
    this.unavailable = true;
    this.unavailableReason = reason;
    this.stopPositionPolling();
    if (this.player) {
      try {
        this.player.disconnect();
      } catch {
        // ignore
      }
      this.player = null;
    }
    this.deviceId = null;
    this.initPromise = null;
    this.callbacks.onError?.(reason);
  }

  private loadSdkScript(): Promise<void> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return Promise.reject(new Error('Window unavailable'));
    }
    if (window.Spotify?.Player) {
      return Promise.resolve();
    }
    if (this.sdkScriptPromise) {
      return this.sdkScriptPromise;
    }

    this.sdkScriptPromise = withTimeout(
      new Promise<void>((resolve, reject) => {
        const prevReady = window.onSpotifyWebPlaybackSDKReady;
        window.onSpotifyWebPlaybackSDKReady = () => {
          prevReady?.();
          resolve();
        };

        const existing = document.querySelector<HTMLScriptElement>(
          `script[src="${SPOTIFY_SDK_URL}"]`
        );
        if (existing) {
          if (window.Spotify?.Player) {
            resolve();
          }
          return;
        }

        const script = document.createElement('script');
        script.src = SPOTIFY_SDK_URL;
        script.async = true;
        script.onerror = () => {
          this.sdkScriptPromise = null;
          reject(new Error('Failed to load Spotify Web Playback SDK script'));
        };
        document.head.appendChild(script);
      }),
      SDK_TIMEOUT_MS,
      'Spotify SDK script load'
    ).catch((err) => {
      this.sdkScriptPromise = null;
      throw err;
    });

    return this.sdkScriptPromise;
  }

  private async ensureReady(initialVolume = 0.85): Promise<string> {
    if (this.unavailable) {
      throw new Error(this.unavailableReason || 'Spotify SDK unavailable');
    }
    if (this.deviceId && this.player) {
      return this.deviceId;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      await this.loadSdkScript();
      if (!window.Spotify?.Player) {
        throw new Error('Spotify.Player constructor not available');
      }

      const deviceId = await withTimeout(
        new Promise<string>((resolve, reject) => {
          let settled = false;
          const fail = (reason: string, permanent = false) => {
            if (!settled) {
              settled = true;
              reject(new Error(reason));
            }
            if (permanent) {
              this.markUnavailable(reason);
            } else {
              this.deviceId = null;
              this.initPromise = null;
            }
          };

          const player = new window.Spotify!.Player({
            name: 'Aether Player',
            getOAuthToken: (cb) => {
              void api
                .spotifyGetAccessToken()
                .then((token) => {
                  if (token) {
                    cb(token);
                  } else {
                    fail('No valid Spotify access token');
                  }
                })
                .catch((err) => {
                  fail(err instanceof Error ? err.message : 'Failed to fetch Spotify token');
                });
            },
            volume: Math.max(0, Math.min(1, initialVolume)),
          });

          this.player = player;

          player.addListener('ready', (payload) => {
            const devId = (payload as { device_id?: string })?.device_id;
            if (devId) {
              this.deviceId = devId;
              if (!settled) {
                settled = true;
                resolve(devId);
              }
            }
          });

          player.addListener('not_ready', () => {
            this.deviceId = null;
          });

          player.addListener('initialization_error', (payload) => {
            const msg = (payload as { message?: string })?.message || 'initialization_error';
            fail(`initialization_error: ${msg}`, true);
          });

          player.addListener('authentication_error', (payload) => {
            const msg = (payload as { message?: string })?.message || 'authentication_error';
            fail(`authentication_error: ${msg}`, false);
          });

          player.addListener('account_error', (payload) => {
            const msg = (payload as { message?: string })?.message || 'account_error';
            fail(`account_error: ${msg}`, true);
          });

          player.addListener('playback_error', (payload) => {
            const msg = (payload as { message?: string })?.message || 'playback_error';
            fail(`playback_error: ${msg}`, false);
          });

          player.addListener('player_state_changed', (payload) => {
            const state = payload as SpotifyPlaybackState | null;
            if (!state) return;

            const playing = !state.paused;
            const posMs = state.position ?? 0;
            const durMs = state.duration ?? 0;
            const prevPlaying = this.lastPlaying;
            const prevPos = this.lastPositionMs;
            const prevDur = this.lastDurationMs;

            this.lastPlaying = playing;
            this.lastPositionMs = posMs;
            this.lastDurationMs = durMs;
            this.lastStateAt = performance.now();

            if (playing) {
              this.startPositionPolling();
            } else {
              this.stopPositionPolling();
            }

            if (playing !== prevPlaying) {
              this.callbacks.onPlayingChange?.(playing);
            }
            this.callbacks.onTimeUpdate?.(posMs, durMs);

            // Detect natural track end: paused at position 0 after having played near end
            const activeId = this.activeSpotifyTrackId;
            if (
              activeId &&
              this.endedFiredForTrack !== activeId &&
              state.paused &&
              posMs === 0 &&
              prevPlaying &&
              prevDur > 3000 &&
              prevPos > prevDur - 5000
            ) {
              this.endedFiredForTrack = activeId;
              this.callbacks.onEnded?.();
            }
          });

          void player.connect().then((ok) => {
            if (!ok) {
              fail('Spotify.Player.connect() returned false');
            }
          });
        }),
        SDK_TIMEOUT_MS,
        'Spotify SDK ready'
      );

      return deviceId;
    })().catch((err) => {
      this.initPromise = null;
      this.deviceId = null;
      throw err;
    });

    return this.initPromise;
  }

  private startPositionPolling(): void {
    const desiredMs = powerManager.isSleeping() ? 2000 : 250;
    if (this.pollTimer !== null) {
      if (this.pollIntervalMs === desiredMs) return;
      this.stopPositionPolling();
    }
    this.pollIntervalMs = desiredMs;
    this.pollTimer = window.setInterval(() => {
      if (!this.lastPlaying) return;
      const elapsed = Math.max(0, performance.now() - this.lastStateAt);
      const estPos = Math.min(
        this.lastDurationMs > 0 ? this.lastDurationMs : Infinity,
        this.lastPositionMs + elapsed
      );
      this.callbacks.onTimeUpdate?.(estPos, this.lastDurationMs);
    }, desiredMs);
  }

  private stopPositionPolling(): void {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.pollIntervalMs = 0;
  }

  prewarm(volume = 0.85): void {
    if (this.unavailable || this.deviceId || this.initPromise) return;
    void this.ensureReady(volume).catch(() => {});
  }

  async playTrack(spotifyId: string, volume = 0.85): Promise<void> {
    if (this.unavailable) {
      throw new Error(this.unavailableReason || 'Spotify SDK unavailable');
    }

    const deviceId = await this.ensureReady(volume);
    try {
      await this.player?.activateElement?.();
    } catch {
      // ignore activateElement errors
    }
    this.activeSpotifyTrackId = spotifyId;
    this.endedFiredForTrack = null;

    const uri = spotifyId.startsWith('spotify:track:')
      ? spotifyId
      : `spotify:track:${spotifyId}`;

    if (isTauriEnv()) {
      await withTimeout(
        api.spotifyPlayTrack(deviceId, uri),
        PLAY_TIMEOUT_MS + 2500,
        'Spotify play API'
      );
    } else {
      const token = await api.spotifyGetAccessToken();
      if (!token) {
        throw new Error('No valid Spotify access token');
      }
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), PLAY_TIMEOUT_MS);
      try {
        const res = await fetch(
          `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(deviceId)}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ uris: [uri] }),
            signal: controller.signal,
          }
        );
        if (!res.ok && res.status !== 204) {
          const body = await res.text().catch(() => '');
          throw new Error(`Spotify play API HTTP ${res.status}${body ? `: ${body.slice(0, 120)}` : ''}`);
        }
      } finally {
        window.clearTimeout(timer);
      }
    }

    this.lastPlaying = true;
    this.lastPositionMs = 0;
    this.lastStateAt = performance.now();
    this.startPositionPolling();
    this.callbacks.onPlayingChange?.(true);
  }

  async pause(): Promise<void> {
    this.stopPositionPolling();
    this.lastPlaying = false;
    if (!this.player) return;
    try {
      await this.player.pause();
    } catch {
      // ignore
    }
  }

  async resume(): Promise<void> {
    if (!this.player) return;
    await this.player.resume();
    this.lastPlaying = true;
    this.lastStateAt = performance.now();
    this.startPositionPolling();
  }

  async seek(positionMs: number): Promise<void> {
    const clamped = Math.max(0, Math.round(positionMs));
    this.lastPositionMs = clamped;
    this.lastStateAt = performance.now();
    if (!this.player) return;
    try {
      await this.player.seek(clamped);
    } catch {
      // ignore
    }
  }

  async setVolume(volume: number): Promise<void> {
    if (!this.player) return;
    try {
      await this.player.setVolume(Math.max(0, Math.min(1, volume)));
    } catch {
      // ignore
    }
  }

  disconnect(): void {
    this.stopPositionPolling();
    this.lastPlaying = false;
    this.activeSpotifyTrackId = null;
    this.endedFiredForTrack = null;
    if (this.player) {
      try {
        this.player.disconnect();
      } catch {
        // ignore
      }
      this.player = null;
    }
    this.deviceId = null;
    this.initPromise = null;
  }
}

export const spotifyPlayer = new SpotifyWebPlayerController();
