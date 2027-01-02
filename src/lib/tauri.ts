import { invoke } from '@tauri-apps/api/core';
import type {
  AppInfo,
  AppResourceUsage,
  AudioCacheInfo,
  BlockedArtist,
  CacheLimitMb,
  CustomEqPreset,
  FeedSourceFilter,
  HomeSection,
  ListeningStats,
  LoopyConfig,
  LyricLine,
  LyricsCandidate,
  LyricsData,
  LyricsTranslationMode,
  LyricsTranslationResult,
  MemoryTrimResult,
  PlayerSyncState,
  Playlist,
  ProxyType,
  SearchSourceFilter,
  SoundCloudAuthStatus,
  SpotifyArtistDetail,
  SpotifyAuthStatus,
  SpotifyDeviceAuthSession,
  SpotifyDevicePollResult,
  SpotifySearchResults,
  StartupLaunchMode,
  StreamResolution,
  Track,
  UpdateCheckResult,
  WindowPowerState,
  YtmAuthStatus,
  YtmDeviceAuthSession,
  YtmDevicePollResult,
} from '../types/aether';

export interface TrackBeatMap {
  track_id: string;
  step_ms: number;
  envelope: number[];
  beats_ms: number[];
  beat_strengths: number[];
  waveform?: number[];
  lufs?: number;
  gain_db?: number;
  bpm?: number;
  key_name?: string;
  camelot?: string;
  intro_end_ms?: number;
  outro_start_ms?: number;
  updated_at: number;
}

export const isTauriEnv = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

const LS_BLOCKED_ARTISTS = 'aether_blocked_artists_v1';
const LS_CUSTOM_EQ_PRESETS = 'aether_custom_eq_presets_v1';
const LS_LOCAL_FOLDERS = 'aether_local_folders_v1';
const LS_LOCAL_TRACKS = 'aether_local_tracks_v1';
const LS_SEARCH_HISTORY = 'aether_search_history_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

export const api = {
  getAppInfo: () => invoke<AppInfo>('get_app_info'),

  // Unified Multi-Source Feed & Search
  unifiedHome: (source?: FeedSourceFilter) =>
    invoke<HomeSection[]>('unified_home', { source: source ?? 'mixed' }),
  unifiedSearch: (
    query: string,
    source?: SearchSourceFilter | FeedSourceFilter,
    filter?: string
  ) =>
    invoke<Track[]>('unified_search', {
      query,
      source: source ?? 'mixed',
      filter: filter ?? 'songs',
    }),

  // SoundCloud (Public API + Optional OAuth Token)
  soundcloudSearch: (query: string, limit?: number) =>
    invoke<Track[]>('soundcloud_search', { query, limit: limit ?? null }),
  soundcloudSearchAll: (query: string, filter?: string) =>
    invoke<SpotifySearchResults>('soundcloud_search_all', {
      query,
      filter: filter ?? 'all',
    }),
  soundcloudPreviewEntity: (uri: string) =>
    invoke<Playlist>('soundcloud_preview_entity', { uri }),
  soundcloudGetArtist: (uri: string) =>
    invoke<SpotifyArtistDetail>('soundcloud_get_artist', { uri }),
  soundcloudGetStatus: () => invoke<SoundCloudAuthStatus>('soundcloud_get_status'),
  soundcloudLoginWindow: async () => invoke<void>('soundcloud_login_window'),
  soundcloudStartOauth: () => invoke<string>('soundcloud_start_oauth'),
  soundcloudConnect: (tokenOrCookie: string) =>
    invoke<SoundCloudAuthStatus>('soundcloud_connect', { tokenOrCookie }),
  soundcloudDisconnect: () => invoke<void>('soundcloud_disconnect'),
  soundcloudSyncLibrary: () => invoke<Playlist[]>('soundcloud_sync_library'),

  // YouTube Music (Google Account + InnerTube)
  ytmGetStatus: () => invoke<YtmAuthStatus>('ytm_get_status'),
  ytmLoginWindow: () => invoke<void>('ytm_login_window'),
  ytmStartOauth: () => invoke<string>('ytm_start_oauth'),
  ytmDevicePairStart: () => invoke<YtmDeviceAuthSession>('ytm_device_pair_start'),
  ytmDevicePairPoll: (deviceCode: string) =>
    invoke<YtmDevicePollResult>('ytm_device_pair_poll', { deviceCode }),
  ytmDevicePairCancel: (deviceCode?: string | null) =>
    invoke<void>('ytm_device_pair_cancel', { deviceCode: deviceCode ?? null }),
  ytmDisconnect: () => invoke<void>('ytm_disconnect'),
  ytmSyncLibrary: () => invoke<Playlist[]>('ytm_sync_library'),
  ytmHome: () => invoke<HomeSection[]>('ytm_home'),
  ytmSearch: (query: string, filter?: string) =>
    invoke<Track[]>('ytm_search', { query, filter: filter ?? 'songs' }),
  ytmSearchAll: (query: string, filter?: string) =>
    invoke<SpotifySearchResults>('ytm_search_all', {
      query,
      filter: filter ?? 'all',
    }),
  youtubeVideoSearch: (query: string, limit?: number) =>
    invoke<Track[]>('youtube_video_search', {
      query,
      limit: limit ?? null,
    }),
  ytmPreviewEntity: (uri: string) =>
    invoke<Playlist>('ytm_preview_entity', { uri }),
  ytmGetArtist: (uri: string) =>
    invoke<SpotifyArtistDetail>('ytm_get_artist', { uri }),
  ytmUpNext: (videoId: string) => invoke<Track[]>('ytm_up_next', { videoId }),
  ytmPlaylist: (playlistIdOrUrl: string) =>
    invoke<Playlist>('ytm_playlist', { playlistIdOrUrl }),

  // Audio Streaming & Matching
  resolveStream: (track: Track) => invoke<StreamResolution>('resolve_stream', { track }),
  prefetchStream: (track: Track) => invoke<void>('prefetch_stream', { track }),
  searchAudioMatches: (track: Track) => invoke<Track[]>('search_audio_matches', { track }),
  setTrackAudioOverride: (trackId: string, ytmVideoId: string) =>
    invoke<void>('set_track_audio_override', { trackId, ytmVideoId }),
  getTrackBeatMap: async (
    trackId: string,
    audioUrl?: string | null,
    localPath?: string | null
  ): Promise<TrackBeatMap | null> => {
    if (!isTauriEnv()) return null;
    try {
      return await invoke<TrackBeatMap | null>('get_track_beat_map', {
        trackId,
        audioUrl: audioUrl ?? null,
        localPath: localPath ?? null,
      });
    } catch {
      return null;
    }
  },
  extractArtPalette: async (imageUrl: string): Promise<string[] | null> => {
    if (!isTauriEnv() || !imageUrl) return null;
    try {
      const colors = await invoke<string[]>('extract_art_palette', { imageUrl });
      return Array.isArray(colors) && colors.length > 0 ? colors : null;
    } catch {
      return null;
    }
  },

  // Lyrics & Release Dates
  getLyrics: (track: Track, forceRefresh?: boolean) =>
    invoke<LyricsData>('get_lyrics', { track, forceRefresh: forceRefresh ?? false }),
  setLyricsOffset: (trackId: string, offsetMs: number) =>
    invoke<void>('set_lyrics_offset', { trackId, offsetMs }),
  transcribeOrSyncLyrics: (track: Track, existingPlainLyrics?: string | null) =>
    invoke<LyricsData>('transcribe_or_sync_lyrics', {
      track,
      existingPlainLyrics: existingPlainLyrics ?? null,
    }),
  translateLyrics: (
    trackId: string,
    lines: string[],
    targetLang: string,
    mode: LyricsTranslationMode
  ) =>
    invoke<LyricsTranslationResult>('translate_lyrics', {
      trackId,
      lines,
      targetLang,
      mode,
    }),
  searchLyricsCandidates: (track: Track) =>
    invoke<LyricsCandidate[]>('search_lyrics_candidates', { track }),
  saveCustomLyrics: (
    trackId: string,
    provider: string,
    syncType: string,
    lines: LyricLine[],
    plainText: string,
    rawLrc?: string | null
  ) =>
    invoke<LyricsData>('save_custom_lyrics', {
      trackId,
      provider,
      syncType,
      lines,
      plainText,
      rawLrc: rawLrc ?? null,
    }),
  enrichReleaseDate: (track: Track) =>
    invoke<string | null>('enrich_release_date', { track }),
  backfillTrackReleaseDate: async (
    trackId: string,
    track?: Track | null
  ): Promise<string | null> => {
    if (!isTauriEnv() || !trackId) return null;
    try {
      return await invoke<string | null>('backfill_track_release_date', {
        trackId,
        track: track ?? null,
      });
    } catch {
      return null;
    }
  },

  // Spotify (Normal Login + Pathfinder v2 Feed/Library/Search + URL Fallback)
  spotifyLoginWindow: () => invoke<void>('spotify_login_window'),
  spotifyHome: () => invoke<HomeSection[]>('spotify_home'),
  spotifySearch: (query: string) => invoke<Track[]>('spotify_search', { query }),
  spotifySearchAll: (query: string, filter?: string) =>
    invoke<SpotifySearchResults>('spotify_search_all', {
      query,
      filter: filter ?? 'all',
    }),
  spotifyPreviewEntity: (uri: string) =>
    invoke<Playlist>('spotify_preview_entity', { uri }),
  spotifyGetArtist: (uri: string) =>
    invoke<SpotifyArtistDetail>('spotify_get_artist', { uri }),
  spotifySaveToLibrary: (playlist: Playlist) =>
    invoke<Playlist>('spotify_save_to_library', { playlist }),
  spotifyOpenEntity: (uri: string) => invoke<Playlist>('spotify_open_entity', { uri }),
  spotifyImportUrl: (url: string) => invoke<Playlist>('spotify_import_url', { url }),
  spotifyGetStatus: () => invoke<SpotifyAuthStatus>('spotify_get_status'),
  spotifySaveClientId: (clientId: string) =>
    invoke<void>('spotify_save_client_id', { clientId }),
  spotifyStartOauth: () => invoke<SpotifyAuthStatus>('spotify_start_oauth'),
  spotifyDeviceAuthStart: () => invoke<SpotifyDeviceAuthSession>('spotify_device_auth_start'),
  spotifyDeviceAuthPoll: (deviceCode: string) =>
    invoke<SpotifyDevicePollResult>('spotify_device_auth_poll', { deviceCode }),
  spotifyGetAccessToken: () => invoke<string | null>('spotify_get_access_token'),
  spotifyPlayTrack: (deviceId: string, trackUri: string) =>
    invoke<void>('spotify_play_track', { deviceId, trackUri }),
  openExternalUrl: (url: string) => invoke<void>('open_external_url', { url }),
  spotifySyncLibrary: () => invoke<Playlist[]>('spotify_sync_library'),
  spotifyDisconnect: () => invoke<void>('spotify_disconnect'),
  syncAllAccounts: () => invoke<void>('sync_all_accounts'),

  // Playlists & Favorites
  getPlaylists: () => invoke<Playlist[]>('get_playlists'),
  createPlaylist: (name: string, description?: string) =>
    invoke<Playlist>('create_playlist', { name, description: description ?? '' }),
  deletePlaylist: (playlistId: string) => invoke<void>('delete_playlist', { playlistId }),
  addTrackToPlaylist: (playlistId: string, track: Track) =>
    invoke<void>('add_track_to_playlist', { playlistId, track }),
  removeTrackFromPlaylist: (playlistId: string, trackId: string) =>
    invoke<void>('remove_track_from_playlist', { playlistId, trackId }),
  getFavorites: () => invoke<Track[]>('get_favorites'),
  toggleFavorite: (track: Track) => invoke<boolean>('toggle_favorite', { track }),

  // Loopy Loop
  getLoopy: (trackId: string) => invoke<LoopyConfig>('get_loopy', { trackId }),
  saveLoopy: (config: LoopyConfig) => invoke<void>('save_loopy', { config }),

  // Stats & Settings
  recordPlay: (track: Track, listenedMs: number) =>
    invoke<void>('record_play', { track, listenedMs }),
  getStats: () => invoke<ListeningStats>('get_stats'),
  getSetting: (key: string) => invoke<string | null>('get_setting', { key }),
  setSetting: (key: string, value: string) => invoke<void>('set_setting', { key, value }),

  // Miniplayer & Discord RPC
  toggleMiniplayer: () => invoke<boolean>('toggle_miniplayer'),
  expandFromMiniplayer: () => invoke<void>('expand_from_miniplayer'),
  setMiniplayerAlwaysOnTop: (enabled: boolean) =>
    invoke<void>('set_miniplayer_always_on_top', { enabled }),
  broadcastPlayerState: (state: PlayerSyncState) =>
    invoke<void>('broadcast_player_state', { state }),
  getPlayerState: () => invoke<PlayerSyncState | null>('get_player_state'),
  sendMiniplayerCommand: (action: string, payload?: unknown) =>
    invoke<void>('send_miniplayer_command', { action, payload: payload ?? null }),
  updateDiscordRpc: (track: Track | null, isPlaying: boolean, positionMs: number) =>
    invoke<void>('update_discord_rpc', { track, isPlaying, positionMs }),
  setTaskbarPlaying: (isPlaying: boolean) =>
    invoke<void>('set_taskbar_playing', { isPlaying }),

  // Blocked Artists (with localStorage fallback for pre-built binary)
  getBlockedArtists: async (): Promise<BlockedArtist[]> => {
    if (isTauriEnv()) {
      try {
        return await invoke<BlockedArtist[]>('get_blocked_artists');
      } catch {
        // fallback below
      }
    }
    return readJson<BlockedArtist[]>(LS_BLOCKED_ARTISTS, []);
  },
  blockArtist: async (artistName: string): Promise<void> => {
    const trimmed = artistName.trim();
    if (!trimmed) return;
    if (isTauriEnv()) {
      try {
        await invoke<void>('block_artist', { artistName: trimmed });
        return;
      } catch {
        // fallback below
      }
    }
    const key = trimmed.toLowerCase();
    const list = readJson<BlockedArtist[]>(LS_BLOCKED_ARTISTS, []);
    if (!list.some((a) => a.artist_key === key)) {
      writeJson(LS_BLOCKED_ARTISTS, [
        { artist_key: key, artist_name: trimmed, created_at: new Date().toISOString() },
        ...list,
      ]);
    }
  },
  unblockArtist: async (artistKey: string): Promise<void> => {
    const key = artistKey.trim().toLowerCase();
    if (isTauriEnv()) {
      try {
        await invoke<void>('unblock_artist', { artistKey: key });
        return;
      } catch {
        // fallback below
      }
    }
    const list = readJson<BlockedArtist[]>(LS_BLOCKED_ARTISTS, []);
    writeJson(
      LS_BLOCKED_ARTISTS,
      list.filter((a) => a.artist_key !== key)
    );
  },

  // Custom EQ Presets (with localStorage fallback)
  getCustomEqPresets: async (): Promise<CustomEqPreset[]> => {
    if (isTauriEnv()) {
      try {
        return await invoke<CustomEqPreset[]>('get_custom_eq_presets');
      } catch {
        // fallback below
      }
    }
    return readJson<CustomEqPreset[]>(LS_CUSTOM_EQ_PRESETS, []);
  },
  saveCustomEqPreset: async (name: string, gains: number[]): Promise<void> => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (isTauriEnv()) {
      try {
        await invoke<void>('save_custom_eq_preset', { name: trimmed, gains });
        return;
      } catch {
        // fallback below
      }
    }
    const list = readJson<CustomEqPreset[]>(LS_CUSTOM_EQ_PRESETS, []);
    const next: CustomEqPreset = {
      name: trimmed,
      gains: [...gains],
      updated_at: new Date().toISOString(),
    };
    const filtered = list.filter((p) => p.name.toLowerCase() !== trimmed.toLowerCase());
    writeJson(LS_CUSTOM_EQ_PRESETS, [next, ...filtered]);
  },
  deleteCustomEqPreset: async (name: string): Promise<void> => {
    const trimmed = name.trim();
    if (isTauriEnv()) {
      try {
        await invoke<void>('delete_custom_eq_preset', { name: trimmed });
        return;
      } catch {
        // fallback below
      }
    }
    const list = readJson<CustomEqPreset[]>(LS_CUSTOM_EQ_PRESETS, []);
    writeJson(
      LS_CUSTOM_EQ_PRESETS,
      list.filter((p) => p.name !== trimmed)
    );
  },

  // Local Folders & Files (with localStorage fallback)
  getLocalFolders: async (): Promise<string[]> => {
    if (isTauriEnv()) {
      try {
        return await invoke<string[]>('get_local_folders');
      } catch {
        // fallback below
      }
    }
    return readJson<string[]>(LS_LOCAL_FOLDERS, []);
  },
  addLocalFolder: async (path: string): Promise<Track[]> => {
    const trimmed = path.trim();
    if (!trimmed) return [];
    if (isTauriEnv()) {
      try {
        const tracks = await invoke<Track[]>('add_local_folder', { path: trimmed });
        writeJson(LS_LOCAL_TRACKS, tracks);
        return tracks;
      } catch {
        // fallback below
      }
    }
    const folders = readJson<string[]>(LS_LOCAL_FOLDERS, []);
    if (!folders.includes(trimmed)) {
      writeJson(LS_LOCAL_FOLDERS, [...folders, trimmed]);
    }
    return readJson<Track[]>(LS_LOCAL_TRACKS, []);
  },
  removeLocalFolder: async (path: string): Promise<void> => {
    const trimmed = path.trim();
    if (isTauriEnv()) {
      try {
        await invoke<void>('remove_local_folder', { path: trimmed });
        return;
      } catch {
        // fallback below
      }
    }
    const folders = readJson<string[]>(LS_LOCAL_FOLDERS, []);
    writeJson(
      LS_LOCAL_FOLDERS,
      folders.filter((f) => f !== trimmed)
    );
  },
  scanLocalFiles: async (): Promise<Track[]> => {
    if (isTauriEnv()) {
      try {
        const tracks = await invoke<Track[]>('scan_local_files');
        writeJson(LS_LOCAL_TRACKS, tracks);
        return tracks;
      } catch {
        // fallback below
      }
    }
    return readJson<Track[]>(LS_LOCAL_TRACKS, []);
  },

  // Search History (with localStorage fallback)
  getSearchHistory: async (): Promise<string[]> => {
    if (isTauriEnv()) {
      try {
        return await invoke<string[]>('get_search_history');
      } catch {
        // fallback below
      }
    }
    return readJson<string[]>(LS_SEARCH_HISTORY, []);
  },
  addSearchHistory: async (query: string): Promise<void> => {
    const trimmed = query.trim();
    if (!trimmed) return;
    if (isTauriEnv()) {
      try {
        await invoke<void>('add_search_history', { query: trimmed });
        return;
      } catch {
        // fallback below
      }
    }
    const list = readJson<string[]>(LS_SEARCH_HISTORY, []);
    const next = [trimmed, ...list.filter((q) => q.toLowerCase() !== trimmed.toLowerCase())].slice(0, 15);
    writeJson(LS_SEARCH_HISTORY, next);
  },
  clearSearchHistory: async (): Promise<void> => {
    if (isTauriEnv()) {
      try {
        await invoke<void>('clear_search_history');
        return;
      } catch {
        // fallback below
      }
    }
    writeJson(LS_SEARCH_HISTORY, []);
  },

  // System Integration, Offline Audio Cache, Download, Proxy & System Browser Login
  setCloseToTray: async (enabled: boolean): Promise<void> => {
    if (!isTauriEnv()) return;
    try {
      await invoke<void>('set_close_to_tray', { enabled });
    } catch {
      // ignore when running against older binary
    }
  },
  setLaunchOnStartup: async (mode: StartupLaunchMode): Promise<void> => {
    if (!isTauriEnv()) return;
    try {
      await invoke<void>('set_launch_on_startup', { mode });
    } catch {
      // ignore when running against older binary
    }
  },
  setGlobalHotkeysEnabled: async (enabled: boolean): Promise<void> => {
    if (!isTauriEnv()) return;
    try {
      await invoke<void>('set_global_hotkeys_enabled', { enabled });
    } catch {
      // ignore when running against older binary
    }
  },
  getAudioCacheInfo: async (): Promise<AudioCacheInfo> => {
    if (isTauriEnv()) {
      try {
        return await invoke<AudioCacheInfo>('get_audio_cache_info');
      } catch {
        // fallback below
      }
    }
    return {
      used_bytes: 0,
      max_bytes: 512 * 1024 * 1024,
      file_count: 0,
      cache_dir: '',
    };
  },
  setAudioCacheLimit: async (maxMb: CacheLimitMb): Promise<void> => {
    if (!isTauriEnv()) return;
    try {
      await invoke<void>('set_audio_cache_limit', { maxMb });
    } catch {
      // ignore when running against older binary
    }
  },
  clearAudioCache: async (): Promise<AudioCacheInfo> => {
    if (isTauriEnv()) {
      try {
        return await invoke<AudioCacheInfo>('clear_audio_cache');
      } catch {
        // fallback below
      }
    }
    return {
      used_bytes: 0,
      max_bytes: 512 * 1024 * 1024,
      file_count: 0,
      cache_dir: '',
    };
  },
  downloadTrackToFolder: async (track: Track, folderPath?: string): Promise<string> => {
    if (!isTauriEnv()) {
      throw new Error('Downloading tracks to disk requires the desktop app');
    }
    return invoke<string>('download_track_to_folder', {
      track,
      folderPath: folderPath ?? null,
    });
  },
  setProxyConfig: async (proxyType: ProxyType, proxyUrl?: string): Promise<void> => {
    if (!isTauriEnv()) return;
    try {
      await invoke<void>('set_proxy_config', {
        proxyType,
        proxyUrl: proxyUrl?.trim() ? proxyUrl.trim() : null,
      });
    } catch {
      // ignore when running against older binary
    }
  },

  // Power Manager, Win32 Occlusion & Memory Trimmer
  getAppResourceUsage: async (): Promise<AppResourceUsage | null> => {
    if (!isTauriEnv()) return null;
    try {
      return await invoke<AppResourceUsage>('get_app_resource_usage');
    } catch {
      return null;
    }
  },
  trimAppMemory: async (): Promise<MemoryTrimResult | null> => {
    if (!isTauriEnv()) return null;
    try {
      return await invoke<MemoryTrimResult>('trim_app_memory');
    } catch {
      return null;
    }
  },
  getWindowPowerState: async (
    windowLabel: 'main' | 'miniplayer' = 'main'
  ): Promise<WindowPowerState | null> => {
    if (!isTauriEnv()) return null;
    try {
      return await invoke<WindowPowerState>('get_window_power_state', {
        window: windowLabel,
      });
    } catch {
      return null;
    }
  },
  setDeepSleepEnabled: async (enabled: boolean): Promise<void> => {
    if (!isTauriEnv()) return;
    try {
      await invoke<void>('set_deep_sleep_enabled', { enabled });
    } catch {
      // ignore when running against older binary
    }
  },

  // In-App GitHub Releases Updater
  checkForUpdates: (includePrereleases?: boolean) =>
    invoke<UpdateCheckResult>('check_for_updates', {
      includePrereleases: includePrereleases ?? true,
    }),
  downloadAndInstallUpdate: (downloadUrl: string, assetName: string) =>
    invoke<void>('download_and_install_update', { downloadUrl, assetName }),
};
