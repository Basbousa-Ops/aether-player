use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: String,
    pub source: String, // "ytm" | "spotify" | "soundcloud" | "local"
    pub title: String,
    pub artist: String,
    pub album: String,
    pub album_id: Option<String>,
    pub duration_ms: i64,
    pub artwork_url: String,
    pub release_date: Option<String>,
    #[serde(default)]
    pub added_at: Option<String>,
    pub ytm_video_id: Option<String>,
    pub spotify_id: Option<String>,
    #[serde(default)]
    pub is_explicit: bool,
    pub play_count_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricWord {
    pub text: String,
    pub start_ms: i64,
    pub end_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricLine {
    pub text: String,
    pub start_ms: i64,
    pub end_ms: i64,
    #[serde(default)]
    pub words: Vec<LyricWord>,
    #[serde(default)]
    pub is_background: bool,
    #[serde(default)]
    pub agent: Option<String>, // e.g. "v1" | "v2" | "v1000" (duet/backing alignment)
    #[serde(default)]
    pub translation: Option<String>,
    #[serde(default)]
    pub romanization: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricsData {
    pub track_id: String,
    pub provider: String,
    pub sync_type: String, // "word" | "line" | "plain" | "instrumental" | "none"
    pub lines: Vec<LyricLine>,
    pub plain_text: String,
    pub offset_ms: i64,
    #[serde(default)]
    pub is_custom: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricsCandidate {
    pub id: String,            // unique key e.g. "lrclib-word:12345", "lyricsplus:0", "netease-yrc:999"
    pub provider: String,      // "spotify-color-lyrics" | "lrclib-word" | "lrclib-line" | "lyricsplus" | "netease-yrc" | "kugou" | "local-lrc" | "local-id3" | "ytm-plain" | "lrclib-plain"
    pub sync_type: String,     // "word" | "line" | "plain"
    pub title: String,
    pub artist: String,
    pub duration_ms: Option<i64>,
    pub duration_diff_ms: Option<i64>,
    pub preview: String,       // first 2-3 non-empty lines joined by " / "
    pub lines: Vec<LyricLine>,
    pub plain_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricsTranslationResult {
    pub track_id: String,
    pub target_lang: String,
    pub mode: String,          // "translate" | "romanize" | "both"
    pub translations: Vec<Option<String>>,
    pub romanizations: Vec<Option<String>>,
    pub cached: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkipZone {
    pub id: String,
    pub start_sec: f64,
    pub end_sec: f64,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoopyConfig {
    pub track_id: String,
    pub loop_enabled: bool,
    pub start_sec: Option<f64>,
    pub end_sec: Option<f64>,
    #[serde(default)]
    pub skip_zones: Vec<SkipZone>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub description: String,
    pub source: String, // "local" | "spotify" | "ytm" | "soundcloud"
    pub source_url: Option<String>,
    pub artwork_url: String,
    pub track_count: usize,
    pub tracks: Vec<Track>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HomeCard {
    pub id: String,
    pub kind: String,   // "track" | "playlist" | "album" | "artist"
    pub source: String, // "ytm" | "spotify"
    pub title: String,
    pub subtitle: String,
    pub artwork_url: String,
    pub uri: String,
    pub track: Option<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpotifySearchEntity {
    pub id: String,
    pub kind: String, // "playlist" | "album" | "artist" | "track"
    pub title: String,
    pub subtitle: String,
    pub description: Option<String>,
    pub artwork_url: String,
    pub uri: String,
    pub release_year: Option<String>,
    pub track: Option<Track>,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpotifySearchResults {
    pub top_result: Option<SpotifySearchEntity>,
    pub tracks: Vec<Track>,
    pub playlists: Vec<SpotifySearchEntity>,
    pub albums: Vec<SpotifySearchEntity>,
    pub artists: Vec<SpotifySearchEntity>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpotifyArtistDetail {
    pub id: String,
    pub uri: String,
    pub name: String,
    pub artwork_url: String,
    pub header_url: Option<String>,
    pub bio: String,
    pub followers: Option<i64>,
    pub monthly_listeners: Option<i64>,
    pub top_tracks: Vec<Track>,
    pub albums: Vec<SpotifySearchEntity>,
    #[serde(default)]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HomeSection {
    pub title: String,
    #[serde(default = "default_ytm_source")]
    pub source: String, // "ytm" | "spotify"
    pub items: Vec<Track>,
    #[serde(default)]
    pub cards: Vec<HomeCard>,
}

fn default_ytm_source() -> String {
    "ytm".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TopItem {
    pub name: String,
    pub subtitle: String,
    pub artwork_url: String,
    pub play_count: i64,
    pub total_ms: i64,
    pub track_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ListeningStats {
    pub total_plays: i64,
    pub total_ms: i64,
    pub unique_tracks: i64,
    pub unique_artists: i64,
    pub top_tracks: Vec<TopItem>,
    pub top_artists: Vec<TopItem>,
    pub recent_plays: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpotifyAuthStatus {
    pub connected: bool,
    pub display_name: Option<String>,
    pub product: Option<String>,
    pub client_id: Option<String>,
    #[serde(default)]
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmAuthStatus {
    pub connected: bool,
    pub account_name: Option<String>,
    pub handle: Option<String>,
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub product: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SoundCloudAuthStatus {
    pub connected: bool,
    pub username: Option<String>,
    pub permalink_url: Option<String>,
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub product: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamResolution {
    pub proxy_url: String,
    pub ytm_video_id: String,
    pub duration_ms: i64,
    pub mime_type: String,
    pub matched_title: Option<String>,
    pub matched_artist: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppInfo {
    pub version: String,
    pub proxy_port: u16,
    pub yt_dlp_ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerSyncState {
    pub track: Option<Track>,
    pub is_playing: bool,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub repeat_mode: String,
    pub shuffle: bool,
    pub volume: f64,
    pub lyrics: Option<LyricsData>,
    pub loopy: Option<LoopyConfig>,
    pub accent_color: String,
    pub secondary_color: String,
}
