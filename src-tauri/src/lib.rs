pub mod audio_proxy;
pub mod db;
pub mod discord_rpc;
pub mod lyrics;
pub mod models;
pub mod spotify;
pub mod ytm;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::audio_proxy::ProxyState;
use crate::db::{AudioMatchRecord, Database};
use crate::discord_rpc::DiscordRpcManager;
use crate::models::{
    AppInfo, HomeSection, ListeningStats, LoopyConfig, LyricsData, PlayerSyncState, Playlist,
    SpotifyAuthStatus, StreamResolution, Track,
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

// ─── YouTube Music Commands ───────────────────────────────────────────────────

#[tauri::command]
async fn ytm_home(app_state: State<'_, AppState>) -> Result<Vec<HomeSection>, String> {
    ytm::ytm_home(&app_state.http).await
}

#[tauri::command]
async fn ytm_search(
    app_state: State<'_, AppState>,
    query: String,
    filter: Option<String>,
) -> Result<Vec<Track>, String> {
    let f = filter.unwrap_or_else(|| "songs".to_string());
    ytm::ytm_search(&app_state.http, &query, &f).await
}

#[tauri::command]
async fn ytm_up_next(
    app_state: State<'_, AppState>,
    video_id: String,
) -> Result<Vec<Track>, String> {
    ytm::ytm_up_next(&app_state.http, &video_id).await
}

#[tauri::command]
async fn ytm_playlist(
    app_state: State<'_, AppState>,
    playlist_id_or_url: String,
) -> Result<Playlist, String> {
    let playlist = ytm::ytm_playlist(&app_state.http, &playlist_id_or_url).await?;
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

    let mut songs = ytm::ytm_search(&app_state.http, &query, "songs")
        .await
        .unwrap_or_default();
    if songs.len() < 5 {
        if let Ok(all) = ytm::ytm_search(&app_state.http, &query, "all").await {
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
    // Warm up the newly selected video ID asynchronously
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
    app_state.db.toggle_favorite(&track)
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

// ─── Miniplayer & Discord RPC Commands ────────────────────────────────────────

fn toggle_miniplayer_inner(app: &AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("miniplayer") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            win.hide()
                .map_err(|e| format!("Failed to hide miniplayer: {e}"))?;
            tracing::info!("[Window] Miniplayer hidden");
            Ok(false)
        } else {
            let _ = win.unminimize();
            let _ = win.set_always_on_top(true);
            win.show()
                .map_err(|e| format!("Failed to show miniplayer: {e}"))?;
            let _ = win.set_focus();
            if let Some(state) = app.try_state::<AppState>() {
                if let Ok(guard) = state.latest_player_state.lock() {
                    if let Some(ref ps) = *guard {
                        let _ = win.emit("aether://player-state", ps);
                    }
                }
            }
            tracing::info!("[Window] Miniplayer shown");
            Ok(true)
        }
    } else {
        Err("Miniplayer window is not initialized".to_string())
    }
}

#[tauri::command]
fn toggle_miniplayer(app: AppHandle) -> Result<bool, String> {
    toggle_miniplayer_inner(&app)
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
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("aether_player_lib=info,info")),
        )
        .try_init();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "miniplayer" {
                    api.prevent_close();
                    let _ = window.hide();
                    tracing::info!("[Window] Miniplayer close intercepted -> hidden");
                } else if window.label() == "main" {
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
            let proxy_port = tauri::async_runtime::block_on(audio_proxy::start_proxy_server(
                proxy_state.clone(),
            ))?;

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
                        if let Err(e) = toggle_miniplayer_inner(app) {
                            tracing::warn!("[Tray] toggle_miniplayer failed: {e}");
                        }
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

            tracing::info!(
                "[Aether] Backend ready (version={}, proxy_port={})",
                env!("CARGO_PKG_VERSION"),
                proxy_port
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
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
            spotify_import_url,
            spotify_get_status,
            spotify_save_client_id,
            spotify_start_oauth,
            spotify_sync_library,
            spotify_disconnect,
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
            toggle_miniplayer,
            set_miniplayer_always_on_top,
            broadcast_player_state,
            get_player_state,
            send_miniplayer_command,
            update_discord_rpc,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Aether Tauri application");
}
