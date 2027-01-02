export type TrackSource = 'ytm' | 'spotify' | 'soundcloud' | 'local';
export type SearchSourceFilter = 'all' | 'spotify' | 'ytm' | 'soundcloud' | 'local';
export type LibrarySourceFilter = 'all' | 'spotify' | 'ytm' | 'soundcloud';

export interface Track {
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  album_id?: string | null;
  duration_ms: number;
  artwork_url: string;
  release_date?: string | null;
  added_at?: string | null;
  ytm_video_id?: string | null;
  spotify_id?: string | null;
  is_explicit?: boolean;
  play_count_text?: string | null;
}

export interface LyricWord {
  text: string;
  start_ms: number;
  end_ms: number;
}

export interface LyricLine {
  text: string;
  start_ms: number;
  end_ms: number;
  words: LyricWord[];
  is_background?: boolean;
  agent?: string | null;
  translation?: string | null;
  romanization?: string | null;
}

export type LyricsSyncType = 'word' | 'line' | 'plain' | 'instrumental' | 'none';

export interface LyricsData {
  track_id: string;
  provider: string;
  sync_type: LyricsSyncType;
  lines: LyricLine[];
  plain_text: string;
  offset_ms: number;
}

export interface LyricsCandidate {
  id: string;
  provider: string;
  sync_type: LyricsSyncType;
  title: string;
  artist: string;
  duration_ms?: number | null;
  duration_diff_ms?: number | null;
  preview: string;
  lines: LyricLine[];
  plain_text: string;
}

export type LyricsTranslationMode = 'translate' | 'romanize' | 'both';

export interface LyricsTranslationResult {
  track_id: string;
  target_lang: string;
  mode: LyricsTranslationMode;
  translations: (string | null)[];
  romanizations: (string | null)[];
  cached: boolean;
}

export interface SkipZone {
  id: string;
  start_sec: number;
  end_sec: number;
  label?: string | null;
}

export interface LoopyConfig {
  track_id: string;
  loop_enabled: boolean;
  start_sec: number | null;
  end_sec: number | null;
  skip_zones: SkipZone[];
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  source: 'local' | 'spotify' | 'ytm' | 'soundcloud';
  source_url?: string | null;
  artwork_url: string;
  track_count: number;
  tracks: Track[];
  created_at: string;
}

export type FeedSourceFilter = 'mixed' | 'spotify' | 'ytm';

export interface HomeCard {
  id: string;
  kind: 'track' | 'playlist' | 'album' | 'artist';
  source: 'ytm' | 'spotify';
  title: string;
  subtitle: string;
  artwork_url: string;
  uri: string;
  track?: Track | null;
}

export interface SpotifySearchEntity {
  id: string;
  kind: 'playlist' | 'album' | 'artist' | 'track';
  title: string;
  subtitle: string;
  description?: string | null;
  artwork_url: string;
  uri: string;
  release_year?: string | null;
  track?: Track | null;
  source?: TrackSource | null;
}

export interface SpotifySearchResults {
  top_result?: SpotifySearchEntity | null;
  tracks: Track[];
  playlists: SpotifySearchEntity[];
  albums: SpotifySearchEntity[];
  artists: SpotifySearchEntity[];
}

export interface SpotifyArtistDetail {
  id: string;
  uri: string;
  name: string;
  artwork_url: string;
  header_url?: string | null;
  bio: string;
  followers?: number | null;
  monthly_listeners?: number | null;
  top_tracks: Track[];
  albums: SpotifySearchEntity[];
  source?: TrackSource | null;
}

export interface HomeSection {
  title: string;
  source: 'ytm' | 'spotify';
  items: Track[];
  cards?: HomeCard[];
}

export interface TopItem {
  name: string;
  subtitle: string;
  artwork_url: string;
  play_count: number;
  total_ms: number;
  track_id?: string | null;
}

export interface ListeningStats {
  total_plays: number;
  total_ms: number;
  unique_tracks: number;
  unique_artists: number;
  top_tracks: TopItem[];
  top_artists: TopItem[];
  recent_plays: Track[];
}

export interface SpotifyAuthStatus {
  connected: boolean;
  display_name: string | null;
  product: string | null;
  client_id: string | null;
  avatar_url?: string | null;
}

export interface SpotifyDeviceAuthSession {
  device_code: string;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
}

export type SpotifyDevicePollStatus =
  | 'pending'
  | 'slow_down'
  | 'authorized'
  | 'expired'
  | 'denied';

export interface SpotifyDevicePollResult {
  status: SpotifyDevicePollStatus;
  auth?: SpotifyAuthStatus | null;
  error?: string | null;
}

export interface YtmAuthStatus {
  connected: boolean;
  account_name: string | null;
  handle: string | null;
  avatar_url: string | null;
  product?: string | null;
}

export interface YtmDeviceAuthSession {
  device_code: string;
  user_code: string;
  verification_url: string;
  expires_in: number;
  interval: number;
}

export type YtmDevicePollStatus =
  | 'pending'
  | 'slow_down'
  | 'authorized'
  | 'expired'
  | 'denied';

export interface YtmDevicePollResult {
  status: YtmDevicePollStatus;
  auth?: YtmAuthStatus | null;
  error?: string | null;
}

export interface SoundCloudAuthStatus {
  connected: boolean;
  username: string | null;
  permalink_url: string | null;
  avatar_url: string | null;
  product?: string | null;
}

export interface StreamResolution {
  proxy_url: string;
  ytm_video_id: string;
  duration_ms: number;
  mime_type: string;
  matched_title?: string | null;
  matched_artist?: string | null;
}

export interface AppInfo {
  version: string;
  proxy_port: number;
  yt_dlp_ready: boolean;
}

export type RepeatMode = 'off' | 'all' | 'one';
export type InterfaceTheme = 'liquid-glass';
export type CinemaStyle =
  | 'covers'
  | 'magazine'
  | 'music-video'
  | 'stage'
  | 'lyric-focus'
  | 'spotlight'
  | 'glass-cards'
  | 'ambient'
  | 'disc'
  | 'orbit'
  | 'flight'
  | 'big-clock'
  | 'tunnel'
  | 'messages'
  | 'art-gallery'
  | 'turntable'
  | 'song-sheet'
  | 'ticket'
  | 'radio-dial'
  | 'lock-screen'
  | 'film-strip'
  | 'marquee'
  | 'highway'
  | 'rainy-window'
  | 'daylight'
  | 'mountains'
  | 'winter-forest'
  | 'deep-water';

export type BuiltInWindowStyleId =
  | 'liquid-glass'
  | 'spotify'
  | 'obsidian-cyan'
  | 'apple_music'
  | 'youtube_music'
  | 'soundcloud';
export type WindowStyleId = BuiltInWindowStyleId | string;
export type WindowBackgroundMode = 'music' | 'theme';
export type ElementColorKey =
  | 'accent'
  | 'text'
  | 'mutedText'
  | 'icons'
  | 'background'
  | 'panelsAndCards'
  | 'buttons'
  | 'buttonText'
  | 'activeButtons'
  | 'activeButtonText'
  | 'playButton'
  | 'playIcon';
export type ElementColors = Partial<Record<ElementColorKey, string>>;

export interface CustomWindowTheme {
  id: string;
  name: string;
  author: string;
  description: string;
  base: BuiltInWindowStyleId;
  colors: [string, string, string, string, string];
  accent: string;
  secondary: string;
  bg: string;
  bgTop: string;
  bgBottom: string;
  surface: string;
  ink: string;
  customCss?: string;
  official?: boolean;
}

export interface BlockedArtist {
  artist_key: string;
  artist_name: string;
  created_at: string;
}

export interface CustomEqPreset {
  name: string;
  gains: number[];
  updated_at: string;
}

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

export interface AudioTelemetry {
  sampleRate: number;
  activeFx: AudioFxMode;
  eqEnabled: boolean;
  autoPreamp: boolean;
  normalization: string;
  playbackRate: number;
  preservesPitch: boolean;
}

export interface PlayerSyncState {
  track: Track | null;
  is_playing: boolean;
  position_ms: number;
  duration_ms: number;
  repeat_mode: RepeatMode;
  shuffle: boolean;
  volume: number;
  lyrics: LyricsData | null;
  loopy: LoopyConfig | null;
  accent_color: string;
  secondary_color: string;
}

export type MusicVibePresetId =
  | 'normal'
  | 'slowed'
  | 'slowed_reverb'
  | 'ultra_slowed'
  | 'sped_up'
  | 'nightcore'
  | 'daycore'
  | '432hz'
  | 'lofi_chill'
  | '8d_slowed'
  | 'muffled_next_room';

export interface MusicVibePreset {
  id: MusicVibePresetId;
  label: string;
  shortLabel: string;
  subtitle: string;
  rate: number;
  preservesPitch: boolean;
  audioFx: AudioFxMode;
}

export type SleepTimerMode = 'off' | 'duration' | 'end_of_track';

export type RightPanelTab = 'queue' | 'lyrics' | 'details';

export type SettingsTab =
  | 'general'
  | 'playback'
  | 'equalizer'
  | 'lyrics'
  | 'appearance'
  | 'performance'
  | 'downloads_storage'
  | 'connections'
  | 'keyboard'
  | 'about';

export type LyricsHighlightMode = 'word' | 'line' | 'fill';
export type LyricsTextSize = 'small' | 'normal' | 'large';

export interface LyricsSettings {
  fontFamily: string;
  textSize: LyricsTextSize;
  highlightMode: LyricsHighlightMode;
  furigana: boolean;
  romanizeCjk: boolean;
  autoAiSync?: boolean;
  showTranslation?: boolean;
  showRomanization?: boolean;
  translationLang?: string;
}

export type GlassPresetId = 'clear' | 'default' | 'tinted';
export type ZoomPresetId = 'dense' | 'default' | 'spacious';
export type ArtworkQuality = 'low' | 'default' | 'highest';

export interface AppearanceSettings {
  libraryCoversOnly: boolean;
  appFont: string;
  zoomPercent: number;
  zoomPreset: ZoomPresetId | null;
  blurredArtwork: boolean;
  artworkQuality: ArtworkQuality;
}

export type FrameRateLimit = '60' | '90' | 'adaptive';
export type PerformanceProfile = 'ultra_light' | 'balanced' | 'full_visuals';

export interface PerformanceSettings {
  profile: PerformanceProfile;
  frameRateLimit: FrameRateLimit;
  autoPerformance: boolean;
  energySaver: boolean;
  deepSleepEnabled: boolean;
  gpuAcceleratedScenes: boolean;
}

export interface AppResourceUsage {
  total_ram_mb: number;
  rust_ram_mb: number;
  webview_ram_mb: number;
  gpu_ram_mb: number;
  cpu_percent: number;
  process_count: number;
  deep_sleep_active: boolean;
  occlusion_reason: string;
}

export interface MemoryTrimResult {
  before_mb: number;
  after_mb: number;
  freed_mb: number;
  process_count: number;
}

export interface WindowPowerState {
  window: 'main' | 'miniplayer';
  occluded: boolean;
  reason: string;
  miniplayerVisible: boolean;
  deep_sleep_enabled: boolean;
}

export type StreamQuality = 'low' | 'normal' | 'high' | 'highest';
export type CacheLimitMb = 128 | 256 | 512 | 1024 | 2048;

export interface StorageSettings {
  quality: StreamQuality;
  cacheLimitMb: CacheLimitMb;
}

export type DiscordShowAs = 'aether' | 'artist' | 'song';
export type ProxyType = 'auto' | 'none' | 'http' | 'socks5';

export interface UpdateCheckResult {
  available: boolean;
  current_version: string;
  current_tag: string;
  latest_tag: string;
  release_name: string;
  notes: string;
  published_at: string;
  download_url: string | null;
  asset_name: string | null;
  asset_size: number | null;
  html_url: string;
  is_prerelease: boolean;
}

export interface UpdateProgress {
  downloaded_bytes: number;
  total_bytes: number;
  percent: number;
  stage: 'downloading' | 'launching';
}

export interface ConnectionsSettings {
  discordShowAs: DiscordShowAs;
  proxyType: ProxyType;
  proxyUrl?: string;
}

export type UiLanguage = 'en' | 'ar' | 'es' | 'fr';

export interface AudioCacheInfo {
  used_bytes: number;
  max_bytes: number;
  file_count: number;
  cache_dir: string;
}

export interface TrackAnalysis {
  trackId: string;
  bpm: number | null;
  camelotKey: string | null;
  musicalKey: string | null;
  analyzedAt: number;
}

export interface PlaylistFolder {
  id: string;
  name: string;
  playlistIds: string[];
  collapsed: boolean;
}

export type StartupLaunchMode = 'off' | 'on' | 'minimized';

export interface GeneralSettings {
  language: string;
  startupLaunch: StartupLaunchMode;
  closeToTray: boolean;
}

export type ShortcutActionId =
  | 'play_pause'
  | 'next_track'
  | 'prev_track'
  | 'seek_forward'
  | 'seek_backward'
  | 'volume_up'
  | 'volume_down'
  | 'toggle_mute'
  | 'toggle_shuffle'
  | 'cycle_repeat'
  | 'toggle_like'
  | 'open_quick_search'
  | 'toggle_lyrics'
  | 'toggle_queue'
  | 'toggle_details'
  | 'toggle_cinema'
  | 'toggle_miniplayer'
  | 'open_equalizer'
  | 'toggle_fullscreen'
  | 'nav_back'
  | 'nav_forward'
  | 'zoom_in'
  | 'zoom_out';

export interface KeyboardShortcutDef {
  id: ShortcutActionId;
  label: string;
  category: 'Playback' | 'Navigation' | 'Window & Tools';
  defaultCombo: string;
}

export interface KeyboardSettings {
  mediaKeysEnabled: boolean;
  globalShortcutsInOtherWindows: boolean;
  shortcuts: Record<ShortcutActionId, string>;
}
