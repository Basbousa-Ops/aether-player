import { invoke } from '@tauri-apps/api/core';
import type {
  AppInfo,
  FeedSourceFilter,
  HomeSection,
  ListeningStats,
  LoopyConfig,
  LyricsData,
  PlayerSyncState,
  Playlist,
  SpotifyArtistDetail,
  SpotifyAuthStatus,
  SpotifySearchResults,
  StreamResolution,
  Track,
  YtmAuthStatus,
} from '../types/aether';

export const isTauriEnv = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const api = {
  getAppInfo: () => invoke<AppInfo>('get_app_info'),

  // Unified Multi-Source Feed & Search
  unifiedHome: (source?: FeedSourceFilter) =>
    invoke<HomeSection[]>('unified_home', { source: source ?? 'mixed' }),
  unifiedSearch: (query: string, source?: FeedSourceFilter, filter?: string) =>
    invoke<Track[]>('unified_search', {
      query,
      source: source ?? 'mixed',
      filter: filter ?? 'songs',
    }),

  // YouTube Music (Google Account + InnerTube)
  ytmGetStatus: () => invoke<YtmAuthStatus>('ytm_get_status'),
  ytmLoginWindow: () => invoke<void>('ytm_login_window'),
  ytmDisconnect: () => invoke<void>('ytm_disconnect'),
  ytmSyncLibrary: () => invoke<Playlist[]>('ytm_sync_library'),
  ytmHome: () => invoke<HomeSection[]>('ytm_home'),
  ytmSearch: (query: string, filter?: string) =>
    invoke<Track[]>('ytm_search', { query, filter: filter ?? 'songs' }),
  ytmUpNext: (videoId: string) => invoke<Track[]>('ytm_up_next', { videoId }),
  ytmPlaylist: (playlistIdOrUrl: string) =>
    invoke<Playlist>('ytm_playlist', { playlistIdOrUrl }),

  // Audio Streaming & Matching
  resolveStream: (track: Track) => invoke<StreamResolution>('resolve_stream', { track }),
  prefetchStream: (track: Track) => invoke<void>('prefetch_stream', { track }),
  searchAudioMatches: (track: Track) => invoke<Track[]>('search_audio_matches', { track }),
  setTrackAudioOverride: (trackId: string, ytmVideoId: string) =>
    invoke<void>('set_track_audio_override', { trackId, ytmVideoId }),

  // Lyrics & Release Dates
  getLyrics: (track: Track, forceRefresh?: boolean) =>
    invoke<LyricsData>('get_lyrics', { track, forceRefresh: forceRefresh ?? false }),
  setLyricsOffset: (trackId: string, offsetMs: number) =>
    invoke<void>('set_lyrics_offset', { trackId, offsetMs }),
  enrichReleaseDate: (track: Track) =>
    invoke<string | null>('enrich_release_date', { track }),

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
  spotifySyncLibrary: () => invoke<Playlist[]>('spotify_sync_library'),
  spotifyDisconnect: () => invoke<void>('spotify_disconnect'),
  syncAllAccounts: () => invoke<void>('sync_all_accounts'),

  // Browser Connect (Chrome Existing Accounts)
  openBrowserConnect: () => invoke<string>('open_browser_connect'),
  openExtensionFolder: () => invoke<void>('open_extension_folder'),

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
};
