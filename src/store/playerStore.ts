import { create } from 'zustand';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { api, isTauriEnv } from '../lib/tauri';
import { audioEngine, EQ_PRESETS } from '../lib/audioEngine';
import { extractColorsFromImage } from '../lib/format';
import {
  applyGlassPrefsToDom,
  DEFAULT_GLASS_PREFS,
  loadGlassPrefs,
  normalizeGlassPrefs,
  saveAndApplyGlassPrefs,
  type GlassPrefs,
} from '../lib/themes';
import type {
  AppInfo,
  AudioFxMode,
  BlockedArtist,
  CinemaStyle,
  CustomEqPreset,
  FeedSourceFilter,
  HomeSection,
  InterfaceTheme,
  ListeningStats,
  LoopyConfig,
  LyricsData,
  PlayerSyncState,
  Playlist,
  RepeatMode,
  SpotifyArtistDetail,
  SpotifyAuthStatus,
  StreamResolution,
  Track,
  YtmAuthStatus,
} from '../types/aether';

export type ActiveView =
  | 'home'
  | 'search'
  | 'lyrics'
  | 'library'
  | 'liked'
  | 'local'
  | 'playlist'
  | 'artist'
  | 'recents'
  | 'themes'
  | 'stats'
  | 'settings';

export interface NavEntry {
  view: ActiveView;
  playlistId?: string | null;
  artistUri?: string | null;
}

export type ToastType = 'info' | 'success' | 'error';

interface PlayerStoreState {
  initialized: boolean;
  appInfo: AppInfo | null;
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  isLoadingStream: boolean;
  streamError: string | null;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  preservesPitch: boolean;
  repeatMode: RepeatMode;
  shuffle: boolean;
  lyrics: LyricsData | null;
  lyricsLoading: boolean;
  loopy: LoopyConfig | null;
  accentColor: string;
  secondaryColor: string;
  activeView: ActiveView;
  selectedPlaylistId: string | null;
  previewPlaylist: Playlist | null;
  activeArtist: SpotifyArtistDetail | null;
  artistLoading: boolean;
  savingPlaylistId: string | null;
  cinemaOpen: boolean;
  cinemaStyle: CinemaStyle;
  eqOpen: boolean;
  queueOpen: boolean;
  quickSearchOpen: boolean;
  swapSourceTrack: Track | null;
  interfaceTheme: InterfaceTheme;
  glassPrefs: GlassPrefs;
  navHistory: NavEntry[];
  navIndex: number;
  canGoBack: boolean;
  canGoForward: boolean;
  eqEnabled: boolean;
  eqMode: 'basic' | 'pro';
  autoPreamp: boolean;
  audioFx: AudioFxMode;
  auto8dSpeed: boolean;
  eqPreset: string;
  eqBands: number[];
  customEqPresets: CustomEqPreset[];
  lastStreamResolution: StreamResolution | null;
  blockedArtists: BlockedArtist[];
  localFolders: string[];
  localTracks: Track[];
  localFilesLoading: boolean;
  crossfadeSec: number;
  sleepTimerEndsAt: number | null;
  playlists: Playlist[];
  favorites: Track[];
  homeSections: HomeSection[];
  homeLoading: boolean;
  stats: ListeningStats | null;
  statsLoading: boolean;
  feedSource: FeedSourceFilter;
  searchQuery: string;
  spotifyStatus: SpotifyAuthStatus | null;
  ytmStatus: YtmAuthStatus | null;
  isSyncingAccounts: boolean;
  discordRpcEnabled: boolean;
  toastMessage: string | null;
  toastType: ToastType;
  miniplayerOpen: boolean;
  isImporting: boolean;
  openingEntityUri: string | null;
  browserConnectOpen: boolean;
  extensionPath: string | null;

  // Actions
  init: () => Promise<void>;
  refreshHome: (sourceOverride?: FeedSourceFilter) => Promise<void>;
  refreshLibrary: () => Promise<void>;
  refreshStats: () => Promise<void>;
  refreshSpotifyStatus: () => Promise<void>;
  refreshYtmStatus: () => Promise<void>;

  setFeedSource: (source: FeedSourceFilter) => Promise<void>;
  setSearchQuery: (q: string) => void;
  navigateToSearch: (q: string) => void;
  loginYtm: () => Promise<void>;
  disconnectYtm: () => Promise<void>;
  loginSpotify: () => Promise<void>;
  disconnectSpotify: () => Promise<void>;
  syncAllAccounts: (silent?: boolean) => Promise<void>;
  openSpotifyEntity: (uri: string) => Promise<Playlist | null>;
  previewSpotifyEntity: (uri: string) => Promise<Playlist | null>;
  openSpotifyArtist: (uri: string) => Promise<SpotifyArtistDetail | null>;
  savePlaylistToLibrary: (playlist: Playlist) => Promise<Playlist | null>;
  openBrowserConnectModal: () => void;
  closeBrowserConnectModal: () => void;
  launchBrowserConnect: () => Promise<string | null>;
  openExtensionFolder: () => Promise<void>;

  playTrack: (track: Track, newQueue?: Track[], startIndex?: number) => Promise<void>;
  playQueueIndex: (index: number) => Promise<void>;
  addToQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  clearUpcomingQueue: () => void;

  togglePlay: () => Promise<void>;
  nextTrack: () => Promise<void>;
  prevTrack: () => Promise<void>;
  seekTo: (ms: number) => void;
  setRepeatMode: (mode: RepeatMode) => void;
  cycleRepeatMode: () => void;
  toggleShuffle: () => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  setPreservesPitch: (preserve: boolean) => void;
  resetPlaybackSpeed: () => void;

  updateLoopy: (partial: Partial<LoopyConfig>) => Promise<void>;
  clearLoopy: () => Promise<void>;
  adjustLyricsOffset: (deltaMs: number) => Promise<void>;
  resetLyricsOffset: () => Promise<void>;
  refreshLyrics: () => Promise<void>;
  swapAudioSource: (track: Track, newYtmTrack: Track) => Promise<void>;

  importSpotifyUrl: (url: string) => Promise<Playlist | null>;
  importYtmPlaylist: (url: string) => Promise<Playlist | null>;

  toggleFavorite: (track: Track) => Promise<void>;
  isFavorite: (trackId: string) => boolean;
  createPlaylist: (name: string, description?: string) => Promise<Playlist | null>;
  deletePlaylist: (playlistId: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;

  setActiveView: (view: ActiveView) => void;
  openPlaylist: (playlistId: string) => void;
  goBack: () => void;
  goForward: () => void;
  setCinemaOpen: (open: boolean) => void;
  setCinemaStyle: (style: CinemaStyle) => void;
  setEqOpen: (open: boolean) => void;
  setQueueOpen: (open: boolean) => void;
  setQuickSearchOpen: (open: boolean) => void;
  setSwapSourceTrack: (track: Track | null) => void;

  setInterfaceTheme: (theme: InterfaceTheme) => void;
  toggleInterfaceTheme: () => void;
  updateGlassPrefs: (patch: Partial<GlassPrefs>) => void;
  resetGlassPrefs: () => void;
  setEqEnabled: (enabled: boolean) => void;
  setEqMode: (mode: 'basic' | 'pro') => void;
  setAutoPreamp: (enabled: boolean) => void;
  setAudioFx: (fx: AudioFxMode) => void;
  setAuto8dSpeed: (enabled: boolean) => void;
  setEqBand: (index: number, gain: number) => void;
  applyEqPreset: (presetName: string) => void;
  saveCustomEqPreset: (name: string) => Promise<void>;
  deleteCustomEqPreset: (name: string) => Promise<void>;
  applyCustomEqPreset: (preset: CustomEqPreset) => void;
  isArtistBlocked: (artistName: string) => boolean;
  toggleBlockArtist: (artistName: string) => Promise<void>;
  refreshLocalFiles: () => Promise<void>;
  addLocalFolder: (path: string) => Promise<void>;
  removeLocalFolder: (path: string) => Promise<void>;
  setCrossfadeSec: (sec: number) => void;
  setSleepTimer: (minutes: number | null) => void;
  setDiscordRpcEnabled: (enabled: boolean) => void;
  toggleMiniplayer: () => Promise<void>;

  showToast: (message: string, type?: ToastType) => void;
  clearToast: () => void;
}

let playRequestId = 0;
let homeRequestId = 0;
let inFlightHomePromise: Promise<void> | null = null;
const inFlightPreviewPromises = new Map<string, Promise<Playlist | null>>();
let inFlightSyncPromise: Promise<void> | null = null;
let lastBroadcastAt = 0;

function normalizeArtistKey(artistName: string): string {
  return artistName.split(',')[0].trim().toLowerCase();
}

function pushNavHistory(
  state: Pick<PlayerStoreState, 'navHistory' | 'navIndex'>,
  entry: NavEntry
): { navHistory: NavEntry[]; navIndex: number; canGoBack: boolean; canGoForward: boolean } {
  const current = state.navHistory[state.navIndex];
  if (
    current &&
    current.view === entry.view &&
    (current.playlistId ?? null) === (entry.playlistId ?? null) &&
    (current.artistUri ?? null) === (entry.artistUri ?? null)
  ) {
    return {
      navHistory: state.navHistory,
      navIndex: state.navIndex,
      canGoBack: state.navIndex > 0,
      canGoForward: state.navIndex < state.navHistory.length - 1,
    };
  }
  const truncated = state.navHistory.slice(0, state.navIndex + 1);
  const nextHistory = [...truncated, entry].slice(-50);
  const nextIndex = nextHistory.length - 1;
  return {
    navHistory: nextHistory,
    navIndex: nextIndex,
    canGoBack: nextIndex > 0,
    canGoForward: false,
  };
}
let toastTimer: number | null = null;
let sleepInterval: number | null = null;
let unlistenMiniplayer: (() => void) | null = null;
let unlistenAuth: (() => void) | null = null;
let keydownBound = false;

let playTracker: {
  track: Track | null;
  startedAt: number;
  accumulatedMs: number;
  lastTickAt: number;
  recorded: boolean;
} = {
  track: null,
  startedAt: 0,
  accumulatedMs: 0,
  lastTickAt: 0,
  recorded: false,
};

function applyAccentCssVars(accent: string, secondary: string) {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--aether-accent', accent);
  document.documentElement.style.setProperty('--aether-secondary', secondary);
}

function applyThemeAttribute(theme: InterfaceTheme) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
}

function buildSyncState(state: PlayerStoreState): PlayerSyncState {
  return {
    track: state.currentTrack,
    is_playing: state.isPlaying,
    position_ms: Math.round(state.positionMs),
    duration_ms: Math.round(state.durationMs),
    repeat_mode: state.repeatMode,
    shuffle: state.shuffle,
    volume: state.muted ? 0 : state.volume,
    lyrics: state.lyrics,
    loopy: state.loopy,
    accent_color: state.accentColor,
    secondary_color: state.secondaryColor,
  };
}

function broadcastState(state: PlayerStoreState, force = false) {
  if (!isTauriEnv()) return;
  const now = performance.now();
  if (!force && now - lastBroadcastAt < 250) return;
  lastBroadcastAt = now;
  void api.broadcastPlayerState(buildSyncState(state)).catch(() => {});
}

function syncDiscordRpc(state: PlayerStoreState) {
  if (!isTauriEnv() || !state.discordRpcEnabled) return;
  void api
    .updateDiscordRpc(state.currentTrack, state.isPlaying, Math.round(state.positionMs))
    .catch(() => {});
}

function flushPlayRecord(minMs = 15000) {
  if (!isTauriEnv()) return;
  if (playTracker.track && !playTracker.recorded && playTracker.accumulatedMs >= minMs) {
    playTracker.recorded = true;
    const track = playTracker.track;
    const listenedMs = Math.round(playTracker.accumulatedMs);
    void api.recordPlay(track, listenedMs).catch(() => {});
  }
}

function persistEq(enabled: boolean, preset: string, bands: number[]) {
  if (!isTauriEnv()) return;
  void api
    .setSetting('eq', JSON.stringify({ enabled, preset, bands }))
    .catch(() => {});
}

export const usePlayerStore = create<PlayerStoreState>((set, get) => ({
  initialized: false,
  appInfo: null,
  currentTrack: null,
  queue: [],
  queueIndex: -1,
  isPlaying: false,
  isLoadingStream: false,
  streamError: null,
  positionMs: 0,
  durationMs: 0,
  volume: 0.85,
  muted: false,
  playbackRate: 1.0,
  preservesPitch: true,
  repeatMode: 'off',
  shuffle: false,
  lyrics: null,
  lyricsLoading: false,
  loopy: null,
  accentColor: '#7c6cff',
  secondaryColor: '#38bdf8',
  activeView: 'home',
  selectedPlaylistId: null,
  previewPlaylist: null,
  activeArtist: null,
  artistLoading: false,
  savingPlaylistId: null,
  cinemaOpen: false,
  cinemaStyle: 'lyric-focus',
  eqOpen: false,
  queueOpen: false,
  quickSearchOpen: false,
  swapSourceTrack: null,
  interfaceTheme: 'liquid-glass',
  glassPrefs: loadGlassPrefs(),
  navHistory: [{ view: 'home' }],
  navIndex: 0,
  canGoBack: false,
  canGoForward: false,
  eqEnabled: false,
  eqMode: 'pro',
  autoPreamp: false,
  audioFx: 'none',
  auto8dSpeed: false,
  eqPreset: 'Flat',
  eqBands: [...EQ_PRESETS.Flat],
  customEqPresets: [],
  lastStreamResolution: null,
  blockedArtists: [],
  localFolders: [],
  localTracks: [],
  localFilesLoading: false,
  crossfadeSec: 0,
  sleepTimerEndsAt: null,
  playlists: [],
  favorites: [],
  homeSections: [],
  homeLoading: false,
  stats: null,
  statsLoading: false,
  feedSource: 'spotify',
  searchQuery: '',
  spotifyStatus: null,
  ytmStatus: null,
  isSyncingAccounts: false,
  discordRpcEnabled: true,
  toastMessage: null,
  toastType: 'info',
  miniplayerOpen: false,
  isImporting: false,
  openingEntityUri: null,
  browserConnectOpen: false,
  extensionPath: null,

  init: async () => {
    if (get().initialized) return;
    set({ initialized: true });
    applyAccentCssVars(get().accentColor, get().secondaryColor);
    applyThemeAttribute(get().interfaceTheme);
    applyGlassPrefsToDom(get().glassPrefs);

    audioEngine.setCallbacks({
      onTimeUpdate: (posMs, durMs) => {
        const prev = get();
        const nextDur = durMs > 0 ? durMs : prev.durationMs;
        set({ positionMs: posMs, durationMs: nextDur });

        if (prev.isPlaying && playTracker.track) {
          const now = Date.now();
          const delta = Math.min(1000, Math.max(0, now - playTracker.lastTickAt));
          playTracker.lastTickAt = now;
          playTracker.accumulatedMs += delta;
          if (!playTracker.recorded && playTracker.accumulatedMs >= 20000) {
            flushPlayRecord(20000);
          }
        }

        const current = get();
        broadcastState(current, false);
        audioEngine.updateMediaSession(
          current.currentTrack,
          current.isPlaying,
          posMs,
          nextDur
        );
      },
      onLoadedMetadata: (durMs) => {
        if (durMs > 0) {
          set({ durationMs: durMs });
          broadcastState(get(), true);
        }
      },
      onPlayingChange: (playing) => {
        playTracker.lastTickAt = Date.now();
        set({ isPlaying: playing });
        const st = get();
        audioEngine.updateMediaSession(
          st.currentTrack,
          playing,
          st.positionMs,
          st.durationMs
        );
        broadcastState(st, true);
        syncDiscordRpc(st);
      },
      onEnded: () => {
        const st = get();
        flushPlayRecord(10000);
        if (st.repeatMode === 'one' && st.currentTrack) {
          audioEngine.seek(0);
          void audioEngine.play().catch(() => {});
          return;
        }
        void get().nextTrack();
      },
      onError: (message) => {
        set({ isLoadingStream: false, streamError: message, isPlaying: false });
        get().showToast(message, 'error');
      },
      onMediaNext: () => {
        void get().nextTrack();
      },
      onMediaPrev: () => {
        void get().prevTrack();
      },
    });

    if (!keydownBound && typeof window !== 'undefined') {
      keydownBound = true;
      window.addEventListener('keydown', (e) => {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target != null &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable);

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          set((s) => ({ quickSearchOpen: !s.quickSearchOpen }));
          return;
        }

        if (e.key === 'Escape') {
          const st = get();
          if (st.quickSearchOpen) set({ quickSearchOpen: false });
          else if (st.browserConnectOpen) set({ browserConnectOpen: false });
          else if (st.swapSourceTrack) set({ swapSourceTrack: null });
          else if (st.eqOpen) set({ eqOpen: false });
          else if (st.queueOpen) set({ queueOpen: false });
          else if (st.cinemaOpen) set({ cinemaOpen: false });
          return;
        }

        if (isTyping) return;

        if (e.altKey && e.key === 'ArrowLeft') {
          e.preventDefault();
          get().goBack();
          return;
        }
        if (e.altKey && e.key === 'ArrowRight') {
          e.preventDefault();
          get().goForward();
          return;
        }

        if (e.code === 'Space') {
          e.preventDefault();
          void get().togglePlay();
        } else if (e.key === 'ArrowRight' && !e.altKey && !e.ctrlKey) {
          e.preventDefault();
          const st = get();
          st.seekTo(Math.min(st.durationMs, st.positionMs + 5000));
        } else if (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey) {
          e.preventDefault();
          const st = get();
          st.seekTo(Math.max(0, st.positionMs - 5000));
        } else if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey) {
          get().toggleMute();
        } else if (e.key.toLowerCase() === 'l' && !e.ctrlKey && !e.metaKey) {
          set((s) => ({
            activeView: s.activeView === 'lyrics' ? 'home' : 'lyrics',
          }));
        } else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) {
          if (get().currentTrack) {
            set((s) => ({ cinemaOpen: !s.cinemaOpen }));
          }
        }
      });
    }

    if (sleepInterval === null && typeof window !== 'undefined') {
      sleepInterval = window.setInterval(() => {
        const endsAt = get().sleepTimerEndsAt;
        if (endsAt != null && Date.now() >= endsAt) {
          audioEngine.pause();
          set({ sleepTimerEndsAt: null, isPlaying: false });
          get().showToast('Sleep timer ended — playback paused', 'info');
        }
      }, 1000);
    }

    if (!isTauriEnv()) return;

    // Listen to Miniplayer commands
    try {
      if (unlistenMiniplayer) unlistenMiniplayer();
      unlistenMiniplayer = await listen<{ action?: string; payload?: unknown } | string>(
        'aether://miniplayer-cmd',
        (event) => {
          const raw = event.payload;
          const action = typeof raw === 'string' ? raw : raw?.action;
          const payload = typeof raw === 'string' ? null : raw?.payload;

          switch (action) {
            case 'toggle':
              void get().togglePlay();
              break;
            case 'next':
              void get().nextTrack();
              break;
            case 'prev':
              void get().prevTrack();
              break;
            case 'repeat':
              get().cycleRepeatMode();
              break;
            case 'seek': {
              let ms: number | null = null;
              if (typeof payload === 'number') {
                ms = payload;
              } else if (payload && typeof payload === 'object') {
                const p = payload as { position_ms?: number; ms?: number; sec?: number };
                if (typeof p.position_ms === 'number') ms = p.position_ms;
                else if (typeof p.ms === 'number') ms = p.ms;
                else if (typeof p.sec === 'number') ms = p.sec * 1000;
              }
              if (ms != null) get().seekTo(ms);
              break;
            }
            case 'open-main': {
              try {
                const win = getCurrentWindow();
                void win.show();
                void win.unminimize();
                void win.setFocus();
              } catch {
                // ignore
              }
              break;
            }
            default:
              break;
          }
        }
      );
    } catch {
      // ignore outside Tauri
    }

    // Listen to Google / Spotify Auth Completion events
    try {
      if (unlistenAuth) unlistenAuth();
      unlistenAuth = await listen<{ provider?: 'ytm' | 'spotify'; connected?: boolean }>(
        'aether://auth-updated',
        (event) => {
          const { provider, connected } = event.payload ?? {};
          void (async () => {
            await Promise.allSettled([
              get().refreshYtmStatus(),
              get().refreshSpotifyStatus(),
            ]);

            if (connected) {
              const label =
                provider === 'spotify'
                  ? 'Spotify'
                  : provider === 'ytm'
                    ? 'YouTube Music'
                    : 'your account';
              get().showToast(`Signed in to ${label} — syncing your library…`, 'info');
              await get().syncAllAccounts(false);
            } else {
              await Promise.allSettled([
                get().refreshLibrary(),
                get().refreshHome(),
              ]);
            }
          })();
        }
      );
    } catch {
      // ignore outside Tauri
    }

    // Load saved feed_source before unifiedHome so we fetch the user's preferred feed immediately
    let savedFeed: FeedSourceFilter = 'mixed';
    try {
      const f = await api.getSetting('feed_source');
      if (f === 'mixed' || f === 'spotify' || f === 'ytm') {
        savedFeed = f;
        set({ feedSource: f });
      }
    } catch {
      // default mixed
    }

    set({ homeLoading: true });
    await Promise.allSettled([
      api.getAppInfo().then((appInfo) => set({ appInfo })),
      api.getPlaylists().then((playlists) => set({ playlists })),
      api.getFavorites().then((favorites) => set({ favorites })),
      api.spotifyGetStatus().then((spotifyStatus) => set({ spotifyStatus })),
      api.ytmGetStatus().then((ytmStatus) => set({ ytmStatus })),
      api.getStats().then((stats) => set({ stats })),
      api
        .unifiedHome(savedFeed)
        .then((homeSections) => set({ homeSections, homeLoading: false }))
        .catch(() => set({ homeLoading: false })),
      api.getSetting('theme').then(() => {
        set({ interfaceTheme: 'liquid-glass' });
        applyThemeAttribute('liquid-glass');
      }),
      api.getSetting('overglow_glass_prefs').then((raw) => {
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw) as Partial<GlassPrefs>;
          const normalized = normalizeGlassPrefs(parsed);
          set({ glassPrefs: normalized });
          saveAndApplyGlassPrefs(normalized);
        } catch {
          // ignore
        }
      }),
      api.getBlockedArtists().then((blockedArtists) => set({ blockedArtists })),
      api.getCustomEqPresets().then((customEqPresets) => set({ customEqPresets })),
      api.getLocalFolders().then((localFolders) => set({ localFolders })),
      api.scanLocalFiles().then((localTracks) => set({ localTracks })),
      api.getSetting('eq').then((raw) => {
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw) as {
            enabled?: boolean;
            preset?: string;
            bands?: number[];
          };
          const bands =
            Array.isArray(parsed.bands) && (parsed.bands.length === 10 || parsed.bands.length === 12)
              ? parsed.bands
              : [...EQ_PRESETS.Flat];
          const enabled = Boolean(parsed.enabled);
          const preset = parsed.preset || 'Custom';
          set({ eqEnabled: enabled, eqPreset: preset, eqBands: bands });
          audioEngine.setEqBands(bands, enabled);
        } catch {
          // ignore
        }
      }),
      api.getSetting('crossfade').then((val) => {
        if (val != null) {
          const sec = Number(val);
          if (Number.isFinite(sec)) {
            set({ crossfadeSec: sec });
            audioEngine.setCrossfadeSec(sec);
          }
        }
      }),
      api.getSetting('discord_rpc').then((val) => {
        if (val != null) {
          set({ discordRpcEnabled: val !== 'false' });
        }
      }),
      api.getSetting('volume').then((val) => {
        if (val != null) {
          const v = Number(val);
          if (Number.isFinite(v) && v >= 0 && v <= 1) {
            set({ volume: v });
            audioEngine.setVolume(v);
          }
        }
      }),
      api.getSetting('playback_rate').then((val) => {
        if (val != null) {
          const r = Number(val);
          if (Number.isFinite(r) && r >= 0.5 && r <= 2.0) {
            set({ playbackRate: r });
            audioEngine.setPlaybackRate(r);
          }
        }
      }),
      api.getSetting('preserves_pitch').then((val) => {
        if (val != null) {
          const preserve = val !== 'false';
          set({ preservesPitch: preserve });
          audioEngine.setPreservesPitch(preserve);
        }
      }),
    ]);

    broadcastState(get(), true);
  },

  setSearchQuery: (q) => set({ searchQuery: q }),

  navigateToSearch: (q) => {
    set((st) => ({
      searchQuery: q.trim(),
      activeView: 'search',
      quickSearchOpen: false,
      ...pushNavHistory(st, { view: 'search' }),
    }));
  },

  refreshHome: async (_sourceOverride) => {
    if (!isTauriEnv()) return;
    if (inFlightHomePromise) return inFlightHomePromise;
    const reqId = ++homeRequestId;
    set({ homeLoading: true });
    const task = (async () => {
      try {
        const homeSections = await api.unifiedHome('spotify');
        if (reqId !== homeRequestId) return;
        set({ homeSections, homeLoading: false });
      } catch {
        if (reqId !== homeRequestId) return;
        set({ homeLoading: false });
      } finally {
        inFlightHomePromise = null;
      }
    })();
    inFlightHomePromise = task;
    return task;
  },

  refreshLibrary: async () => {
    if (!isTauriEnv()) return;
    const [plRes, favRes] = await Promise.allSettled([
      api.getPlaylists(),
      api.getFavorites(),
    ]);
    if (plRes.status === 'fulfilled') set({ playlists: plRes.value });
    if (favRes.status === 'fulfilled') set({ favorites: favRes.value });
  },

  refreshStats: async () => {
    if (!isTauriEnv()) return;
    set({ statsLoading: true });
    try {
      const stats = await api.getStats();
      set({ stats, statsLoading: false });
    } catch {
      set({ statsLoading: false });
    }
  },

  refreshSpotifyStatus: async () => {
    if (!isTauriEnv()) return;
    try {
      const spotifyStatus = await api.spotifyGetStatus();
      set({ spotifyStatus });
    } catch {
      // ignore
    }
  },

  refreshYtmStatus: async () => {
    if (!isTauriEnv()) return;
    try {
      const ytmStatus = await api.ytmGetStatus();
      set({ ytmStatus });
    } catch {
      // ignore
    }
  },

  setFeedSource: async (source) => {
    set({ feedSource: source });
    if (isTauriEnv()) {
      void api.setSetting('feed_source', source).catch(() => {});
      await get().refreshHome(source);
    }
  },

  loginYtm: async () => {
    if (!isTauriEnv()) return;
    try {
      await api.ytmLoginWindow();
      get().showToast(
        'Sign in with your Google account in the popup window',
        'info'
      );
    } catch (err) {
      get().showToast(
        `Could not open Google sign-in: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  disconnectYtm: async () => {
    if (!isTauriEnv()) return;
    try {
      await api.ytmDisconnect();
      await Promise.allSettled([
        get().refreshYtmStatus(),
        get().refreshLibrary(),
        get().refreshHome(),
      ]);
      get().showToast('Signed out of YouTube Music', 'info');
    } catch (err) {
      get().showToast(
        `Could not sign out of YouTube Music: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  loginSpotify: async () => {
    if (!isTauriEnv()) return;
    try {
      await api.spotifyLoginWindow();
      get().showToast('Sign in to Spotify in the popup window', 'info');
    } catch (err) {
      get().showToast(
        `Could not open Spotify sign-in: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  disconnectSpotify: async () => {
    if (!isTauriEnv()) return;
    try {
      await api.spotifyDisconnect();
      await Promise.allSettled([
        get().refreshSpotifyStatus(),
        get().refreshLibrary(),
        get().refreshHome(),
      ]);
      get().showToast('Signed out of Spotify', 'info');
    } catch (err) {
      get().showToast(
        `Could not sign out of Spotify: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  syncAllAccounts: async (silent = false) => {
    if (!isTauriEnv()) return;
    if (inFlightSyncPromise) return inFlightSyncPromise;
    set({ isSyncingAccounts: true });
    const task = (async () => {
      try {
        await api.syncAllAccounts();
        await Promise.allSettled([
          get().refreshSpotifyStatus(),
          get().refreshYtmStatus(),
          get().refreshLibrary(),
          get().refreshHome(),
        ]);
        if (!silent) {
          get().showToast('Synced your Liked Songs, Playlists & Home feed!', 'success');
        }
      } catch (err) {
        if (!silent) {
          get().showToast(
            `Sync failed: ${err instanceof Error ? err.message : String(err)}`,
            'error'
          );
        }
      } finally {
        set({ isSyncingAccounts: false });
        inFlightSyncPromise = null;
      }
    })();
    inFlightSyncPromise = task;
    return task;
  },

  openSpotifyEntity: async (uri) => {
    if (!isTauriEnv() || !uri) return null;
    if (uri.includes(':artist:') || uri.includes('/artist/')) {
      await get().openSpotifyArtist(uri);
      return null;
    }
    return get().previewSpotifyEntity(uri);
  },

  previewSpotifyEntity: async (uri) => {
    if (!isTauriEnv() || !uri) return null;
    if (uri.includes(':artist:') || uri.includes('/artist/')) {
      await get().openSpotifyArtist(uri);
      return null;
    }
    // If already in user's library, open it right away while refreshing tracks cleanly if needed
    const existing = get().playlists.find((p) => p.id === uri);
    if (existing && existing.tracks.length > 0) {
      set((st) => ({
        previewPlaylist: null,
        activeView: 'playlist',
        selectedPlaylistId: existing.id,
        ...pushNavHistory(st, { view: 'playlist', playlistId: existing.id }),
      }));
      return existing;
    }

    const inflight = inFlightPreviewPromises.get(uri);
    if (inflight) return inflight;

    set({ openingEntityUri: uri });
    const task = (async () => {
      try {
        const pl = await api.spotifyPreviewEntity(uri);
        set((st) => ({
          openingEntityUri: null,
          previewPlaylist: pl,
          activeView: 'playlist',
          selectedPlaylistId: pl.id,
          ...pushNavHistory(st, { view: 'playlist', playlistId: pl.id }),
        }));
        return pl;
      } catch (err) {
        set({ openingEntityUri: null });
        get().showToast(
          `Could not open Spotify item: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
        return null;
      } finally {
        inFlightPreviewPromises.delete(uri);
      }
    })();
    inFlightPreviewPromises.set(uri, task);
    return task;
  },

  openSpotifyArtist: async (uri) => {
    if (!isTauriEnv() || !uri) return null;
    set((st) => ({
      openingEntityUri: uri,
      artistLoading: true,
      activeView: 'artist',
      ...pushNavHistory(st, { view: 'artist', artistUri: uri }),
    }));
    try {
      const detail = await api.spotifyGetArtist(uri);
      set({
        openingEntityUri: null,
        artistLoading: false,
        activeArtist: detail,
        activeView: 'artist',
      });
      return detail;
    } catch (err) {
      set({ openingEntityUri: null, artistLoading: false });
      get().showToast(
        `Could not load artist: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    }
  },

  savePlaylistToLibrary: async (playlist) => {
    if (!isTauriEnv() || !playlist) return null;
    set({ savingPlaylistId: playlist.id });
    try {
      const saved = await api.spotifySaveToLibrary(playlist);
      await get().refreshLibrary();
      set({
        savingPlaylistId: null,
        previewPlaylist:
          get().previewPlaylist?.id === saved.id ? null : get().previewPlaylist,
      });
      get().showToast(
        `Saved "${saved.name}" to your Library (${saved.tracks.length} tracks)`,
        'success'
      );
      return saved;
    } catch (err) {
      set({ savingPlaylistId: null });
      get().showToast(
        `Could not save to library: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    }
  },

  openBrowserConnectModal: () => set({ browserConnectOpen: true }),
  closeBrowserConnectModal: () => set({ browserConnectOpen: false }),

  launchBrowserConnect: async () => {
    if (!isTauriEnv()) return null;
    try {
      const extPath = await api.openBrowserConnect();
      if (extPath) {
        set({ extensionPath: extPath });
      }
      get().showToast(
        'Opened Chrome Connect page — connect your existing Google & Spotify accounts!',
        'info'
      );
      return extPath || null;
    } catch (err) {
      get().showToast(
        `Could not open Chrome Connect: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    }
  },

  openExtensionFolder: async () => {
    if (!isTauriEnv()) return;
    try {
      await api.openExtensionFolder();
      get().showToast('Opened Aether Chrome extension folder', 'info');
    } catch (err) {
      get().showToast(
        `Could not open extension folder: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  playTrack: async (track, newQueue, startIndex) => {
    const reqId = ++playRequestId;

    flushPlayRecord(15000);
    playTracker = {
      track,
      startedAt: Date.now(),
      accumulatedMs: 0,
      lastTickAt: Date.now(),
      recorded: false,
    };

    let nextQueue = get().queue;
    let nextIndex = get().queueIndex;

    if (newQueue && newQueue.length > 0) {
      nextQueue = [...newQueue];
      if (typeof startIndex === 'number' && startIndex >= 0 && startIndex < nextQueue.length) {
        nextIndex = startIndex;
      } else {
        const found = nextQueue.findIndex((t) => t.id === track.id);
        nextIndex = found >= 0 ? found : 0;
      }
    } else {
      const existingIdx = nextQueue.findIndex((t) => t.id === track.id);
      if (existingIdx >= 0) {
        nextIndex = existingIdx;
      } else {
        nextQueue = [track];
        nextIndex = 0;
      }
    }

    audioEngine.setLoopyConfig(null);

    set({
      currentTrack: track,
      queue: nextQueue,
      queueIndex: nextIndex,
      isLoadingStream: true,
      streamError: null,
      positionMs: 0,
      durationMs: track.duration_ms || 0,
      lyrics: null,
      lyricsLoading: true,
      loopy: null,
    });

    broadcastState(get(), true);
    audioEngine.updateMediaSession(track, false, 0, track.duration_ms || 0);

    const proxyPort = get().appInfo?.proxy_port;
    void extractColorsFromImage(track.artwork_url, proxyPort).then(({ accent, secondary }) => {
      if (reqId !== playRequestId) return;
      applyAccentCssVars(accent, secondary);
      set({ accentColor: accent, secondaryColor: secondary });
      broadcastState(get(), true);
    });

    if (!isTauriEnv()) {
      set({ isLoadingStream: false, lyricsLoading: false });
      return;
    }

    void api
      .getLoopy(track.id)
      .then((cfg) => {
        if (reqId !== playRequestId) return;
        set({ loopy: cfg });
        audioEngine.setLoopyConfig(cfg);
        broadcastState(get(), true);
      })
      .catch(() => {
        if (reqId !== playRequestId) return;
        const blank: LoopyConfig = {
          track_id: track.id,
          loop_enabled: false,
          start_sec: null,
          end_sec: null,
          skip_zones: [],
        };
        set({ loopy: blank });
        audioEngine.setLoopyConfig(blank);
      });

    void api
      .getLyrics(track, false)
      .then((lyricsData) => {
        if (reqId !== playRequestId) return;
        set({ lyrics: lyricsData, lyricsLoading: false });
        broadcastState(get(), true);
      })
      .catch(() => {
        if (reqId !== playRequestId) return;
        set({ lyricsLoading: false });
      });

    if (!track.release_date) {
      void api
        .enrichReleaseDate(track)
        .then((dateStr) => {
          if (!dateStr) return;
          set((st) => {
            const patch = (t: Track): Track =>
              t.id === track.id ? { ...t, release_date: dateStr } : t;
            return {
              currentTrack:
                st.currentTrack && st.currentTrack.id === track.id
                  ? { ...st.currentTrack, release_date: dateStr }
                  : st.currentTrack,
              queue: st.queue.map(patch),
              favorites: st.favorites.map(patch),
              playlists: st.playlists.map((p) => ({
                ...p,
                tracks: p.tracks.map(patch),
              })),
            };
          });
          broadcastState(get(), true);
        })
        .catch(() => {});
    }

    try {
      const resolution = await api.resolveStream(track);
      if (reqId !== playRequestId) return;

      const resolvedDuration =
        resolution.duration_ms > 0 ? resolution.duration_ms : track.duration_ms;

      set((st) => ({
        durationMs: resolvedDuration,
        lastStreamResolution: resolution,
        currentTrack:
          st.currentTrack && st.currentTrack.id === track.id
            ? {
                ...st.currentTrack,
                ytm_video_id: st.currentTrack.ytm_video_id || resolution.ytm_video_id,
              }
            : st.currentTrack,
      }));

      await audioEngine.loadUrl(resolution.proxy_url, true);
      if (reqId !== playRequestId) return;

      set({ isLoadingStream: false, streamError: null });
      broadcastState(get(), true);
      syncDiscordRpc(get());

      const currentQueue = get().queue;
      const currentIdx = get().queueIndex;
      const videoId = track.ytm_video_id || resolution.ytm_video_id;

      if (currentQueue.length <= 1 && videoId) {
        void api
          .ytmUpNext(videoId)
          .then((radioTracks) => {
            if (reqId !== playRequestId) return;
            const filtered = radioTracks.filter((r) => r.id !== track.id);
            if (filtered.length > 0) {
              set((st) => ({
                queue: [...st.queue, ...filtered],
              }));
              void api.prefetchStream(filtered[0]).catch(() => {});
            }
          })
          .catch(() => {});
      } else if (currentIdx + 1 < currentQueue.length) {
        void api.prefetchStream(currentQueue[currentIdx + 1]).catch(() => {});
      }
    } catch (err) {
      if (reqId !== playRequestId) return;
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : 'Could not resolve audio stream';
      set({ isLoadingStream: false, streamError: msg, isPlaying: false });
      get().showToast(`Stream failed: ${msg}`, 'error');
    }
  },

  playQueueIndex: async (index) => {
    const { queue } = get();
    if (index < 0 || index >= queue.length) return;
    await get().playTrack(queue[index], queue, index);
  },

  addToQueue: (track) => {
    set((st) => ({ queue: [...st.queue, track] }));
    get().showToast(`Added "${track.title}" to Up Next`, 'success');
  },

  removeFromQueue: (index) => {
    set((st) => {
      if (index < 0 || index >= st.queue.length || index === st.queueIndex) return st;
      const nextQueue = st.queue.filter((_, i) => i !== index);
      const nextIndex = index < st.queueIndex ? st.queueIndex - 1 : st.queueIndex;
      return { queue: nextQueue, queueIndex: nextIndex };
    });
  },

  clearUpcomingQueue: () => {
    set((st) => {
      if (!st.currentTrack || st.queueIndex < 0) return { queue: [], queueIndex: -1 };
      return {
        queue: st.queue.slice(0, st.queueIndex + 1),
      };
    });
    get().showToast('Cleared upcoming queue', 'info');
  },

  togglePlay: async () => {
    const st = get();
    if (!st.currentTrack) return;
    if (st.isPlaying) {
      audioEngine.pause();
    } else {
      try {
        await audioEngine.play();
      } catch {
        if (st.streamError) {
          await get().playTrack(st.currentTrack, st.queue, st.queueIndex);
        }
      }
    }
  },

  nextTrack: async () => {
    const { queue, queueIndex, shuffle, repeatMode, isArtistBlocked } = get();
    if (queue.length === 0) return;

    if (shuffle && queue.length > 1) {
      const eligible: number[] = [];
      for (let i = 0; i < queue.length; i++) {
        if (i !== queueIndex && !isArtistBlocked(queue[i].artist)) {
          eligible.push(i);
        }
      }
      if (eligible.length > 0) {
        const randIdx = eligible[Math.floor(Math.random() * eligible.length)];
        await get().playTrack(queue[randIdx], queue, randIdx);
        return;
      }
    }

    for (let step = 1; step <= queue.length; step++) {
      const candidateIdx = queueIndex + step;
      if (candidateIdx < queue.length) {
        if (!isArtistBlocked(queue[candidateIdx].artist)) {
          await get().playTrack(queue[candidateIdx], queue, candidateIdx);
          return;
        }
      } else if (repeatMode === 'all') {
        const wrappedIdx = candidateIdx % queue.length;
        if (!isArtistBlocked(queue[wrappedIdx].artist)) {
          await get().playTrack(queue[wrappedIdx], queue, wrappedIdx);
          return;
        }
      } else {
        break;
      }
    }

    audioEngine.pause();
    set({ isPlaying: false });
    broadcastState(get(), true);
  },

  prevTrack: async () => {
    const { queue, queueIndex, positionMs, repeatMode } = get();
    if (positionMs > 3500) {
      get().seekTo(0);
      return;
    }
    if (queue.length === 0) return;
    const prevIdx = queueIndex - 1;
    if (prevIdx >= 0) {
      await get().playTrack(queue[prevIdx], queue, prevIdx);
    } else if (repeatMode === 'all') {
      const lastIdx = queue.length - 1;
      await get().playTrack(queue[lastIdx], queue, lastIdx);
    } else {
      get().seekTo(0);
    }
  },

  seekTo: (ms) => {
    const clamped = Math.max(0, ms);
    audioEngine.seek(clamped / 1000);
    set({ positionMs: clamped });
    const st = get();
    broadcastState(st, true);
    syncDiscordRpc(st);
  },

  setRepeatMode: (mode) => {
    set({ repeatMode: mode });
    broadcastState(get(), true);
  },

  cycleRepeatMode: () => {
    const cur = get().repeatMode;
    const next: RepeatMode = cur === 'off' ? 'all' : cur === 'all' ? 'one' : 'off';
    set({ repeatMode: next });
    broadcastState(get(), true);
  },

  toggleShuffle: () => {
    set((st) => ({ shuffle: !st.shuffle }));
    broadcastState(get(), true);
  },

  setVolume: (v) => {
    const clamped = Math.max(0, Math.min(1, v));
    audioEngine.setVolume(clamped);
    audioEngine.setMuted(false);
    set({ volume: clamped, muted: false });
    broadcastState(get(), false);
    if (isTauriEnv()) {
      void api.setSetting('volume', String(clamped)).catch(() => {});
    }
  },

  toggleMute: () => {
    const nextMuted = !get().muted;
    audioEngine.setMuted(nextMuted);
    set({ muted: nextMuted });
    broadcastState(get(), true);
  },

  setPlaybackRate: (rate) => {
    const clamped = Math.max(0.5, Math.min(2.0, Math.round(rate * 100) / 100));
    audioEngine.setPlaybackRate(clamped);
    set({ playbackRate: clamped });
    const st = get();
    audioEngine.updateMediaSession(
      st.currentTrack,
      st.isPlaying,
      st.positionMs,
      st.durationMs
    );
    if (isTauriEnv()) {
      void api.setSetting('playback_rate', String(clamped)).catch(() => {});
    }
  },

  setPreservesPitch: (preserve) => {
    audioEngine.setPreservesPitch(preserve);
    set({ preservesPitch: preserve });
    if (isTauriEnv()) {
      void api.setSetting('preserves_pitch', String(preserve)).catch(() => {});
    }
  },

  resetPlaybackSpeed: () => {
    get().setPlaybackRate(1.0);
    get().setPreservesPitch(true);
    get().showToast('Playback speed reset to 1.0x', 'info');
  },

  updateLoopy: async (partial) => {
    const track = get().currentTrack;
    if (!track) return;
    const existing: LoopyConfig = get().loopy ?? {
      track_id: track.id,
      loop_enabled: false,
      start_sec: null,
      end_sec: null,
      skip_zones: [],
    };
    const next: LoopyConfig = {
      ...existing,
      ...partial,
      track_id: track.id,
    };

    if (
      next.start_sec != null &&
      next.end_sec != null &&
      next.end_sec < next.start_sec
    ) {
      const tmp = next.start_sec;
      next.start_sec = next.end_sec;
      next.end_sec = tmp;
    }

    set({ loopy: next });
    audioEngine.setLoopyConfig(next);
    broadcastState(get(), true);

    if (isTauriEnv()) {
      try {
        await api.saveLoopy(next);
      } catch {
        // non-fatal
      }
    }
  },

  clearLoopy: async () => {
    await get().updateLoopy({
      loop_enabled: false,
      start_sec: null,
      end_sec: null,
    });
  },

  adjustLyricsOffset: async (deltaMs) => {
    const { lyrics, currentTrack } = get();
    if (!lyrics || !currentTrack) return;
    const nextOffset = Math.max(-10000, Math.min(10000, lyrics.offset_ms + deltaMs));
    set({ lyrics: { ...lyrics, offset_ms: nextOffset } });
    broadcastState(get(), true);
    if (isTauriEnv()) {
      try {
        await api.setLyricsOffset(currentTrack.id, nextOffset);
      } catch {
        // ignore
      }
    }
  },

  resetLyricsOffset: async () => {
    const { lyrics, currentTrack } = get();
    if (!lyrics || !currentTrack) return;
    set({ lyrics: { ...lyrics, offset_ms: 0 } });
    broadcastState(get(), true);
    if (isTauriEnv()) {
      try {
        await api.setLyricsOffset(currentTrack.id, 0);
      } catch {
        // ignore
      }
    }
  },

  refreshLyrics: async () => {
    const track = get().currentTrack;
    if (!track || !isTauriEnv()) return;
    set({ lyricsLoading: true });
    try {
      const data = await api.getLyrics(track, true);
      if (get().currentTrack?.id === track.id) {
        set({ lyrics: data, lyricsLoading: false });
        broadcastState(get(), true);
        get().showToast(`Lyrics refreshed (${data.provider || 'synced'})`, 'success');
      }
    } catch {
      set({ lyricsLoading: false });
      get().showToast('Could not refresh lyrics', 'error');
    }
  },

  swapAudioSource: async (track, newYtmTrack) => {
    const videoId = newYtmTrack.ytm_video_id || newYtmTrack.id;
    if (!videoId) return;

    if (isTauriEnv()) {
      try {
        await api.setTrackAudioOverride(track.id, videoId);
      } catch (err) {
        get().showToast(
          `Could not save audio source override: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
        return;
      }
    }

    set((st) => ({
      swapSourceTrack: null,
      currentTrack:
        st.currentTrack && st.currentTrack.id === track.id
          ? { ...st.currentTrack, ytm_video_id: videoId }
          : st.currentTrack,
      queue: st.queue.map((t) =>
        t.id === track.id ? { ...t, ytm_video_id: videoId } : t
      ),
    }));

    get().showToast(`Swapped audio to "${newYtmTrack.title}"`, 'success');

    const current = get().currentTrack;
    if (current && current.id === track.id && isTauriEnv()) {
      const resumeSec = audioEngine.getCurrentTimeMs() / 1000;
      const wasPlaying = get().isPlaying;
      set({ isLoadingStream: true, streamError: null });
      try {
        const res = await api.resolveStream({ ...current, ytm_video_id: videoId });
        if (get().currentTrack?.id !== track.id) return;
        await audioEngine.loadUrl(res.proxy_url, wasPlaying, resumeSec);
        set({
          isLoadingStream: false,
          lastStreamResolution: res,
          durationMs: res.duration_ms > 0 ? res.duration_ms : get().durationMs,
        });
        broadcastState(get(), true);
      } catch (err) {
        set({
          isLoadingStream: false,
          streamError: err instanceof Error ? err.message : 'Failed to swap stream',
        });
      }
    }
  },

  importSpotifyUrl: async (url) => {
    if (!isTauriEnv()) return null;
    set({ isImporting: true });
    try {
      const playlist = await api.spotifyImportUrl(url.trim());
      await get().refreshLibrary();
      set({
        isImporting: false,
        activeView: 'playlist',
        selectedPlaylistId: playlist.id,
      });
      get().showToast(
        `Imported "${playlist.name}" (${playlist.tracks.length} tracks)`,
        'success'
      );
      return playlist;
    } catch (err) {
      set({ isImporting: false });
      get().showToast(
        `Spotify import failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    }
  },

  importYtmPlaylist: async (url) => {
    if (!isTauriEnv()) return null;
    set({ isImporting: true });
    try {
      const playlist = await api.ytmPlaylist(url.trim());
      await get().refreshLibrary();
      set({
        isImporting: false,
        activeView: 'playlist',
        selectedPlaylistId: playlist.id,
      });
      get().showToast(
        `Imported "${playlist.name}" (${playlist.tracks.length} tracks)`,
        'success'
      );
      return playlist;
    } catch (err) {
      set({ isImporting: false });
      get().showToast(
        `YT Music import failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    }
  },

  toggleFavorite: async (track) => {
    const already = get().favorites.some((f) => f.id === track.id);
    set((st) => ({
      favorites: already
        ? st.favorites.filter((f) => f.id !== track.id)
        : [track, ...st.favorites],
    }));

    if (isTauriEnv()) {
      try {
        const isFav = await api.toggleFavorite(track);
        get().showToast(
          isFav ? `Saved "${track.title}" to Liked Songs` : `Removed from Liked Songs`,
          'info'
        );
      } catch {
        await get().refreshLibrary();
      }
    }
  },

  isFavorite: (trackId) => get().favorites.some((f) => f.id === trackId),

  createPlaylist: async (name, description = '') => {
    if (!name.trim() || !isTauriEnv()) return null;
    try {
      const pl = await api.createPlaylist(name.trim(), description.trim());
      await get().refreshLibrary();
      get().showToast(`Created playlist "${pl.name}"`, 'success');
      return pl;
    } catch (err) {
      get().showToast(
        `Could not create playlist: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    }
  },

  deletePlaylist: async (playlistId) => {
    if (!isTauriEnv()) return;
    try {
      await api.deletePlaylist(playlistId);
      set((st) => ({
        playlists: st.playlists.filter((p) => p.id !== playlistId),
        activeView:
          st.activeView === 'playlist' && st.selectedPlaylistId === playlistId
            ? 'library'
            : st.activeView,
        selectedPlaylistId:
          st.selectedPlaylistId === playlistId ? null : st.selectedPlaylistId,
      }));
      get().showToast('Playlist deleted', 'info');
    } catch {
      get().showToast('Could not delete playlist', 'error');
    }
  },

  addTrackToPlaylist: async (playlistId, track) => {
    if (!isTauriEnv()) return;
    try {
      await api.addTrackToPlaylist(playlistId, track);
      await get().refreshLibrary();
      const pl = get().playlists.find((p) => p.id === playlistId);
      get().showToast(`Added to "${pl?.name || 'playlist'}"`, 'success');
    } catch {
      get().showToast('Could not add track to playlist', 'error');
    }
  },

  removeTrackFromPlaylist: async (playlistId, trackId) => {
    if (!isTauriEnv()) return;
    try {
      await api.removeTrackFromPlaylist(playlistId, trackId);
      await get().refreshLibrary();
      get().showToast('Removed track from playlist', 'info');
    } catch {
      get().showToast('Could not remove track', 'error');
    }
  },

  setActiveView: (view) =>
    set((st) => ({
      activeView: view,
      ...pushNavHistory(st, { view }),
    })),

  openPlaylist: (playlistId) =>
    set((st) => ({
      activeView: 'playlist',
      selectedPlaylistId: playlistId,
      previewPlaylist: null,
      ...pushNavHistory(st, { view: 'playlist', playlistId }),
    })),

  goBack: () => {
    const { navHistory, navIndex } = get();
    if (navIndex <= 0) return;
    const nextIdx = navIndex - 1;
    const entry = navHistory[nextIdx];
    set({
      navIndex: nextIdx,
      canGoBack: nextIdx > 0,
      canGoForward: nextIdx < navHistory.length - 1,
      activeView: entry.view,
      selectedPlaylistId: entry.playlistId ?? null,
    });
  },

  goForward: () => {
    const { navHistory, navIndex } = get();
    if (navIndex >= navHistory.length - 1) return;
    const nextIdx = navIndex + 1;
    const entry = navHistory[nextIdx];
    set({
      navIndex: nextIdx,
      canGoBack: nextIdx > 0,
      canGoForward: nextIdx < navHistory.length - 1,
      activeView: entry.view,
      selectedPlaylistId: entry.playlistId ?? null,
    });
  },

  setCinemaOpen: (open) => set({ cinemaOpen: open }),
  setCinemaStyle: (style) => set({ cinemaStyle: style }),
  setEqOpen: (open) => set({ eqOpen: open }),
  setQueueOpen: (open) => set({ queueOpen: open }),
  setQuickSearchOpen: (open) => set({ quickSearchOpen: open }),
  setSwapSourceTrack: (track) => set({ swapSourceTrack: track }),

  setInterfaceTheme: () => {
    set({ interfaceTheme: 'liquid-glass' });
    applyThemeAttribute('liquid-glass');
  },

  toggleInterfaceTheme: () => {
    set({ interfaceTheme: 'liquid-glass' });
    applyThemeAttribute('liquid-glass');
  },

  updateGlassPrefs: (patch) => {
    const next = normalizeGlassPrefs({ ...get().glassPrefs, ...patch });
    set({ glassPrefs: next });
    saveAndApplyGlassPrefs(next);
    if (isTauriEnv()) {
      void api.setSetting('overglow_glass_prefs', JSON.stringify(next)).catch(() => {});
    }
  },

  resetGlassPrefs: () => {
    const def = { ...DEFAULT_GLASS_PREFS };
    set({ glassPrefs: def });
    saveAndApplyGlassPrefs(def);
    if (isTauriEnv()) {
      void api.setSetting('overglow_glass_prefs', JSON.stringify(def)).catch(() => {});
    }
  },

  setEqEnabled: (enabled) => {
    const { eqBands, eqPreset } = get();
    set({ eqEnabled: enabled });
    audioEngine.setEqBands(eqBands, enabled);
    persistEq(enabled, eqPreset, eqBands);
  },

  setEqMode: (mode) => {
    set({ eqMode: mode });
  },

  setAutoPreamp: (enabled) => {
    set({ autoPreamp: enabled });
    (audioEngine as unknown as { setAutoPreamp?: (v: boolean) => void }).setAutoPreamp?.(enabled);
  },

  setAudioFx: (fx) => {
    set({ audioFx: fx });
    (audioEngine as unknown as { setFxMode?: (v: AudioFxMode) => void }).setFxMode?.(fx);
  },

  setAuto8dSpeed: (enabled) => {
    set({ auto8dSpeed: enabled });
    (audioEngine as unknown as { setAuto8dSpeed?: (v: boolean) => void }).setAuto8dSpeed?.(enabled);
  },

  saveCustomEqPreset: async (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const gains = [...get().eqBands];
    await api.saveCustomEqPreset(trimmed, gains);
    const customEqPresets = await api.getCustomEqPresets();
    set({ customEqPresets, eqPreset: trimmed });
    get().showToast(`Saved EQ preset "${trimmed}"`, 'success');
  },

  deleteCustomEqPreset: async (name) => {
    await api.deleteCustomEqPreset(name);
    const customEqPresets = await api.getCustomEqPresets();
    set({ customEqPresets });
    get().showToast(`Deleted EQ preset "${name}"`, 'info');
  },

  applyCustomEqPreset: (preset) => {
    const bands = [...preset.gains];
    set({ eqBands: bands, eqPreset: preset.name, eqEnabled: true });
    audioEngine.setEqBands(bands, true);
    persistEq(true, preset.name, bands);
  },

  isArtistBlocked: (artistName) => {
    if (!artistName) return false;
    const key = normalizeArtistKey(artistName);
    return get().blockedArtists.some((a) => a.artist_key === key);
  },

  toggleBlockArtist: async (artistName) => {
    const trimmed = artistName.trim();
    if (!trimmed) return;
    const key = normalizeArtistKey(trimmed);
    const already = get().blockedArtists.some((a) => a.artist_key === key);
    if (already) {
      await api.unblockArtist(key);
      const blockedArtists = await api.getBlockedArtists();
      set({ blockedArtists });
      get().showToast(`Unblocked ${trimmed}`, 'info');
    } else {
      await api.blockArtist(trimmed);
      const blockedArtists = await api.getBlockedArtists();
      set({ blockedArtists });
      get().showToast(`Won't play ${trimmed}`, 'info');
    }
  },

  refreshLocalFiles: async () => {
    set({ localFilesLoading: true });
    try {
      const [localFolders, localTracks] = await Promise.all([
        api.getLocalFolders(),
        api.scanLocalFiles(),
      ]);
      set({ localFolders, localTracks, localFilesLoading: false });
    } catch {
      set({ localFilesLoading: false });
    }
  },

  addLocalFolder: async (path) => {
    const trimmed = path.trim();
    if (!trimmed) return;
    set({ localFilesLoading: true });
    try {
      const tracks = await api.addLocalFolder(trimmed);
      const localFolders = await api.getLocalFolders();
      set({ localFolders, localTracks: tracks, localFilesLoading: false });
      get().showToast(`Added local folder (${tracks.length} tracks)`, 'success');
    } catch (err) {
      set({ localFilesLoading: false });
      get().showToast(
        `Could not add folder: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  removeLocalFolder: async (path) => {
    await api.removeLocalFolder(path);
    await get().refreshLocalFiles();
    get().showToast('Removed local folder', 'info');
  },

  setEqBand: (index, gain) => {
    const nextBands = [...get().eqBands];
    nextBands[index] = Math.max(-12, Math.min(12, gain));
    set({ eqBands: nextBands, eqPreset: 'Custom', eqEnabled: true });
    audioEngine.setEqBands(nextBands, true);
    persistEq(true, 'Custom', nextBands);
  },

  applyEqPreset: (presetName) => {
    const preset = EQ_PRESETS[presetName];
    if (!preset) return;
    const bands = [...preset];
    const enabled = presetName !== 'Flat';
    set({ eqBands: bands, eqPreset: presetName, eqEnabled: enabled });
    audioEngine.setEqBands(bands, enabled);
    persistEq(enabled, presetName, bands);
  },

  setCrossfadeSec: (sec) => {
    const clamped = Math.max(0, Math.min(12, Math.round(sec)));
    set({ crossfadeSec: clamped });
    audioEngine.setCrossfadeSec(clamped);
    if (isTauriEnv()) {
      void api.setSetting('crossfade', String(clamped)).catch(() => {});
    }
  },

  setSleepTimer: (minutes) => {
    if (!minutes || minutes <= 0) {
      set({ sleepTimerEndsAt: null });
      get().showToast('Sleep timer cancelled', 'info');
      return;
    }
    const endsAt = Date.now() + minutes * 60 * 1000;
    set({ sleepTimerEndsAt: endsAt });
    get().showToast(`Sleep timer set for ${minutes} min`, 'success');
  },

  setDiscordRpcEnabled: (enabled) => {
    set({ discordRpcEnabled: enabled });
    if (isTauriEnv()) {
      void api.setSetting('discord_rpc', String(enabled)).catch(() => {});
      if (!enabled) {
        void api.updateDiscordRpc(null, false, 0).catch(() => {});
      } else {
        syncDiscordRpc(get());
      }
    }
  },

  toggleMiniplayer: async () => {
    if (!isTauriEnv()) {
      get().showToast('Miniplayer PiP requires the desktop app window', 'info');
      return;
    }
    try {
      const opened = await api.toggleMiniplayer();
      set({ miniplayerOpen: opened });
      if (opened) {
        broadcastState(get(), true);
        window.setTimeout(() => broadcastState(get(), true), 350);
      }
    } catch (err) {
      get().showToast(
        `Could not open Miniplayer: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  showToast: (message, type = 'info') => {
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    set({ toastMessage: message, toastType: type });
    toastTimer = window.setTimeout(() => {
      set({ toastMessage: null });
      toastTimer = null;
    }, 3400);
  },

  clearToast: () => {
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = null;
    set({ toastMessage: null });
  },
}));
