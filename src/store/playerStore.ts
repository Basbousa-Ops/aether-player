import { create } from 'zustand';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { api, isTauriEnv, type TrackBeatMap } from '../lib/tauri';
import { applyDocumentLanguage } from '../lib/i18n';
import { audioEngine, EQ_PRESETS, type NormalizationMode } from '../lib/audioEngine';
import { powerManager } from '../lib/powerManager';
import { spotifyPlayer } from '../lib/spotifyPlayer';
import {
  clearFormatColorCache,
  extractColorsFromImage,
  getContrastInkColor,
  setStoredArtworkQuality,
} from '../lib/format';
import {
  applyGlassPrefsToDom,
  DEFAULT_GLASS_PREFS,
  GLASS_PRESETS,
  loadGlassPrefs,
  normalizeGlassPrefs,
  parseOverglowThemeCss,
  saveAndApplyGlassPrefs,
  type CustomWindowTheme,
  type ElementColorKey,
  type ElementColors,
  type GlassPrefs,
  type OverglowTheme,
} from '../lib/themes';
import {
  CINEMA_LOOKS,
  DEFAULT_CINEMA_CONFIG,
  loadCinemaConfig,
  saveCinemaConfig,
  type CinemaAdjustConfig,
  type CinemaDrawerTab,
  type CinemaStudioConfig,
} from '../lib/cinemaConfig';
import {
  findMatchingVibePreset,
  getDefaultShortcutsMap,
  matchShortcutCombo,
  MUSIC_VIBE_PRESETS,
  resolveAppFontCss,
  resolveLyricFontCss,
} from '../lib/vibes';
import type {
  AppInfo,
  AppearanceSettings,
  AudioCacheInfo,
  AudioFxMode,
  BlockedArtist,
  CinemaStyle,
  ConnectionsSettings,
  CustomEqPreset,
  DiscordShowAs,
  FeedSourceFilter,
  GeneralSettings,
  GlassPresetId,
  HomeSection,
  InterfaceTheme,
  KeyboardSettings,
  ListeningStats,
  LoopyConfig,
  LyricLine,
  LyricsData,
  LyricsSettings,
  LyricsTranslationMode,
  LyricsTranslationResult,
  MusicVibePresetId,
  PerformanceProfile,
  PerformanceSettings,
  PlayerSyncState,
  Playlist,
  PlaylistFolder,
  RepeatMode,
  RightPanelTab,
  SettingsTab,
  ShortcutActionId,
  SleepTimerMode,
  SoundCloudAuthStatus,
  SpotifyArtistDetail,
  SpotifyAuthStatus,
  StorageSettings,
  StreamResolution,
  Track,
  TrackAnalysis,
  TrackSource,
  UpdateCheckResult,
  UpdateProgress,
  YtmAuthStatus,
  ZoomPresetId,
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
  | 'radio'
  | 'recents'
  | 'themes'
  | 'stats'
  | 'settings'
  | 'expanded';

export interface PlayingSourceContext {
  view: ActiveView;
  playlistId?: string | null;
  previewPlaylist?: Playlist | null;
  artistUri?: string | null;
  label: string;
}

export interface NavEntry {
  view: ActiveView;
  playlistId?: string | null;
  artistUri?: string | null;
}

export type ToastType = 'info' | 'success' | 'error';

export interface LightboxImage {
  url: string;
  title?: string;
  subtitle?: string;
}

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
  vibePreset: MusicVibePresetId | null;
  autoAdvance: boolean;
  fallAsleepGently: boolean;
  sleepTimerMode: SleepTimerMode;
  normalizeEnabled: boolean;
  normalizeLevel: 'quiet' | 'normal' | 'loud';
  audioOutputDeviceId: string;
  repeatMode: RepeatMode;
  shuffle: boolean;
  lyrics: LyricsData | null;
  lyricsLoading: boolean;
  aiSyncLoading: boolean;
  translationLoading: boolean;
  lyricsTranslation: LyricsTranslationResult | null;
  loopy: LoopyConfig | null;
  accentColor: string;
  secondaryColor: string;
  activeView: ActiveView;
  selectedPlaylistId: string | null;
  previewPlaylist: Playlist | null;
  activeArtist: SpotifyArtistDetail | null;
  artistLoading: boolean;
  savingPlaylistId: string | null;
  playingContextLabel: string;
  playingSource: PlayingSourceContext | null;
  radioSeedTrack: Track | null;
  radioTracks: Track[];
  radioLoading: boolean;
  cinemaOpen: boolean;
  cinemaStyle: CinemaStyle;
  cinemaDrawerOpen: boolean;
  cinemaDrawerTab: CinemaDrawerTab;
  cinemaConfig: CinemaStudioConfig;
  eqOpen: boolean;
  queueOpen: boolean;
  quickSearchOpen: boolean;
  spotifyPairModalOpen: boolean;
  ytmPairModalOpen: boolean;
  swapSourceTrack: Track | null;
  rightOpen: boolean;
  rightTab: RightPanelTab;
  settingsTab: SettingsTab;
  sidebarOpen: boolean;
  sidebarWidth: number;
  isFullscreen: boolean;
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
  eqHistory: number[][];
  eqResponseView: 'response' | 'spectrum';
  customEqPresets: CustomEqPreset[];
  generalSettings: GeneralSettings;
  lyricsSettings: LyricsSettings;
  appearanceSettings: AppearanceSettings;
  performanceSettings: PerformanceSettings;
  storageSettings: StorageSettings;
  connectionsSettings: ConnectionsSettings;
  keyboardSettings: KeyboardSettings;
  isCapturingShortcut: boolean;
  lastStreamResolution: StreamResolution | null;
  trackBeatMap: TrackBeatMap | null;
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
  soundcloudStatus: SoundCloudAuthStatus | null;
  isSyncingAccounts: boolean;
  lastSyncedAt: number | null;
  discordRpcEnabled: boolean;
  toastMessage: string | null;
  toastType: ToastType;
  miniplayerOpen: boolean;
  isImporting: boolean;
  openingEntityUri: string | null;
  trackAnalysis: Record<string, TrackAnalysis>;
  automixEnabled: boolean;
  audioCacheInfo: AudioCacheInfo | null;
  playlistFolders: PlaylistFolder[];
  creditsTrack: Track | null;
  lightboxImage: LightboxImage | null;
  updateInfo: UpdateCheckResult | null;
  updateChecking: boolean;
  updateDownloading: boolean;
  updateProgress: UpdateProgress | null;
  includeBetaUpdates: boolean;

  // Actions
  init: () => Promise<void>;
  refreshHome: (sourceOverride?: FeedSourceFilter) => Promise<void>;
  refreshLibrary: () => Promise<void>;
  refreshStats: () => Promise<void>;
  refreshSpotifyStatus: () => Promise<void>;
  refreshYtmStatus: () => Promise<void>;
  refreshSoundcloudStatus: () => Promise<void>;

  setFeedSource: (source: FeedSourceFilter) => Promise<void>;
  setSearchQuery: (q: string) => void;
  navigateToSearch: (q: string) => void;
  loginYtm: () => Promise<void>;
  disconnectYtm: () => Promise<void>;
  syncYtmLibrary: () => Promise<void>;
  loginSpotify: () => Promise<void>;
  disconnectSpotify: () => Promise<void>;
  loginSoundcloud: () => Promise<void>;
  connectSoundcloud: (tokenOrCookie: string) => Promise<SoundCloudAuthStatus | null>;
  disconnectSoundcloud: () => Promise<void>;
  syncSoundcloudLibrary: () => Promise<void>;
  syncAllAccounts: (silent?: boolean) => Promise<void>;
  openSpotifyEntity: (uri: string) => Promise<Playlist | null>;
  previewSpotifyEntity: (uri: string) => Promise<Playlist | null>;
  openSpotifyArtist: (uri: string) => Promise<SpotifyArtistDetail | null>;
  previewEntity: (uri: string, source?: TrackSource | null) => Promise<Playlist | null>;
  openArtist: (uri: string, source?: TrackSource | null) => Promise<SpotifyArtistDetail | null>;
  savePlaylistToLibrary: (playlist: Playlist) => Promise<Playlist | null>;

  playTrack: (track: Track, newQueue?: Track[], startIndex?: number) => Promise<void>;
  playQueueIndex: (index: number) => Promise<void>;
  addToQueue: (track: Track) => void;
  playNext: (track: Track) => void;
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
  applyMusicVibe: (id: MusicVibePresetId) => void;
  setAutoAdvance: (v: boolean) => void;
  setFallAsleepGently: (v: boolean) => void;
  setSleepTimerEndOfTrack: () => void;
  setNormalizeEnabled: (v: boolean) => void;
  setNormalizeLevel: (level: 'quiet' | 'normal' | 'loud') => void;
  setAudioOutputDevice: (deviceId: string) => Promise<void>;

  updateLoopy: (partial: Partial<LoopyConfig>) => Promise<void>;
  clearLoopy: () => Promise<void>;
  adjustLyricsOffset: (deltaMs: number) => Promise<void>;
  resetLyricsOffset: () => Promise<void>;
  refreshLyrics: () => Promise<void>;
  runAiSyncLyrics: () => Promise<void>;
  fetchLyricsTranslation: (modeOverride?: LyricsTranslationMode) => Promise<void>;
  applyCustomLyrics: (
    provider: string,
    syncType: string,
    lines: LyricLine[],
    plainText: string,
    rawLrc?: string | null
  ) => Promise<void>;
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
  openPlayingSource: () => Promise<void>;
  goBack: () => void;
  goForward: () => void;
  setCinemaOpen: (open: boolean) => void;
  setCinemaStyle: (style: CinemaStyle) => void;
  setCinemaDrawerOpen: (open: boolean) => void;
  setCinemaDrawerTab: (tab: CinemaDrawerTab) => void;
  openCinemaStudio: (tab?: CinemaDrawerTab) => void;
  updateCinemaConfig: (patch: Partial<CinemaStudioConfig>) => void;
  updateCinemaAdjust: (patch: Partial<CinemaAdjustConfig>) => void;
  resetCinemaConfig: () => void;
  setEqOpen: (open: boolean) => void;
  setQueueOpen: (open: boolean) => void;
  setQuickSearchOpen: (open: boolean) => void;
  setSpotifyPairModalOpen: (open: boolean) => void;
  setYtmPairModalOpen: (open: boolean) => void;
  setSwapSourceTrack: (track: Track | null) => void;
  setRightOpen: (open: boolean) => void;
  setRightTab: (tab: RightPanelTab) => void;
  toggleRightPanelTab: (tab: RightPanelTab) => void;
  setSettingsTab: (tab: SettingsTab) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarWidth: (w: number) => void;
  toggleFullscreen: () => Promise<void>;

  setInterfaceTheme: (theme: InterfaceTheme) => void;
  toggleInterfaceTheme: () => void;
  updateGlassPrefs: (patch: Partial<GlassPrefs>) => void;
  resetGlassPrefs: () => void;
  importThemeCss: (rawCss: string, fallbackName?: string) => void;
  createCustomTheme: (theme: CustomWindowTheme) => void;
  createCustomColorTheme: (theme: OverglowTheme) => void;
  toggleInstallTheme: (id: string) => void;
  setElementColor: (key: ElementColorKey, value: string | null) => void;
  resetAllElementColors: () => void;
  setEqEnabled: (enabled: boolean) => void;
  setEqMode: (mode: 'basic' | 'pro') => void;
  setAutoPreamp: (enabled: boolean) => void;
  setAudioFx: (fx: AudioFxMode) => void;
  setAuto8dSpeed: (enabled: boolean) => void;
  setEqBand: (index: number, gain: number) => void;
  beginEqEdit: () => void;
  undoEq: () => void;
  setEqResponseView: (view: 'response' | 'spectrum') => void;
  applyEqPreset: (presetName: string) => void;
  saveCustomEqPreset: (name: string) => Promise<void>;
  deleteCustomEqPreset: (name: string) => Promise<void>;
  applyCustomEqPreset: (preset: CustomEqPreset) => void;

  updateGeneralSettings: (patch: Partial<GeneralSettings>) => void;
  updateLyricsSettings: (patch: Partial<LyricsSettings>) => void;
  updateAppearanceSettings: (patch: Partial<AppearanceSettings>) => void;
  setZoomPercent: (percent: number, preset?: ZoomPresetId | null) => void;
  applyGlassPreset: (presetId: GlassPresetId) => void;
  applyPerformanceProfile: (profile: PerformanceProfile) => void;
  updatePerformanceSettings: (patch: Partial<PerformanceSettings>) => void;
  updateStorageSettings: (patch: Partial<StorageSettings>) => void;
  updateConnectionsSettings: (patch: Partial<ConnectionsSettings>) => void;
  updateKeyboardSettings: (patch: Partial<KeyboardSettings>) => void;
  setCapturingShortcut: (capturing: boolean) => void;
  updateKeyboardShortcut: (id: ShortcutActionId, combo: string) => void;
  resetKeyboardShortcuts: () => void;
  clearAppCache: () => Promise<void>;
  isArtistBlocked: (artistName: string) => boolean;
  toggleBlockArtist: (artistName: string) => Promise<void>;
  refreshLocalFiles: () => Promise<void>;
  addLocalFolder: (path: string) => Promise<void>;
  removeLocalFolder: (path: string) => Promise<void>;
  setCrossfadeSec: (sec: number) => void;
  setSleepTimer: (minutes: number | null) => void;
  setDiscordRpcEnabled: (enabled: boolean) => void;
  toggleMiniplayer: () => Promise<void>;

  setAutomixEnabled: (enabled: boolean) => void;
  setTrackAnalysis: (analysis: TrackAnalysis) => void;
  refreshAudioCacheInfo: () => Promise<AudioCacheInfo | null>;
  downloadTrack: (track: Track, folderPath?: string) => Promise<string | null>;
  createPlaylistFolder: (name: string) => PlaylistFolder | null;
  deletePlaylistFolder: (folderId: string) => void;
  togglePlaylistFolder: (folderId: string) => void;
  assignPlaylistToFolder: (playlistId: string, folderId: string | null) => void;
  setCreditsTrack: (track: Track | null) => void;
  openLightbox: (image: LightboxImage) => void;
  closeLightbox: () => void;
  startTrackRadio: (track: Track) => Promise<void>;

  showToast: (message: string, type?: ToastType) => void;
  clearToast: () => void;
  checkForUpdates: (silent?: boolean) => Promise<UpdateCheckResult | null>;
  installUpdate: () => Promise<void>;
  setIncludeBetaUpdates: (enabled: boolean) => void;
}

let playRequestId = 0;
const autoFallbackAttempted = new Set<number>();
let activePlaybackEngine: 'audioEngine' | 'spotify' = 'audioEngine';

const STREAM_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutes
const STREAM_CACHE_MAX_ENTRIES = 200;
const streamResolutionCache = new Map<string, { res: StreamResolution; fetchedAt: number }>();

function getCachedStreamResolution(trackId: string): StreamResolution | null {
  const entry = streamResolutionCache.get(trackId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > STREAM_CACHE_TTL_MS) {
    streamResolutionCache.delete(trackId);
    return null;
  }
  return entry.res;
}

function setCachedStreamResolution(trackId: string, res: StreamResolution): void {
  if (streamResolutionCache.size >= STREAM_CACHE_MAX_ENTRIES) {
    const oldestKey = streamResolutionCache.keys().next().value;
    if (oldestKey) streamResolutionCache.delete(oldestKey);
  }
  streamResolutionCache.set(trackId, { res, fetchedAt: Date.now() });
}

function prefetchUpcomingTrack(track: Track): void {
  if (!isTauriEnv() || track.id.startsWith('local:')) return;
  if (getCachedStreamResolution(track.id)) {
    void api.prefetchStream(track).catch(() => {});
    return;
  }
  void api
    .resolveStream(track)
    .then((res) => {
      setCachedStreamResolution(track.id, res);
      void api.prefetchStream(track).catch(() => {});
    })
    .catch(() => {
      void api.prefetchStream(track).catch(() => {});
    });
}

async function attemptSilentAudioFallback(
  track: Track,
  reqId: number,
  originalMessage: string
): Promise<boolean> {
  void originalMessage;
  if (activePlaybackEngine !== 'audioEngine') return false;
  if (!isTauriEnv()) return false;
  if (track.id.startsWith('local:')) return false;
  if (reqId !== playRequestId) return false;
  if (autoFallbackAttempted.has(reqId)) return false;

  if (autoFallbackAttempted.size > 50) {
    autoFallbackAttempted.clear();
  }
  autoFallbackAttempted.add(reqId);
  usePlayerStore.setState({ isLoadingStream: true, streamError: null });

  const st = usePlayerStore.getState();
  const failedVideoId = (
    st.lastStreamResolution?.ytm_video_id ||
    track.ytm_video_id ||
    ''
  ).replace(/^ytm:/, '');

  try {
    const candidates = await api.searchAudioMatches(track);
    if (reqId !== playRequestId) return false;

    const altVideoId = candidates
      .map((c) => (c.ytm_video_id || c.id.replace(/^ytm:/, '')).trim())
      .find((vid) => vid.length > 0 && vid !== failedVideoId);

    if (altVideoId) {
      const res = await api.resolveStream({ ...track, ytm_video_id: altVideoId });
      if (reqId !== playRequestId) return false;
      await audioEngine.loadUrl(res.proxy_url, true);
      if (reqId !== playRequestId) return false;

      void api.setTrackAudioOverride(track.id, altVideoId).catch(() => {});

      const resolvedDuration =
        res.duration_ms > 0 ? res.duration_ms : track.duration_ms;
      usePlayerStore.setState((cur) => ({
        lastStreamResolution: res,
        durationMs: resolvedDuration,
        currentTrack:
          cur.currentTrack && cur.currentTrack.id === track.id
            ? {
                ...cur.currentTrack,
                ytm_video_id: res.ytm_video_id || altVideoId,
              }
            : cur.currentTrack,
        isLoadingStream: false,
        streamError: null,
      }));
      broadcastState(usePlayerStore.getState(), true);
      syncDiscordRpc(usePlayerStore.getState());
      return true;
    }
  } catch {
    // Fall through to SoundCloud fallback
  }

  if (reqId !== playRequestId) return false;

  try {
    const scResults = await api.soundcloudSearch(`${track.title} ${track.artist}`, 5);
    if (reqId !== playRequestId) return false;

    const scTrack = scResults[0];
    if (scTrack) {
      const res = await api.resolveStream(scTrack);
      if (reqId !== playRequestId) return false;
      await audioEngine.loadUrl(res.proxy_url, true);
      if (reqId !== playRequestId) return false;

      const resolvedDuration =
        res.duration_ms > 0 ? res.duration_ms : track.duration_ms;
      usePlayerStore.setState((cur) => ({
        lastStreamResolution: res,
        durationMs: resolvedDuration,
        currentTrack:
          cur.currentTrack && cur.currentTrack.id === track.id
            ? {
                ...cur.currentTrack,
                ytm_video_id:
                  res.ytm_video_id || cur.currentTrack.ytm_video_id,
              }
            : cur.currentTrack,
        isLoadingStream: false,
        streamError: null,
      }));
      broadcastState(usePlayerStore.getState(), true);
      syncDiscordRpc(usePlayerStore.getState());
      return true;
    }
  } catch {
    // Fall through to surfacing original error
  }

  return false;
}
let beatMapRequestId = 0;
let homeRequestId = 0;
let inFlightHomePromise: Promise<void> | null = null;
const inFlightPreviewPromises = new Map<string, Promise<Playlist | null>>();
let inFlightSyncPromise: Promise<void> | null = null;
let lastBroadcastAt = 0;
let lastBroadcastLyricsRef: LyricsData | null = null;
let lastBroadcastTrackId: string | null = null;
const autoAiSyncedTracks = new Set<string>();

function normalizeArtistKey(artistName: string): string {
  return artistName.split(',')[0].trim().toLowerCase();
}

function needsFullReleaseDate(rd?: string | null): boolean {
  return !/^\d{4}-\d{2}-\d{2}$/.test(rd?.trim() ?? '');
}

function isYtmTrack(track: Track): boolean {
  return (
    track.source === 'ytm' ||
    track.id.startsWith('ytm:') ||
    (Boolean(track.ytm_video_id) &&
      track.source !== 'spotify' &&
      !track.id.startsWith('spotify:'))
  );
}

function applyReleaseDatePatch(trackId: string, dateStr: string): void {
  const trimmed = dateStr.trim();
  if (!trimmed) return;
  usePlayerStore.setState((st) => {
    const patch = (t: Track): Track =>
      t.id === trackId ? { ...t, release_date: trimmed } : t;
    return {
      currentTrack:
        st.currentTrack && st.currentTrack.id === trackId
          ? { ...st.currentTrack, release_date: trimmed }
          : st.currentTrack,
      queue: st.queue.map(patch),
      favorites: st.favorites.map(patch),
      playlists: st.playlists.map((p) => ({
        ...p,
        tracks: p.tracks.map(patch),
      })),
      homeSections: st.homeSections.map((section) => ({
        ...section,
        items: section.items.map(patch),
        cards: section.cards
          ? section.cards.map((card) =>
              card.track && card.track.id === trackId
                ? { ...card, track: patch(card.track) }
                : card
            )
          : section.cards,
      })),
      stats: st.stats
        ? {
            ...st.stats,
            recent_plays: st.stats.recent_plays.map(patch),
          }
        : st.stats,
    };
  });
  broadcastState(usePlayerStore.getState(), true);
}

function triggerReleaseDateBackfill(track: Track): void {
  if (!needsFullReleaseDate(track.release_date)) return;
  void (async () => {
    let dateStr: string | null = null;
    try {
      if (isYtmTrack(track)) {
        dateStr = await api.backfillTrackReleaseDate(track.id, track);
        if (!dateStr) {
          dateStr = await api.enrichReleaseDate(track);
        }
      } else {
        dateStr = await api.enrichReleaseDate(track);
        if (!dateStr) {
          dateStr = await api.backfillTrackReleaseDate(track.id, track);
        }
      }
    } catch {
      return;
    }
    if (dateStr && dateStr.trim().length > 0) {
      applyReleaseDatePatch(track.id, dateStr);
    }
  })();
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
let unlistenMediaToggle: (() => void) | null = null;
let unlistenMediaNext: (() => void) | null = null;
let unlistenMediaPrev: (() => void) | null = null;
let unlistenUpdateProgress: (() => void) | null = null;
let unsubPowerStore: (() => void) | null = null;
let startupUpdateTimer: number | null = null;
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

function applyAccentCssVars(
  accent: string,
  secondary: string,
  elementColors?: ElementColors
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--accent', accent);
  root.style.setProperty('--aether-accent', accent);
  root.style.setProperty('--aether-secondary', secondary);

  const ec = elementColors ?? usePlayerStore.getState().glassPrefs?.elementColors;
  const hasCustomPlayAttr = root.getAttribute('data-custom-play') === 'true';
  const contrastInk = getContrastInkColor(accent);

  if (!hasCustomPlayAttr && !ec?.playIcon && !ec?.playButton) {
    root.style.setProperty('--play-color', contrastInk);
  }
  if (!ec?.activeButtonText && !ec?.activeButtons) {
    root.style.setProperty('--button-active-color', contrastInk);
  }
}

function applyThemeAttribute(theme: InterfaceTheme) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
}

function buildSyncState(state: PlayerStoreState, includeLyrics: boolean): PlayerSyncState {
  return {
    track: state.currentTrack,
    is_playing: state.isPlaying,
    position_ms: Math.round(state.positionMs),
    duration_ms: Math.round(state.durationMs),
    repeat_mode: state.repeatMode,
    shuffle: state.shuffle,
    volume: state.muted ? 0 : state.volume,
    lyrics: includeLyrics ? state.lyrics : null,
    loopy: state.loopy,
    accent_color: state.accentColor,
    secondary_color: state.secondaryColor,
  };
}

function broadcastState(state: PlayerStoreState, force = false) {
  if (!isTauriEnv()) return;
  const sleeping = powerManager.isSleeping();
  const miniVisible = powerManager.isMiniplayerVisible();
  if (sleeping && !miniVisible) return;
  const now = performance.now();
  const minInterval = sleeping ? 1000 : 250;
  if (!force && now - lastBroadcastAt < minInterval) return;
  lastBroadcastAt = now;
  const trackId = state.currentTrack?.id ?? null;
  const lyricsChanged =
    state.lyrics !== lastBroadcastLyricsRef || trackId !== lastBroadcastTrackId;
  const includeLyrics = force || lyricsChanged;
  if (includeLyrics) {
    lastBroadcastLyricsRef = state.lyrics;
    lastBroadcastTrackId = trackId;
  }
  void api.broadcastPlayerState(buildSyncState(state, includeLyrics)).catch(() => {});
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

const LS_GENERAL = 'aether_general_settings_v1';
const LS_LYRICS = 'aether_lyrics_settings_v1';
const LS_APPEARANCE = 'aether_appearance_settings_v1';
const LS_PERFORMANCE = 'aether_performance_settings_v1';
const LS_STORAGE = 'aether_storage_settings_v1';
const LS_CONNECTIONS = 'aether_connections_settings_v1';
const LS_INCLUDE_BETA_UPDATES = 'aether_include_beta_updates_v1';
const LS_KEYBOARD = 'aether_keyboard_settings_v1';
const LS_SIDEBAR_W = 'aether_sidebar_w';
const LS_AUDIO_OUTPUT = 'aether_audio_output_v1';
const LS_NORMALIZE = 'aether_normalize_v1';
const LS_AUTO_ADVANCE = 'aether_auto_advance_v1';
const LS_FALL_ASLEEP_GENTLY = 'aether_fall_asleep_gently_v1';
const LS_AUDIO_FX = 'aether_audio_fx_v1';
const LS_AUTO_PREAMP = 'aether_auto_preamp_v1';
const LS_AUTO_8D = 'aether_auto_8d_v1';
const LS_VIBE_PRESET = 'aether_vibe_preset_v1';
const LS_PLAYBACK_RATE = 'aether_playback_rate_v1';
const LS_PRESERVES_PITCH = 'aether_preserves_pitch_v1';
const LS_TRACK_ANALYSIS = 'aether_track_analysis_v1';
const LS_AUTOMIX = 'aether_automix_v1';
const LS_PLAYLIST_FOLDERS = 'aether_playlist_folders_v1';
const MAX_TRACK_ANALYSIS_ENTRIES = 100;

function loadInitialTrackAnalysis(): Record<string, TrackAnalysis> {
  try {
    const raw = localStorage.getItem(LS_TRACK_ANALYSIS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TrackAnalysis>;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

function pruneTrackAnalysis(
  map: Record<string, TrackAnalysis>
): Record<string, TrackAnalysis> {
  const entries = Object.entries(map);
  if (entries.length <= MAX_TRACK_ANALYSIS_ENTRIES) return map;
  entries.sort((a, b) => (b[1]?.analyzedAt ?? 0) - (a[1]?.analyzedAt ?? 0));
  return Object.fromEntries(entries.slice(0, MAX_TRACK_ANALYSIS_ENTRIES));
}

function loadInitialPlaylistFolders(): PlaylistFolder[] {
  try {
    const raw = localStorage.getItem(LS_PLAYLIST_FOLDERS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (f): f is PlaylistFolder =>
        f && typeof f.id === 'string' && typeof f.name === 'string' && Array.isArray(f.playlistIds)
    );
  } catch {
    return [];
  }
}

function syncAutomixToEngine(enabled: boolean): void {
  const engineWithAutomix = audioEngine as typeof audioEngine & {
    setAutomixEnabled?: (v: boolean) => void;
  };
  engineWithAutomix.setAutomixEnabled?.(enabled);
}

let sleepFadeActive = false;

function applyActiveEngineVolume(volume: number): void {
  if (activePlaybackEngine === 'spotify') {
    void spotifyPlayer.setVolume(volume);
  } else {
    audioEngine.setVolume(volume);
  }
}

function restoreSleepFadeVolume(volume: number): void {
  if (!sleepFadeActive) return;
  sleepFadeActive = false;
  const target = usePlayerStore.getState().muted ? 0 : volume;
  audioEngine.setVolume(target);
  if (activePlaybackEngine === 'spotify') {
    void spotifyPlayer.setVolume(target);
  }
}

function loadInitialAudioDynamics(): {
  playbackRate: number;
  preservesPitch: boolean;
  audioFx: AudioFxMode;
  vibePreset: MusicVibePresetId | null;
} {
  let savedRate: number | null = null;
  let savedPreserve: boolean | null = null;
  let savedFx: AudioFxMode | null = null;
  let savedVibe: MusicVibePresetId | null = null;

  try {
    const r = localStorage.getItem(LS_PLAYBACK_RATE);
    if (r !== null) {
      const parsed = Number(r);
      if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 2.0) {
        savedRate = Math.round(parsed * 100) / 100;
      }
    }
    const p = localStorage.getItem(LS_PRESERVES_PITCH);
    if (p !== null) {
      savedPreserve = p !== 'false';
    }
    const fx = localStorage.getItem(LS_AUDIO_FX);
    if (fx) {
      savedFx = fx as AudioFxMode;
    }
    const v = localStorage.getItem(LS_VIBE_PRESET);
    if (v) {
      savedVibe = v as MusicVibePresetId;
    }
  } catch {
    // ignore
  }

  // If vibePreset was stored without explicit rate/pitch, derive from preset so they never desync
  if (savedRate === null && savedVibe) {
    const preset = MUSIC_VIBE_PRESETS.find((p) => p.id === savedVibe);
    if (preset) {
      return {
        playbackRate: preset.rate,
        preservesPitch: savedPreserve ?? preset.preservesPitch,
        audioFx: savedFx ?? preset.audioFx,
        vibePreset: preset.id,
      };
    }
  }

  const playbackRate = savedRate ?? 1.0;
  const preservesPitch = savedPreserve ?? true;
  const audioFx = savedFx ?? 'none';
  const vibePreset = findMatchingVibePreset(playbackRate, preservesPitch, audioFx);

  return { playbackRate, preservesPitch, audioFx, vibePreset };
}

const INITIAL_AUDIO_DYNAMICS = loadInitialAudioDynamics();

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

function persistLocalAndTauri(lsKey: string, tauriKey: string, value: string): void {
  try {
    localStorage.setItem(lsKey, value);
  } catch {
    // ignore
  }
  if (isTauriEnv()) {
    void api.setSetting(tauriKey, value).catch(() => {});
  }
}

function getInitialSidebarWidth(): number {
  try {
    const saved = Number(localStorage.getItem(LS_SIDEBAR_W));
    if (Number.isFinite(saved) && saved >= 64) return saved;
  } catch {
    // ignore
  }
  return 304;
}

const DEFAULT_GENERAL_SETTINGS: GeneralSettings = {
  language: 'en',
  startupLaunch: 'off',
  closeToTray: false,
};

const DEFAULT_LYRICS_SETTINGS: LyricsSettings = {
  fontFamily: 'like_app',
  textSize: 'normal',
  highlightMode: 'word',
  furigana: true,
  romanizeCjk: false,
  autoAiSync: false,
  showTranslation: false,
  showRomanization: false,
  translationLang: 'en',
};

function getDefaultAppearanceSettings(): AppearanceSettings {
  const sw = getInitialSidebarWidth();
  return {
    libraryCoversOnly: sw <= 80,
    appFont: 'default',
    zoomPercent: 100,
    zoomPreset: 'default',
    blurredArtwork: true,
    artworkQuality: 'default',
  };
}

const DEFAULT_PERFORMANCE_SETTINGS: PerformanceSettings = {
  profile: 'balanced',
  frameRateLimit: 'adaptive',
  autoPerformance: true,
  energySaver: false,
  deepSleepEnabled: true,
  gpuAcceleratedScenes: true,
};

const PERFORMANCE_PROFILE_PRESETS: Record<PerformanceProfile, PerformanceSettings> = {
  ultra_light: {
    profile: 'ultra_light',
    frameRateLimit: 'adaptive',
    autoPerformance: true,
    energySaver: true,
    deepSleepEnabled: true,
    gpuAcceleratedScenes: true,
  },
  balanced: {
    profile: 'balanced',
    frameRateLimit: 'adaptive',
    autoPerformance: true,
    energySaver: false,
    deepSleepEnabled: true,
    gpuAcceleratedScenes: true,
  },
  full_visuals: {
    profile: 'full_visuals',
    frameRateLimit: '60',
    autoPerformance: true,
    energySaver: false,
    deepSleepEnabled: true,
    gpuAcceleratedScenes: true,
  },
};

function normalizePerformanceSettings(
  raw?: Partial<PerformanceSettings> | null
): PerformanceSettings {
  const p = raw ?? {};
  const profile: PerformanceProfile =
    p.profile === 'ultra_light' ||
    p.profile === 'balanced' ||
    p.profile === 'full_visuals'
      ? p.profile
      : DEFAULT_PERFORMANCE_SETTINGS.profile;
  const frameRateLimit =
    p.frameRateLimit === '60' ||
    p.frameRateLimit === '90' ||
    p.frameRateLimit === 'adaptive'
      ? p.frameRateLimit
      : DEFAULT_PERFORMANCE_SETTINGS.frameRateLimit;
  return {
    profile,
    frameRateLimit,
    autoPerformance:
      typeof p.autoPerformance === 'boolean'
        ? p.autoPerformance
        : DEFAULT_PERFORMANCE_SETTINGS.autoPerformance,
    energySaver:
      typeof p.energySaver === 'boolean'
        ? p.energySaver
        : DEFAULT_PERFORMANCE_SETTINGS.energySaver,
    deepSleepEnabled:
      typeof p.deepSleepEnabled === 'boolean'
        ? p.deepSleepEnabled
        : DEFAULT_PERFORMANCE_SETTINGS.deepSleepEnabled,
    gpuAcceleratedScenes:
      typeof p.gpuAcceleratedScenes === 'boolean'
        ? p.gpuAcceleratedScenes
        : DEFAULT_PERFORMANCE_SETTINGS.gpuAcceleratedScenes,
  };
}

function applyPerformanceToDom(perf: PerformanceSettings): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-perf-profile', perf.profile);
}

function stopSleepInterval(): void {
  if (sleepInterval !== null && typeof window !== 'undefined') {
    window.clearInterval(sleepInterval);
    sleepInterval = null;
  }
}

function startSleepIntervalIfNeeded(
  get: () => PlayerStoreState,
  set: (partial: Partial<PlayerStoreState>) => void
): void {
  if (typeof window === 'undefined') return;
  const st = get();
  if (st.sleepTimerMode !== 'duration' || st.sleepTimerEndsAt == null) {
    stopSleepInterval();
    return;
  }
  if (sleepInterval !== null) return;
  sleepInterval = window.setInterval(() => {
    const cur = get();
    if (cur.sleepTimerMode !== 'duration' || cur.sleepTimerEndsAt == null) {
      stopSleepInterval();
      return;
    }
    const remainingMs = cur.sleepTimerEndsAt - Date.now();
    if (remainingMs <= 0) {
      stopSleepInterval();
      if (activePlaybackEngine === 'spotify') {
        void spotifyPlayer.pause();
      } else {
        audioEngine.pause();
      }
      sleepFadeActive = false;
      const restoreVol = cur.muted ? 0 : cur.volume;
      audioEngine.setVolume(restoreVol);
      if (activePlaybackEngine === 'spotify') {
        void spotifyPlayer.setVolume(restoreVol);
      }
      set({ sleepTimerEndsAt: null, sleepTimerMode: 'off', isPlaying: false });
      broadcastState(get(), true);
      cur.showToast('Sleep timer ended — playback paused', 'info');
    } else if (cur.fallAsleepGently && remainingMs <= 8000 && cur.isPlaying) {
      const factor = Math.max(0.02, remainingMs / 8000);
      sleepFadeActive = true;
      const baseVol = cur.muted ? 0 : cur.volume;
      applyActiveEngineVolume(baseVol * factor);
    } else if (remainingMs > 8000) {
      restoreSleepFadeVolume(cur.volume);
    }
  }, 1000);
}

const DEFAULT_STORAGE_SETTINGS: StorageSettings = {
  quality: 'high',
  cacheLimitMb: 512,
};

const DEFAULT_CONNECTIONS_SETTINGS: ConnectionsSettings = {
  discordShowAs: 'aether',
  proxyType: 'auto',
  proxyUrl: '',
};

function normalizeDiscordShowAs(value: unknown): DiscordShowAs {
  if (value === 'aether' || value === 'artist' || value === 'song') {
    return value;
  }
  return 'aether';
}

function normalizeConnectionsSettings(
  raw?: Partial<ConnectionsSettings> | null
): ConnectionsSettings {
  const merged = { ...DEFAULT_CONNECTIONS_SETTINGS, ...(raw ?? {}) };
  return {
    ...merged,
    discordShowAs: normalizeDiscordShowAs(merged.discordShowAs),
  };
}

function loadInitialIncludeBetaUpdates(): boolean {
  try {
    const raw = localStorage.getItem(LS_INCLUDE_BETA_UPDATES);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function getDefaultKeyboardSettings(): KeyboardSettings {
  return {
    mediaKeysEnabled: true,
    globalShortcutsInOtherWindows: false,
    shortcuts: getDefaultShortcutsMap(),
  };
}

function loadInitialKeyboardSettings(): KeyboardSettings {
  const def = getDefaultKeyboardSettings();
  try {
    const raw = localStorage.getItem(LS_KEYBOARD);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<KeyboardSettings>;
    return {
      mediaKeysEnabled:
        typeof parsed.mediaKeysEnabled === 'boolean'
          ? parsed.mediaKeysEnabled
          : def.mediaKeysEnabled,
      globalShortcutsInOtherWindows:
        typeof parsed.globalShortcutsInOtherWindows === 'boolean'
          ? parsed.globalShortcutsInOtherWindows
          : def.globalShortcutsInOtherWindows,
      shortcuts: {
        ...def.shortcuts,
        ...(parsed.shortcuts ?? {}),
      },
    };
  } catch {
    return def;
  }
}

function applyAppearanceToDom(app: AppearanceSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--aether-font', resolveAppFontCss(app.appFont));
  const zoomPercent = Math.max(70, Math.min(130, Math.round(app.zoomPercent || 100)));
  const zoomRatio = zoomPercent / 100;
  root.style.setProperty('--app-zoom', zoomRatio.toFixed(2));
  if (zoomPercent !== 100) {
    root.setAttribute('data-custom-zoom', 'true');
  } else {
    root.removeAttribute('data-custom-zoom');
  }
  setStoredArtworkQuality(app.artworkQuality);
}

function applyLyricsToDom(lyr: LyricsSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--lyrics-font', resolveLyricFontCss(lyr.fontFamily));
  const scale = lyr.textSize === 'small' ? '0.86' : lyr.textSize === 'large' ? '1.18' : '1';
  root.style.setProperty('--lyrics-scale', scale);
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
  playbackRate: INITIAL_AUDIO_DYNAMICS.playbackRate,
  preservesPitch: INITIAL_AUDIO_DYNAMICS.preservesPitch,
  vibePreset: INITIAL_AUDIO_DYNAMICS.vibePreset,
  autoAdvance: (() => {
    try {
      const saved = localStorage.getItem(LS_AUTO_ADVANCE);
      return saved !== 'false';
    } catch {
      return true;
    }
  })(),
  fallAsleepGently: (() => {
    try {
      const saved = localStorage.getItem(LS_FALL_ASLEEP_GENTLY);
      return saved !== 'false';
    } catch {
      return true;
    }
  })(),
  sleepTimerMode: 'off',
  normalizeEnabled: (() => {
    const n = readStoredJson<{ enabled?: boolean; level?: 'quiet' | 'normal' | 'loud' }>(
      LS_NORMALIZE,
      { enabled: false, level: 'normal' }
    );
    return Boolean(n.enabled);
  })(),
  normalizeLevel: (() => {
    const n = readStoredJson<{ enabled?: boolean; level?: 'quiet' | 'normal' | 'loud' }>(
      LS_NORMALIZE,
      { enabled: false, level: 'normal' }
    );
    return n.level === 'quiet' || n.level === 'loud' ? n.level : 'normal';
  })(),
  audioOutputDeviceId: (() => {
    try {
      return localStorage.getItem(LS_AUDIO_OUTPUT) || 'default';
    } catch {
      return 'default';
    }
  })(),
  repeatMode: 'off',
  shuffle: false,
  lyrics: null,
  lyricsLoading: false,
  aiSyncLoading: false,
  translationLoading: false,
  lyricsTranslation: null,
  loopy: null,
  accentColor: '#7c6cff',
  secondaryColor: '#38bdf8',
  activeView: 'home',
  selectedPlaylistId: null,
  previewPlaylist: null,
  activeArtist: null,
  artistLoading: false,
  savingPlaylistId: null,
  playingContextLabel: 'Now Playing',
  playingSource: null,
  radioSeedTrack: null,
  radioTracks: [],
  radioLoading: false,
  cinemaOpen: false,
  cinemaStyle: 'lyric-focus',
  cinemaDrawerOpen: false,
  cinemaDrawerTab: 'looks',
  cinemaConfig: loadCinemaConfig(),
  eqOpen: false,
  queueOpen: false,
  quickSearchOpen: false,
  spotifyPairModalOpen: false,
  ytmPairModalOpen: false,
  swapSourceTrack: null,
  rightOpen: false,
  rightTab: 'lyrics',
  settingsTab: 'general',
  sidebarOpen: true,
  sidebarWidth: getInitialSidebarWidth(),
  isFullscreen: false,
  interfaceTheme: 'liquid-glass',
  glassPrefs: loadGlassPrefs(),
  navHistory: [{ view: 'home' }],
  navIndex: 0,
  canGoBack: false,
  canGoForward: false,
  eqEnabled: false,
  eqMode: 'pro',
  autoPreamp: (() => {
    try {
      return localStorage.getItem(LS_AUTO_PREAMP) === 'true';
    } catch {
      return false;
    }
  })(),
  audioFx: INITIAL_AUDIO_DYNAMICS.audioFx,
  auto8dSpeed: (() => {
    try {
      return localStorage.getItem(LS_AUTO_8D) === 'true';
    } catch {
      return false;
    }
  })(),
  eqPreset: 'Flat',
  eqBands: [...EQ_PRESETS.Flat],
  eqHistory: [],
  eqResponseView: 'response',
  customEqPresets: [],
  generalSettings: readStoredJson(LS_GENERAL, DEFAULT_GENERAL_SETTINGS),
  lyricsSettings: readStoredJson(LS_LYRICS, DEFAULT_LYRICS_SETTINGS),
  appearanceSettings: readStoredJson(LS_APPEARANCE, getDefaultAppearanceSettings()),
  performanceSettings: normalizePerformanceSettings(
    readStoredJson(LS_PERFORMANCE, DEFAULT_PERFORMANCE_SETTINGS)
  ),
  storageSettings: readStoredJson(LS_STORAGE, DEFAULT_STORAGE_SETTINGS),
  connectionsSettings: normalizeConnectionsSettings(
    readStoredJson(LS_CONNECTIONS, DEFAULT_CONNECTIONS_SETTINGS)
  ),
  keyboardSettings: loadInitialKeyboardSettings(),
  isCapturingShortcut: false,
  lastStreamResolution: null,
  trackBeatMap: null,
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
  soundcloudStatus: null,
  isSyncingAccounts: false,
  lastSyncedAt: null,
  discordRpcEnabled: true,
  toastMessage: null,
  toastType: 'info',
  miniplayerOpen: false,
  isImporting: false,
  openingEntityUri: null,
  trackAnalysis: loadInitialTrackAnalysis(),
  automixEnabled: (() => {
    try {
      return localStorage.getItem(LS_AUTOMIX) === 'true';
    } catch {
      return false;
    }
  })(),
  audioCacheInfo: null,
  playlistFolders: loadInitialPlaylistFolders(),
  creditsTrack: null,
  lightboxImage: null,
  updateInfo: null,
  updateChecking: false,
  updateDownloading: false,
  updateProgress: null,
  includeBetaUpdates: loadInitialIncludeBetaUpdates(),

  init: async () => {
    if (get().initialized) return;
    set({ initialized: true });
    const initState = get();
    applyAccentCssVars(
      initState.accentColor,
      initState.secondaryColor,
      initState.glassPrefs.elementColors
    );
    applyThemeAttribute(initState.interfaceTheme);
    applyGlassPrefsToDom(initState.glassPrefs);
    applyAppearanceToDom(initState.appearanceSettings);
    applyPerformanceToDom(initState.performanceSettings);
    applyLyricsToDom(initState.lyricsSettings);
    applyDocumentLanguage(initState.generalSettings.language);
    syncAutomixToEngine(initState.automixEnabled);

    audioEngine.setMediaKeysEnabled(initState.keyboardSettings.mediaKeysEnabled);
    audioEngine.setNormalization(
      initState.normalizeEnabled ? initState.normalizeLevel : 'off'
    );
    audioEngine.setPlaybackRate(initState.playbackRate);
    audioEngine.setPreservesPitch(initState.preservesPitch);
    audioEngine.setAudioFx(initState.audioFx);
    audioEngine.setAutoPreamp(initState.autoPreamp);
    audioEngine.setAuto8dSpeed(initState.auto8dSpeed);
    if (initState.audioOutputDeviceId && initState.audioOutputDeviceId !== 'default') {
      void audioEngine.setOutputDevice(initState.audioOutputDeviceId).catch(() => {});
    }

    audioEngine.setCallbacks({
      onTimeUpdate: (posMs, durMs) => {
        if (activePlaybackEngine !== 'audioEngine') return;
        const prev = get();
        const nextDur = durMs > 0 ? durMs : prev.durationMs;
        set({ positionMs: posMs, durationMs: nextDur });

        // Fall asleep gently fade during final 8 seconds for End-of-Track sleep mode
        if (prev.sleepTimerMode === 'end_of_track' && prev.fallAsleepGently && nextDur > 10000) {
          const remainingMs = nextDur - posMs;
          if (prev.isPlaying && remainingMs > 0 && remainingMs <= 8000) {
            const factor = Math.max(0.02, remainingMs / 8000);
            sleepFadeActive = true;
            audioEngine.setVolume(prev.volume * factor);
          } else if (remainingMs > 8000) {
            restoreSleepFadeVolume(prev.volume);
          }
        } else if (prev.sleepTimerMode === 'duration' && prev.sleepTimerEndsAt != null) {
          const remainingMs = prev.sleepTimerEndsAt - Date.now();
          if (remainingMs > 8000) {
            restoreSleepFadeVolume(prev.volume);
          }
        } else {
          restoreSleepFadeVolume(prev.volume);
        }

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
        if (activePlaybackEngine !== 'audioEngine') return;
        if (durMs > 0) {
          set({ durationMs: durMs });
          broadcastState(get(), true);
        }
      },
      onPlayingChange: (playing) => {
        if (activePlaybackEngine !== 'audioEngine') return;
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
        if (activePlaybackEngine !== 'audioEngine') return;
        const st = get();
        flushPlayRecord(10000);

        // Check End-of-Track sleep timer BEFORE Repeat One!
        if (st.sleepTimerMode === 'end_of_track') {
          audioEngine.pause();
          sleepFadeActive = false;
          audioEngine.setVolume(st.volume);
          set({ sleepTimerMode: 'off', sleepTimerEndsAt: null, isPlaying: false });
          broadcastState(get(), true);
          get().showToast('Sleep timer ended — playback paused', 'info');
          return;
        }

        if (st.repeatMode === 'one' && st.currentTrack) {
          audioEngine.seek(0);
          void audioEngine.play().catch(() => {});
          return;
        }

        if (!st.autoAdvance) {
          audioEngine.pause();
          set({ isPlaying: false });
          broadcastState(get(), true);
          return;
        }

        void get().nextTrack();
      },
      onError: (message) => {
        if (activePlaybackEngine !== 'audioEngine') return;
        const track = get().currentTrack;
        const reqId = playRequestId;
        if (track) {
          void attemptSilentAudioFallback(track, reqId, message).then((recovered) => {
            if (recovered || reqId !== playRequestId) return;
            set({ isLoadingStream: false, streamError: message, isPlaying: false });
            get().showToast(message, 'error');
          });
          return;
        }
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

    spotifyPlayer.setCallbacks({
      onTimeUpdate: (posMs, durMs) => {
        if (activePlaybackEngine !== 'spotify') return;
        const prev = get();
        const nextDur = durMs > 0 ? durMs : prev.durationMs;
        set({ positionMs: posMs, durationMs: nextDur });

        // Fall asleep gently fade during final 8 seconds for End-of-Track sleep mode
        if (prev.sleepTimerMode === 'end_of_track' && prev.fallAsleepGently && nextDur > 10000) {
          const remainingMs = nextDur - posMs;
          if (prev.isPlaying && remainingMs > 0 && remainingMs <= 8000) {
            const factor = Math.max(0.02, remainingMs / 8000);
            sleepFadeActive = true;
            const baseVol = prev.muted ? 0 : prev.volume;
            void spotifyPlayer.setVolume(baseVol * factor);
          } else if (remainingMs > 8000) {
            restoreSleepFadeVolume(prev.volume);
          }
        } else if (prev.sleepTimerMode === 'duration' && prev.sleepTimerEndsAt != null) {
          const remainingMs = prev.sleepTimerEndsAt - Date.now();
          if (remainingMs > 8000) {
            restoreSleepFadeVolume(prev.volume);
          }
        } else {
          restoreSleepFadeVolume(prev.volume);
        }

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
      onPlayingChange: (playing) => {
        if (activePlaybackEngine !== 'spotify') return;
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
        if (activePlaybackEngine !== 'spotify') return;
        const endedReqId = playRequestId;
        const st = get();
        flushPlayRecord(10000);

        if (st.sleepTimerMode === 'end_of_track') {
          void spotifyPlayer.pause();
          sleepFadeActive = false;
          const restoreVol = st.muted ? 0 : st.volume;
          audioEngine.setVolume(restoreVol);
          void spotifyPlayer.setVolume(restoreVol);
          set({ sleepTimerMode: 'off', sleepTimerEndsAt: null, isPlaying: false });
          broadcastState(get(), true);
          get().showToast('Sleep timer ended — playback paused', 'info');
          return;
        }

        if (st.repeatMode === 'one' && st.currentTrack) {
          void spotifyPlayer.seek(0).then(() => spotifyPlayer.resume()).catch(() => {});
          return;
        }

        if (!st.autoAdvance) {
          void spotifyPlayer.pause();
          set({ isPlaying: false });
          broadcastState(get(), true);
          return;
        }

        if (endedReqId === playRequestId) {
          void get().nextTrack();
        }
      },
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('fullscreenchange', () => {
        set({ isFullscreen: Boolean(document.fullscreenElement) });
      });
    }

    if (!keydownBound && typeof window !== 'undefined') {
      keydownBound = true;
      window.addEventListener('keydown', (e) => {
        if (e.defaultPrevented) return;
        const st = get();
        if (st.isCapturingShortcut) return;

        const target = e.target as HTMLElement | null;
        const isTyping =
          target != null &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable);

        const isSliderOrEq =
          target != null &&
          (Boolean(
            target.closest(
              '[data-eq-node], input[type="range"], [role="slider"], [role="listbox"], [role="menu"], [role="tablist"], [role="dialog"], [aria-modal="true"]'
            )
          ) ||
            target.getAttribute('role') === 'slider');

        const isBlockingModalOpen =
          st.quickSearchOpen ||
          Boolean(st.swapSourceTrack) ||
          Boolean(st.creditsTrack) ||
          st.eqOpen;

        const isArrowKey =
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown';

        if (e.key === 'Escape') {
          if (st.quickSearchOpen) set({ quickSearchOpen: false });
          else if (st.creditsTrack) set({ creditsTrack: null });
          else if (st.swapSourceTrack) set({ swapSourceTrack: null });
          else if (st.eqOpen) set({ eqOpen: false });
          else if (st.queueOpen) set({ queueOpen: false });
          else if (st.cinemaOpen) set({ cinemaOpen: false });
          return;
        }

        // Built-in Ctrl+0 zoom reset
        if ((e.ctrlKey || e.metaKey) && e.key === '0') {
          e.preventDefault();
          st.setZoomPercent(100, 'default');
          return;
        }

        const shortcuts = st.keyboardSettings.shortcuts;
        const hasModifier = e.ctrlKey || e.metaKey || e.altKey;

        // While typing in inputs or when a blocking modal (like Quick Search) is open,
        // only allow modifier-based global commands (e.g. Ctrl+K, F11)
        if ((isTyping || isBlockingModalOpen) && !hasModifier && e.key !== 'F11') return;

        // Skip arrow-key playback handlers when focused inside interactive widgets, menus, dialogs, EQ nodes, or sliders
        if (isSliderOrEq && !hasModifier && isArrowKey) {
          return;
        }

        if (matchShortcutCombo(e, shortcuts.open_quick_search)) {
          e.preventDefault();
          set((s) => ({ quickSearchOpen: !s.quickSearchOpen }));
          return;
        }
        if (matchShortcutCombo(e, shortcuts.toggle_fullscreen)) {
          e.preventDefault();
          void st.toggleFullscreen();
          return;
        }
        if (matchShortcutCombo(e, shortcuts.zoom_in)) {
          e.preventDefault();
          const nextZoom = Math.min(130, st.appearanceSettings.zoomPercent + 10);
          st.setZoomPercent(nextZoom);
          return;
        }
        if (matchShortcutCombo(e, shortcuts.zoom_out)) {
          e.preventDefault();
          const nextZoom = Math.max(70, st.appearanceSettings.zoomPercent - 10);
          st.setZoomPercent(nextZoom);
          return;
        }
        if (matchShortcutCombo(e, shortcuts.toggle_miniplayer)) {
          e.preventDefault();
          void st.toggleMiniplayer();
          return;
        }
        if (matchShortcutCombo(e, shortcuts.open_equalizer)) {
          e.preventDefault();
          st.setActiveView('settings');
          st.setSettingsTab('equalizer');
          return;
        }

        if (isTyping) return;

        if (matchShortcutCombo(e, shortcuts.nav_back)) {
          e.preventDefault();
          st.goBack();
        } else if (matchShortcutCombo(e, shortcuts.nav_forward)) {
          e.preventDefault();
          st.goForward();
        } else if (matchShortcutCombo(e, shortcuts.play_pause)) {
          e.preventDefault();
          void st.togglePlay();
        } else if (matchShortcutCombo(e, shortcuts.next_track)) {
          e.preventDefault();
          void st.nextTrack();
        } else if (matchShortcutCombo(e, shortcuts.prev_track)) {
          e.preventDefault();
          void st.prevTrack();
        } else if (matchShortcutCombo(e, shortcuts.seek_forward)) {
          e.preventDefault();
          st.seekTo(Math.min(st.durationMs, st.positionMs + 5000));
        } else if (matchShortcutCombo(e, shortcuts.seek_backward)) {
          e.preventDefault();
          st.seekTo(Math.max(0, st.positionMs - 5000));
        } else if (matchShortcutCombo(e, shortcuts.volume_up)) {
          e.preventDefault();
          st.setVolume(Math.min(1, st.volume + 0.05));
        } else if (matchShortcutCombo(e, shortcuts.volume_down)) {
          e.preventDefault();
          st.setVolume(Math.max(0, st.volume - 0.05));
        } else if (matchShortcutCombo(e, shortcuts.toggle_mute)) {
          e.preventDefault();
          st.toggleMute();
        } else if (matchShortcutCombo(e, shortcuts.toggle_shuffle)) {
          e.preventDefault();
          st.toggleShuffle();
        } else if (matchShortcutCombo(e, shortcuts.cycle_repeat)) {
          e.preventDefault();
          st.cycleRepeatMode();
        } else if (matchShortcutCombo(e, shortcuts.toggle_like)) {
          if (st.currentTrack) {
            e.preventDefault();
            void st.toggleFavorite(st.currentTrack);
          }
        } else if (matchShortcutCombo(e, shortcuts.toggle_lyrics)) {
          e.preventDefault();
          st.toggleRightPanelTab('lyrics');
        } else if (matchShortcutCombo(e, shortcuts.toggle_queue)) {
          e.preventDefault();
          st.toggleRightPanelTab('queue');
        } else if (matchShortcutCombo(e, shortcuts.toggle_details)) {
          e.preventDefault();
          st.toggleRightPanelTab('details');
        } else if (matchShortcutCombo(e, shortcuts.toggle_cinema)) {
          if (st.currentTrack) {
            e.preventDefault();
            set((s) => ({ cinemaOpen: !s.cinemaOpen }));
          }
        }
      });
    }

    if (!unsubPowerStore) {
      let prevSleeping = powerManager.isSleeping();
      unsubPowerStore = powerManager.subscribe((pmState) => {
        if (prevSleeping && !pmState.sleeping) {
          broadcastState(get(), true);
        }
        prevSleeping = pmState.sleeping;
      });
    }

    startSleepIntervalIfNeeded(get, set);

    if (!isTauriEnv()) {
      powerManager.setDeepSleepEnabled(initState.performanceSettings.deepSleepEnabled);
      return;
    }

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
            case 'request-full-state':
              broadcastState(get(), true);
              break;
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
            case 'toggle-shuffle':
              get().toggleShuffle();
              break;
            case 'toggle-mute':
              get().toggleMute();
              break;
            case 'set-volume': {
              let v: number | null = null;
              if (typeof payload === 'number') {
                v = payload;
              } else if (payload && typeof payload === 'object') {
                const p = payload as { volume?: number };
                if (typeof p.volume === 'number') v = p.volume;
              }
              if (v != null && Number.isFinite(v)) {
                get().setVolume(v);
              }
              break;
            }
            case 'set-loop-a': {
              const st = get();
              if (!st.currentTrack) break;
              const p =
                payload && typeof payload === 'object'
                  ? (payload as { sec?: number })
                  : null;
              const sec =
                typeof p?.sec === 'number' && Number.isFinite(p.sec)
                  ? Number(p.sec.toFixed(2))
                  : Number((audioEngine.getCurrentTimeMs() / 1000).toFixed(2));
              const hasB =
                st.loopy?.end_sec != null && st.loopy.end_sec > sec + 0.2;
              void st.updateLoopy({
                start_sec: sec,
                loop_enabled: hasB ? true : st.loopy?.loop_enabled ?? false,
              });
              break;
            }
            case 'set-loop-b': {
              const st = get();
              if (!st.currentTrack) break;
              const p =
                payload && typeof payload === 'object'
                  ? (payload as { sec?: number })
                  : null;
              const sec =
                typeof p?.sec === 'number' && Number.isFinite(p.sec)
                  ? Number(p.sec.toFixed(2))
                  : Number((audioEngine.getCurrentTimeMs() / 1000).toFixed(2));
              const startSec = st.loopy?.start_sec ?? 0;
              const valid = sec > startSec + 0.2;
              void st.updateLoopy({
                start_sec: st.loopy?.start_sec ?? 0,
                end_sec: sec,
                loop_enabled: valid,
              });
              break;
            }
            case 'toggle-loop': {
              const st = get();
              if (!st.currentTrack) break;
              if (st.loopy?.loop_enabled) {
                void st.updateLoopy({ loop_enabled: false });
              } else {
                const curSec = audioEngine.getCurrentTimeMs() / 1000;
                const durSec = Math.max(0, st.durationMs / 1000);
                const startSec = st.loopy?.start_sec ?? Math.max(0, curSec - 5);
                const endSec =
                  st.loopy?.end_sec ??
                  Math.min(durSec || startSec + 10, startSec + 15);
                if (endSec > startSec + 0.2) {
                  void st.updateLoopy({
                    start_sec: Number(startSec.toFixed(2)),
                    end_sec: Number(endSec.toFixed(2)),
                    loop_enabled: true,
                  });
                }
              }
              break;
            }
            case 'clear-loop':
              void get().clearLoopy();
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

    // Listen to Google / Spotify / SoundCloud Auth Completion events
    try {
      if (unlistenAuth) unlistenAuth();
      unlistenAuth = await listen<{
        provider?: 'ytm' | 'spotify' | 'soundcloud' | 'all';
        connected?: boolean;
        synced?: boolean;
      }>(
        'aether://auth-updated',
        (event) => {
          const { provider, connected, synced } = event.payload ?? {};
          void (async () => {
            if (provider === 'all' && synced === true) {
              if (inFlightSyncPromise) return;
              await Promise.allSettled([
                get().refreshYtmStatus(),
                get().refreshSpotifyStatus(),
                get().refreshSoundcloudStatus(),
                get().refreshLibrary(),
                get().refreshHome(),
              ]);
              return;
            }

            await Promise.allSettled([
              get().refreshYtmStatus(),
              get().refreshSpotifyStatus(),
              get().refreshSoundcloudStatus(),
            ]);

            if (connected === true) {
              const label =
                provider === 'spotify'
                  ? 'Spotify'
                  : provider === 'ytm'
                    ? 'YouTube Music'
                    : provider === 'soundcloud'
                      ? 'SoundCloud'
                      : 'your account';
              get().showToast(`Signed in to ${label} — syncing your library…`, 'info');
              await get().syncAllAccounts(false);
            } else if (connected === false) {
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

    // Listen to global OS media hotkeys & tray playback actions
    try {
      if (unlistenMediaToggle) unlistenMediaToggle();
      if (unlistenMediaNext) unlistenMediaNext();
      if (unlistenMediaPrev) unlistenMediaPrev();
      unlistenMediaToggle = await listen('aether://media-toggle', () => {
        void get().togglePlay();
      });
      unlistenMediaNext = await listen('aether://media-next', () => {
        void get().nextTrack();
      });
      unlistenMediaPrev = await listen('aether://media-prev', () => {
        void get().prevTrack();
      });
    } catch {
      // ignore outside Tauri
    }

    // Listen to In-App Updater download progress events
    try {
      if (unlistenUpdateProgress) unlistenUpdateProgress();
      unlistenUpdateProgress = await listen<UpdateProgress>(
        'aether://update-progress',
        (event) => {
          const payload = event.payload;
          if (!payload) return;
          set({
            updateProgress: payload,
            updateDownloading: payload.stage === 'downloading' || payload.stage === 'launching',
          });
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
      api.spotifyGetStatus().then((spotifyStatus) => {
        set({ spotifyStatus });
        if (spotifyStatus.connected && spotifyStatus.product?.toLowerCase() === 'premium') {
          spotifyPlayer.prewarm(get().volume);
        }
      }),
      api.ytmGetStatus().then((ytmStatus) => set({ ytmStatus })),
      api.soundcloudGetStatus().then((soundcloudStatus) => set({ soundcloudStatus })),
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
      api.getSetting('audio_fx').then((val) => {
        if (val) {
          const fx = val as AudioFxMode;
          set({ audioFx: fx });
          audioEngine.setAudioFx(fx);
        }
      }),
      api.getSetting('auto_preamp').then((val) => {
        if (val != null) {
          const enabled = val === 'true';
          set({ autoPreamp: enabled });
          audioEngine.setAutoPreamp(enabled);
        }
      }),
      api.getSetting('auto_8d_speed').then((val) => {
        if (val != null) {
          const enabled = val === 'true';
          set({ auto8dSpeed: enabled });
          audioEngine.setAuto8dSpeed(enabled);
        }
      }),
      api.getSetting('normalize_settings').then((raw) => {
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw) as {
            enabled?: boolean;
            level?: 'quiet' | 'normal' | 'loud';
          };
          const enabled = Boolean(parsed.enabled);
          const level =
            parsed.level === 'quiet' || parsed.level === 'loud' ? parsed.level : 'normal';
          set({ normalizeEnabled: enabled, normalizeLevel: level });
          audioEngine.setNormalization(enabled ? level : 'off');
        } catch {
          // ignore
        }
      }),
      api.getSetting('audio_output_device').then((val) => {
        if (val) {
          set({ audioOutputDeviceId: val });
          if (val !== 'default') {
            void audioEngine.setOutputDevice(val).catch(() => {});
          }
        }
      }),
      api.getSetting('auto_advance').then((val) => {
        if (val != null) set({ autoAdvance: val !== 'false' });
      }),
      api.getSetting('fall_asleep_gently').then((val) => {
        if (val != null) set({ fallAsleepGently: val !== 'false' });
      }),
      api.getSetting('general_settings').then((raw) => {
        if (!raw) return;
        try {
          const next = { ...DEFAULT_GENERAL_SETTINGS, ...JSON.parse(raw) } as GeneralSettings;
          set({ generalSettings: next });
          applyDocumentLanguage(next.language);
        } catch {
          // ignore
        }
      }),
      api.getSetting('playlist_folders_json').then((raw) => {
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const valid = parsed.filter(
              (f): f is PlaylistFolder =>
                f &&
                typeof f.id === 'string' &&
                typeof f.name === 'string' &&
                Array.isArray(f.playlistIds)
            );
            set({ playlistFolders: valid });
            try {
              localStorage.setItem(LS_PLAYLIST_FOLDERS, JSON.stringify(valid));
            } catch {
              // ignore
            }
          }
        } catch {
          // ignore
        }
      }),
      api.getSetting('automix_enabled').then((val) => {
        if (val != null) {
          const enabled = val === 'true';
          set({ automixEnabled: enabled });
          syncAutomixToEngine(enabled);
        }
      }),
      api.getAudioCacheInfo().then((audioCacheInfo) => set({ audioCacheInfo })),
      api.getSetting('lyrics_settings').then((raw) => {
        if (!raw) return;
        try {
          const next = { ...DEFAULT_LYRICS_SETTINGS, ...JSON.parse(raw) } as LyricsSettings;
          set({ lyricsSettings: next });
          applyLyricsToDom(next);
        } catch {
          // ignore
        }
      }),
      api.getSetting('appearance_settings').then((raw) => {
        if (!raw) return;
        try {
          const next = {
            ...getDefaultAppearanceSettings(),
            ...JSON.parse(raw),
          } as AppearanceSettings;
          set({ appearanceSettings: next });
          applyAppearanceToDom(next);
        } catch {
          // ignore
        }
      }),
      api.getSetting('performance_settings').then((raw) => {
        if (!raw) return;
        try {
          const normalized = normalizePerformanceSettings(
            JSON.parse(raw) as Partial<PerformanceSettings>
          );
          set({ performanceSettings: normalized });
          applyPerformanceToDom(normalized);
          try {
            localStorage.setItem(LS_PERFORMANCE, JSON.stringify(normalized));
          } catch {
            // ignore
          }
        } catch {
          // ignore
        }
      }),
      api.getSetting('storage_settings').then((raw) => {
        if (!raw) return;
        try {
          set({ storageSettings: { ...DEFAULT_STORAGE_SETTINGS, ...JSON.parse(raw) } });
        } catch {
          // ignore
        }
      }),
      api.getSetting('connections_settings').then((raw) => {
        if (!raw) return;
        try {
          const normalized = normalizeConnectionsSettings(
            JSON.parse(raw) as Partial<ConnectionsSettings>
          );
          set({
            connectionsSettings: normalized,
          });
        } catch {
          // ignore
        }
      }),
      api.getSetting('include_beta_updates').then((val) => {
        if (val === 'true' || val === 'false') {
          const enabled = val === 'true';
          set({ includeBetaUpdates: enabled });
          try {
            localStorage.setItem(LS_INCLUDE_BETA_UPDATES, String(enabled));
          } catch {
            // ignore
          }
        }
      }),
      api.getSetting('keyboard_settings').then((raw) => {
        if (!raw) return;
        try {
          const def = getDefaultKeyboardSettings();
          const parsed = JSON.parse(raw) as Partial<KeyboardSettings>;
          const next: KeyboardSettings = {
            mediaKeysEnabled:
              typeof parsed.mediaKeysEnabled === 'boolean'
                ? parsed.mediaKeysEnabled
                : def.mediaKeysEnabled,
            globalShortcutsInOtherWindows:
              typeof parsed.globalShortcutsInOtherWindows === 'boolean'
                ? parsed.globalShortcutsInOtherWindows
                : def.globalShortcutsInOtherWindows,
            shortcuts: { ...def.shortcuts, ...(parsed.shortcuts ?? {}) },
          };
          set({ keyboardSettings: next });
          audioEngine.setMediaKeysEnabled(next.mediaKeysEnabled);
        } catch {
          // ignore
        }
      }),
    ]);

    const afterHydrate = get();
    const resolvedPerf = normalizePerformanceSettings(afterHydrate.performanceSettings);
    applyPerformanceToDom(resolvedPerf);
    powerManager.setDeepSleepEnabled(resolvedPerf.deepSleepEnabled);
    void api.setDeepSleepEnabled(resolvedPerf.deepSleepEnabled);

    const matchedVibe = findMatchingVibePreset(
      afterHydrate.playbackRate,
      afterHydrate.preservesPitch,
      afterHydrate.audioFx
    );
    set({ vibePreset: matchedVibe });

    broadcastState(get(), true);
    if (
      afterHydrate.currentTrack &&
      afterHydrate.isPlaying &&
      afterHydrate.discordRpcEnabled
    ) {
      syncDiscordRpc(afterHydrate);
    }

    if (typeof window !== 'undefined') {
      if (startupUpdateTimer !== null) {
        window.clearTimeout(startupUpdateTimer);
      }
      startupUpdateTimer = window.setTimeout(() => {
        startupUpdateTimer = null;
        void get().checkForUpdates(true);
      }, 6000);
    }

    if (
      afterHydrate.currentTrack &&
      needsFullReleaseDate(afterHydrate.currentTrack.release_date)
    ) {
      triggerReleaseDateBackfill(afterHydrate.currentTrack);
    }

    if (
      typeof window !== 'undefined' &&
      (afterHydrate.spotifyStatus?.connected ||
        afterHydrate.ytmStatus?.connected ||
        afterHydrate.soundcloudStatus?.connected)
    ) {
      window.setTimeout(() => {
        const st = get();
        if (
          st.spotifyStatus?.connected ||
          st.ytmStatus?.connected ||
          st.soundcloudStatus?.connected
        ) {
          void st.syncAllAccounts(true);
        }
      }, 2500);
    }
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
      if (spotifyStatus.connected && spotifyStatus.product?.toLowerCase() === 'premium') {
        spotifyPlayer.prewarm(get().volume);
      }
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

  refreshSoundcloudStatus: async () => {
    if (!isTauriEnv()) return;
    try {
      const soundcloudStatus = await api.soundcloudGetStatus();
      set({ soundcloudStatus });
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
    set({ ytmPairModalOpen: true });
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

  syncYtmLibrary: async () => {
    if (!isTauriEnv()) return;
    set({ isSyncingAccounts: true });
    try {
      await api.ytmSyncLibrary();
      await Promise.allSettled([
        get().refreshYtmStatus(),
        get().refreshLibrary(),
      ]);
      get().showToast('Synced your YouTube Music library!', 'success');
    } catch (err) {
      get().showToast(
        `YouTube Music sync failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      set({ isSyncingAccounts: false });
    }
  },

  loginSpotify: async () => {
    if (!isTauriEnv()) return;
    spotifyPlayer.resetUnavailable();
    set({ spotifyPairModalOpen: true });
  },

  disconnectSpotify: async () => {
    if (!isTauriEnv()) return;
    try {
      spotifyPlayer.disconnect();
      spotifyPlayer.resetUnavailable();
      if (activePlaybackEngine === 'spotify') {
        activePlaybackEngine = 'audioEngine';
        set({ isPlaying: false });
      }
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

  loginSoundcloud: async () => {
    if (!isTauriEnv()) return;
    try {
      const mode = await api.soundcloudStartOauth();
      get().showToast(
        mode === 'oauth'
          ? 'Complete SoundCloud sign-in in your browser'
          : 'Sign in to SoundCloud in the popup window',
        'info'
      );
    } catch {
      try {
        await api.soundcloudLoginWindow();
        get().showToast('Sign in to SoundCloud in the popup window', 'info');
      } catch (err) {
        get().showToast(
          `Could not open SoundCloud sign-in: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    }
  },

  connectSoundcloud: async (tokenOrCookie) => {
    if (!isTauriEnv()) return null;
    const trimmed = tokenOrCookie.trim();
    if (!trimmed) {
      get().showToast('Paste a SoundCloud OAuth token or cookie string first', 'error');
      return null;
    }
    set({ isSyncingAccounts: true });
    try {
      const status = await api.soundcloudConnect(trimmed);
      set({ soundcloudStatus: status });
      get().showToast(
        status.username
          ? `Connected SoundCloud as ${status.username} — syncing library…`
          : 'Connected SoundCloud — syncing library…',
        'success'
      );
      try {
        await api.soundcloudSyncLibrary();
      } catch {
        // sync error is non-fatal for connect
      }
      await Promise.allSettled([
        get().refreshSoundcloudStatus(),
        get().refreshLibrary(),
      ]);
      return status;
    } catch (err) {
      get().showToast(
        `Could not connect SoundCloud: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    } finally {
      set({ isSyncingAccounts: false });
    }
  },

  disconnectSoundcloud: async () => {
    if (!isTauriEnv()) return;
    try {
      await api.soundcloudDisconnect();
      await Promise.allSettled([
        get().refreshSoundcloudStatus(),
        get().refreshLibrary(),
      ]);
      get().showToast('Signed out of SoundCloud', 'info');
    } catch (err) {
      get().showToast(
        `Could not sign out of SoundCloud: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  syncSoundcloudLibrary: async () => {
    if (!isTauriEnv()) return;
    set({ isSyncingAccounts: true });
    try {
      await api.soundcloudSyncLibrary();
      await Promise.allSettled([
        get().refreshSoundcloudStatus(),
        get().refreshLibrary(),
      ]);
      get().showToast('Synced your SoundCloud Likes & Playlists!', 'success');
    } catch (err) {
      get().showToast(
        `SoundCloud sync failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      set({ isSyncingAccounts: false });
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
          get().refreshSoundcloudStatus(),
          get().refreshLibrary(),
          get().refreshHome(),
        ]);
        set({ lastSyncedAt: Date.now() });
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
      await get().openArtist(uri);
      return null;
    }
    return get().previewEntity(uri);
  },

  previewSpotifyEntity: async (uri) => {
    return get().previewEntity(uri, 'spotify');
  },

  openSpotifyArtist: async (uri) => {
    return get().openArtist(uri, 'spotify');
  },

  previewEntity: async (uri, source) => {
    if (!isTauriEnv() || !uri) return null;
    const resolvedSource: TrackSource = uri.startsWith('ytm:')
      ? 'ytm'
      : uri.startsWith('soundcloud:')
        ? 'soundcloud'
        : uri.startsWith('spotify:')
          ? 'spotify'
          : source ?? 'spotify';

    if (uri.includes(':artist:') || uri.includes('/artist/')) {
      await get().openArtist(uri, resolvedSource);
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
        const pl =
          resolvedSource === 'ytm'
            ? await api.ytmPreviewEntity(uri)
            : resolvedSource === 'soundcloud'
              ? await api.soundcloudPreviewEntity(uri)
              : await api.spotifyPreviewEntity(uri);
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
        const label =
          resolvedSource === 'ytm'
            ? 'YouTube Music'
            : resolvedSource === 'soundcloud'
              ? 'SoundCloud'
              : 'Spotify';
        get().showToast(
          `Could not open ${label} item: ${err instanceof Error ? err.message : String(err)}`,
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

  openArtist: async (uri, source) => {
    if (!isTauriEnv() || !uri) return null;
    const resolvedSource: TrackSource = uri.startsWith('ytm:')
      ? 'ytm'
      : uri.startsWith('soundcloud:')
        ? 'soundcloud'
        : uri.startsWith('spotify:')
          ? 'spotify'
          : source ?? 'spotify';
    set((st) => ({
      openingEntityUri: uri,
      artistLoading: true,
      activeView: 'artist',
      ...pushNavHistory(st, { view: 'artist', artistUri: uri }),
    }));
    try {
      const detail =
        resolvedSource === 'ytm'
          ? await api.ytmGetArtist(uri)
          : resolvedSource === 'soundcloud'
            ? await api.soundcloudGetArtist(uri)
            : await api.spotifyGetArtist(uri);
      set({
        openingEntityUri: null,
        artistLoading: false,
        activeArtist: { ...detail, source: detail.source ?? resolvedSource },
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

  playTrack: async (track, newQueue, startIndex) => {
    const reqId = ++playRequestId;
    restoreSleepFadeVolume(get().volume);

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
    let nextContextLabel = get().playingContextLabel;
    let nextPlayingSource = get().playingSource;

    const derivePlayingContext = (): { label: string; source: PlayingSourceContext | null } => {
      const st = get();
      switch (st.activeView) {
        case 'playlist': {
          const isPreview =
            Boolean(st.previewPlaylist && st.previewPlaylist.id === st.selectedPlaylistId);
          const pl =
            (isPreview
              ? st.previewPlaylist
              : st.playlists.find((p) => p.id === st.selectedPlaylistId)) ?? null;
          const label = pl?.name ? `From ${pl.name}` : 'From Playlist';
          return {
            label,
            source: {
              view: 'playlist',
              playlistId: st.selectedPlaylistId,
              previewPlaylist: isPreview ? st.previewPlaylist : null,
              label,
            },
          };
        }
        case 'liked':
          return {
            label: 'From Liked Songs',
            source: { view: 'liked', label: 'From Liked Songs' },
          };
        case 'artist': {
          const label = st.activeArtist?.name ? `From ${st.activeArtist.name}` : 'From Artist';
          return {
            label,
            source: {
              view: 'artist',
              artistUri: st.activeArtist?.uri ?? null,
              label,
            },
          };
        }
        case 'radio': {
          const label = st.radioSeedTrack ? `${st.radioSeedTrack.title} Radio` : 'Track Radio';
          return {
            label,
            source: { view: 'radio', label },
          };
        }
        case 'home':
          return { label: 'Now Playing', source: null };
        case 'search':
          return { label: 'From Search', source: null };
        case 'recents':
          return {
            label: 'From Recents',
            source: { view: 'recents', label: 'From Recents' },
          };
        case 'local':
          return {
            label: 'From Local Files',
            source: { view: 'local', label: 'From Local Files' },
          };
        case 'library':
          return {
            label: 'From Library',
            source: { view: 'library', label: 'From Library' },
          };
        default:
          return {
            label: st.playingContextLabel || 'Now Playing',
            source: st.playingSource,
          };
      }
    };

    if (newQueue && newQueue.length > 0) {
      nextQueue = [...newQueue];
      if (typeof startIndex === 'number' && startIndex >= 0 && startIndex < nextQueue.length) {
        nextIndex = startIndex;
      } else {
        const found = nextQueue.findIndex((t) => t.id === track.id);
        nextIndex = found >= 0 ? found : 0;
      }
      const ctx = derivePlayingContext();
      nextContextLabel = ctx.label;
      nextPlayingSource = ctx.source;
    } else {
      const existingIdx = nextQueue.findIndex((t) => t.id === track.id);
      if (existingIdx >= 0) {
        nextIndex = existingIdx;
      } else {
        nextQueue = [track];
        nextIndex = 0;
        const ctx = derivePlayingContext();
        nextContextLabel = ctx.label;
        nextPlayingSource = ctx.source;
      }
    }

    const prevTrackId = get().currentTrack?.id;
    const prevCinemaCfg = get().cinemaConfig;
    let nextCinemaCfg = prevCinemaCfg;
    if (prevCinemaCfg.adjust.newLookPerSong && prevTrackId !== track.id && CINEMA_LOOKS.length > 1) {
      let hash = 0;
      for (let i = 0; i < track.id.length; i++) {
        hash = (hash * 31 + track.id.charCodeAt(i)) >>> 0;
      }
      let idx = hash % CINEMA_LOOKS.length;
      if (CINEMA_LOOKS[idx].id === prevCinemaCfg.lookId) {
        idx = (idx + 1) % CINEMA_LOOKS.length;
      }
      nextCinemaCfg = {
        ...prevCinemaCfg,
        lookId: CINEMA_LOOKS[idx].id,
      };
      saveCinemaConfig(nextCinemaCfg);
    }

    audioEngine.setLoopyConfig(null);
    audioEngine.setTrackReplayGainDb(null);
    audioEngine.setTrimCues(0, 0);
    beatMapRequestId += 1;

    set({
      currentTrack: track,
      queue: nextQueue,
      queueIndex: nextIndex,
      playingContextLabel: nextContextLabel,
      playingSource: nextPlayingSource,
      cinemaConfig: nextCinemaCfg,
      isLoadingStream: true,
      streamError: null,
      positionMs: 0,
      durationMs: track.duration_ms || 0,
      lyrics: null,
      lyricsLoading: true,
      aiSyncLoading: false,
      translationLoading: false,
      lyricsTranslation: null,
      loopy: null,
      trackBeatMap: null,
    });

    broadcastState(get(), true);
    audioEngine.updateMediaSession(track, false, 0, track.duration_ms || 0);

    const proxyPort = get().appInfo?.proxy_port;
    void extractColorsFromImage(track.artwork_url, proxyPort).then(({ accent, secondary }) => {
      if (reqId !== playRequestId) return;
      const gp = get().glassPrefs;
      if (gp.themeId === 'from_song' && !gp.accentOverride && !gp.elementColors?.accent) {
        applyAccentCssVars(accent, secondary, gp.elementColors);
      }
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
        const ls = get().lyricsSettings;
        if (
          ls.autoAiSync &&
          (lyricsData.sync_type === 'plain' || lyricsData.sync_type === 'none') &&
          !autoAiSyncedTracks.has(track.id)
        ) {
          autoAiSyncedTracks.add(track.id);
          void get().runAiSyncLyrics();
        } else if (
          (ls.showTranslation || ls.showRomanization) &&
          (lyricsData.lines.length > 0 || lyricsData.plain_text.trim().length > 0)
        ) {
          void get().fetchLyricsTranslation();
        }
      })
      .catch(() => {
        if (reqId !== playRequestId) return;
        set({ lyricsLoading: false });
      });

    triggerReleaseDateBackfill(track);

    const spotifyTrackId =
      track.spotify_id ||
      (track.source === 'spotify' && track.id.startsWith('spotify:')
        ? track.id.split(':').pop() || null
        : track.source === 'spotify'
          ? track.id
          : null);
    const spStatus = get().spotifyStatus;
    const isSpotifyPremiumEligible =
      Boolean(spotifyTrackId) &&
      Boolean(spStatus?.connected) &&
      spStatus?.product?.toLowerCase() === 'premium' &&
      !spotifyPlayer.isUnavailable();

    if (isSpotifyPremiumEligible && spotifyTrackId) {
      try {
        // Strict mutual exclusion: stop audioEngine before starting Spotify SDK
        audioEngine.pause();
        const effectiveVol = get().muted ? 0 : get().volume;
        await spotifyPlayer.playTrack(spotifyTrackId, effectiveVol);
        if (reqId !== playRequestId) {
          void spotifyPlayer.pause();
          return;
        }
        activePlaybackEngine = 'spotify';
        console.info(
          '[INFO] [Playback] Playing via Spotify Official (Premium):',
          track.title,
          '—',
          track.artist
        );
        set({ isLoadingStream: false, streamError: null, isPlaying: true });
        broadcastState(get(), true);
        syncDiscordRpc(get());
        return;
      } catch (spErr) {
        if (reqId !== playRequestId) return;
        const reason = spErr instanceof Error ? spErr.message : String(spErr);
        console.info(
          '[INFO] [Playback] Spotify Official unavailable (',
          reason,
          ') — falling back to Fallback Resolver (Free/YTM):',
          track.title
        );
        void spotifyPlayer.pause();
        activePlaybackEngine = 'audioEngine';
      }
    } else {
      // Strict mutual exclusion: pause Spotify SDK before playing via audioEngine
      if (activePlaybackEngine === 'spotify') {
        void spotifyPlayer.pause();
      }
      activePlaybackEngine = 'audioEngine';
      console.info(
        '[INFO] [Playback] Playing via Fallback Resolver (Free/YTM):',
        track.title,
        '—',
        track.artist
      );
    }

    try {
      let resolution = getCachedStreamResolution(track.id);
      if (!resolution) {
        resolution = await api.resolveStream(track);
        if (reqId !== playRequestId) return;
        setCachedStreamResolution(track.id, resolution);
      }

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

      const bmReqId = ++beatMapRequestId;
      const localPath = track.id.startsWith('local:') ? track.id.slice('local:'.length) : null;
      const fetchBeatMapWithRetry = async () => {
        const retryDelaysMs = [0, 1500, 3000];
        for (const delay of retryDelaysMs) {
          if (delay > 0) {
            await new Promise((r) => window.setTimeout(r, delay));
          }
          if (bmReqId !== beatMapRequestId || get().currentTrack?.id !== track.id) return;
          try {
            const map = await api.getTrackBeatMap(track.id, resolution.proxy_url, localPath);
            if (bmReqId !== beatMapRequestId || get().currentTrack?.id !== track.id) return;
            if (map) {
              set({ trackBeatMap: map });
              audioEngine.setTrackReplayGainDb(
                typeof map.gain_db === 'number' ? map.gain_db : null
              );
              audioEngine.setTrimCues(map.intro_end_ms ?? 0, map.outro_start_ms ?? 0);
              if ((map.bpm && map.bpm > 0) || map.key_name || map.camelot) {
                get().setTrackAnalysis({
                  trackId: track.id,
                  bpm: map.bpm && map.bpm > 0 ? Math.round(map.bpm) : null,
                  camelotKey: map.camelot || null,
                  musicalKey: map.key_name || null,
                  analyzedAt: Date.now(),
                });
              }
              return;
            }
          } catch {
            // retry if attempts remain
          }
        }
      };
      void fetchBeatMapWithRetry();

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
              prefetchUpcomingTrack(filtered[0]);
            }
          })
          .catch(() => {});
      } else {
        if (currentIdx + 1 < currentQueue.length) {
          prefetchUpcomingTrack(currentQueue[currentIdx + 1]);
        }
        if (currentIdx + 2 < currentQueue.length) {
          prefetchUpcomingTrack(currentQueue[currentIdx + 2]);
        }
      }
    } catch (err) {
      if (reqId !== playRequestId) return;
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : 'Could not resolve audio stream';
      const recovered = await attemptSilentAudioFallback(track, reqId, msg);
      if (recovered || reqId !== playRequestId) return;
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

  playNext: (track) => {
    const st = get();
    if (!st.currentTrack || st.queue.length === 0 || st.queueIndex < 0) {
      void st.playTrack(track, [track], 0);
      return;
    }
    const insertAt = Math.min(st.queue.length, st.queueIndex + 1);
    const nextQueue = [...st.queue];
    nextQueue.splice(insertAt, 0, track);
    set({ queue: nextQueue });
    get().showToast(`Playing "${track.title}" next`, 'success');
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
    if (activePlaybackEngine === 'spotify') {
      if (st.isPlaying) {
        await spotifyPlayer.pause();
        restoreSleepFadeVolume(st.volume);
        set({ isPlaying: false });
        broadcastState(get(), true);
        syncDiscordRpc(get());
      } else {
        try {
          await spotifyPlayer.resume();
          set({ isPlaying: true });
          broadcastState(get(), true);
          syncDiscordRpc(get());
        } catch {
          await get().playTrack(st.currentTrack, st.queue, st.queueIndex);
        }
      }
      return;
    }
    if (st.isPlaying) {
      audioEngine.pause();
      restoreSleepFadeVolume(st.volume);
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
    restoreSleepFadeVolume(get().volume);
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
    if (activePlaybackEngine === 'spotify') {
      void spotifyPlayer.pause();
    }
    set({ isPlaying: false });
    broadcastState(get(), true);
  },

  prevTrack: async () => {
    restoreSleepFadeVolume(get().volume);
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
    const prev = get();
    if (prev.sleepTimerMode === 'end_of_track' && prev.durationMs - clamped > 8000) {
      restoreSleepFadeVolume(prev.volume);
    }
    if (activePlaybackEngine === 'spotify') {
      void spotifyPlayer.seek(clamped);
    } else {
      audioEngine.seek(clamped / 1000);
    }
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
    if (activePlaybackEngine === 'spotify') {
      void spotifyPlayer.setVolume(clamped);
    }
    set({ volume: clamped, muted: false });
    broadcastState(get(), false);
    if (isTauriEnv()) {
      void api.setSetting('volume', String(clamped)).catch(() => {});
    }
  },

  toggleMute: () => {
    const nextMuted = !get().muted;
    audioEngine.setMuted(nextMuted);
    if (activePlaybackEngine === 'spotify') {
      void spotifyPlayer.setVolume(nextMuted ? 0 : get().volume);
    }
    set({ muted: nextMuted });
    broadcastState(get(), true);
  },

  setPlaybackRate: (rate) => {
    const clamped = Math.max(0.5, Math.min(2.0, Math.round(rate * 100) / 100));
    audioEngine.setPlaybackRate(clamped);
    const matched = findMatchingVibePreset(clamped, get().preservesPitch, get().audioFx);
    set({ playbackRate: clamped, vibePreset: matched });
    const st = get();
    audioEngine.updateMediaSession(
      st.currentTrack,
      st.isPlaying,
      st.positionMs,
      st.durationMs
    );
    persistLocalAndTauri(LS_PLAYBACK_RATE, 'playback_rate', String(clamped));
    persistLocalAndTauri(LS_VIBE_PRESET, 'vibe_preset', matched ?? '');
  },

  setPreservesPitch: (preserve) => {
    audioEngine.setPreservesPitch(preserve);
    const matched = findMatchingVibePreset(get().playbackRate, preserve, get().audioFx);
    set({ preservesPitch: preserve, vibePreset: matched });
    persistLocalAndTauri(LS_PRESERVES_PITCH, 'preserves_pitch', String(preserve));
    persistLocalAndTauri(LS_VIBE_PRESET, 'vibe_preset', matched ?? '');
  },

  resetPlaybackSpeed: () => {
    get().applyMusicVibe('normal');
  },

  applyMusicVibe: (id) => {
    const preset = MUSIC_VIBE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    audioEngine.setPlaybackRate(preset.rate);
    audioEngine.setPreservesPitch(preset.preservesPitch);
    audioEngine.setAudioFx(preset.audioFx);
    set({
      vibePreset: preset.id,
      playbackRate: preset.rate,
      preservesPitch: preset.preservesPitch,
      audioFx: preset.audioFx,
    });
    const st = get();
    audioEngine.updateMediaSession(
      st.currentTrack,
      st.isPlaying,
      st.positionMs,
      st.durationMs
    );
    persistLocalAndTauri(LS_VIBE_PRESET, 'vibe_preset', preset.id);
    persistLocalAndTauri(LS_AUDIO_FX, 'audio_fx', preset.audioFx);
    persistLocalAndTauri(LS_PLAYBACK_RATE, 'playback_rate', String(preset.rate));
    persistLocalAndTauri(LS_PRESERVES_PITCH, 'preserves_pitch', String(preset.preservesPitch));
    get().showToast(
      preset.id === 'normal'
        ? 'Playback speed & FX reset to Normal (1.0x)'
        : `Vibe: ${preset.label}`,
      'info'
    );
  },

  setAutoAdvance: (v) => {
    set({ autoAdvance: v });
    persistLocalAndTauri(LS_AUTO_ADVANCE, 'auto_advance', String(v));
  },

  setFallAsleepGently: (v) => {
    set({ fallAsleepGently: v });
    persistLocalAndTauri(LS_FALL_ASLEEP_GENTLY, 'fall_asleep_gently', String(v));
  },

  setSleepTimerEndOfTrack: () => {
    stopSleepInterval();
    restoreSleepFadeVolume(get().volume);
    set({ sleepTimerMode: 'end_of_track', sleepTimerEndsAt: null });
    get().showToast('Sleep timer: will pause at end of track', 'success');
  },

  setNormalizeEnabled: (v) => {
    const level = get().normalizeLevel;
    set({ normalizeEnabled: v });
    audioEngine.setNormalization((v ? level : 'off') as NormalizationMode);
    persistLocalAndTauri(
      LS_NORMALIZE,
      'normalize_settings',
      JSON.stringify({ enabled: v, level })
    );
  },

  setNormalizeLevel: (level) => {
    const enabled = get().normalizeEnabled;
    set({ normalizeLevel: level });
    if (enabled) {
      audioEngine.setNormalization(level as NormalizationMode);
    }
    persistLocalAndTauri(
      LS_NORMALIZE,
      'normalize_settings',
      JSON.stringify({ enabled, level })
    );
  },

  setAudioOutputDevice: async (deviceId) => {
    try {
      await audioEngine.setOutputDevice(deviceId);
      set({ audioOutputDeviceId: deviceId });
      persistLocalAndTauri(LS_AUDIO_OUTPUT, 'audio_output_device', deviceId);
      get().showToast('Audio output device updated', 'success');
    } catch (err) {
      get().showToast(
        `Could not switch audio output: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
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
    set({ lyricsLoading: true, lyricsTranslation: null });
    try {
      const data = await api.getLyrics(track, true);
      if (get().currentTrack?.id === track.id) {
        set({ lyrics: data, lyricsLoading: false });
        broadcastState(get(), true);
        get().showToast(`Lyrics refreshed (${data.provider || 'synced'})`, 'success');
        const ls = get().lyricsSettings;
        if (ls.showTranslation || ls.showRomanization) {
          void get().fetchLyricsTranslation();
        }
      }
    } catch {
      set({ lyricsLoading: false });
      get().showToast('Could not refresh lyrics', 'error');
    }
  },

  runAiSyncLyrics: async () => {
    const track = get().currentTrack;
    if (!track || !isTauriEnv() || get().aiSyncLoading) return;
    const existingPlain = get().lyrics?.plain_text?.trim() || null;
    set({ aiSyncLoading: true });
    try {
      const data = await api.transcribeOrSyncLyrics(track, existingPlain);
      if (get().currentTrack?.id === track.id) {
        set({ lyrics: data, aiSyncLoading: false, lyricsTranslation: null });
        broadcastState(get(), true);
        get().showToast(
          existingPlain ? 'AI synced lyrics to audio' : 'AI transcribed lyrics from audio',
          'success'
        );
        const ls = get().lyricsSettings;
        if (ls.showTranslation || ls.showRomanization) {
          void get().fetchLyricsTranslation();
        }
      }
    } catch (err) {
      set({ aiSyncLoading: false });
      get().showToast(
        `AI lyrics failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  fetchLyricsTranslation: async (modeOverride) => {
    const track = get().currentTrack;
    const lyrics = get().lyrics;
    if (!track || !lyrics || !isTauriEnv()) return;
    const ls = get().lyricsSettings;
    const showT = Boolean(ls.showTranslation);
    const showR = Boolean(ls.showRomanization);
    const mode: LyricsTranslationMode =
      modeOverride ?? (showT && showR ? 'both' : showR ? 'romanize' : 'translate');
    const targetLang = ls.translationLang || 'en';
    const rawLines =
      lyrics.lines.length > 0
        ? lyrics.lines.map((l) => l.text)
        : lyrics.plain_text
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
    if (rawLines.length === 0) return;

    const existing = get().lyricsTranslation;
    if (
      existing &&
      existing.track_id === track.id &&
      existing.target_lang === targetLang &&
      (existing.mode === mode || existing.mode === 'both')
    ) {
      return;
    }

    set({ translationLoading: true });
    try {
      const res = await api.translateLyrics(track.id, rawLines, targetLang, mode);
      if (get().currentTrack?.id === track.id) {
        set({ lyricsTranslation: res, translationLoading: false });
      }
    } catch (err) {
      set({ translationLoading: false });
      get().showToast(
        `Translation failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  applyCustomLyrics: async (provider, syncType, lines, plainText, rawLrc) => {
    const track = get().currentTrack;
    if (!track || !isTauriEnv()) return;
    set({ lyricsLoading: true, lyricsTranslation: null });
    try {
      const saved = await api.saveCustomLyrics(
        track.id,
        provider,
        syncType,
        lines,
        plainText,
        rawLrc ?? null
      );
      if (get().currentTrack?.id === track.id) {
        set({ lyrics: saved, lyricsLoading: false });
        broadcastState(get(), true);
        get().showToast(`Lyrics updated (${saved.provider})`, 'success');
        const ls = get().lyricsSettings;
        if (ls.showTranslation || ls.showRomanization) {
          void get().fetchLyricsTranslation();
        }
      }
    } catch (err) {
      set({ lyricsLoading: false });
      get().showToast(
        `Could not save lyrics: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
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
      audioEngine.setTrackReplayGainDb(null);
      audioEngine.setTrimCues(0, 0);
      beatMapRequestId += 1;
      set({ isLoadingStream: true, streamError: null, trackBeatMap: null });
      try {
        const res = await api.resolveStream({ ...current, ytm_video_id: videoId });
        if (get().currentTrack?.id !== track.id) return;
        const bmReqId = ++beatMapRequestId;
        const fetchSwappedBeatMap = async () => {
          const retryDelaysMs = [0, 1500, 3000];
          for (const delay of retryDelaysMs) {
            if (delay > 0) {
              await new Promise((r) => window.setTimeout(r, delay));
            }
            if (bmReqId !== beatMapRequestId || get().currentTrack?.id !== track.id) return;
            try {
              const map = await api.getTrackBeatMap(track.id, res.proxy_url, null);
              if (bmReqId !== beatMapRequestId || get().currentTrack?.id !== track.id) return;
              if (map) {
                set({ trackBeatMap: map });
                audioEngine.setTrackReplayGainDb(
                  typeof map.gain_db === 'number' ? map.gain_db : null
                );
                audioEngine.setTrimCues(map.intro_end_ms ?? 0, map.outro_start_ms ?? 0);
                if ((map.bpm && map.bpm > 0) || map.key_name || map.camelot) {
                  get().setTrackAnalysis({
                    trackId: track.id,
                    bpm: map.bpm && map.bpm > 0 ? Math.round(map.bpm) : null,
                    camelotKey: map.camelot || null,
                    musicalKey: map.key_name || null,
                    analyzedAt: Date.now(),
                  });
                }
                return;
              }
            } catch {
              // retry if attempts remain
            }
          }
        };
        void fetchSwappedBeatMap();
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

  openPlayingSource: async () => {
    const st = get();
    const src = st.playingSource;
    const track = st.currentTrack;

    if (src?.view === 'playlist') {
      if (src.previewPlaylist && !st.playlists.some((p) => p.id === src.previewPlaylist?.id)) {
        set((cur) => ({
          activeView: 'playlist',
          selectedPlaylistId: src.previewPlaylist!.id,
          previewPlaylist: src.previewPlaylist!,
          ...pushNavHistory(cur, { view: 'playlist', playlistId: src.previewPlaylist!.id }),
        }));
        return;
      }
      if (src.playlistId && st.playlists.some((p) => p.id === src.playlistId)) {
        get().openPlaylist(src.playlistId);
        return;
      }
    }

    if (src?.view === 'artist' && src.artistUri) {
      await get().openSpotifyArtist(src.artistUri);
      return;
    }

    if (
      src?.view === 'liked' ||
      src?.view === 'radio' ||
      src?.view === 'local' ||
      src?.view === 'recents' ||
      src?.view === 'library'
    ) {
      get().setActiveView(src.view);
      return;
    }

    // Fallback when played outside a playlist/album: try opening the track's album
    if (track?.album && isTauriEnv()) {
      try {
        const primaryArtist = track.artist.split(',')[0]?.trim() || '';
        const query = primaryArtist ? `${track.album} ${primaryArtist}` : track.album;
        const res = await api.spotifySearchAll(query, 'albums');
        const albumUri =
          res.albums?.[0]?.uri ||
          (res.top_result?.kind === 'album' ? res.top_result.uri : null);
        if (albumUri) {
          await get().previewSpotifyEntity(albumUri);
          return;
        }
      } catch {
        // fall through to search/library
      }
    }

    if (track?.album || track?.title) {
      get().navigateToSearch(track.album || track.title);
    } else {
      get().setActiveView('library');
    }
  },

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
  setCinemaDrawerOpen: (open) => set({ cinemaDrawerOpen: open }),
  setCinemaDrawerTab: (tab) => set({ cinemaDrawerTab: tab }),
  openCinemaStudio: (tab = 'looks') =>
    set({
      cinemaOpen: true,
      cinemaDrawerOpen: true,
      cinemaDrawerTab: tab,
    }),
  updateCinemaConfig: (patch) => {
    const next: CinemaStudioConfig = {
      ...get().cinemaConfig,
      ...patch,
      adjust: patch.adjust
        ? { ...get().cinemaConfig.adjust, ...patch.adjust }
        : get().cinemaConfig.adjust,
    };
    set({ cinemaConfig: next });
    saveCinemaConfig(next);
  },
  updateCinemaAdjust: (patch) => {
    const cur = get().cinemaConfig;
    const next: CinemaStudioConfig = {
      ...cur,
      adjust: {
        ...cur.adjust,
        ...patch,
      },
    };
    set({ cinemaConfig: next });
    saveCinemaConfig(next);
  },
  resetCinemaConfig: () => {
    const next: CinemaStudioConfig = {
      ...DEFAULT_CINEMA_CONFIG,
      adjust: { ...DEFAULT_CINEMA_CONFIG.adjust },
    };
    set({ cinemaConfig: next });
    saveCinemaConfig(next);
  },
  setEqOpen: (open) => set({ eqOpen: open }),
  setQueueOpen: (open) => set({ queueOpen: open }),
  setQuickSearchOpen: (open) => set({ quickSearchOpen: open }),
  setSpotifyPairModalOpen: (open) => set({ spotifyPairModalOpen: open }),
  setYtmPairModalOpen: (open) => set({ ytmPairModalOpen: open }),
  setSwapSourceTrack: (track) => set({ swapSourceTrack: track }),

  setRightOpen: (open) => set({ rightOpen: open }),
  setRightTab: (tab) => set({ rightTab: tab }),
  toggleRightPanelTab: (tab) => {
    const st = get();
    if (st.rightOpen && st.rightTab === tab) {
      set({ rightOpen: false });
    } else {
      set({ rightOpen: true, rightTab: tab });
    }
  },
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setSidebarWidth: (w) => {
    const clamped = Math.max(64, Math.min(360, Math.round(w)));
    try {
      localStorage.setItem(LS_SIDEBAR_W, String(clamped));
    } catch {
      // ignore
    }
    const coversOnly = clamped <= 80;
    const nextApp = { ...get().appearanceSettings, libraryCoversOnly: coversOnly };
    set({ sidebarWidth: clamped, appearanceSettings: nextApp });
    persistLocalAndTauri(LS_APPEARANCE, 'appearance_settings', JSON.stringify(nextApp));
  },

  toggleFullscreen: async () => {
    const currentlyFs = get().isFullscreen || Boolean(document.fullscreenElement);
    const nextFs = !currentlyFs;
    if (isTauriEnv()) {
      try {
        const win = getCurrentWindow() as unknown as {
          setFullscreen?: (v: boolean) => Promise<void>;
        };
        if (typeof win.setFullscreen === 'function') {
          await win.setFullscreen(nextFs);
          set({ isFullscreen: nextFs });
          return;
        }
      } catch {
        // Fallback to DOM Fullscreen API when Tauri permission isn't in capability list
      }
    }
    try {
      if (nextFs) {
        await document.documentElement.requestFullscreen();
        set({ isFullscreen: true });
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        set({ isFullscreen: false });
      } else {
        set({ isFullscreen: false });
      }
    } catch {
      // ignore if browser blocks fullscreen
    }
  },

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
    const statePatch: Partial<PlayerStoreState> = { glassPrefs: next };
    if (patch.backgroundMode !== undefined) {
      const nextBlurred = patch.backgroundMode === 'music';
      if (get().appearanceSettings.blurredArtwork !== nextBlurred) {
        const nextApp: AppearanceSettings = {
          ...get().appearanceSettings,
          blurredArtwork: nextBlurred,
        };
        statePatch.appearanceSettings = nextApp;
        applyAppearanceToDom(nextApp);
        persistLocalAndTauri(
          LS_APPEARANCE,
          'appearance_settings',
          JSON.stringify(nextApp)
        );
      }
    }
    set(statePatch);
    saveAndApplyGlassPrefs(next);
    if (
      next.themeId === 'from_song' &&
      !next.accentOverride &&
      !next.elementColors?.accent
    ) {
      applyAccentCssVars(get().accentColor, get().secondaryColor, next.elementColors);
    }
    if (isTauriEnv()) {
      void api.setSetting('overglow_glass_prefs', JSON.stringify(next)).catch(() => {});
    }
  },

  resetGlassPrefs: () => {
    const def = normalizeGlassPrefs(DEFAULT_GLASS_PREFS);
    const nextApp: AppearanceSettings = {
      ...get().appearanceSettings,
      blurredArtwork: def.backgroundMode === 'music',
    };
    set({ glassPrefs: def, appearanceSettings: nextApp });
    applyAppearanceToDom(nextApp);
    persistLocalAndTauri(LS_APPEARANCE, 'appearance_settings', JSON.stringify(nextApp));
    saveAndApplyGlassPrefs(def);
    applyAccentCssVars(get().accentColor, get().secondaryColor, def.elementColors);
    if (isTauriEnv()) {
      void api.setSetting('overglow_glass_prefs', JSON.stringify(def)).catch(() => {});
    }
  },

  importThemeCss: (rawCss, fallbackName) => {
    const { theme } = parseOverglowThemeCss(rawCss, fallbackName);
    const cur = get().glassPrefs;
    const filteredCustom = cur.customThemes.filter(
      (t) =>
        t.id !== theme.id &&
        t.name.trim().toLowerCase() !== theme.name.trim().toLowerCase()
    );
    const nextCustomThemes = [...filteredCustom, theme];
    const nextInstalled = Array.from(new Set([...cur.installedThemeIds, theme.id]));
    get().updateGlassPrefs({
      customThemes: nextCustomThemes,
      installedThemeIds: nextInstalled,
      windowStyle: theme.id,
    });
    get().showToast(`Imported theme "${theme.name}"`, 'success');
  },

  createCustomTheme: (theme) => {
    const cur = get().glassPrefs;
    const filteredCustom = cur.customThemes.filter((t) => t.id !== theme.id);
    const nextCustomThemes = [...filteredCustom, theme];
    const nextInstalled = Array.from(new Set([...cur.installedThemeIds, theme.id]));
    get().updateGlassPrefs({
      customThemes: nextCustomThemes,
      installedThemeIds: nextInstalled,
      windowStyle: theme.id,
    });
    get().showToast(`Created window theme "${theme.name}"`, 'success');
  },

  createCustomColorTheme: (theme) => {
    const cur = get().glassPrefs;
    const filtered = cur.customColorThemes.filter((t) => t.id !== theme.id);
    const nextColorThemes = [...filtered, theme];
    const nextInstalled = Array.from(new Set([...cur.installedThemeIds, theme.id]));
    get().updateGlassPrefs({
      customColorThemes: nextColorThemes,
      installedThemeIds: nextInstalled,
      themeId: theme.id,
    });
    get().showToast(`Created color theme "${theme.name}"`, 'success');
  },

  toggleInstallTheme: (id) => {
    const cur = get().glassPrefs;
    const exists = cur.installedThemeIds.includes(id);
    const nextInstalled = exists
      ? cur.installedThemeIds.filter((x) => x !== id)
      : [...cur.installedThemeIds, id];
    get().updateGlassPrefs({ installedThemeIds: nextInstalled });
  },

  setElementColor: (key, value) => {
    const cur = get().glassPrefs;
    const nextColors = { ...(cur.elementColors ?? {}) };
    if (!value) {
      delete nextColors[key];
    } else {
      nextColors[key] = value;
    }
    get().updateGlassPrefs({ elementColors: nextColors });
  },

  resetAllElementColors: () => {
    get().updateGlassPrefs({ elementColors: {} });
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
    audioEngine.setAutoPreamp(enabled);
    persistLocalAndTauri(LS_AUTO_PREAMP, 'auto_preamp', String(enabled));
  },

  setAudioFx: (fx) => {
    audioEngine.setAudioFx(fx);
    const matched = findMatchingVibePreset(get().playbackRate, get().preservesPitch, fx);
    set({ audioFx: fx, vibePreset: matched });
    persistLocalAndTauri(LS_AUDIO_FX, 'audio_fx', fx);
    persistLocalAndTauri(LS_VIBE_PRESET, 'vibe_preset', matched ?? '');
  },

  setAuto8dSpeed: (enabled) => {
    set({ auto8dSpeed: enabled });
    audioEngine.setAuto8dSpeed(enabled);
    persistLocalAndTauri(LS_AUTO_8D, 'auto_8d_speed', String(enabled));
  },

  beginEqEdit: () => {
    const { eqBands, eqHistory } = get();
    const top = eqHistory[eqHistory.length - 1];
    if (top && top.length === eqBands.length && top.every((v, i) => v === eqBands[i])) {
      return;
    }
    const nextHistory = [...eqHistory, [...eqBands]].slice(-25);
    set({ eqHistory: nextHistory });
  },

  undoEq: () => {
    const { eqHistory } = get();
    if (eqHistory.length === 0) return;
    const prev = eqHistory[eqHistory.length - 1];
    const nextHistory = eqHistory.slice(0, -1);
    set({
      eqHistory: nextHistory,
      eqBands: [...prev],
      eqPreset: 'Custom',
      eqEnabled: true,
    });
    audioEngine.setEqBands(prev, true);
    persistEq(true, 'Custom', prev);
  },

  setEqResponseView: (view) => set({ eqResponseView: view }),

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
    get().beginEqEdit();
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
    get().beginEqEdit();
    const bands = [...preset];
    const enabled = presetName !== 'Flat';
    set({ eqBands: bands, eqPreset: presetName, eqEnabled: enabled });
    audioEngine.setEqBands(bands, enabled);
    persistEq(enabled, presetName, bands);
  },

  updateGeneralSettings: (patch) => {
    const next = { ...get().generalSettings, ...patch };
    set({ generalSettings: next });
    if (patch.language !== undefined) {
      applyDocumentLanguage(next.language);
    }
    if (patch.closeToTray !== undefined) {
      void api.setCloseToTray(patch.closeToTray);
    }
    if (patch.startupLaunch !== undefined) {
      void api.setLaunchOnStartup(patch.startupLaunch);
    }
    persistLocalAndTauri(LS_GENERAL, 'general_settings', JSON.stringify(next));
  },

  updateLyricsSettings: (patch) => {
    const next = { ...get().lyricsSettings, ...patch };
    set({ lyricsSettings: next });
    applyLyricsToDom(next);
    persistLocalAndTauri(LS_LYRICS, 'lyrics_settings', JSON.stringify(next));
    if (
      (patch.showTranslation !== undefined ||
        patch.showRomanization !== undefined ||
        patch.translationLang !== undefined) &&
      (next.showTranslation || next.showRomanization)
    ) {
      void get().fetchLyricsTranslation();
    }
  },

  updateAppearanceSettings: (patch) => {
    const next = { ...get().appearanceSettings, ...patch };
    const statePatch: Partial<PlayerStoreState> = { appearanceSettings: next };
    if (patch.libraryCoversOnly !== undefined) {
      const nextWidth = patch.libraryCoversOnly ? 72 : 304;
      statePatch.sidebarOpen = true;
      statePatch.sidebarWidth = nextWidth;
      try {
        localStorage.setItem(LS_SIDEBAR_W, String(nextWidth));
      } catch {
        // ignore
      }
    }
    if (patch.blurredArtwork !== undefined) {
      const targetMode = patch.blurredArtwork ? 'music' : 'theme';
      if (get().glassPrefs.backgroundMode !== targetMode) {
        const nextGlass = normalizeGlassPrefs({
          ...get().glassPrefs,
          backgroundMode: targetMode,
        });
        statePatch.glassPrefs = nextGlass;
        saveAndApplyGlassPrefs(nextGlass);
        if (isTauriEnv()) {
          void api
            .setSetting('overglow_glass_prefs', JSON.stringify(nextGlass))
            .catch(() => {});
        }
      }
    }
    set(statePatch);
    applyAppearanceToDom(next);
    persistLocalAndTauri(LS_APPEARANCE, 'appearance_settings', JSON.stringify(next));
  },

  setZoomPercent: (percent, preset) => {
    const clamped = Math.max(70, Math.min(130, Math.round(percent)));
    const resolvedPreset: ZoomPresetId | null =
      preset !== undefined
        ? preset
        : clamped === 90
          ? 'dense'
          : clamped === 100
            ? 'default'
            : clamped === 115
              ? 'spacious'
              : null;
    get().updateAppearanceSettings({
      zoomPercent: clamped,
      zoomPreset: resolvedPreset,
    });
  },

  applyGlassPreset: (presetId) => {
    const preset = GLASS_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    get().updateGlassPrefs({
      glassAlpha: preset.glassAlpha,
      glassBlur: preset.glassBlur,
      edgeHighlight: preset.edgeHighlight,
      cornerRadius: preset.cornerRadius,
      refraction: preset.refraction,
    });
  },

  applyPerformanceProfile: (profile) => {
    const preset = PERFORMANCE_PROFILE_PRESETS[profile];
    if (!preset) return;
    const prev = get().performanceSettings;
    const next: PerformanceSettings = {
      ...preset,
      deepSleepEnabled: prev.deepSleepEnabled,
      gpuAcceleratedScenes: prev.gpuAcceleratedScenes,
    };
    set({ performanceSettings: next });
    applyPerformanceToDom(next);
    powerManager.setDeepSleepEnabled(next.deepSleepEnabled);
    void api.setDeepSleepEnabled(next.deepSleepEnabled);
    persistLocalAndTauri(LS_PERFORMANCE, 'performance_settings', JSON.stringify(next));
  },

  updatePerformanceSettings: (patch) => {
    const prev = get().performanceSettings;
    const base =
      patch.profile && patch.profile !== prev.profile
        ? {
            ...PERFORMANCE_PROFILE_PRESETS[patch.profile],
            deepSleepEnabled: prev.deepSleepEnabled,
            gpuAcceleratedScenes: prev.gpuAcceleratedScenes,
          }
        : prev;
    const next = normalizePerformanceSettings({ ...base, ...patch });
    set({ performanceSettings: next });
    applyPerformanceToDom(next);
    if (patch.deepSleepEnabled !== undefined) {
      powerManager.setDeepSleepEnabled(next.deepSleepEnabled);
      void api.setDeepSleepEnabled(next.deepSleepEnabled);
    }
    persistLocalAndTauri(LS_PERFORMANCE, 'performance_settings', JSON.stringify(next));
  },

  updateStorageSettings: (patch) => {
    const next = { ...get().storageSettings, ...patch };
    set({ storageSettings: next });
    if (patch.cacheLimitMb !== undefined) {
      void api.setAudioCacheLimit(patch.cacheLimitMb).then(() => {
        void get().refreshAudioCacheInfo();
      });
    }
    persistLocalAndTauri(LS_STORAGE, 'storage_settings', JSON.stringify(next));
  },

  updateConnectionsSettings: (patch) => {
    const normalizedPatch: Partial<ConnectionsSettings> =
      patch.discordShowAs !== undefined
        ? { ...patch, discordShowAs: normalizeDiscordShowAs(patch.discordShowAs) }
        : patch;
    const next = normalizeConnectionsSettings({
      ...get().connectionsSettings,
      ...normalizedPatch,
    });
    set({ connectionsSettings: next });
    if (normalizedPatch.proxyType !== undefined || normalizedPatch.proxyUrl !== undefined) {
      void api.setProxyConfig(next.proxyType, next.proxyUrl);
    }
    const serialized = JSON.stringify(next);
    try {
      localStorage.setItem(LS_CONNECTIONS, serialized);
    } catch {
      // ignore
    }
    if (isTauriEnv()) {
      void api
        .setSetting('connections_settings', serialized)
        .catch(() => {})
        .then(() => {
          if (normalizedPatch.discordShowAs !== undefined) {
            syncDiscordRpc(get());
          }
        });
    }
  },

  updateKeyboardSettings: (patch) => {
    const next = { ...get().keyboardSettings, ...patch };
    set({ keyboardSettings: next });
    if (patch.mediaKeysEnabled !== undefined) {
      audioEngine.setMediaKeysEnabled(patch.mediaKeysEnabled);
    }
    if (patch.globalShortcutsInOtherWindows !== undefined) {
      void api.setGlobalHotkeysEnabled(patch.globalShortcutsInOtherWindows);
    }
    persistLocalAndTauri(LS_KEYBOARD, 'keyboard_settings', JSON.stringify(next));
  },

  setCapturingShortcut: (capturing) => set({ isCapturingShortcut: capturing }),

  updateKeyboardShortcut: (id, combo) => {
    const cur = get().keyboardSettings;
    const next: KeyboardSettings = {
      ...cur,
      shortcuts: {
        ...cur.shortcuts,
        [id]: combo,
      },
    };
    set({ keyboardSettings: next });
    persistLocalAndTauri(LS_KEYBOARD, 'keyboard_settings', JSON.stringify(next));
  },

  resetKeyboardShortcuts: () => {
    const cur = get().keyboardSettings;
    const next: KeyboardSettings = {
      ...cur,
      shortcuts: getDefaultShortcutsMap(),
    };
    set({ keyboardSettings: next });
    persistLocalAndTauri(LS_KEYBOARD, 'keyboard_settings', JSON.stringify(next));
    get().showToast('Keyboard shortcuts reset to defaults', 'info');
  },

  clearAppCache: async () => {
    let clearedCount = 0;
    try {
      clearFormatColorCache();
      clearedCount += 1;
      if (localStorage.getItem('aether_search_history_v1') !== null) {
        localStorage.removeItem('aether_search_history_v1');
        clearedCount += 1;
      }
      if (isTauriEnv()) {
        await api.clearSearchHistory().catch(() => {});
        const audioCacheInfo = await api.clearAudioCache().catch(() => null);
        if (audioCacheInfo) {
          set({ audioCacheInfo });
          clearedCount += 1;
        }
      }
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        for (const k of keys) {
          await caches.delete(k);
          clearedCount += 1;
        }
      }
    } catch {
      // non-fatal
    }
    get().showToast(
      clearedCount > 0 ? `Cleared app cache (${clearedCount} stores)` : 'App cache cleared',
      'success'
    );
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
    restoreSleepFadeVolume(get().volume);
    if (!minutes || minutes <= 0) {
      stopSleepInterval();
      set({ sleepTimerEndsAt: null, sleepTimerMode: 'off' });
      get().showToast('Sleep timer cancelled', 'info');
      return;
    }
    const endsAt = Date.now() + minutes * 60 * 1000;
    set({ sleepTimerEndsAt: endsAt, sleepTimerMode: 'duration' });
    startSleepIntervalIfNeeded(get, set);
    get().showToast(`Sleep timer set for ${minutes} min`, 'success');
  },

  setDiscordRpcEnabled: (enabled) => {
    set({ discordRpcEnabled: enabled });
    if (isTauriEnv()) {
      void api
        .setSetting('discord_rpc', String(enabled))
        .catch(() => {})
        .then(() => {
          if (!enabled) {
            void api.updateDiscordRpc(null, false, 0).catch(() => {});
          } else {
            syncDiscordRpc(get());
          }
        });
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

  setAutomixEnabled: (enabled) => {
    set({ automixEnabled: enabled });
    syncAutomixToEngine(enabled);
    persistLocalAndTauri(LS_AUTOMIX, 'automix_enabled', String(enabled));
  },

  setTrackAnalysis: (analysis) => {
    if (!analysis?.trackId) return;
    const next = pruneTrackAnalysis({
      ...get().trackAnalysis,
      [analysis.trackId]: analysis,
    });
    set({ trackAnalysis: next });
    try {
      localStorage.setItem(LS_TRACK_ANALYSIS, JSON.stringify(next));
    } catch {
      // ignore
    }
  },

  refreshAudioCacheInfo: async () => {
    try {
      const info = await api.getAudioCacheInfo();
      set({ audioCacheInfo: info });
      return info;
    } catch {
      return null;
    }
  },

  downloadTrack: async (track, folderPath) => {
    if (!isTauriEnv()) {
      get().showToast('Downloading tracks requires the desktop app', 'info');
      return null;
    }
    try {
      get().showToast(`Downloading "${track.title}"…`, 'info');
      const savedPath = await api.downloadTrackToFolder(track, folderPath);
      get().showToast(`Saved to ${savedPath}`, 'success');
      void get().refreshAudioCacheInfo();
      return savedPath;
    } catch (err) {
      get().showToast(
        `Download failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    }
  },

  createPlaylistFolder: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const folder: PlaylistFolder = {
      id: `folder_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmed,
      playlistIds: [],
      collapsed: false,
    };
    const next = [...get().playlistFolders, folder];
    set({ playlistFolders: next });
    persistLocalAndTauri(LS_PLAYLIST_FOLDERS, 'playlist_folders_json', JSON.stringify(next));
    return folder;
  },

  deletePlaylistFolder: (folderId) => {
    const next = get().playlistFolders.filter((f) => f.id !== folderId);
    set({ playlistFolders: next });
    persistLocalAndTauri(LS_PLAYLIST_FOLDERS, 'playlist_folders_json', JSON.stringify(next));
  },

  togglePlaylistFolder: (folderId) => {
    const next = get().playlistFolders.map((f) =>
      f.id === folderId ? { ...f, collapsed: !f.collapsed } : f
    );
    set({ playlistFolders: next });
    persistLocalAndTauri(LS_PLAYLIST_FOLDERS, 'playlist_folders_json', JSON.stringify(next));
  },

  assignPlaylistToFolder: (playlistId, folderId) => {
    const next = get().playlistFolders.map((f) => {
      const without = f.playlistIds.filter((id) => id !== playlistId);
      if (folderId && f.id === folderId) {
        return { ...f, playlistIds: [...without, playlistId] };
      }
      return { ...f, playlistIds: without };
    });
    set({ playlistFolders: next });
    persistLocalAndTauri(LS_PLAYLIST_FOLDERS, 'playlist_folders_json', JSON.stringify(next));
  },

  setCreditsTrack: (track) => set({ creditsTrack: track }),
  openLightbox: (image) => set({ lightboxImage: image }),
  closeLightbox: () => set({ lightboxImage: null }),

  startTrackRadio: async (track) => {
    if (!track) return;
    const radioLabel = `${track.title} Radio`;
    set((st) => ({
      radioSeedTrack: track,
      radioTracks: [track],
      radioLoading: true,
      playingContextLabel: radioLabel,
      playingSource: { view: 'radio', label: radioLabel },
      activeView: 'radio',
      ...pushNavHistory(st, { view: 'radio' }),
    }));
    get().showToast(`Starting radio for "${track.title}"…`, 'info');
    const collected: Track[] = [track];
    const seenIds = new Set<string>([track.id]);
    const seenKeys = new Set<string>([
      `${track.title.toLowerCase().trim()}::${track.artist.toLowerCase().trim()}`,
    ]);

    const pushUnique = (items: Track[]) => {
      for (const item of items) {
        if (collected.length >= 25) break;
        if (!item?.id || seenIds.has(item.id)) continue;
        const key = `${item.title.toLowerCase().trim()}::${item.artist.toLowerCase().trim()}`;
        if (seenKeys.has(key)) continue;
        if (get().isArtistBlocked(item.artist)) continue;
        seenIds.add(item.id);
        seenKeys.add(key);
        collected.push(item);
      }
    };

    try {
      let videoId = track.ytm_video_id ?? null;
      if (!videoId && isTauriEnv()) {
        const resolved = await api.resolveStream(track).catch(() => null);
        videoId = resolved?.ytm_video_id ?? null;
      }
      if (videoId) {
        const upNext = await api.ytmUpNext(videoId).catch(() => []);
        pushUnique(upNext);
      }
    } catch {
      // fallback to search below
    }

    if (collected.length < 15) {
      try {
        const primaryArtist = track.artist.split(/,|&|feat\.?|ft\.?/i)[0]?.trim() || track.artist;
        const spotifyMatches = await api
          .spotifySearch(`${primaryArtist} ${track.title}`)
          .catch(() => []);
        pushUnique(spotifyMatches);
      } catch {
        // ignore
      }
    }

    if (collected.length < 15) {
      try {
        const primaryArtist = track.artist.split(/,|&|feat\.?|ft\.?/i)[0]?.trim() || track.artist;
        const artistMatches = await api.spotifySearch(primaryArtist).catch(() => []);
        pushUnique(artistMatches);
      } catch {
        // ignore
      }
    }

    const isCurrentSeed = get().currentTrack?.id === track.id;
    if (isCurrentSeed) {
      set({
        radioSeedTrack: track,
        radioTracks: collected,
        radioLoading: false,
        playingContextLabel: radioLabel,
        playingSource: { view: 'radio', label: radioLabel },
        queue: collected,
        queueIndex: 0,
      });
    } else {
      set({
        radioSeedTrack: track,
        radioTracks: collected,
        radioLoading: false,
        playingContextLabel: radioLabel,
        playingSource: { view: 'radio', label: radioLabel },
      });
      await get().playTrack(collected[0], collected, 0);
    }
    get().showToast(`Track Radio ready (${collected.length} tracks)`, 'success');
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

  checkForUpdates: async (silent = false) => {
    if (!isTauriEnv()) {
      if (!silent) {
        get().showToast('Update checks require the desktop app', 'info');
      }
      return null;
    }
    if (get().updateChecking) return get().updateInfo;
    set({ updateChecking: true });
    try {
      const res = await api.checkForUpdates(get().includeBetaUpdates);
      set({ updateInfo: res, updateChecking: false });
      if (res.available) {
        get().showToast(`Update available: ${res.latest_tag}`, 'info');
      } else if (!silent) {
        get().showToast('Aether is up to date', 'success');
      }
      return res;
    } catch (err) {
      set({ updateChecking: false });
      if (!silent) {
        get().showToast(
          `Could not check for updates: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
      return null;
    }
  },

  installUpdate: async () => {
    const { updateInfo, updateDownloading } = get();
    if (!isTauriEnv()) {
      get().showToast('Installing updates requires the desktop app', 'info');
      return;
    }
    if (updateDownloading || !updateInfo?.available || !updateInfo.download_url) {
      return;
    }
    set({
      updateDownloading: true,
      updateProgress: {
        downloaded_bytes: 0,
        total_bytes: updateInfo.asset_size ?? 0,
        percent: 0,
        stage: 'downloading',
      },
    });
    try {
      await api.downloadAndInstallUpdate(
        updateInfo.download_url,
        updateInfo.asset_name || 'Aether-Setup.exe'
      );
    } catch (err) {
      set({ updateDownloading: false, updateProgress: null });
      get().showToast(
        `Update failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  },

  setIncludeBetaUpdates: (enabled) => {
    set({ includeBetaUpdates: enabled });
    persistLocalAndTauri(
      LS_INCLUDE_BETA_UPDATES,
      'include_beta_updates',
      String(enabled)
    );
  },
}));
