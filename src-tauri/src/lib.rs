pub mod audio_proxy;
pub mod db;
pub mod discord_rpc;
pub mod lyrics;
pub mod models;
pub mod spotify;
pub mod taskbar;
pub mod ytm;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use once_cell::sync::Lazy;

use crate::audio_proxy::ProxyState;
use crate::db::{AudioMatchRecord, BlockedArtist, CustomEqPreset, Database};

static SYNC_ALL_INFLIGHT: Lazy<tokio::sync::Mutex<()>> = Lazy::new(|| tokio::sync::Mutex::new(()));
use crate::discord_rpc::DiscordRpcManager;
use crate::models::{
    AppInfo, HomeSection, ListeningStats, LoopyConfig, LyricsData, PlayerSyncState, Playlist,
    SpotifyArtistDetail, SpotifyAuthStatus, SpotifySearchResults, StreamResolution, Track,
    YtmAuthStatus,
};

pub struct AppState {
    pub db: Arc<Database>,
    pub http: reqwest::Client,
    pub proxy_state: Arc<ProxyState>,
    pub proxy_port: u16,
    pub latest_player_state: Mutex<Option<PlayerSyncState>>,
    pub discord_rpc: DiscordRpcManager,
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

fn interleave_vecs<T>(a: Vec<T>, b: Vec<T>) -> Vec<T> {
    let mut out = Vec::with_capacity(a.len() + b.len());
    let mut ia = a.into_iter();
    let mut ib = b.into_iter();
    loop {
        match (ia.next(), ib.next()) {
            (Some(x), Some(y)) => {
                out.push(x);
                out.push(y);
            }
            (Some(x), None) => {
                out.push(x);
                out.extend(ia);
                break;
            }
            (None, Some(y)) => {
                out.push(y);
                out.extend(ib);
                break;
            }
            (None, None) => break,
        }
    }
    out
}

#[tauri::command]
async fn unified_home(
    app_state: State<'_, AppState>,
    _source: Option<String>,
) -> Result<Vec<HomeSection>, String> {
    spotify::spotify_home(&app_state.db, &app_state.http).await
}

#[tauri::command]
async fn unified_search(
    app_state: State<'_, AppState>,
    query: String,
    _source: Option<String>,
    _filter: Option<String>,
) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    spotify::spotify_search(&app_state.db, &app_state.http, trimmed).await
}

// ─── YouTube Music Commands ───────────────────────────────────────────────────

#[tauri::command]
async fn ytm_get_status(app_state: State<'_, AppState>) -> Result<YtmAuthStatus, String> {
    ytm::ytm_get_status(&app_state.db)
}

#[tauri::command]
async fn ytm_login_window(app: AppHandle, app_state: State<'_, AppState>) -> Result<(), String> {
    ytm::ytm_login_window(&app, app_state.db.clone(), app_state.http.clone())
}

#[tauri::command]
async fn ytm_disconnect(app_state: State<'_, AppState>) -> Result<(), String> {
    ytm::ytm_disconnect(&app_state.db)
}

#[tauri::command]
async fn ytm_sync_library(app_state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    ytm::ytm_sync_library(&app_state.db, &app_state.http).await
}

#[tauri::command]
async fn ytm_home(app_state: State<'_, AppState>) -> Result<Vec<HomeSection>, String> {
    ytm::ytm_home(&app_state.db, &app_state.http).await
}

#[tauri::command]
async fn ytm_search(
    app_state: State<'_, AppState>,
    query: String,
    filter: Option<String>,
) -> Result<Vec<Track>, String> {
    let f = filter.unwrap_or_else(|| "songs".to_string());
    ytm::ytm_search(&app_state.db, &app_state.http, &query, &f).await
}

#[tauri::command]
async fn ytm_up_next(
    app_state: State<'_, AppState>,
    video_id: String,
) -> Result<Vec<Track>, String> {
    ytm::ytm_up_next(&app_state.db, &app_state.http, &video_id).await
}

#[tauri::command]
async fn ytm_playlist(
    app_state: State<'_, AppState>,
    playlist_id_or_url: String,
) -> Result<Playlist, String> {
    let playlist = ytm::ytm_playlist(&app_state.db, &app_state.http, &playlist_id_or_url).await?;
    app_state.db.upsert_playlist_with_tracks(&playlist)
}

// ─── Audio Streaming & Matching Commands ──────────────────────────────────────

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
    let db = app_state.db.clone();
    let proxy = app_state.proxy_state.clone();
    let title = track.title.clone();

    tauri::async_runtime::spawn(async move {
        tracing::info!("[Prefetch] Warming stream cache for '{}'", title);
        match audio_proxy::match_track_to_ytm(&db, &proxy.http, &track).await {
            Ok(matched) => match proxy.resolve_video_stream(&matched.ytm_video_id).await {
                Ok(_) => tracing::info!(
                    "[Prefetch] Ready for '{}' (video_id={})",
                    title,
                    matched.ytm_video_id
                ),
                Err(e) => tracing::warn!("[Prefetch] Stream resolve failed for '{}': {}", title, e),
            },
            Err(e) => tracing::warn!("[Prefetch] Audio match failed for '{}': {}", title, e),
        }
    });

    Ok(())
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

    let mut songs = ytm::ytm_search(&app_state.db, &app_state.http, &query, "songs")
        .await
        .unwrap_or_default();
    if songs.len() < 5 {
        if let Ok(all) = ytm::ytm_search(&app_state.db, &app_state.http, &query, "all").await {
            for t in all {
                if !songs.iter().any(|existing| existing.id == t.id) {
                    songs.push(t);
                }
            }
        }
    }
    Ok(songs)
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
    lyrics::get_lyrics(
        &app_state.db,
        &app_state.http,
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
    lyrics::enrich_release_date(&app_state.db, &app_state.http, &track).await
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
    spotify::spotify_home(&app_state.db, &app_state.http).await
}

#[tauri::command]
async fn spotify_search(
    app_state: State<'_, AppState>,
    query: String,
) -> Result<Vec<Track>, String> {
    spotify::spotify_search(&app_state.db, &app_state.http, &query).await
}

#[tauri::command]
async fn spotify_search_all(
    app_state: State<'_, AppState>,
    query: String,
    filter: Option<String>,
) -> Result<SpotifySearchResults, String> {
    spotify::spotify_search_all(
        &app_state.db,
        &app_state.http,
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
    spotify::spotify_preview_entity(&app_state.db, &app_state.http, &uri).await
}

#[tauri::command]
async fn spotify_get_artist(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<SpotifyArtistDetail, String> {
    spotify::spotify_get_artist(&app_state.db, &app_state.http, &uri).await
}

#[tauri::command]
async fn spotify_save_to_library(
    app_state: State<'_, AppState>,
    playlist: Playlist,
) -> Result<Playlist, String> {
    spotify::spotify_save_to_library(&app_state.db, &app_state.http, playlist).await
}

#[tauri::command]
async fn spotify_open_entity(
    app_state: State<'_, AppState>,
    uri: String,
) -> Result<Playlist, String> {
    spotify::spotify_open_entity(&app_state.db, &app_state.http, &uri).await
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
    spotify::spotify_import_url(&app_state.db, &app_state.http, &url).await
}

#[tauri::command]
async fn spotify_get_status(app_state: State<'_, AppState>) -> Result<SpotifyAuthStatus, String> {
    spotify::spotify_get_status(&app_state.db)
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
    spotify::spotify_start_oauth(&app, &app_state.db, &app_state.http).await
}

#[tauri::command]
async fn spotify_sync_library(app_state: State<'_, AppState>) -> Result<Vec<Playlist>, String> {
    spotify::spotify_sync_library(&app_state.db, &app_state.http).await
}

#[tauri::command]
async fn spotify_disconnect(app_state: State<'_, AppState>) -> Result<(), String> {
    spotify::spotify_disconnect(&app_state.db)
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

    tracing::info!(
        "[Sync] sync_all_accounts started (spotify={}, ytm={})",
        sp_connected,
        ytm_connected
    );

    let db_sp = app_state.db.clone();
    let http_sp = app_state.http.clone();
    let db_ytm = app_state.db.clone();
    let http_ytm = app_state.http.clone();

    let (sp_res, ytm_res) = tokio::join!(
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
        }
    );

    if let Some(Err(e)) = sp_res {
        tracing::warn!("[Sync] Spotify sync error: {e}");
    }
    if let Some(Err(e)) = ytm_res {
        tracing::warn!("[Sync] YTM sync error: {e}");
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
    let http = app_state.http.clone();
    let sp_id = track.spotify_id.clone();
    let ytm_vid = track.ytm_video_id.clone().or_else(|| {
        db.get_audio_match(&track.id)
            .ok()
            .flatten()
            .map(|m| m.ytm_video_id)
    });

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
    if key == "discord_rpc_enabled" && value.eq_ignore_ascii_case("false") {
        app_state.discord_rpc.update(None, false, 0, false);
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

fn toggle_miniplayer_inner(app: &AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("miniplayer") {
        // Close & destroy miniplayer WebView2 completely to free idle RAM!
        win.close()
            .map_err(|e| format!("Failed to close miniplayer: {e}"))?;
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

        if let Some(state) = app.try_state::<AppState>() {
            if let Ok(guard) = state.latest_player_state.lock() {
                if let Some(ref ps) = *guard {
                    let _ = win.emit("aether://player-state", ps);
                }
            }
        }
        tracing::info!("[Window] Created miniplayer window on-demand");
        Ok(true)
    }
}

fn expand_from_miniplayer_inner(app: &AppHandle) -> Result<(), String> {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.unminimize();
        let _ = main_win.show();
        let _ = main_win.set_focus();
    }
    if let Some(mini_win) = app.get_webview_window("miniplayer") {
        let _ = mini_win.close();
    }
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
    if let Some(main_win) = app.get_webview_window("main") {
        main_win
            .emit("aether://miniplayer-cmd", msg)
            .map_err(|e| format!("Failed to emit miniplayer cmd to main: {e}"))?;
    } else {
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
        .get_setting("discord_rpc_enabled")
        .ok()
        .flatten()
        .map(|v| !v.eq_ignore_ascii_case("false"))
        .unwrap_or(true);
    app_state
        .discord_rpc
        .update(track, is_playing, position_ms, enabled);
    Ok(())
}

// ─── Tauri Entrypoint ─────────────────────────────────────────────────────────

pub fn run() {
    // Low-RAM WebView2 browser flags applied uniformly across all windows before Tauri initializes
    // (avoids 0x8007139F mismatch between main and child WebView2 windows)
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--autoplay-policy=no-user-gesture-required --js-flags=--max-old-space-size=128 --disable-features=Translate,BackForwardCache,MediaRouter,OptimizationHints,CalculateNativeWinOcclusion --disable-background-networking --disable-component-update --disable-gpu-shader-disk-cache",
        );
    }

    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("aether_player_lib=info,info")),
        )
        .try_init();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                if window.label() == "main" {
                    window.app_handle().exit(0);
                }
            }
        })
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Could not resolve app_data_dir: {e}"))?;
            let db_path = app_data_dir.join("aether.db");
            let db = Arc::new(Database::open(&db_path)?);

            let http = reqwest::Client::builder()
                .timeout(Duration::from_secs(30))
                .connect_timeout(Duration::from_secs(10))
                .pool_idle_timeout(Duration::from_secs(60))
                .build()
                .map_err(|e| format!("Failed to build reqwest client: {e}"))?;

            let proxy_state = Arc::new(ProxyState::new(http.clone()));
            let app_handle = app.handle().clone();
            let proxy_port = tauri::async_runtime::block_on(async {
                proxy_state.set_app_context(app_handle.clone(), db.clone()).await;
                audio_proxy::start_proxy_server(proxy_state.clone()).await
            })?;
            spotify::init_runtime(app_handle.clone(), proxy_port);

            // Pre-warm YouTube visitorData in background so the very first song plays in ~350ms
            {
                let ps_warm = proxy_state.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = ps_warm.get_visitor_data().await;
                });
            }

            // Safety fallback: ensure main window becomes visible even if frontend takes a moment
            {
                let app_show = app_handle;
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(650)).await;
                    if let Some(win) = app_show.get_webview_window("main") {
                        let _ = win.show();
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
            });

            // Build System Tray
            let show_item = MenuItem::with_id(app, "show", "Show Aether", true, None::<&str>)?;
            let mini_item =
                MenuItem::with_id(app, "miniplayer", "Toggle Miniplayer", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Aether", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &mini_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .tooltip("Aether Music Player")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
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
            ytm_get_status,
            ytm_login_window,
            ytm_disconnect,
            ytm_sync_library,
            ytm_home,
            ytm_search,
            ytm_up_next,
            ytm_playlist,
            resolve_stream,
            prefetch_stream,
            search_audio_matches,
            set_track_audio_override,
            get_lyrics,
            set_lyrics_offset,
            enrich_release_date,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Aether Tauri application");
}
