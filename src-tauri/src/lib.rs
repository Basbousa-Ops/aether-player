pub mod audio_proxy;
pub mod beat_analyzer;
pub mod db;
pub mod discord_rpc;
pub mod lyrics;
pub mod models;
pub mod power;
pub mod soundcloud;
pub mod spotify;
pub mod system_integration;
pub mod taskbar;
pub mod updater;
pub mod ytm;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
#[cfg(not(target_os = "android"))]
use tauri::menu::{Menu, MenuItem};
#[cfg(not(target_os = "android"))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(not(target_os = "android"))]
use tauri::{WebviewUrl, WebviewWindowBuilder};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::RwLock;

use once_cell::sync::Lazy;

use crate::audio_proxy::{AudioCacheInfo, ProxyState};
use crate::beat_analyzer::TrackBeatMap;
use crate::db::{AudioMatchRecord, BlockedArtist, CustomEqPreset, Database};

static SYNC_ALL_INFLIGHT: Lazy<tokio::sync::Mutex<()>> = Lazy::new(|| tokio::sync::Mutex::new(()));
use crate::discord_rpc::DiscordRpcManager;
use crate::models::{
    AppInfo, HomeSection, ListeningStats, LoopyConfig, LyricLine, LyricsCandidate, LyricsData,
    LyricsTranslationResult, PlayerSyncState, Playlist, SoundCloudAuthStatus, SpotifyArtistDetail,
    SpotifyAuthStatus, SpotifySearchResults, StreamResolution, Track, YtmAuthStatus,
};

pub struct AppState {
    pub db: Arc<Database>,
    pub http: Arc<RwLock<reqwest::Client>>,
    pub proxy_state: Arc<ProxyState>,
    pub proxy_port: u16,
    pub latest_player_state: Mutex<Option<PlayerSyncState>>,
    pub discord_rpc: DiscordRpcManager,
    pub close_to_tray: Arc<AtomicBool>,
}

impl AppState {
    pub async fn http_client(&self) -> reqwest::Client {
        self.http.read().await.clone()
    }
}

fn build_http_client(proxy_type: &str, proxy_url: Option<&str>) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .connect_timeout(Duration::from_secs(10))
        .pool_idle_timeout(Duration::from_secs(60));

    match proxy_type.trim().to_ascii_lowercase().as_str() {
        "none" => {
            builder = builder.no_proxy();
        }
        "http" | "socks5" => {
            if let Some(url) = proxy_url.map(str::trim).filter(|s| !s.is_empty()) {
                let proxy = reqwest::Proxy::all(url)
                    .map_err(|e| format!("Invalid proxy URL '{url}': {e}"))?;
                builder = builder.proxy(proxy);
            }
        }
        _ => {
            // "auto" -> default system proxy
        }
    }

    builder
        .build()
        .map_err(|e| format!("Failed to build reqwest client: {e}"))
}

// ─── App Info ─────────────────────────────────────────────────────────────────

#[tauri::command]
async fn get_app_info(app_state: State<'_, AppState>) -> Result<AppInfo, String> {
    let yt_dlp_ready = app_state.proxy_state.is_yt_dlp_ready().await;
    Ok(AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        proxy_port: app_state.proxy_port,
        yt_dlp_ready,
    })
}

// ─── Unified Multi-Source Feed & Search ───────────────────────────────────────

fn interleave_three<T>(a: Vec<T>, b: Vec<T>, c: Vec<T>) -> Vec<T> {
    let mut out = Vec::with_capacity(a.len() + b.len() + c.len());
    let mut ia = a.into_iter();
    let mut ib = b.into_iter();
    let mut ic = c.into_iter();
    loop {
        let mut progressed = false;
        if let Some(x) = ia.next() {
            out.push(x);
            progressed = true;
        }
        if let Some(y) = ib.next() {
            out.push(y);
            progressed = true;
        }
        if let Some(z) = ic.next() {
            out.push(z);
            progressed = true;
        }
        if !progressed {
            break;
        }
    }
    out
}

#[tauri::command]
async fn unified_home(
    app_state: State<'_, AppState>,
    _source: Option<String>,
) -> Result<Vec<HomeSection>, String> {
    let http = app_state.http_client().await;
    spotify::spotify_home(&app_state.db, &http).await
}

#[tauri::command]
async fn unified_search(
    app_state: State<'_, AppState>,
    query: String,
    source: Option<String>,
    filter: Option<String>,
) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let src = source
        .as_deref()
        .unwrap_or("all")
        .trim()
        .to_ascii_lowercase();
    let ytm_filter = filter.as_deref().unwrap_or("songs");
    let http = app_state.http_client().await;

    match src.as_str() {
        "spotify" => spotify::spotify_search(&app_state.db, &http, trimmed).await,
        "ytm" => ytm::ytm_search(&app_state.db, &http, trimmed, ytm_filter).await,
        "youtube" | "videos" => ytm::youtube_video_search(&http, trimmed, 20).await,
        "soundcloud" => soundcloud::soundcloud_search(&http, trimmed, 25).await,
        "local" => {
            let q_lower = trimmed.to_ascii_lowercase();
            let tracks = scan_local_folders(&app_state.db)
                .into_iter()
                .filter(|t| {
                    t.title.to_ascii_lowercase().contains(&q_lower)
                        || t.artist.to_ascii_lowercase().contains(&q_lower)
                        || t.album.to_ascii_lowercase().contains(&q_lower)
                })
                .collect();
            Ok(tracks)
        }
        _ => {
            let timeout_dur = Duration::from_secs(7);
            let (sp_res, ytm_res, yt_vid_res, sc_res) = tokio::join!(
                tokio::time::timeout(
                    timeout_dur,
                    spotify::spotify_search(&app_state.db, &http, trimmed),
                ),
                tokio::time::timeout(
                    timeout_dur,
                    ytm::ytm_search(&app_state.db, &http, trimmed, ytm_filter),
                ),
                tokio::time::timeout(timeout_dur, ytm::youtube_video_search(&http, trimmed, 12)),
                tokio::time::timeout(timeout_dur, soundcloud::soundcloud_search(&http, trimmed, 20)),
            );
            let sp = sp_res.ok().and_then(Result::ok).unwrap_or_default();
            let mut yt = ytm_res.ok().and_then(Result::ok).unwrap_or_default();
            let yt_vids = yt_vid_res.ok().and_then(Result::ok).unwrap_or_default();
            let sc = sc_res.ok().and_then(Result::ok).unwrap_or_default();

            let mut seen_vids: std::collections::HashSet<String> = yt
                .iter()
                .filter_map(|t| t.ytm_video_id.clone())
                .collect();
            for v in yt_vids {
                let is_new = v
                    .ytm_video_id
                    .as_ref()
                    .map(|id| seen_vids.insert(id.clone()))
                    .unwrap_or(true);
                if is_new {
                    yt.push(v);
                }
            }

            Ok(interleave_three(sp, yt, sc))
        }
    }
}

// ─── SoundCloud Commands ──────────────────────────────────────────────────────

#[tauri::command]
async fn soundcloud_search(
    app_state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<Track>, String> {
    let http = app_state.http_client().await;
    soundcloud::soundcloud_search(&http, &query, limit.unwrap_or(25)).await
}

#[tauri::command]
async fn soundcloud_get_status(
    app_state: State<'_, AppState>,
) -> Result<SoundCloudAuthStatus, String> {
    let http = app_state.http_client().await;
    soundcloud::soundcloud_get_status_with_backfill(&app_state.db, &http).await
}

#[tauri::command]
async fn soundcloud_login_window(
    app: AppHandle,
    app_state: State<'_, AppState>,
) -> Result<(), String> {
    let http = app_state.http_client().await;
    soundcloud::soundcloud_login_window(&app, app_state.db.clone(), http)
}

#[tauri::command]
async fn soundcloud_start_oauth(
    app: AppHandle,
    app_state: State<'_, AppState>,
) -> Result<String, String> {
    let http = app_state.http_client().await;
    soundcloud::soundcloud_start_oauth(&app, app_state.db.clone(), http).await
}

#[tauri::command]
async fn soundcloud_connect(
    app: AppHandle,
    app_state: State<'_, AppState>,
    token_or_cookie: String,
) -> Result<SoundCloudAuthStatus, String> {
    let http = app_state.http_client().await;
    let status = soundcloud::soundcloud_connect(&app_state.db, &http, &token_or_cookie).await?;
    let _ = app.emit(
        "aether://auth-updated",
        json!({ "provider": "soundcloud", "connected": true }),
    );
    Ok(status)
}

#[tauri::command]
async fn soundcloud_disconnect(
    app: AppHandle,
    app_state: State<'_, AppState>,
) -> Result<(), String> {
    soundcloud::soundcloud_disconnect(&app_state.db)?;
    let _ = app.emit(
        "aether://auth-updated",
        json!({ "provider": "soundcloud", "connected": false }),
    );
    Ok(())
}

#[tauri::command]
async fn soundcloud_sync_library(
    app_state: State<'_, AppState>,
) -> Result<Vec<Playlist>, String> {
    let http = app_state.http_client().await;
    soundcloud::soundcloud_sync_library(&app_state.db, &http).await
}

#[tauri::command]
async fn soundcloud_search_all(
    app_state: State<'_, AppState>,
    query: String,
    filter: Option<String>,
) -> Result<SpotifySearchResults, String> {
    let http = app_state.http_client().await;
    soundcloud::soundcloud_search_all(&http, &query, filter.as_deref().unwrap_or("all")).await
}

#[tauri::command]
async fn soundcloud_preview_entity(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<Playlist, String> {
    let http = app_state.http_client().await;
    soundcloud::soundcloud_preview_entity(&app_state.db, &http, &uri).await
}

#[tauri::command]
async fn soundcloud_get_artist(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<SpotifyArtistDetail, String> {
    let http = app_state.http_client().await;
    soundcloud::soundcloud_get_artist(&app_state.db, &http, &uri).await
}

// ─── YouTube Music Commands ───────────────────────────────────────────────────

#[tauri::command]
async fn ytm_get_status(app_state: State<'_, AppState>) -> Result<YtmAuthStatus, String> {
    let http = app_state.http_client().await;
    ytm::ytm_get_status_with_backfill(&app_state.db, &http).await
}

#[tauri::command]
async fn ytm_login_window(app: AppHandle, app_state: State<'_, AppState>) -> Result<(), String> {
    let http = app_state.http_client().await;
    ytm::ytm_login_window(&app, app_state.db.clone(), http)
}

#[tauri::command]
async fn ytm_start_oauth(app: AppHandle, app_state: State<'_, AppState>) -> Result<String, String> {
    let http = app_state.http_client().await;
    ytm::ytm_start_oauth(&app, app_state.db.clone(), http).await
}

#[tauri::command]
async fn ytm_device_pair_start(
    app_state: State<'_, AppState>,
) -> Result<ytm::YtmDeviceAuthSession, String> {
    let http = app_state.http_client().await;
    ytm::ytm_device_pair_start(&app_state.db, &http).await
}

#[tauri::command]
async fn ytm_device_pair_poll(
    app: AppHandle,
    app_state: State<'_, AppState>,
    device_code: String,
) -> Result<ytm::YtmDevicePollResult, String> {
    let http = app_state.http_client().await;
    ytm::ytm_device_pair_poll(&app, &app_state.db, &http, &device_code).await
}

#[tauri::command]
async fn ytm_device_pair_cancel(device_code: Option<String>) -> Result<(), String> {
    ytm::ytm_device_pair_cancel(device_code).await
}

#[tauri::command]
async fn ytm_disconnect(app: AppHandle, app_state: State<'_, AppState>) -> Result<(), String> {
    ytm::ytm_disconnect(&app_state.db)?;
    let _ = app.emit(
        "aether://auth-updated",
        json!({ "provider": "ytm", "connected": false }),
    );
    Ok(())
}

#[tauri::command]
async fn ytm_sync_library(app_state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    let http = app_state.http_client().await;
    ytm::ytm_sync_library(&app_state.db, &http).await
}

#[tauri::command]
async fn ytm_home(app_state: State<'_, AppState>) -> Result<Vec<HomeSection>, String> {
    let http = app_state.http_client().await;
    ytm::ytm_home(&app_state.db, &http).await
}

#[tauri::command]
async fn ytm_search(
    app_state: State<'_, AppState>,
    query: String,
    filter: Option<String>,
) -> Result<Vec<Track>, String> {
    let f = filter.unwrap_or_else(|| "songs".to_string());
    let http = app_state.http_client().await;
    ytm::ytm_search(&app_state.db, &http, &query, &f).await
}

#[tauri::command]
async fn youtube_video_search(
    app_state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<Track>, String> {
    let http = app_state.http_client().await;
    ytm::youtube_video_search(&http, &query, limit.unwrap_or(20)).await
}

#[tauri::command]
async fn ytm_up_next(
    app_state: State<'_, AppState>,
    video_id: String,
) -> Result<Vec<Track>, String> {
    let http = app_state.http_client().await;
    ytm::ytm_up_next(&app_state.db, &http, &video_id).await
}

#[tauri::command]
async fn ytm_playlist(
    app_state: State<'_, AppState>,
    playlist_id_or_url: String,
) -> Result<Playlist, String> {
    let http = app_state.http_client().await;
    let playlist = ytm::ytm_playlist(&app_state.db, &http, &playlist_id_or_url).await?;
    app_state.db.upsert_playlist_with_tracks(&playlist)
}

#[tauri::command]
async fn ytm_search_all(
    app_state: State<'_, AppState>,
    query: String,
    filter: Option<String>,
) -> Result<SpotifySearchResults, String> {
    let http = app_state.http_client().await;
    ytm::ytm_search_all(
        &app_state.db,
        &http,
        &query,
        filter.as_deref().unwrap_or("all"),
    )
    .await
}

#[tauri::command]
async fn ytm_preview_entity(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<Playlist, String> {
    let http = app_state.http_client().await;
    ytm::ytm_preview_entity(&app_state.db, &http, &uri).await
}

#[tauri::command]
async fn ytm_get_artist(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<SpotifyArtistDetail, String> {
    let http = app_state.http_client().await;
    ytm::ytm_get_artist(&app_state.db, &http, &uri).await
}

// ─── Audio Streaming & Matching Commands ──────────────────────────────────────

#[tauri::command]
async fn get_track_beat_map(
    app_state: State<'_, AppState>,
    track_id: String,
    audio_url: Option<String>,
    local_path: Option<String>,
) -> Result<Option<TrackBeatMap>, String> {
    let http = app_state.http_client().await;
    beat_analyzer::get_or_analyze_beat_map(
        &app_state.db,
        &app_state.proxy_state,
        &http,
        &track_id,
        audio_url.as_deref(),
        local_path.as_deref(),
    )
    .await
}

#[tauri::command]
async fn extract_art_palette(
    app_state: State<'_, AppState>,
    image_url: String,
) -> Result<Vec<String>, String> {
    let http = app_state.http_client().await;
    beat_analyzer::extract_art_palette(&app_state.db, &http, &image_url).await
}

#[tauri::command]
async fn resolve_stream(
    app_state: State<'_, AppState>,
    track: Track,
) -> Result<StreamResolution, String> {
    let _ = app_state.db.upsert_track(&track);
    audio_proxy::resolve_track_stream(
        &app_state.db,
        &app_state.proxy_state,
        app_state.proxy_port,
        &track,
    )
    .await
}

#[tauri::command]
async fn prefetch_stream(app_state: State<'_, AppState>, track: Track) -> Result<(), String> {
    if track.source == "local" || track.id.starts_with("local:") {
        return Ok(());
    }

    let db = app_state.db.clone();
    let proxy = app_state.proxy_state.clone();
    let title = track.title.clone();

    tauri::async_runtime::spawn(async move {
        if track.source == "soundcloud" || track.id.starts_with("soundcloud:") {
            let numeric_id = track
                .id
                .strip_prefix("soundcloud:")
                .unwrap_or(&track.id)
                .trim();
            if !numeric_id.is_empty() {
                tracing::info!("[Prefetch] Warming SoundCloud disk cache for '{}'", title);
                match proxy.warm_soundcloud_disk_cache(numeric_id).await {
                    Ok(path) => tracing::info!(
                        "[Prefetch] SoundCloud disk cache ready for '{}' (id={}, path={})",
                        title,
                        numeric_id,
                        path.display()
                    ),
                    Err(e) => tracing::warn!(
                        "[Prefetch] SoundCloud disk cache warm failed for '{}': {}",
                        title,
                        e
                    ),
                }
            }
            return;
        }

        tracing::info!("[Prefetch] Warming stream & disk cache for '{}'", title);
        let http = proxy.client().await;
        match audio_proxy::match_track_to_ytm(&db, &http, &track).await {
            Ok(matched) => match proxy.warm_disk_cache(&matched.ytm_video_id).await {
                Ok(path) => tracing::info!(
                    "[Prefetch] Disk cache ready for '{}' (video_id={}, path={})",
                    title,
                    matched.ytm_video_id,
                    path.display()
                ),
                Err(e) => tracing::warn!("[Prefetch] Disk cache warm failed for '{}': {}", title, e),
            },
            Err(e) => tracing::warn!("[Prefetch] Audio match failed for '{}': {}", title, e),
        }
    });

    Ok(())
}

fn normalize_match_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev_space = true;
    for ch in s.chars() {
        if ch.is_alphanumeric() {
            for lc in ch.to_lowercase() {
                out.push(lc);
            }
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

fn contains_phrase_boundary(haystack: &str, phrase: &str) -> bool {
    if phrase.is_empty() || haystack.len() < phrase.len() {
        return false;
    }
    let padded_haystack = format!(" {haystack} ");
    let padded_phrase = format!(" {phrase} ");
    padded_haystack.contains(&padded_phrase)
}

fn token_f1_similarity(a: &str, b: &str) -> f64 {
    let a_tokens: std::collections::HashSet<&str> = a.split_whitespace().collect();
    let b_tokens: std::collections::HashSet<&str> = b.split_whitespace().collect();
    if a_tokens.is_empty() || b_tokens.is_empty() {
        return 0.0;
    }
    let inter = a_tokens.intersection(&b_tokens).count() as f64;
    if inter == 0.0 {
        return 0.0;
    }
    let prec = inter / b_tokens.len() as f64;
    let rec = inter / a_tokens.len() as f64;
    2.0 * prec * rec / (prec + rec)
}

fn score_audio_match_candidate(target: &Track, cand: &Track) -> f64 {
    let mut score = 0.0f64;

    // 1. Title similarity
    let target_title_norm = normalize_match_text(&target.title);
    let target_title_clean = normalize_match_text(&lyrics::clean_title(&target.title));
    let cand_title_norm = normalize_match_text(&cand.title);
    let cand_title_clean = normalize_match_text(&lyrics::clean_title(&cand.title));

    if !target_title_clean.is_empty() && cand_title_clean == target_title_clean {
        score += 45.0;
    } else if !target_title_norm.is_empty() && cand_title_norm == target_title_norm {
        score += 42.0;
    } else {
        let sim_clean = token_f1_similarity(&target_title_clean, &cand_title_clean);
        let sim_raw = token_f1_similarity(&target_title_norm, &cand_title_norm);
        score += sim_clean.max(sim_raw) * 36.0;
        if !target_title_clean.is_empty()
            && (cand_title_clean.contains(&target_title_clean)
                || target_title_clean.contains(&cand_title_clean))
        {
            score += 8.0;
        }
    }

    // 2. Artist similarity
    let target_artist_full = normalize_match_text(&target.artist);
    let target_artist_primary = normalize_match_text(&lyrics::primary_artist(&target.artist));
    let cand_artist_stripped = cand
        .artist
        .trim_end_matches(" - Topic")
        .trim_end_matches(" - topic");
    let cand_artist_full = normalize_match_text(cand_artist_stripped);
    let cand_artist_primary = normalize_match_text(&lyrics::primary_artist(cand_artist_stripped));

    if !target_artist_primary.is_empty()
        && (cand_artist_primary == target_artist_primary || cand_artist_full == target_artist_full)
    {
        score += 30.0;
    } else {
        let art_sim = token_f1_similarity(&target_artist_primary, &cand_artist_primary)
            .max(token_f1_similarity(&target_artist_full, &cand_artist_full));
        score += art_sim * 24.0;
        if !target_artist_primary.is_empty()
            && (cand_artist_full.contains(&target_artist_primary)
                || target_artist_full.contains(&cand_artist_primary))
        {
            score += 8.0;
        } else if !target_artist_primary.is_empty()
            && contains_phrase_boundary(&cand_title_norm, &target_artist_primary)
        {
            score += 6.0;
        }
    }

    // 3. Duration proximity
    if target.duration_ms > 0 && cand.duration_ms > 0 {
        let diff_sec = (cand.duration_ms as i64 - target.duration_ms as i64).abs() as f64 / 1000.0;
        if diff_sec <= 2.0 {
            score += 25.0;
        } else if diff_sec <= 5.0 {
            score += 18.0;
        } else if diff_sec <= 10.0 {
            score += 10.0;
        } else if diff_sec <= 20.0 {
            score += 3.0;
        } else {
            score -= ((diff_sec - 20.0) * 0.6).min(35.0);
            if diff_sec > 90.0 {
                score -= 10.0;
            }
        }
    }

    // 4. Penalize unwanted variants unless target title explicitly requests them
    const VARIANT_PHRASES: &[&str] = &[
        "cover",
        "remix",
        "slowed",
        "reverb",
        "sped up",
        "speed up",
        "nightcore",
        "daycore",
        "live",
        "karaoke",
        "instrumental",
        "acoustic",
        "8d",
        "pitched",
        "mashup",
        "tribute",
        "bass boosted",
        "acapella",
        "a cappella",
    ];

    let mut unmatched_variants = 0usize;
    for &variant in VARIANT_PHRASES {
        let cand_has = contains_phrase_boundary(&cand_title_norm, variant);
        if !cand_has {
            continue;
        }
        let target_has = contains_phrase_boundary(&target_title_norm, variant);
        if target_has {
            score += 10.0;
        } else {
            unmatched_variants += 1;
        }
    }
    if unmatched_variants > 0 {
        score -= 35.0 + ((unmatched_variants - 1) as f64 * 12.0);
    }

    // Small tie-breaker bonus for official Topic / audio uploads
    if cand.artist.ends_with(" - Topic") || contains_phrase_boundary(&cand_title_norm, "official audio") {
        score += 4.0;
    }

    score
}

#[tauri::command]
async fn search_audio_matches(
    app_state: State<'_, AppState>,
    track: Track,
) -> Result<Vec<Track>, String> {
    let cleaned = lyrics::clean_title(&track.title);
    let artist = lyrics::primary_artist(&track.artist);
    let query = format!("{cleaned} {artist}");
    tracing::info!(
        "[Matcher] Manual override search for '{}' -> query='{}'",
        track.title,
        query
    );

    let http = app_state.http_client().await;
    let mut songs = ytm::ytm_search(&app_state.db, &http, &query, "songs")
        .await
        .unwrap_or_default();
    if songs.len() < 5 {
        if let Ok(all) = ytm::ytm_search(&app_state.db, &http, &query, "all").await {
            for t in all {
                if !songs.iter().any(|existing| existing.id == t.id) {
                    songs.push(t);
                }
            }
        }
    }

    let mut scored: Vec<(usize, f64, Track)> = songs
        .into_iter()
        .enumerate()
        .map(|(idx, cand)| {
            let s = score_audio_match_candidate(&track, &cand);
            (idx, s, cand)
        })
        .collect();
    scored.sort_by(|a, b| {
        b.1.partial_cmp(&a.1)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.0.cmp(&b.0))
    });

    Ok(scored.into_iter().map(|(_, _, t)| t).collect())
}

#[tauri::command]
async fn set_track_audio_override(
    app_state: State<'_, AppState>,
    track_id: String,
    ytm_video_id: String,
) -> Result<(), String> {
    tracing::info!(
        "[Matcher] Saving manual audio override: track_id={} -> ytm_video_id={}",
        track_id,
        ytm_video_id
    );
    app_state.db.save_audio_match(&AudioMatchRecord {
        track_id,
        ytm_video_id: ytm_video_id.clone(),
        matched_title: None,
        matched_artist: None,
        duration_ms: 0,
        is_override: true,
    })?;
    let proxy = app_state.proxy_state.clone();
    tauri::async_runtime::spawn(async move {
        let _ = proxy.resolve_video_stream(&ytm_video_id).await;
    });
    Ok(())
}

// ─── Lyrics & Metadata Commands ───────────────────────────────────────────────

#[tauri::command]
async fn get_lyrics(
    app_state: State<'_, AppState>,
    track: Track,
    force_refresh: Option<bool>,
) -> Result<LyricsData, String> {
    let http = app_state.http_client().await;
    lyrics::get_lyrics(
        &app_state.db,
        &http,
        &track,
        force_refresh.unwrap_or(false),
    )
    .await
}

#[tauri::command]
async fn set_lyrics_offset(
    app_state: State<'_, AppState>,
    track_id: String,
    offset_ms: i64,
) -> Result<(), String> {
    tracing::info!(
        "[Lyrics] Saved offset_ms={} for track_id={}",
        offset_ms,
        track_id
    );
    app_state.db.set_lyrics_offset(&track_id, offset_ms)
}

#[tauri::command]
async fn enrich_release_date(
    app_state: State<'_, AppState>,
    track: Track,
) -> Result<Option<String>, String> {
    let http = app_state.http_client().await;
    lyrics::enrich_release_date(&app_state.db, &http, &track).await
}

#[tauri::command]
async fn backfill_track_release_date(
    app_state: State<'_, AppState>,
    track_id: String,
    track: Option<Track>,
) -> Result<Option<String>, String> {
    let db_track = app_state.db.get_track(&track_id)?;
    let existing_release_date = db_track
        .as_ref()
        .and_then(|t| t.release_date.clone())
        .filter(|d| !d.trim().is_empty());

    if let Some(ref existing) = existing_release_date {
        if existing.trim().len() >= 10 {
            return Ok(Some(existing.trim().to_string()));
        }
    }

    let video_id = db_track
        .as_ref()
        .and_then(|t| t.ytm_video_id.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| {
            track
                .as_ref()
                .and_then(|t| t.ytm_video_id.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        })
        .or_else(|| {
            track_id
                .strip_prefix("ytm:")
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        })
        .or_else(|| {
            app_state
                .db
                .get_audio_match(&track_id)
                .ok()
                .flatten()
                .map(|m| m.ytm_video_id.trim().to_string())
                .filter(|s| !s.is_empty())
        });

    let Some(vid) = video_id else {
        return Ok(existing_release_date);
    };

    let http = app_state.http_client().await;
    if let Some(date) = ytm::fetch_ytm_release_date(&http, &vid).await {
        if db_track.is_none() {
            if let Some(ref t) = track {
                let _ = app_state.db.upsert_track(t);
            }
        }
        app_state.db.update_track_release_date(&track_id, &date)?;
        tracing::info!(
            "[Metadata] Backfilled release_date={} for track_id={}",
            date,
            track_id
        );
        return Ok(Some(date));
    }

    Ok(existing_release_date)
}

#[tauri::command]
async fn transcribe_or_sync_lyrics(
    app_state: State<'_, AppState>,
    track: Track,
    existing_plain_lyrics: Option<String>,
) -> Result<LyricsData, String> {
    let http = app_state.http_client().await;
    lyrics::transcribe_or_sync_lyrics(
        &app_state.db,
        &http,
        &app_state.proxy_state,
        &track,
        existing_plain_lyrics,
    )
    .await
}

#[tauri::command]
async fn translate_lyrics(
    app_state: State<'_, AppState>,
    track_id: String,
    lines: Vec<String>,
    target_lang: String,
    mode: String,
) -> Result<LyricsTranslationResult, String> {
    let http = app_state.http_client().await;
    lyrics::translate_lyrics(&app_state.db, &http, &track_id, lines, &target_lang, &mode).await
}

#[tauri::command]
async fn search_lyrics_candidates(
    app_state: State<'_, AppState>,
    track: Track,
) -> Result<Vec<LyricsCandidate>, String> {
    let http = app_state.http_client().await;
    lyrics::search_lyrics_candidates(&app_state.db, &http, &track).await
}

#[tauri::command]
async fn save_custom_lyrics(
    app_state: State<'_, AppState>,
    track_id: String,
    provider: String,
    sync_type: String,
    lines: Vec<LyricLine>,
    plain_text: String,
    raw_lrc: Option<String>,
) -> Result<LyricsData, String> {
    lyrics::save_custom_lyrics(
        &app_state.db,
        track_id,
        provider,
        sync_type,
        lines,
        plain_text,
        raw_lrc,
    )
}

// ─── Spotify Commands ─────────────────────────────────────────────────────────

#[tauri::command]
async fn spotify_login_window(
    app: AppHandle,
    app_state: State<'_, AppState>,
) -> Result<(), String> {
    spotify::spotify_login_window(&app, app_state.proxy_port)
}

#[tauri::command]
async fn spotify_home(app_state: State<'_, AppState>) -> Result<Vec<HomeSection>, String> {
    let http = app_state.http_client().await;
    spotify::spotify_home(&app_state.db, &http).await
}

#[tauri::command]
async fn spotify_search(
    app_state: State<'_, AppState>,
    query: String,
) -> Result<Vec<Track>, String> {
    let http = app_state.http_client().await;
    spotify::spotify_search(&app_state.db, &http, &query).await
}

#[tauri::command]
async fn spotify_search_all(
    app_state: State<'_, AppState>,
    query: String,
    filter: Option<String>,
) -> Result<SpotifySearchResults, String> {
    let http = app_state.http_client().await;
    spotify::spotify_search_all(
        &app_state.db,
        &http,
        &query,
        filter.as_deref().unwrap_or("all"),
    )
    .await
}

#[tauri::command]
async fn spotify_preview_entity(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<Playlist, String> {
    let http = app_state.http_client().await;
    spotify::spotify_preview_entity(&app_state.db, &http, &uri).await
}

#[tauri::command]
async fn spotify_get_artist(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<SpotifyArtistDetail, String> {
    let http = app_state.http_client().await;
    spotify::spotify_get_artist(&app_state.db, &http, &uri).await
}

#[tauri::command]
async fn spotify_save_to_library(
    app_state: State<'_, AppState>,
    playlist: Playlist,
) -> Result<Playlist, String> {
    let http = app_state.http_client().await;
    spotify::spotify_save_to_library(&app_state.db, &http, playlist).await
}

#[tauri::command]
async fn spotify_open_entity(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<Playlist, String> {
    let http = app_state.http_client().await;
    spotify::spotify_open_entity(&app_state.db, &http, &uri).await
}

#[tauri::command]
async fn open_browser_connect(
    app: AppHandle,
    app_state: State<'_, AppState>,
) -> Result<String, String> {
    let url = format!("http://127.0.0.1:{}/connect", app_state.proxy_port);
    let _ = tauri_plugin_opener::OpenerExt::opener(&app).open_url(&url, None::<&str>);
    Ok(url)
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn open_extension_folder(_app: AppHandle) -> Result<(), String> {
    Err("Not supported on Android".to_string())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
async fn open_extension_folder(app: AppHandle) -> Result<(), String> {
    let mut candidates: Vec<std::path::PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("chrome-extension"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("chrome-extension"));
            if let Some(p1) = dir.parent() {
                if let Some(p2) = p1.parent() {
                    candidates.push(p2.join("chrome-extension"));
                }
            }
        }
    }
    candidates.push(std::path::PathBuf::from("src-tauri/chrome-extension"));
    candidates.push(std::path::PathBuf::from("chrome-extension"));

    let target = candidates
        .into_iter()
        .find(|p| p.exists())
        .ok_or_else(|| "Chrome extension folder not found".to_string())?;

    let path_str = target.to_string_lossy().to_string();
    tauri_plugin_opener::OpenerExt::opener(&app)
        .open_path(&path_str, None::<&str>)
        .map_err(|e| format!("Failed to open extension folder: {e}"))?;
    Ok(())
}

#[tauri::command]
async fn set_taskbar_playing(app: AppHandle, is_playing: bool) -> Result<(), String> {
    taskbar::set_taskbar_playing(&app, is_playing);
    Ok(())
}

#[tauri::command]
async fn spotify_import_url(
    app_state: State<'_, AppState>,
    url: String,
) -> Result<Playlist, String> {
    let http = app_state.http_client().await;
    spotify::spotify_import_url(&app_state.db, &http, &url).await
}

#[tauri::command]
async fn spotify_get_status(app_state: State<'_, AppState>) -> Result<SpotifyAuthStatus, String> {
    let mut status = spotify::spotify_get_status(&app_state.db)?;
    if status.connected
        && status
            .product
            .as_deref()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true)
    {
        let http = app_state.http_client().await;
        if let Some(prod) = spotify::ensure_spotify_product_backfill(&app_state.db, &http).await {
            status.product = Some(prod);
        }
    }
    Ok(status)
}

#[tauri::command]
async fn spotify_save_client_id(
    app_state: State<'_, AppState>,
    client_id: String,
) -> Result<(), String> {
    spotify::spotify_save_client_id(&app_state.db, &client_id)
}

#[tauri::command]
async fn spotify_start_oauth(
    app: AppHandle,
    app_state: State<'_, AppState>,
) -> Result<SpotifyAuthStatus, String> {
    let http = app_state.http_client().await;
    spotify::spotify_start_oauth(&app, &app_state.db, &http).await
}

#[tauri::command]
async fn spotify_device_auth_start(
    app_state: State<'_, AppState>,
) -> Result<spotify::SpotifyDeviceAuthSession, String> {
    let http = app_state.http_client().await;
    spotify::spotify_device_auth_start(&app_state.db, &http).await
}

#[tauri::command]
async fn spotify_device_auth_poll(
    app: AppHandle,
    app_state: State<'_, AppState>,
    device_code: String,
) -> Result<spotify::SpotifyDevicePollResult, String> {
    let http = app_state.http_client().await;
    spotify::spotify_device_auth_poll(&app, &app_state.db, &http, &device_code).await
}

#[tauri::command]
async fn spotify_get_access_token(
    app_state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let http = app_state.http_client().await;
    spotify::spotify_get_access_token(&app_state.db, &http).await
}

#[tauri::command]
async fn spotify_play_track(
    app_state: State<'_, AppState>,
    device_id: String,
    track_uri: String,
) -> Result<(), String> {
    let http = app_state.http_client().await;
    spotify::spotify_play_track(&app_state.db, &http, &device_id, &track_uri).await
}

#[tauri::command]
async fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("Only http/https URLs are supported".to_string());
    }
    tauri_plugin_opener::OpenerExt::opener(&app)
        .open_url(trimmed, None::<&str>)
        .map_err(|e| format!("Failed to open URL in browser: {e}"))
}

#[tauri::command]
async fn spotify_sync_library(app_state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    let http = app_state.http_client().await;
    spotify::spotify_sync_library(&app_state.db, &http).await
}

#[tauri::command]
async fn spotify_disconnect(app: AppHandle, app_state: State<'_, AppState>) -> Result<(), String> {
    spotify::spotify_disconnect(&app_state.db)?;
    let _ = app.emit(
        "aether://auth-updated",
        json!({ "provider": "spotify", "connected": false }),
    );
    Ok(())
}

#[tauri::command]
async fn sync_all_accounts(app: AppHandle, app_state: State<'_, AppState>) -> Result<(), String> {
    let Ok(_sync_guard) = SYNC_ALL_INFLIGHT.try_lock() else {
        tracing::debug!("[Sync] sync_all_accounts already in progress; skipping duplicate call");
        return Ok(());
    };
    let sp_connected = spotify::spotify_get_status(&app_state.db)
        .map(|s| s.connected)
        .unwrap_or(false);
    let ytm_connected = ytm::ytm_get_status(&app_state.db)
        .map(|s| s.connected)
        .unwrap_or(false);
    let sc_connected = soundcloud::soundcloud_get_status(&app_state.db)
        .map(|s| s.connected)
        .unwrap_or(false);

    tracing::info!(
        "[Sync] sync_all_accounts started (spotify={}, ytm={}, soundcloud={})",
        sp_connected,
        ytm_connected,
        sc_connected
    );

    let db_sp = app_state.db.clone();
    let http_sp = app_state.http_client().await;
    let db_ytm = app_state.db.clone();
    let http_ytm = http_sp.clone();
    let db_sc = app_state.db.clone();
    let http_sc = http_sp.clone();

    let (sp_res, ytm_res, sc_res) = tokio::join!(
        async move {
            if sp_connected {
                Some(spotify::spotify_sync_library(&db_sp, &http_sp).await)
            } else {
                None
            }
        },
        async move {
            if ytm_connected {
                Some(ytm::ytm_sync_library(&db_ytm, &http_ytm).await)
            } else {
                None
            }
        },
        async move {
            if sc_connected {
                Some(soundcloud::soundcloud_sync_library(&db_sc, &http_sc).await)
            } else {
                None
            }
        }
    );

    if let Some(Err(e)) = sp_res {
        tracing::warn!("[Sync] Spotify sync error: {e}");
    }
    if let Some(Err(e)) = ytm_res {
        tracing::warn!("[Sync] YTM sync error: {e}");
    }
    if let Some(Err(e)) = sc_res {
        tracing::warn!("[Sync] SoundCloud sync error: {e}");
    }

    let _ = app.emit(
        "aether://auth-updated",
        json!({ "provider": "all", "synced": true }),
    );
    Ok(())
}

// ─── Playlists & Favorites Commands ───────────────────────────────────────────

#[tauri::command]
async fn get_playlists(app_state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    app_state.db.get_playlists()
}

#[tauri::command]
async fn create_playlist(
    app_state: State<'_, AppState>,
    name: String,
    description: Option<String>,
) -> Result<Playlist, String> {
    app_state
        .db
        .create_playlist(&name, description.as_deref().unwrap_or(""))
}

#[tauri::command]
async fn delete_playlist(
    app_state: State<'_, AppState>,
    playlist_id: String,
) -> Result<(), String> {
    app_state.db.delete_playlist(&playlist_id)
}

#[tauri::command]
async fn add_track_to_playlist(
    app_state: State<'_, AppState>,
    playlist_id: String,
    track: Track,
) -> Result<(), String> {
    app_state.db.add_track_to_playlist(&playlist_id, &track)
}

#[tauri::command]
async fn remove_track_from_playlist(
    app_state: State<'_, AppState>,
    playlist_id: String,
    track_id: String,
) -> Result<(), String> {
    app_state
        .db
        .remove_track_from_playlist(&playlist_id, &track_id)
}

#[tauri::command]
async fn get_favorites(app_state: State<'_, AppState>) -> Result<Vec<Track>, String> {
    app_state.db.get_favorites()
}

#[tauri::command]
async fn toggle_favorite(app_state: State<'_, AppState>, track: Track) -> Result<bool, String> {
    let is_now_liked = app_state.db.toggle_favorite(&track)?;

    let db = app_state.db.clone();
    let http = app_state.http_client().await;
    let sp_id = track.spotify_id.clone();
    let ytm_vid = track.ytm_video_id.clone().or_else(|| {
        db.get_audio_match(&track.id)
            .ok()
            .flatten()
            .map(|m| m.ytm_video_id)
    });
    let sc_id = if track.source == "soundcloud" || track.id.starts_with("soundcloud:") {
        track
            .id
            .strip_prefix("soundcloud:")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    } else {
        None
    };

    tauri::async_runtime::spawn(async move {
        if let Some(sid) = sp_id {
            if !sid.trim().is_empty() {
                if let Err(e) = spotify::spotify_toggle_like(&db, &http, &sid, is_now_liked).await {
                    tracing::warn!("[LikeSync] Spotify 2-way like sync skipped: {e}");
                }
            }
        }
        if let Some(vid) = ytm_vid {
            if !vid.trim().is_empty() {
                if let Err(e) = ytm::ytm_toggle_like(&db, &http, &vid, is_now_liked).await {
                    tracing::warn!("[LikeSync] YTM 2-way like sync skipped: {e}");
                }
            }
        }
        if let Some(sc) = sc_id {
            if let Err(e) = soundcloud::soundcloud_toggle_like(&db, &http, &sc, is_now_liked).await {
                tracing::warn!("[LikeSync] SoundCloud 2-way like sync skipped: {e}");
            }
        }
    });

    Ok(is_now_liked)
}

// ─── Loopy Loop Commands ──────────────────────────────────────────────────────

#[tauri::command]
async fn get_loopy(
    app_state: State<'_, AppState>,
    track_id: String,
) -> Result<LoopyConfig, String> {
    app_state.db.get_loopy(&track_id)
}

#[tauri::command]
async fn save_loopy(app_state: State<'_, AppState>, config: LoopyConfig) -> Result<(), String> {
    app_state.db.save_loopy(&config)
}

// ─── Stats & Settings Commands ────────────────────────────────────────────────

#[tauri::command]
async fn record_play(
    app_state: State<'_, AppState>,
    track: Track,
    listened_ms: i64,
) -> Result<(), String> {
    app_state.db.record_play(&track, listened_ms)
}

#[tauri::command]
async fn get_stats(app_state: State<'_, AppState>) -> Result<ListeningStats, String> {
    app_state.db.get_stats()
}

#[tauri::command]
async fn get_setting(
    app_state: State<'_, AppState>,
    key: String,
) -> Result<Option<String>, String> {
    app_state.db.get_setting(&key)
}

#[tauri::command]
async fn set_setting(
    app_state: State<'_, AppState>,
    key: String,
    value: String,
) -> Result<(), String> {
    app_state.db.set_setting(&key, &value)?;
    if (key == "discord_rpc" || key == "discord_rpc_enabled")
        && value.eq_ignore_ascii_case("false")
    {
        app_state
            .discord_rpc
            .update(None, false, 0, false, "aether");
    }
    Ok(())
}

// ─── Blocked Artists, Custom EQ, Local Files & Search History Commands ────────

#[tauri::command]
async fn get_blocked_artists(
    app_state: State<'_, AppState>,
) -> Result<Vec<BlockedArtist>, String> {
    app_state.db.get_blocked_artists()
}

#[tauri::command]
async fn block_artist(
    app_state: State<'_, AppState>,
    artist_name: String,
) -> Result<(), String> {
    app_state.db.block_artist(&artist_name)
}

#[tauri::command]
async fn unblock_artist(
    app_state: State<'_, AppState>,
    artist_key: String,
) -> Result<(), String> {
    app_state.db.unblock_artist(&artist_key)
}

#[tauri::command]
async fn get_custom_eq_presets(
    app_state: State<'_, AppState>,
) -> Result<Vec<CustomEqPreset>, String> {
    app_state.db.get_custom_eq_presets()
}

#[tauri::command]
async fn save_custom_eq_preset(
    app_state: State<'_, AppState>,
    name: String,
    gains: Vec<f64>,
) -> Result<(), String> {
    app_state.db.save_custom_eq_preset(&name, &gains)
}

#[tauri::command]
async fn delete_custom_eq_preset(
    app_state: State<'_, AppState>,
    name: String,
) -> Result<(), String> {
    app_state.db.delete_custom_eq_preset(&name)
}

fn is_supported_local_audio(path: &std::path::Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "mp3" | "m4a" | "aac" | "flac" | "ogg" | "wav"
    )
}

fn scan_local_folders(db: &Database) -> Vec<Track> {
    let folders = db.get_local_folders().unwrap_or_default();
    let mut tracks = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for folder in folders {
        let root = std::path::PathBuf::from(&folder);
        if !root.is_dir() {
            continue;
        }
        let mut stack = vec![root];
        while let Some(dir) = stack.pop() {
            let Ok(entries) = std::fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    stack.push(path);
                    continue;
                }
                if !path.is_file() || !is_supported_local_audio(&path) {
                    continue;
                }
                let path_str = path.to_string_lossy().to_string();
                if !seen.insert(path_str.clone()) {
                    continue;
                }
                let stem = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("Unknown Track")
                    .trim();
                let (artist, title) = if let Some((a, t)) = stem.split_once(" - ") {
                    (a.trim().to_string(), t.trim().to_string())
                } else {
                    ("Local File".to_string(), stem.to_string())
                };
                let album = path
                    .parent()
                    .and_then(|p| p.file_name())
                    .and_then(|s| s.to_str())
                    .unwrap_or("Local Files")
                    .to_string();
                tracks.push(Track {
                    id: format!("local:{path_str}"),
                    source: "local".to_string(),
                    title,
                    artist,
                    album,
                    album_id: None,
                    duration_ms: 0,
                    artwork_url: String::new(),
                    release_date: None,
                    added_at: None,
                    ytm_video_id: None,
                    spotify_id: None,
                    is_explicit: false,
                    play_count_text: None,
                });
            }
        }
    }
    tracks.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    tracks
}

#[tauri::command]
async fn get_local_folders(app_state: State<'_, AppState>) -> Result<Vec<String>, String> {
    app_state.db.get_local_folders()
}

#[tauri::command]
async fn add_local_folder(
    app_state: State<'_, AppState>,
    path: String,
) -> Result<Vec<Track>, String> {
    app_state.db.add_local_folder(&path)?;
    Ok(scan_local_folders(&app_state.db))
}

#[tauri::command]
async fn remove_local_folder(
    app_state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    app_state.db.remove_local_folder(&path)
}

#[tauri::command]
async fn scan_local_files(app_state: State<'_, AppState>) -> Result<Vec<Track>, String> {
    Ok(scan_local_folders(&app_state.db))
}

#[tauri::command]
async fn get_search_history(app_state: State<'_, AppState>) -> Result<Vec<String>, String> {
    app_state.db.get_search_history()
}

#[tauri::command]
async fn add_search_history(
    app_state: State<'_, AppState>,
    query: String,
) -> Result<(), String> {
    app_state.db.add_search_history(&query)
}

#[tauri::command]
async fn clear_search_history(app_state: State<'_, AppState>) -> Result<(), String> {
    app_state.db.clear_search_history()
}

// ─── On-Demand Miniplayer & Discord RPC Commands ──────────────────────────────

#[cfg(target_os = "android")]
fn toggle_miniplayer_inner(_app: &AppHandle) -> Result<bool, String> {
    Ok(false)
}

#[cfg(not(target_os = "android"))]
fn toggle_miniplayer_inner(app: &AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("miniplayer") {
        // Close & destroy miniplayer WebView2 completely to free idle RAM!
        win.close()
            .map_err(|e| format!("Failed to close miniplayer: {e}"))?;
        power::notify_window_event(app);
        tracing::info!("[Window] Miniplayer closed & destroyed (RAM freed)");
        Ok(false)
    } else {
        let mini_url = std::env::var("AETHER_DEV_URL")
            .ok()
            .map(|u| u.trim().trim_end_matches('/').to_string())
            .filter(|u| u.starts_with("http://127.0.0.1:") || u.starts_with("http://localhost:"))
            .and_then(|u| tauri::Url::parse(&format!("{u}/?window=miniplayer")).ok())
            .map(WebviewUrl::External)
            .unwrap_or_else(|| WebviewUrl::App("index.html?window=miniplayer".into()));

        // Create on-demand matching main's WebView2 args (no custom additional_browser_args!)
        let win = WebviewWindowBuilder::new(app, "miniplayer", mini_url)
        .title("Aether Miniplayer")
        .inner_size(400.0, 270.0)
        .min_inner_size(300.0, 140.0)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .resizable(true)
        .skip_taskbar(true)
        .build()
        .map_err(|e| format!("Failed to create miniplayer window: {e}"))?;

        #[cfg(target_os = "windows")]
        if let Ok(hwnd_raw) = win.hwnd() {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::Graphics::Dwm::{
                DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
            };
            let hwnd = HWND(hwnd_raw.0 as *mut core::ffi::c_void);
            let pref = DWMWCP_ROUND;
            unsafe {
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE,
                    &pref as *const _ as *const core::ffi::c_void,
                    std::mem::size_of_val(&pref) as u32,
                );
            }
        }

        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(guard) = state.latest_player_state.lock() {
                if let Some(ref ps) = *guard {
                    let _ = win.emit("aether://player-state", ps);
                }
            }
        }
        power::notify_window_event(app);
        tracing::info!("[Window] Created miniplayer window on-demand");
        Ok(true)
    }
}

#[cfg(target_os = "android")]
fn expand_from_miniplayer_inner(_app: &AppHandle) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "android"))]
fn expand_from_miniplayer_inner(app: &AppHandle) -> Result<(), String> {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.unminimize();
        let _ = main_win.show();
        let _ = main_win.set_focus();
    }
    if let Some(mini_win) = app.get_webview_window("miniplayer") {
        let _ = mini_win.close();
    }
    power::notify_window_event(app);
    tracing::info!("[Window] Expanded back to main window and closed miniplayer");
    Ok(())
}

#[tauri::command]
async fn toggle_miniplayer(app: AppHandle) -> Result<bool, String> {
    toggle_miniplayer_inner(&app)
}

#[tauri::command]
async fn expand_from_miniplayer(app: AppHandle) -> Result<(), String> {
    expand_from_miniplayer_inner(&app)
}

#[cfg(target_os = "android")]
#[tauri::command]
async fn set_miniplayer_always_on_top(_app: AppHandle, _enabled: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
async fn set_miniplayer_always_on_top(app: AppHandle, enabled: bool) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("miniplayer") {
        win.set_always_on_top(enabled)
            .map_err(|e| format!("Failed to set miniplayer always_on_top: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn broadcast_player_state(
    app: AppHandle,
    app_state: State<'_, AppState>,
    state: PlayerSyncState,
) -> Result<(), String> {
    if let Ok(mut guard) = app_state.latest_player_state.lock() {
        *guard = Some(state.clone());
    }
    app.emit("aether://player-state", &state)
        .map_err(|e| format!("Failed to emit aether://player-state: {e}"))?;
    Ok(())
}

#[tauri::command]
async fn get_player_state(
    app_state: State<'_, AppState>,
) -> Result<Option<PlayerSyncState>, String> {
    let guard = app_state
        .latest_player_state
        .lock()
        .map_err(|e| format!("State lock poisoned: {e}"))?;
    Ok(guard.clone())
}

#[tauri::command]
async fn send_miniplayer_command(
    app: AppHandle,
    action: String,
    payload: Option<Value>,
) -> Result<(), String> {
    if action == "open-main" {
        return expand_from_miniplayer_inner(&app);
    }
    let msg = json!({
        "action": action,
        "payload": payload,
    });
    #[cfg(not(target_os = "android"))]
    {
        if let Some(main_win) = app.get_webview_window("main") {
            main_win
                .emit("aether://miniplayer-cmd", msg)
                .map_err(|e| format!("Failed to emit miniplayer cmd to main: {e}"))?;
        } else {
            app.emit("aether://miniplayer-cmd", msg)
                .map_err(|e| format!("Failed to broadcast miniplayer cmd: {e}"))?;
        }
    }
    #[cfg(target_os = "android")]
    {
        app.emit("aether://miniplayer-cmd", msg)
            .map_err(|e| format!("Failed to broadcast miniplayer cmd: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn update_discord_rpc(
    app_state: State<'_, AppState>,
    track: Option<Track>,
    is_playing: bool,
    position_ms: i64,
) -> Result<(), String> {
    let enabled = app_state
        .db
        .get_setting("discord_rpc")
        .ok()
        .flatten()
        .or_else(|| app_state.db.get_setting("discord_rpc_enabled").ok().flatten())
        .map(|v| !v.eq_ignore_ascii_case("false"))
        .unwrap_or(true);
    let show_as = app_state
        .db
        .get_setting("connections_settings")
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
        .and_then(|v| {
            v.get("discordShowAs")
                .and_then(|s| s.as_str())
                .map(|s| s.to_string())
        })
        .unwrap_or_else(|| "aether".to_string());
    app_state
        .discord_rpc
        .update(track, is_playing, position_ms, enabled, &show_as);
    Ok(())
}

// ─── System Integration, Audio Cache, Download, Proxy & Browser Login ─────────

fn sanitize_filename(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || ch.is_control() {
            out.push('_');
        } else {
            out.push(ch);
        }
    }
    let trimmed = out.trim().trim_matches('.');
    if trimmed.is_empty() {
        "Aether Track".to_string()
    } else {
        trimmed.chars().take(160).collect()
    }
}

fn default_download_dir() -> std::path::PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let music_dir = std::path::PathBuf::from(&profile).join("Music");
        if music_dir.exists() {
            return music_dir.join("Aether");
        }
        let downloads_dir = std::path::PathBuf::from(&profile).join("Downloads");
        if downloads_dir.exists() {
            return downloads_dir.join("Aether");
        }
        return music_dir.join("Aether");
    }
    std::env::temp_dir().join("AetherDownloads")
}

#[tauri::command]
async fn set_close_to_tray(
    app_state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), String> {
    app_state.close_to_tray.store(enabled, Ordering::Relaxed);
    app_state
        .db
        .set_setting("close_to_tray", if enabled { "true" } else { "false" })
}

#[tauri::command]
async fn set_launch_on_startup(
    app_state: State<'_, AppState>,
    mode: String,
) -> Result<(), String> {
    let normalized = mode.trim().to_ascii_lowercase();
    system_integration::set_launch_on_startup(&normalized)?;
    app_state.db.set_setting("launch_on_startup", &normalized)
}

#[tauri::command]
async fn set_global_hotkeys_enabled(
    app: AppHandle,
    app_state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), String> {
    system_integration::set_global_hotkeys_enabled(&app, enabled)?;
    app_state.db.set_setting(
        "global_hotkeys_enabled",
        if enabled { "true" } else { "false" },
    )
}

#[tauri::command]
async fn get_audio_cache_info(
    app_state: State<'_, AppState>,
) -> Result<AudioCacheInfo, String> {
    Ok(app_state.proxy_state.get_audio_cache_info().await)
}

#[tauri::command]
async fn set_audio_cache_limit(
    app_state: State<'_, AppState>,
    max_mb: u64,
) -> Result<(), String> {
    let clamped = max_mb.clamp(128, 2048);
    app_state
        .db
        .set_setting("audio_cache_limit_mb", &clamped.to_string())?;
    app_state.proxy_state.set_audio_cache_limit(clamped).await
}

#[tauri::command]
async fn clear_audio_cache(
    app_state: State<'_, AppState>,
) -> Result<AudioCacheInfo, String> {
    app_state.proxy_state.clear_audio_cache().await
}

#[tauri::command]
async fn download_track_to_folder(
    app_state: State<'_, AppState>,
    track: Track,
    folder_path: Option<String>,
) -> Result<String, String> {
    let dest_dir = match folder_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(custom) => std::path::PathBuf::from(custom),
        None => default_download_dir(),
    };
    tokio::fs::create_dir_all(&dest_dir)
        .await
        .map_err(|e| format!("Failed to create download folder: {e}"))?;

    let base_name = sanitize_filename(&format!("{} - {}", track.artist, track.title));

    if track.source == "local" || track.id.starts_with("local:") {
        if let Some(raw_path) = track.id.strip_prefix("local:") {
            let src = std::path::PathBuf::from(raw_path);
            if src.is_file() {
                let ext = src
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("mp3");
                let dest = dest_dir.join(format!("{base_name}.{ext}"));
                tokio::fs::copy(&src, &dest)
                    .await
                    .map_err(|e| format!("Failed to copy local track: {e}"))?;
                return Ok(dest.to_string_lossy().to_string());
            }
        }
    }

    let http = app_state.http_client().await;
    let matched = audio_proxy::match_track_to_ytm(&app_state.db, &http, &track).await?;
    let cached_path = app_state
        .proxy_state
        .warm_disk_cache(&matched.ytm_video_id)
        .await?;
    let ext = cached_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("m4a");
    let dest_path = dest_dir.join(format!("{base_name}.{ext}"));
    tokio::fs::copy(&cached_path, &dest_path)
        .await
        .map_err(|e| format!("Failed to save downloaded track: {e}"))?;
    tracing::info!(
        "[Download] Saved '{}' to {}",
        track.title,
        dest_path.display()
    );
    Ok(dest_path.to_string_lossy().to_string())
}

#[tauri::command]
async fn set_proxy_config(
    app_state: State<'_, AppState>,
    proxy_type: String,
    proxy_url: Option<String>,
) -> Result<(), String> {
    let normalized = proxy_type.trim().to_ascii_lowercase();
    let clean_url = proxy_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let new_client = build_http_client(&normalized, clean_url.as_deref())?;
    *app_state.http.write().await = new_client;

    app_state.db.set_setting("proxy_type", &normalized)?;
    app_state
        .db
        .set_setting("proxy_url", clean_url.as_deref().unwrap_or(""))?;
    tracing::info!("[Proxy] Updated live HTTP client (type={normalized})");
    Ok(())
}

#[tauri::command]
async fn open_google_system_browser_login(
    app: AppHandle,
    app_state: State<'_, AppState>,
) -> Result<(), String> {
    let url = format!(
        "http://127.0.0.1:{}/connect?provider=google",
        app_state.proxy_port
    );
    tauri_plugin_opener::OpenerExt::opener(&app)
        .open_url(&url, None::<&str>)
        .map_err(|e| format!("Failed to open system browser: {e}"))?;
    Ok(())
}

// ─── Tauri Entrypoint ─────────────────────────────────────────────────────────

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Low-RAM WebView2 browser flags applied uniformly across all windows before Tauri initializes
    // (avoids 0x8007139F mismatch between main and child WebView2 windows)
    #[cfg(not(target_os = "android"))]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--autoplay-policy=no-user-gesture-required --js-flags=--max-old-space-size=128 --disable-features=Translate,BackForwardCache,MediaRouter,OptimizationHints,CalculateNativeWinOcclusion --disable-background-networking --disable-component-update --disable-gpu-shader-disk-cache --enable-gpu-rasterization --enable-zero-copy --ignore-gpu-blocklist --disable-background-timer-throttling=false",
        );
    }

    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("aether_player_lib=info,info")),
        )
        .try_init();

    let builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());

    #[cfg(not(target_os = "android"))]
    let builder = builder.on_window_event(|window, event| match event {
        tauri::WindowEvent::CloseRequested { api, .. } => {
            if window.label() == "main" {
                let close_to_tray = window
                    .app_handle()
                    .try_state::<AppState>()
                    .map(|s| s.close_to_tray.load(Ordering::Relaxed))
                    .unwrap_or(false);
                if close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    window.app_handle().exit(0);
                }
            }
            power::notify_window_event(window.app_handle());
        }
        tauri::WindowEvent::Focused(_)
        | tauri::WindowEvent::Resized(_)
        | tauri::WindowEvent::Moved(_)
        | tauri::WindowEvent::Destroyed => {
            power::notify_window_event(window.app_handle());
        }
        _ => {}
    });

    builder
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app_data_dir: {e}"))?;
            let db_path = app_data_dir.join("aether.db");
            let db = Arc::new(Database::open(&db_path)?);

            let saved_proxy_type = db
                .get_setting("proxy_type")
                .ok()
                .flatten()
                .unwrap_or_else(|| "auto".to_string());
            let saved_proxy_url = db.get_setting("proxy_url").ok().flatten();
            let initial_http = build_http_client(&saved_proxy_type, saved_proxy_url.as_deref())
                .or_else(|_| build_http_client("auto", None))?;
            let http = Arc::new(RwLock::new(initial_http));

            let cache_limit_mb = db
                .get_setting("audio_cache_limit_mb")
                .ok()
                .flatten()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(512)
                .clamp(128, 2048);
            let audio_cache_dir = app_data_dir.join("audio_cache");

            let proxy_state = Arc::new(ProxyState::new(
                http.clone(),
                audio_cache_dir,
                cache_limit_mb.saturating_mul(1024 * 1024),
            ));
            let app_handle = app.handle().clone();
            let proxy_port = tauri::async_runtime::block_on(async {
                proxy_state.set_app_context(app_handle.clone(), db.clone()).await;
                audio_proxy::start_proxy_server(proxy_state.clone()).await
            })?;
            spotify::init_runtime(app_handle.clone(), proxy_port);

            let close_to_tray_enabled = db
                .get_setting("close_to_tray")
                .ok()
                .flatten()
                .map(|v| v.eq_ignore_ascii_case("true"))
                .unwrap_or(false);
            let close_to_tray = Arc::new(AtomicBool::new(close_to_tray_enabled));

            let hotkeys_enabled = db
                .get_setting("global_hotkeys_enabled")
                .ok()
                .flatten()
                .map(|v| v.eq_ignore_ascii_case("true"))
                .unwrap_or(false);
            if hotkeys_enabled {
                let _ = system_integration::set_global_hotkeys_enabled(&app_handle, true);
            }

            let start_minimized = std::env::args().any(|a| a == "--minimized");
            let deep_sleep_enabled = db
                .get_setting("performance_settings")
                .ok()
                .flatten()
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .and_then(|v| v.get("deepSleepEnabled").and_then(|b| b.as_bool()))
                .unwrap_or(true);
            app.manage(Arc::new(power::PowerState::new(
                deep_sleep_enabled,
                start_minimized,
            )));

            // Pre-warm YouTube visitorData in background so the very first song plays in ~350ms
            {
                let ps_warm = proxy_state.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = ps_warm.get_visitor_data().await;
                });
            }

            // Safety fallback: ensure main window becomes visible unless launched with --minimized
            #[cfg(not(target_os = "android"))]
            if start_minimized {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            } else {
                let app_show = app_handle;
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(650)).await;
                    if let Some(win) = app_show.get_webview_window("main") {
                        let _ = win.show();
                        power::notify_window_event(&app_show);
                    }
                });
            }

            let discord_rpc = DiscordRpcManager::new();

            app.manage(AppState {
                db,
                http,
                proxy_state,
                proxy_port,
                latest_player_state: Mutex::new(None),
                discord_rpc,
                close_to_tray,
            });

            // Build System Tray (desktop only)
            #[cfg(not(target_os = "android"))]
            {
                let play_pause_item =
                    MenuItem::with_id(app, "play_pause", "Play/Pause", true, None::<&str>)?;
                let next_item = MenuItem::with_id(app, "next", "Next", true, None::<&str>)?;
                let prev_item = MenuItem::with_id(app, "prev", "Previous", true, None::<&str>)?;
                let show_item = MenuItem::with_id(app, "show", "Show Aether", true, None::<&str>)?;
                let mini_item =
                    MenuItem::with_id(app, "miniplayer", "Toggle Miniplayer", true, None::<&str>)?;
                let quit_item = MenuItem::with_id(app, "quit", "Quit Aether", true, None::<&str>)?;
                let menu = Menu::with_items(
                    app,
                    &[
                        &play_pause_item,
                        &next_item,
                        &prev_item,
                        &show_item,
                        &mini_item,
                        &quit_item,
                    ],
                )?;

                let mut tray_builder = TrayIconBuilder::new()
                    .tooltip("Aether Music Player")
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "play_pause" => {
                            let _ = app.emit("aether://media-toggle", ());
                        }
                        "next" => {
                            let _ = app.emit("aether://media-next", ());
                        }
                        "prev" => {
                            let _ = app.emit("aether://media-prev", ());
                        }
                        "show" => {
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.unminimize();
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                        "miniplayer" => {
                            let app_clone = app.clone();
                            tauri::async_runtime::spawn(async move {
                                if let Err(e) = toggle_miniplayer_inner(&app_clone) {
                                    tracing::warn!("[Tray] toggle_miniplayer failed: {e}");
                                }
                            });
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            let app = tray.app_handle();
                            if let Some(win) = app.get_webview_window("main") {
                                let _ = win.unminimize();
                                let _ = win.show();
                                let _ = win.set_focus();
                            }
                        }
                    });

                if let Some(icon) = app.default_window_icon() {
                    tray_builder = tray_builder.icon(icon.clone());
                }

                let _tray = tray_builder.build(app)?;

                taskbar::init_taskbar_controls(app.handle());
                power::init_power_monitor(app.handle().clone());

                if let Ok(dev_url) = std::env::var("AETHER_DEV_URL") {
                    let trimmed = dev_url.trim();
                    if trimmed.starts_with("http://127.0.0.1:") || trimmed.starts_with("http://localhost:") {
                        if let Some(win) = app.get_webview_window("main") {
                            if let Ok(url) = tauri::Url::parse(trimmed) {
                                tracing::info!("[Aether] Live Dev Shell -> navigating main window to {}", url);
                                let _ = win.navigate(url);
                            }
                        }
                    }
                }
            }

            tracing::info!(
                "[Aether] Backend ready (version={}, proxy_port={})",
                env!("CARGO_PKG_VERSION"),
                proxy_port
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            unified_home,
            unified_search,
            soundcloud_search,
            soundcloud_get_status,
            soundcloud_login_window,
            soundcloud_start_oauth,
            soundcloud_connect,
            soundcloud_disconnect,
            soundcloud_sync_library,
            soundcloud_search_all,
            soundcloud_preview_entity,
            soundcloud_get_artist,
            ytm_get_status,
            ytm_login_window,
            ytm_start_oauth,
            ytm_device_pair_start,
            ytm_device_pair_poll,
            ytm_device_pair_cancel,
            ytm_disconnect,
            ytm_sync_library,
            ytm_home,
            ytm_search,
            youtube_video_search,
            ytm_up_next,
            ytm_playlist,
            ytm_search_all,
            ytm_preview_entity,
            ytm_get_artist,
            get_track_beat_map,
            extract_art_palette,
            resolve_stream,
            prefetch_stream,
            search_audio_matches,
            set_track_audio_override,
            get_lyrics,
            set_lyrics_offset,
            enrich_release_date,
            backfill_track_release_date,
            transcribe_or_sync_lyrics,
            translate_lyrics,
            search_lyrics_candidates,
            save_custom_lyrics,
            spotify_login_window,
            spotify_home,
            spotify_search,
            spotify_search_all,
            spotify_preview_entity,
            spotify_get_artist,
            spotify_save_to_library,
            spotify_open_entity,
            spotify_import_url,
            spotify_get_status,
            spotify_save_client_id,
            spotify_start_oauth,
            spotify_device_auth_start,
            spotify_device_auth_poll,
            spotify_get_access_token,
            spotify_play_track,
            open_external_url,
            spotify_sync_library,
            spotify_disconnect,
            sync_all_accounts,
            open_browser_connect,
            open_extension_folder,
            set_taskbar_playing,
            get_playlists,
            create_playlist,
            delete_playlist,
            add_track_to_playlist,
            remove_track_from_playlist,
            get_favorites,
            toggle_favorite,
            get_loopy,
            save_loopy,
            record_play,
            get_stats,
            get_setting,
            set_setting,
            get_blocked_artists,
            block_artist,
            unblock_artist,
            get_custom_eq_presets,
            save_custom_eq_preset,
            delete_custom_eq_preset,
            get_local_folders,
            add_local_folder,
            remove_local_folder,
            scan_local_files,
            get_search_history,
            add_search_history,
            clear_search_history,
            toggle_miniplayer,
            expand_from_miniplayer,
            set_miniplayer_always_on_top,
            broadcast_player_state,
            get_player_state,
            send_miniplayer_command,
            update_discord_rpc,
            set_close_to_tray,
            set_launch_on_startup,
            set_global_hotkeys_enabled,
            get_audio_cache_info,
            set_audio_cache_limit,
            clear_audio_cache,
            download_track_to_folder,
            set_proxy_config,
            open_google_system_browser_login,
            power::get_app_resource_usage,
            power::trim_app_memory,
            power::get_window_power_state,
            power::set_deep_sleep_enabled,
            updater::check_for_updates,
            updater::download_and_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Aether Tauri application");
}
