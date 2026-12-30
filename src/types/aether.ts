export type TrackSource = 'ytm' | 'spotify' | 'local';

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
  source: 'local' | 'spotify' | 'ytm';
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

export interface YtmAuthStatus {
  connected: boolean;
  account_name: string | null;
  handle: string | null;
  avatar_url: string | null;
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
  | 'lyric-focus'
  | 'ambient'
  | 'stage'
  | 'disc'
  | 'magazine'
  | 'big-clock'
  | 'spotlight'
  | 'orbit';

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
