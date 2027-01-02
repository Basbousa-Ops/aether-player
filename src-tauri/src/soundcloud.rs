use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::Query;
use axum::response::Html;
use axum::routing::get;
use axum::Router;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use once_cell::sync::Lazy;
use rand::RngCore;
use regex::Regex;
use reqwest::Client;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{oneshot, Mutex, RwLock};

use crate::db::Database;
use crate::models::{
    Playlist, SoundCloudAuthStatus, SpotifyArtistDetail, SpotifySearchEntity, SpotifySearchResults,
    Track,
};

const SC_API_BASE: &str = "https://api-v2.soundcloud.com";
const SC_WEB_URL: &str = "https://soundcloud.com";
const SC_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CLIENT_ID_TTL: Duration = Duration::from_secs(6 * 3600);

const KEY_SC_TOKEN: &str = "sc_oauth_token";
const KEY_SC_USER_ID: &str = "sc_user_id";
const KEY_SC_USERNAME: &str = "sc_username";
const KEY_SC_PERMALINK: &str = "sc_permalink_url";
const KEY_SC_AVATAR: &str = "sc_avatar_url";
const KEY_SC_PRODUCT: &str = "sc_product";
const KEY_SC_REFRESH_TOKEN: &str = "sc_refresh_token";
const KEY_SC_OAUTH_CLIENT_ID: &str = "soundcloud_oauth_client_id";
const KEY_SC_OAUTH_CLIENT_SECRET: &str = "soundcloud_oauth_client_secret";
const SC_OAUTH_REDIRECT_URI: &str = "http://127.0.0.1:43823/callback";

fn classify_sc_subscription_entry(sub: &Value) -> Option<String> {
    let name = sub
        .pointer("/product/name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    let id = sub
        .pointer("/product/id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    let combined = format!("{} {}", name.to_lowercase(), id.to_lowercase());
    if combined.trim().is_empty() || combined.trim() == "free" {
        return None;
    }
    if combined.contains("go+")
        || combined.contains("go_plus")
        || combined.contains("go-plus")
        || combined.contains("high-tier")
        || combined.contains("high_tier")
    {
        return Some("Go+".to_string());
    }
    if combined.contains("artist pro")
        || combined.contains("artist-pro")
        || combined.contains("artist_pro")
        || combined.contains("pro-unlimited")
        || combined.contains("pro_unlimited")
        || combined.contains("creator-pro-unlimited")
    {
        return Some("Artist Pro".to_string());
    }
    if combined.contains("next pro")
        || combined.contains("next-pro")
        || combined.contains("creator-pro")
        || combined.contains("creator_pro")
    {
        return Some("Artist Pro".to_string());
    }
    if combined.contains("mid-tier")
        || combined.contains("mid_tier")
        || name.eq_ignore_ascii_case("soundcloud go")
        || id.eq_ignore_ascii_case("go")
    {
        return Some("Go".to_string());
    }
    if !name.is_empty() && !name.eq_ignore_ascii_case("free") && !name.eq_ignore_ascii_case("none") {
        return Some(name.to_string());
    }
    None
}

fn extract_sc_product(me: &Value) -> Option<String> {
    // 1. Consumer subscriptions (Go+, Go)
    if let Some(subs) = me.get("subscriptions").and_then(|v| v.as_array()) {
        for sub in subs {
            if let Some(tier) = classify_sc_subscription_entry(sub) {
                return Some(tier);
            }
        }
    }
    // 2. Creator subscriptions (Artist Pro / Next Pro)
    if let Some(subs) = me.get("creator_subscriptions").and_then(|v| v.as_array()) {
        for sub in subs {
            if let Some(tier) = classify_sc_subscription_entry(sub) {
                return Some(tier);
            }
        }
    }
    // 3. Fallback to profile badges
    if let Some(badges) = me.get("badges").and_then(|v| v.as_object()) {
        let is_pro_unlimited = badges
            .get("pro_unlimited")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let is_pro = badges.get("pro").and_then(|v| v.as_bool()).unwrap_or(false);
        let is_creator_mid = badges
            .get("creator_mid_tier")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if is_pro_unlimited || is_pro || is_creator_mid {
            return Some("Artist Pro".to_string());
        }
    }
    // Connected account with no active paid subscription defaults to Free
    Some("Free".to_string())
}

static CLIENT_ID_CACHE: Lazy<RwLock<Option<(String, Instant)>>> = Lazy::new(|| RwLock::new(None));

static SCRIPT_SRC_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"https://a-v2\.sndcdn\.com/assets/[A-Za-z0-9._-]+\.js"#)
        .expect("valid SoundCloud script regex")
});

static CLIENT_ID_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"client_id\s*[:=]\s*["']?([A-Za-z0-9]{32})["']?"#)
        .expect("valid SoundCloud client_id regex")
});

#[derive(Debug, Clone)]
pub struct SoundCloudResolvedStream {
    pub url: String,
    pub mime_type: String,
    pub is_hls: bool,
    pub duration_ms: i64,
    pub title: Option<String>,
    pub artist: Option<String>,
}

pub fn upscale_artwork(url: &str) -> String {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    trimmed
        .replace("-large.", "-t500x500.")
        .replace("-t200x200.", "-t500x500.")
        .replace("-badge.", "-t500x500.")
}

pub fn extract_oauth_token(input: &str) -> String {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    // Check if user pasted a cookie string containing oauth_token=...
    for part in trimmed.split(';') {
        let kv = part.trim();
        if let Some(val) = kv.strip_prefix("oauth_token=") {
            let clean = val.trim().trim_matches('"').trim_matches('\'');
            if !clean.is_empty() {
                return clean.to_string();
            }
        }
    }
    // Strip optional "OAuth " or "Bearer " prefix
    if let Some(rest) = trimmed
        .strip_prefix("OAuth ")
        .or_else(|| trimmed.strip_prefix("oauth "))
        .or_else(|| trimmed.strip_prefix("Bearer "))
        .or_else(|| trimmed.strip_prefix("bearer "))
    {
        return rest.trim().to_string();
    }
    trimmed.to_string()
}

pub async fn invalidate_client_id() {
    *CLIENT_ID_CACHE.write().await = None;
}

pub async fn get_client_id(http: &Client, force_refresh: bool) -> Result<String, String> {
    if !force_refresh {
        if let Some((ref cid, fetched_at)) = *CLIENT_ID_CACHE.read().await {
            if fetched_at.elapsed() < CLIENT_ID_TTL && !cid.is_empty() {
                return Ok(cid.clone());
            }
        }
    }

    tracing::info!("[SoundCloud] Discovering dynamic client_id from soundcloud.com");
    let html = http
        .get(SC_WEB_URL)
        .header("User-Agent", SC_UA)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch soundcloud.com: {e}"))?
        .text()
        .await
        .map_err(|e| format!("Failed to read soundcloud.com HTML: {e}"))?;

    let mut scripts: Vec<String> = SCRIPT_SRC_RE
        .find_iter(&html)
        .map(|m| m.as_str().to_string())
        .collect();
    scripts.reverse();

    for script_url in scripts.into_iter().take(12) {
        let Ok(resp) = http.get(&script_url).header("User-Agent", SC_UA).send().await else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(js) = resp.text().await else {
            continue;
        };
        if let Some(cap) = CLIENT_ID_RE.captures(&js) {
            if let Some(m) = cap.get(1) {
                let cid = m.as_str().to_string();
                *CLIENT_ID_CACHE.write().await = Some((cid.clone(), Instant::now()));
                tracing::info!("[SoundCloud] Discovered client_id ({}...)", &cid[..6]);
                return Ok(cid);
            }
        }
    }

    Err("Could not discover SoundCloud client_id from web bundles".to_string())
}

async fn sc_get_json(
    http: &Client,
    path_with_query: &str,
    oauth_token: Option<&str>,
) -> Result<Value, String> {
    let mut attempt = 0u8;
    loop {
        let force_refresh = attempt > 0;
        let cid = get_client_id(http, force_refresh).await?;
        let sep = if path_with_query.contains('?') { '&' } else { '?' };
        let url = format!("{SC_API_BASE}{path_with_query}{sep}client_id={cid}");

        let mut req = http
            .get(&url)
            .header("User-Agent", SC_UA)
            .header("Accept", "application/json");
        if let Some(tok) = oauth_token {
            if !tok.is_empty() {
                req = req.header("Authorization", format!("OAuth {tok}"));
            }
        }

        let resp = req
            .send()
            .await
            .map_err(|e| format!("SoundCloud API request failed: {e}"))?;

        let status = resp.status();
        if (status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN)
            && attempt == 0
        {
            tracing::warn!("[SoundCloud] HTTP {status} on {path_with_query}; refreshing client_id and retrying");
            invalidate_client_id().await;
            attempt += 1;
            continue;
        }

        if !status.is_success() {
            return Err(format!("SoundCloud API returned HTTP {status}"));
        }

        return resp
            .json::<Value>()
            .await
            .map_err(|e| format!("SoundCloud API JSON decode failed: {e}"));
    }
}

fn format_play_count(count: i64) -> Option<String> {
    if count <= 0 {
        return None;
    }
    if count >= 1_000_000 {
        Some(format!("{:.1}M", count as f64 / 1_000_000.0))
    } else if count >= 1_000 {
        Some(format!("{:.1}K", count as f64 / 1_000.0))
    } else {
        Some(count.to_string())
    }
}

pub fn parse_sc_track(val: &Value) -> Option<Track> {
    let numeric_id = val
        .get("id")
        .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))?;
    if numeric_id <= 0 {
        return None;
    }
    let title = val
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();

    let artist = val
        .pointer("/user/username")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("SoundCloud Artist")
        .to_string();

    let album = val
        .pointer("/publisher_metadata/album_title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("SoundCloud")
        .to_string();

    let duration_ms = val
        .get("duration")
        .and_then(|v| v.as_i64())
        .or_else(|| val.get("full_duration").and_then(|v| v.as_i64()))
        .unwrap_or(0);

    let raw_art = val
        .get("artwork_url")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            val.pointer("/user/avatar_url")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
        })
        .unwrap_or("");
    let artwork_url = upscale_artwork(raw_art);

    let release_date = val
        .get("release_date")
        .and_then(|v| v.as_str())
        .or_else(|| val.get("created_at").and_then(|v| v.as_str()))
        .map(|s| s.chars().take(10).collect::<String>())
        .filter(|s| !s.is_empty());

    let is_explicit = val
        .pointer("/publisher_metadata/explicit")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let play_count_text = val
        .get("playback_count")
        .and_then(|v| v.as_i64())
        .and_then(format_play_count);

    Some(Track {
        id: format!("soundcloud:{numeric_id}"),
        source: "soundcloud".to_string(),
        title,
        artist,
        album,
        album_id: None,
        duration_ms,
        artwork_url,
        release_date,
        added_at: None,
        ytm_video_id: None,
        spotify_id: None,
        is_explicit,
        play_count_text,
    })
}

pub async fn soundcloud_search(
    http: &Client,
    query: &str,
    limit: usize,
) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let lim = limit.clamp(1, 50);
    let encoded = urlencoding::encode(trimmed);
    let path = format!("/search/tracks?q={encoded}&limit={lim}&offset=0");
    let data = sc_get_json(http, &path, None).await?;

    let tracks = data
        .get("collection")
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(parse_sc_track).collect::<Vec<_>>())
        .unwrap_or_default();

    Ok(tracks)
}

pub async fn resolve_stream_url(
    db: &Database,
    http: &Client,
    numeric_id: &str,
) -> Result<SoundCloudResolvedStream, String> {
    let clean_id: String = numeric_id.chars().filter(|c| c.is_ascii_digit()).collect();
    if clean_id.is_empty() {
        return Err(format!("Invalid SoundCloud track ID: {numeric_id}"));
    }

    let oauth_token = db
        .get_setting(KEY_SC_TOKEN)
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty());

    let path = format!("/tracks/{clean_id}");
    let track_json = sc_get_json(http, &path, oauth_token.as_deref()).await?;

    let title = track_json
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let artist = track_json
        .pointer("/user/username")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let duration_ms = track_json
        .get("duration")
        .and_then(|v| v.as_i64())
        .or_else(|| track_json.get("full_duration").and_then(|v| v.as_i64()))
        .unwrap_or(0);
    let track_auth = track_json
        .get("track_authorization")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let transcodings = track_json
        .pointer("/media/transcodings")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "SoundCloud track has no playable transcodings".to_string())?;

    // Rank transcodings: strongly prefer progressive MP3/AAC over HLS so WebView2 gets direct audio bytes.
    let mut best: Option<(u8, String, String, bool)> = None;
    for tc in transcodings {
        let Some(tc_url) = tc.get("url").and_then(|v| v.as_str()) else {
            continue;
        };
        let protocol = tc
            .pointer("/format/protocol")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let raw_mime = tc
            .pointer("/format/mime_type")
            .and_then(|v| v.as_str())
            .unwrap_or("audio/mpeg");
        let clean_mime = raw_mime
            .split(';')
            .next()
            .unwrap_or("audio/mpeg")
            .trim()
            .to_string();
        let is_snipped = tc.get("snipped").and_then(|v| v.as_bool()).unwrap_or(false);

        let (tier, is_hls) = match (protocol, clean_mime.as_str(), is_snipped) {
            ("progressive", "audio/mpeg", false) => (10, false),
            ("progressive", "audio/mp4", false) => (9, false),
            ("progressive", _, false) => (8, false),
            ("hls", "audio/mpeg", false) => (6, true),
            ("hls", "audio/mp4", false) => (5, true),
            ("hls", _, false) => (4, true),
            ("progressive", _, true) => (3, false),
            ("hls", _, true) => (2, true),
            _ => (1, protocol == "hls"),
        };

        if best.as_ref().map(|(b, _, _, _)| tier > *b).unwrap_or(true) {
            best = Some((tier, tc_url.to_string(), clean_mime, is_hls));
        }
    }

    let (_, tc_url, mime_type, is_hls) = best
        .ok_or_else(|| "No supported SoundCloud audio transcoding found".to_string())?;

    let cid = get_client_id(http, false).await?;
    let sep = if tc_url.contains('?') { '&' } else { '?' };
    let mut resolve_url = format!("{tc_url}{sep}client_id={cid}");
    if let Some(ref auth) = track_auth {
        if !auth.is_empty() {
            resolve_url.push_str(&format!("&track_authorization={}", urlencoding::encode(auth)));
        }
    }

    let mut req = http
        .get(&resolve_url)
        .header("User-Agent", SC_UA)
        .header("Accept", "application/json");
    if let Some(ref tok) = oauth_token {
        req = req.header("Authorization", format!("OAuth {tok}"));
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("SoundCloud transcoding resolve failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "SoundCloud transcoding endpoint returned HTTP {}",
            resp.status()
        ));
    }
    let resolved_json: Value = resp
        .json()
        .await
        .map_err(|e| format!("SoundCloud transcoding JSON decode failed: {e}"))?;

    let final_url = resolved_json
        .get("url")
        .and_then(|v| v.as_str())
        .filter(|u| u.starts_with("http"))
        .ok_or_else(|| "SoundCloud transcoding response missing stream URL".to_string())?
        .to_string();

    Ok(SoundCloudResolvedStream {
        url: final_url,
        mime_type,
        is_hls,
        duration_ms,
        title,
        artist,
    })
}

pub fn soundcloud_get_status(db: &Database) -> Result<SoundCloudAuthStatus, String> {
    let token = db
        .get_setting(KEY_SC_TOKEN)?
        .filter(|s| !s.trim().is_empty());
    if token.is_none() {
        return Ok(SoundCloudAuthStatus {
            connected: false,
            username: None,
            permalink_url: None,
            avatar_url: None,
            product: None,
        });
    }
    Ok(SoundCloudAuthStatus {
        connected: true,
        username: db.get_setting(KEY_SC_USERNAME)?,
        permalink_url: db.get_setting(KEY_SC_PERMALINK)?,
        avatar_url: db.get_setting(KEY_SC_AVATAR)?,
        product: db.get_setting(KEY_SC_PRODUCT)?,
    })
}

pub async fn soundcloud_get_status_with_backfill(
    db: &Database,
    http: &Client,
) -> Result<SoundCloudAuthStatus, String> {
    let status = soundcloud_get_status(db)?;
    if !status.connected {
        return Ok(status);
    }
    let needs_backfill = status
        .product
        .as_deref()
        .map(|s| s.trim().is_empty())
        .unwrap_or(true);
    if !needs_backfill {
        return Ok(status);
    }
    let Some(token) = db
        .get_setting(KEY_SC_TOKEN)
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty())
    else {
        return Ok(status);
    };
    match tokio::time::timeout(Duration::from_secs(5), sc_get_json(http, "/me", Some(&token))).await
    {
        Ok(Ok(me)) => {
            let product = extract_sc_product(&me).unwrap_or_else(|| "Free".to_string());
            let _ = db.set_setting(KEY_SC_PRODUCT, &product);
            tracing::info!("[SoundCloud] Backfilled subscription product='{}'", product);
            return Ok(soundcloud_get_status(db).unwrap_or(status));
        }
        Ok(Err(e)) => {
            tracing::warn!("[SoundCloud] Soft-failing status product backfill: {e}");
        }
        Err(_) => {
            tracing::warn!("[SoundCloud] Timed out backfilling subscription product");
        }
    }
    Ok(status)
}

pub async fn soundcloud_connect(
    db: &Database,
    http: &Client,
    token_or_cookie: &str,
) -> Result<SoundCloudAuthStatus, String> {
    let token = extract_oauth_token(token_or_cookie);
    if token.is_empty() {
        return Err("Please provide a valid SoundCloud oauth_token or cookie string".to_string());
    }

    let me = sc_get_json(http, "/me", Some(&token)).await.map_err(|e| {
        format!("SoundCloud authentication failed (check your oauth_token): {e}")
    })?;

    let user_id = me
        .get("id")
        .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))
        .ok_or_else(|| "SoundCloud /me response missing user id".to_string())?;
    let username = me
        .get("username")
        .and_then(|v| v.as_str())
        .unwrap_or("SoundCloud User")
        .to_string();
    let permalink_url = me
        .get("permalink_url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let avatar_url = me
        .get("avatar_url")
        .and_then(|v| v.as_str())
        .map(upscale_artwork)
        .filter(|s| !s.is_empty());
    let product = extract_sc_product(&me);

    db.set_setting(KEY_SC_TOKEN, &token)?;
    db.set_setting(KEY_SC_USER_ID, &user_id.to_string())?;
    db.set_setting(KEY_SC_USERNAME, &username)?;
    if let Some(ref p) = permalink_url {
        db.set_setting(KEY_SC_PERMALINK, p)?;
    }
    if let Some(ref a) = avatar_url {
        db.set_setting(KEY_SC_AVATAR, a)?;
    }
    if let Some(ref prod) = product {
        let _ = db.set_setting(KEY_SC_PRODUCT, prod);
    } else {
        let _ = db.delete_setting(KEY_SC_PRODUCT);
    }

    tracing::info!("[SoundCloud] Connected account '{}' (id={})", username, user_id);
    Ok(SoundCloudAuthStatus {
        connected: true,
        username: Some(username),
        permalink_url,
        avatar_url,
        product,
    })
}

pub fn soundcloud_disconnect(db: &Database) -> Result<(), String> {
    let _ = db.delete_setting(KEY_SC_TOKEN);
    let _ = db.delete_setting(KEY_SC_REFRESH_TOKEN);
    let _ = db.delete_setting(KEY_SC_USER_ID);
    let _ = db.delete_setting(KEY_SC_USERNAME);
    let _ = db.delete_setting(KEY_SC_PERMALINK);
    let _ = db.delete_setting(KEY_SC_AVATAR);
    let _ = db.delete_setting(KEY_SC_PRODUCT);
    tracing::info!("[SoundCloud] Disconnected account");
    Ok(())
}

fn resolve_sc_oauth_client_id(db: &Database) -> Option<String> {
    db.get_setting(KEY_SC_OAUTH_CLIENT_ID)
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            std::env::var("AETHER_SOUNDCLOUD_CLIENT_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            std::env::var("SOUNDCLOUD_CLIENT_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
}

fn resolve_sc_oauth_client_secret(db: &Database) -> Option<String> {
    db.get_setting(KEY_SC_OAUTH_CLIENT_SECRET)
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            std::env::var("AETHER_SOUNDCLOUD_CLIENT_SECRET")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            std::env::var("SOUNDCLOUD_CLIENT_SECRET")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
}

fn generate_sc_pkce_pair() -> (String, String, String) {
    let mut rng = rand::thread_rng();
    let mut verifier_bytes = [0u8; 48];
    rng.fill_bytes(&mut verifier_bytes);
    let verifier = URL_SAFE_NO_PAD.encode(verifier_bytes);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let mut state_bytes = [0u8; 16];
    rng.fill_bytes(&mut state_bytes);
    let state = URL_SAFE_NO_PAD.encode(state_bytes);
    (verifier, challenge, state)
}

pub async fn soundcloud_start_oauth(
    app: &AppHandle,
    db: Arc<Database>,
    http: Client,
) -> Result<String, String> {
    let Some(client_id) = resolve_sc_oauth_client_id(&db) else {
        tracing::info!("[SoundCloud] No SoundCloud OAuth client_id configured; falling back to native sign-in window");
        soundcloud_login_window(app, db, http)?;
        return Ok("webview".to_string());
    };
    let client_secret = resolve_sc_oauth_client_secret(&db);
    let (code_verifier, code_challenge, expected_state) = generate_sc_pkce_pair();

    let (code_tx, code_rx) = oneshot::channel::<Result<(String, String), String>>();
    let shared_tx = Arc::new(Mutex::new(Some(code_tx)));
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

    let callback_router = Router::new().route(
        "/callback",
        get({
            let shared_tx = shared_tx.clone();
            move |Query(params): Query<HashMap<String, String>>| {
                let shared_tx = shared_tx.clone();
                async move {
                    if let Some(tx) = shared_tx.lock().await.take() {
                        if let Some(err) = params.get("error") {
                            let _ = tx.send(Err(format!("SoundCloud authorization denied: {err}")));
                        } else if let (Some(code), Some(state)) =
                            (params.get("code"), params.get("state"))
                        {
                            let _ = tx.send(Ok((code.clone(), state.clone())));
                        } else {
                            let _ = tx.send(Err("Missing authorization code in callback".to_string()));
                        }
                    }

                    Html(
                        r#"<!doctype html>
<html>
<head><meta charset="utf-8"><title>Aether — SoundCloud Connected</title>
<style>
body { background:#0b0c12; color:#f4f4f8; font-family:system-ui,-apple-system,sans-serif; display:flex; align-items:center; justify-content:center; height:100vh; margin:0; }
.card { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.14); border-radius:20px; padding:32px 40px; text-align:center; backdrop-filter:blur(24px); box-shadow:0 24px 60px rgba(0,0,0,0.45); max-width:420px; }
h1 { margin:0 0 8px; font-size:20px; font-weight:600; }
p { margin:0; color:#a1a1b5; font-size:14px; line-height:1.5; }
</style></head>
<body><div class="card"><h1>You're all set!</h1><p>You can close this tab and return to Aether.</p></div></body>
</html>"#,
                    )
                }
            }
        }),
    );

    let listener = tokio::net::TcpListener::bind("127.0.0.1:43823")
        .await
        .map_err(|e| {
            format!("Could not bind SoundCloud OAuth callback port 43823 (is another login in progress?): {e}")
        })?;

    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, callback_router)
            .with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            })
            .await;
    });

    let auth_url = format!(
        "https://secure.soundcloud.com/authorize?client_id={}&redirect_uri={}&response_type=code&code_challenge={}&code_challenge_method=S256&state={}",
        urlencoding::encode(&client_id),
        urlencoding::encode(SC_OAUTH_REDIRECT_URI),
        urlencoding::encode(&code_challenge),
        urlencoding::encode(&expected_state),
    );

    tracing::info!("[SoundCloud] Opening default browser for SoundCloud OAuth PKCE (127.0.0.1:43823)");
    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| format!("Failed to open browser for SoundCloud sign-in: {e}"))?;

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let callback_result = tokio::time::timeout(Duration::from_secs(180), code_rx).await;
        let _ = shutdown_tx.send(());
        let _ = server_handle.await;

        let (auth_code, returned_state) = match callback_result {
            Ok(Ok(Ok(pair))) => pair,
            Ok(Ok(Err(e))) => {
                tracing::warn!("[SoundCloud] OAuth callback error: {e}");
                return;
            }
            Ok(Err(_)) => {
                tracing::warn!("[SoundCloud] OAuth callback channel closed");
                return;
            }
            Err(_) => {
                tracing::warn!("[SoundCloud] OAuth timed out after 3 minutes");
                return;
            }
        };

        if returned_state != expected_state {
            tracing::warn!("[SoundCloud] OAuth state mismatch");
            return;
        }

        let mut form_fields: Vec<(&str, String)> = vec![
            ("grant_type", "authorization_code".to_string()),
            ("client_id", client_id),
            ("redirect_uri", SC_OAUTH_REDIRECT_URI.to_string()),
            ("code_verifier", code_verifier),
            ("code", auth_code),
        ];
        if let Some(secret) = client_secret {
            form_fields.push(("client_secret", secret));
        }
        let form_refs: Vec<(&str, &str)> = form_fields
            .iter()
            .map(|(k, v)| (*k, v.as_str()))
            .collect();

        let token_resp = match http
            .post("https://secure.soundcloud.com/oauth/token")
            .header("Accept", "application/json; charset=utf-8")
            .form(&form_refs)
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!("[SoundCloud] Token exchange request failed: {e}");
                return;
            }
        };

        if !token_resp.status().is_success() {
            let body = token_resp.text().await.unwrap_or_default();
            tracing::warn!("[SoundCloud] Token exchange failed: {body}");
            return;
        }

        let token_json: Value = match token_resp.json().await {
            Ok(v) => v,
            Err(e) => {
                tracing::warn!("[SoundCloud] Failed to parse token JSON: {e}");
                return;
            }
        };

        let Some(access_token) = token_json
            .get("access_token")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        else {
            tracing::warn!("[SoundCloud] Token response missing access_token");
            return;
        };

        if let Some(rt) = token_json
            .get("refresh_token")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            let _ = db.set_setting(KEY_SC_REFRESH_TOKEN, rt);
        }

        match soundcloud_connect(&db, &http, access_token).await {
            Ok(status) => {
                tracing::info!(
                    "[SoundCloud] OAuth PKCE connected as '{}'",
                    status.username.as_deref().unwrap_or("SoundCloud User")
                );
            }
            Err(e) => {
                tracing::warn!("[SoundCloud] /me lookup after OAuth failed ({e}); persisting access token");
                let _ = db.set_setting(KEY_SC_TOKEN, access_token);
            }
        }

        let _ = app_handle.emit(
            "aether://auth-updated",
            json!({ "provider": "soundcloud", "connected": true }),
        );
    });

    Ok("oauth".to_string())
}

#[cfg(target_os = "android")]
pub fn soundcloud_login_window(
    _app: &AppHandle,
    _db: Arc<Database>,
    _http: Client,
) -> Result<(), String> {
    Err("Not supported on Android".to_string())
}

#[cfg(not(target_os = "android"))]
pub fn soundcloud_login_window(
    app: &AppHandle,
    db: Arc<Database>,
    http: Client,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("auth-soundcloud") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    let login_url: Url = "https://soundcloud.com/signin"
        .parse()
        .map_err(|e| format!("Invalid SoundCloud login URL: {e}"))?;

    WebviewWindowBuilder::new(app, "auth-soundcloud", WebviewUrl::External(login_url))
        .title("Sign in to SoundCloud")
        .user_agent(SC_UA)
        .inner_size(920.0, 720.0)
        .min_inner_size(720.0, 600.0)
        .resizable(true)
        .center()
        .decorations(true)
        .build()
        .map_err(|e| format!("Failed to open SoundCloud sign-in window: {e}"))?;

    tracing::info!("[SoundCloud] Opened native SoundCloud sign-in window");

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let sc_url: Url = "https://soundcloud.com"
            .parse()
            .expect("valid soundcloud url");

        for _ in 0..300 {
            tokio::time::sleep(Duration::from_secs(1)).await;

            let Some(win) = app_handle.get_webview_window("auth-soundcloud") else {
                tracing::info!("[SoundCloud] Sign-in window closed by user");
                break;
            };

            let cookies = match win.cookies_for_url(sc_url.clone()) {
                Ok(c) => c,
                Err(e) => {
                    tracing::warn!("[SoundCloud] Failed to read WebView2 cookies: {e}");
                    continue;
                }
            };

            let Some(token) = cookies
                .iter()
                .find(|c| c.name() == "oauth_token")
                .map(|c| c.value().trim().to_string())
                .filter(|v| !v.is_empty())
            else {
                continue;
            };

            match soundcloud_connect(&db, &http, &token).await {
                Ok(status) => {
                    let _ = app_handle.emit(
                        "aether://auth-updated",
                        json!({ "provider": "soundcloud", "connected": true }),
                    );
                    let _ = win.close();
                    tracing::info!(
                        "[SoundCloud] Native login connected as '{}'",
                        status.username.as_deref().unwrap_or("SoundCloud User")
                    );
                    break;
                }
                Err(e) => {
                    tracing::warn!("[SoundCloud] Native login cookie verification retry: {e}");
                }
            }
        }
    });

    Ok(())
}

async fn ensure_user_id(db: &Database, http: &Client, token: &str) -> Result<String, String> {
    let existing_uid = db.get_setting(KEY_SC_USER_ID)?.filter(|s| !s.trim().is_empty());
    let has_product = db
        .get_setting(KEY_SC_PRODUCT)
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    if let Some(uid) = existing_uid {
        if has_product {
            return Ok(uid);
        }
        if let Ok(Ok(me)) = tokio::time::timeout(
            Duration::from_secs(5),
            sc_get_json(http, "/me", Some(token)),
        )
        .await
        {
            let product = extract_sc_product(&me).unwrap_or_else(|| "Free".to_string());
            let _ = db.set_setting(KEY_SC_PRODUCT, &product);
            tracing::info!("[SoundCloud] Backfilled subscription product='{}' during sync", product);
        }
        return Ok(uid);
    }
    let me = sc_get_json(http, "/me", Some(token)).await?;
    let uid = me
        .get("id")
        .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))
        .ok_or_else(|| "SoundCloud /me missing user id".to_string())?
        .to_string();
    let _ = db.set_setting(KEY_SC_USER_ID, &uid);
    let product = extract_sc_product(&me).unwrap_or_else(|| "Free".to_string());
    let _ = db.set_setting(KEY_SC_PRODUCT, &product);
    Ok(uid)
}

pub async fn soundcloud_sync_library(
    db: &Database,
    http: &Client,
) -> Result<Vec<Playlist>, String> {
    let token = db
        .get_setting(KEY_SC_TOKEN)?
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "SoundCloud account is not connected".to_string())?;

    let user_id = ensure_user_id(db, http, &token).await?;
    let mut synced_playlists: Vec<Playlist> = Vec::new();

    // 1. Sync Liked Tracks -> soundcloud:liked + favorites
    let likes_path = format!("/users/{user_id}/track_likes?limit=200");
    if let Ok(likes_json) = sc_get_json(http, &likes_path, Some(&token)).await {
        let liked_tracks: Vec<Track> = likes_json
            .get("collection")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.get("track").and_then(parse_sc_track))
                    .collect()
            })
            .unwrap_or_default();

        if !liked_tracks.is_empty() {
            let _ = db.add_favorites_batch(&liked_tracks);
            let artwork = liked_tracks
                .first()
                .map(|t| t.artwork_url.clone())
                .unwrap_or_default();
            let pl = Playlist {
                id: "soundcloud:liked".to_string(),
                name: "SoundCloud Likes".to_string(),
                description: "Your liked tracks on SoundCloud".to_string(),
                source: "soundcloud".to_string(),
                source_url: Some("https://soundcloud.com/you/likes".to_string()),
                artwork_url: artwork,
                track_count: liked_tracks.len(),
                tracks: liked_tracks,
                created_at: chrono::Utc::now().to_rfc3339(),
            };
            if let Ok(saved) = db.upsert_playlist_with_tracks(&pl) {
                synced_playlists.push(saved);
            }
        }
    }

    // 2. Sync User Playlists -> soundcloud:pl:{id}
    let playlists_path = format!("/users/{user_id}/playlists?limit=50");
    if let Ok(pl_json) = sc_get_json(http, &playlists_path, Some(&token)).await {
        if let Some(collection) = pl_json.get("collection").and_then(|v| v.as_array()) {
            for item in collection {
                let Some(pl_id) = item
                    .get("id")
                    .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))
                else {
                    continue;
                };
                let name = item
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("SoundCloud Playlist")
                    .to_string();
                let description = item
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let source_url = item
                    .get("permalink_url")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                let mut tracks: Vec<Track> = Vec::new();
                let mut missing_ids: Vec<String> = Vec::new();
                if let Some(raw_tracks) = item.get("tracks").and_then(|v| v.as_array()) {
                    for rt in raw_tracks {
                        if let Some(parsed) = parse_sc_track(rt) {
                            tracks.push(parsed);
                        } else if let Some(tid) = rt
                            .get("id")
                            .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))
                        {
                            missing_ids.push(tid.to_string());
                        }
                    }
                }

                // Hydrate stub track IDs in batches of 50 if SoundCloud omitted full track objects
                for chunk in missing_ids.chunks(50) {
                    let ids_param = chunk.join(",");
                    let batch_path = format!("/tracks?ids={ids_param}");
                    if let Ok(batch_val) = sc_get_json(http, &batch_path, Some(&token)).await {
                        if let Some(arr) = batch_val.as_array() {
                            for t in arr.iter().filter_map(parse_sc_track) {
                                tracks.push(t);
                            }
                        }
                    }
                }

                let artwork_url = item
                    .get("artwork_url")
                    .and_then(|v| v.as_str())
                    .map(upscale_artwork)
                    .filter(|s| !s.is_empty())
                    .or_else(|| tracks.first().map(|t| t.artwork_url.clone()))
                    .unwrap_or_default();

                let pl = Playlist {
                    id: format!("soundcloud:pl:{pl_id}"),
                    name,
                    description,
                    source: "soundcloud".to_string(),
                    source_url,
                    artwork_url,
                    track_count: tracks.len(),
                    tracks,
                    created_at: chrono::Utc::now().to_rfc3339(),
                };
                if let Ok(saved) = db.upsert_playlist_with_tracks(&pl) {
                    synced_playlists.push(saved);
                }
            }
        }
    }

    tracing::info!(
        "[SoundCloud] Synced {} playlists for user_id={}",
        synced_playlists.len(),
        user_id
    );
    Ok(synced_playlists)
}

pub async fn soundcloud_toggle_like(
    db: &Database,
    http: &Client,
    numeric_id: &str,
    like: bool,
) -> Result<(), String> {
    let token = match db.get_setting(KEY_SC_TOKEN)?.filter(|s| !s.trim().is_empty()) {
        Some(t) => t,
        None => return Ok(()),
    };
    let clean_id: String = numeric_id.chars().filter(|c| c.is_ascii_digit()).collect();
    if clean_id.is_empty() {
        return Ok(());
    }
    let user_id = ensure_user_id(db, http, &token).await?;
    let cid = get_client_id(http, false).await?;
    let url = format!("{SC_API_BASE}/users/{user_id}/track_likes/{clean_id}?client_id={cid}");

    let req = if like {
        http.put(&url)
    } else {
        http.delete(&url)
    }
    .header("User-Agent", SC_UA)
    .header("Authorization", format!("OAuth {token}"));

    let resp = req
        .send()
        .await
        .map_err(|e| format!("SoundCloud like sync request failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "SoundCloud like sync returned HTTP {}",
            resp.status()
        ));
    }
    Ok(())
}

// ─── Rich Entity Search, Preview & Artist Detail ──────────────────────────────

fn parse_sc_playlist_entity(val: &Value) -> Option<SpotifySearchEntity> {
    let id = val
        .get("id")
        .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))?;
    if id <= 0 {
        return None;
    }
    let title = val
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();
    let is_album = val
        .get("is_album")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let kind = if is_album { "album" } else { "playlist" };
    let uri = format!("soundcloud:{kind}:{id}");
    let user = val
        .pointer("/user/username")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    let track_count = val.get("track_count").and_then(|v| v.as_i64()).unwrap_or(0);
    let release_year = val
        .get("release_date")
        .or_else(|| val.get("created_at"))
        .and_then(|v| v.as_str())
        .and_then(|s| s.get(0..4))
        .map(|s| s.to_string());
    let subtitle = match (user.is_empty(), track_count > 0) {
        (false, true) => format!("By {user} · {track_count} tracks"),
        (false, false) => format!("By {user}"),
        (true, true) => format!("{track_count} tracks"),
        (true, false) => {
            if is_album {
                "SoundCloud Album".to_string()
            } else {
                "SoundCloud Playlist".to_string()
            }
        }
    };
    let description = val
        .get("description")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let raw_art = val
        .get("artwork_url")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            val.pointer("/tracks/0/artwork_url")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
        })
        .or_else(|| {
            val.pointer("/user/avatar_url")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
        })
        .unwrap_or("");

    Some(SpotifySearchEntity {
        id: uri.clone(),
        kind: kind.to_string(),
        title,
        subtitle,
        description,
        artwork_url: upscale_artwork(raw_art),
        uri,
        release_year,
        track: None,
        source: Some("soundcloud".to_string()),
    })
}

fn parse_sc_user_entity(val: &Value) -> Option<SpotifySearchEntity> {
    let id = val
        .get("id")
        .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))?;
    if id <= 0 {
        return None;
    }
    let username = val
        .get("username")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();
    let followers = val
        .get("followers_count")
        .and_then(|v| v.as_i64())
        .and_then(format_play_count);
    let subtitle = match followers {
        Some(f) => format!("Artist · {f} followers"),
        None => "Artist".to_string(),
    };
    let avatar = val
        .get("avatar_url")
        .and_then(|v| v.as_str())
        .map(upscale_artwork)
        .unwrap_or_default();
    let uri = format!("soundcloud:artist:{id}");

    Some(SpotifySearchEntity {
        id: uri.clone(),
        kind: "artist".to_string(),
        title: username,
        subtitle,
        description: None,
        artwork_url: avatar,
        uri,
        release_year: None,
        track: None,
        source: Some("soundcloud".to_string()),
    })
}

pub async fn soundcloud_search_all(
    http: &Client,
    query: &str,
    filter: &str,
) -> Result<SpotifySearchResults, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(SpotifySearchResults {
            top_result: None,
            tracks: Vec::new(),
            playlists: Vec::new(),
            albums: Vec::new(),
            artists: Vec::new(),
        });
    }

    let f = filter.trim().to_ascii_lowercase();
    let encoded = urlencoding::encode(trimmed);
    tracing::info!("[SoundCloud] Rich search '{}' (filter={})", trimmed, f);

    let want_tracks = f == "all" || f == "songs";
    let want_playlists = f == "all" || f == "playlists" || f == "albums";
    let want_artists = f == "all" || f == "artists";

    let tracks_path = format!("/search/tracks?q={encoded}&limit=20&offset=0");
    let playlists_path = format!("/search/playlists?q={encoded}&limit=20&offset=0");
    let users_path = format!("/search/users?q={encoded}&limit=20&offset=0");

    let timeout_dur = Duration::from_secs(7);
    let (tracks_res, playlists_res, users_res) = tokio::join!(
        async {
            if want_tracks {
                tokio::time::timeout(timeout_dur, sc_get_json(http, &tracks_path, None))
                    .await
                    .ok()
                    .and_then(Result::ok)
            } else {
                None
            }
        },
        async {
            if want_playlists {
                tokio::time::timeout(timeout_dur, sc_get_json(http, &playlists_path, None))
                    .await
                    .ok()
                    .and_then(Result::ok)
            } else {
                None
            }
        },
        async {
            if want_artists {
                tokio::time::timeout(timeout_dur, sc_get_json(http, &users_path, None))
                    .await
                    .ok()
                    .and_then(Result::ok)
            } else {
                None
            }
        },
    );

    let tracks: Vec<Track> = tracks_res
        .and_then(|d| d.get("collection").and_then(|v| v.as_array()).cloned())
        .map(|arr| arr.iter().filter_map(parse_sc_track).collect())
        .unwrap_or_default();

    let mut playlists: Vec<SpotifySearchEntity> = Vec::new();
    let mut albums: Vec<SpotifySearchEntity> = Vec::new();
    if let Some(arr) = playlists_res
        .and_then(|d| d.get("collection").and_then(|v| v.as_array()).cloned())
    {
        for item in &arr {
            if let Some(ent) = parse_sc_playlist_entity(item) {
                if ent.kind == "album" {
                    if f == "all" || f == "albums" {
                        albums.push(ent);
                    }
                } else if f == "all" || f == "playlists" {
                    playlists.push(ent);
                }
            }
        }
    }

    let artists: Vec<SpotifySearchEntity> = users_res
        .and_then(|d| d.get("collection").and_then(|v| v.as_array()).cloned())
        .map(|arr| arr.iter().filter_map(parse_sc_user_entity).collect())
        .unwrap_or_default();

    let q_lower = trimmed.to_ascii_lowercase();
    let top_result = artists
        .first()
        .filter(|a| a.title.to_ascii_lowercase().contains(&q_lower))
        .cloned()
        .or_else(|| {
            tracks.first().map(|t| SpotifySearchEntity {
                id: t.id.clone(),
                kind: "track".to_string(),
                title: t.title.clone(),
                subtitle: t.artist.clone(),
                description: if t.album.is_empty() {
                    None
                } else {
                    Some(t.album.clone())
                },
                artwork_url: t.artwork_url.clone(),
                uri: t.id.clone(),
                release_year: t
                    .release_date
                    .as_deref()
                    .and_then(|d| d.get(0..4))
                    .map(|s| s.to_string()),
                track: Some(t.clone()),
                source: Some("soundcloud".to_string()),
            })
        })
        .or_else(|| artists.first().cloned())
        .or_else(|| playlists.first().cloned())
        .or_else(|| albums.first().cloned());

    tracing::info!(
        "[SoundCloud] Rich search '{}' -> tracks={}, playlists={}, albums={}, artists={}",
        trimmed,
        tracks.len(),
        playlists.len(),
        albums.len(),
        artists.len()
    );

    Ok(SpotifySearchResults {
        top_result,
        tracks,
        playlists,
        albums,
        artists,
    })
}

pub async fn soundcloud_preview_entity(
    db: &Database,
    http: &Client,
    uri: &str,
) -> Result<Playlist, String> {
    let trimmed = uri.trim();
    let is_album = trimmed.starts_with("soundcloud:album:");
    let clean_id: String = trimmed
        .strip_prefix("soundcloud:playlist:")
        .or_else(|| trimmed.strip_prefix("soundcloud:album:"))
        .unwrap_or(trimmed)
        .chars()
        .filter(|c| c.is_ascii_digit())
        .collect();
    if clean_id.is_empty() {
        return Err(format!("Invalid SoundCloud playlist/album URI: {uri}"));
    }

    let oauth_token = db
        .get_setting(KEY_SC_TOKEN)
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty());

    let path = format!("/playlists/{clean_id}");
    let item = sc_get_json(http, &path, oauth_token.as_deref()).await?;

    let name = item
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("SoundCloud Playlist")
        .to_string();
    let description = item
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let source_url = item
        .get("permalink_url")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut tracks: Vec<Track> = Vec::new();
    let mut missing_ids: Vec<String> = Vec::new();
    if let Some(raw_tracks) = item.get("tracks").and_then(|v| v.as_array()) {
        for rt in raw_tracks {
            if let Some(parsed) = parse_sc_track(rt) {
                tracks.push(parsed);
            } else if let Some(tid) = rt
                .get("id")
                .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))
            {
                missing_ids.push(tid.to_string());
            }
        }
    }

    for chunk in missing_ids.chunks(50) {
        let ids_param = chunk.join(",");
        let batch_path = format!("/tracks?ids={ids_param}");
        if let Ok(batch_val) = sc_get_json(http, &batch_path, oauth_token.as_deref()).await {
            if let Some(arr) = batch_val.as_array() {
                for t in arr.iter().filter_map(parse_sc_track) {
                    tracks.push(t);
                }
            }
        }
    }

    let artwork_url = item
        .get("artwork_url")
        .and_then(|v| v.as_str())
        .map(upscale_artwork)
        .filter(|s| !s.is_empty())
        .or_else(|| tracks.first().map(|t| t.artwork_url.clone()))
        .unwrap_or_default();

    let kind = if is_album { "album" } else { "playlist" };
    Ok(Playlist {
        id: format!("soundcloud:{kind}:{clean_id}"),
        name,
        description,
        source: "soundcloud".to_string(),
        source_url,
        artwork_url,
        track_count: tracks.len(),
        tracks,
        created_at: chrono::Utc::now().to_rfc3339(),
    })
}

pub async fn soundcloud_get_artist(
    db: &Database,
    http: &Client,
    uri: &str,
) -> Result<SpotifyArtistDetail, String> {
    let trimmed = uri.trim();
    let user_id: String = trimmed
        .strip_prefix("soundcloud:artist:")
        .unwrap_or(trimmed)
        .chars()
        .filter(|c| c.is_ascii_digit())
        .collect();
    if user_id.is_empty() {
        return Err(format!("Invalid SoundCloud artist URI: {uri}"));
    }

    let oauth_token = db
        .get_setting(KEY_SC_TOKEN)
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty());

    let user_path = format!("/users/{user_id}");
    let toptracks_path = format!("/users/{user_id}/toptracks?limit=15");
    let playlists_path = format!("/users/{user_id}/playlists?limit=12");

    let (user_res, toptracks_res, playlists_res) = tokio::join!(
        sc_get_json(http, &user_path, oauth_token.as_deref()),
        sc_get_json(http, &toptracks_path, oauth_token.as_deref()),
        sc_get_json(http, &playlists_path, oauth_token.as_deref()),
    );

    let user_json = user_res?;
    let name = user_json
        .get("username")
        .and_then(|v| v.as_str())
        .unwrap_or("SoundCloud Artist")
        .to_string();
    let bio = user_json
        .get("description")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let followers = user_json.get("followers_count").and_then(|v| v.as_i64());
    let artwork_url = user_json
        .get("avatar_url")
        .and_then(|v| v.as_str())
        .map(upscale_artwork)
        .unwrap_or_default();
    let header_url = user_json
        .pointer("/visuals/visuals/0/visual_url")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string());

    let mut top_tracks: Vec<Track> = toptracks_res
        .ok()
        .and_then(|d| d.get("collection").and_then(|v| v.as_array()).cloned())
        .map(|arr| arr.iter().filter_map(parse_sc_track).collect())
        .unwrap_or_default();

    if top_tracks.is_empty() {
        let fallback_path = format!("/users/{user_id}/tracks?limit=15");
        if let Ok(fallback_json) = sc_get_json(http, &fallback_path, oauth_token.as_deref()).await {
            top_tracks = fallback_json
                .get("collection")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(parse_sc_track).collect())
                .unwrap_or_default();
        }
    }

    let albums: Vec<SpotifySearchEntity> = playlists_res
        .ok()
        .and_then(|d| d.get("collection").and_then(|v| v.as_array()).cloned())
        .map(|arr| arr.iter().filter_map(parse_sc_playlist_entity).collect())
        .unwrap_or_default();

    tracing::info!(
        "[SoundCloud] Loaded artist '{}' (top_tracks={}, albums={})",
        name,
        top_tracks.len(),
        albums.len()
    );

    Ok(SpotifyArtistDetail {
        id: user_id.clone(),
        uri: format!("soundcloud:artist:{user_id}"),
        name,
        artwork_url,
        header_url,
        bio,
        followers,
        monthly_listeners: None,
        top_tracks,
        albums,
        source: Some("soundcloud".to_string()),
    })
}
