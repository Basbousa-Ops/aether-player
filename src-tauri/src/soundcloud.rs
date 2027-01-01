use std::time::{Duration, Instant};

use once_cell::sync::Lazy;
use regex::Regex;
use reqwest::Client;
use serde_json::Value;
use tokio::sync::RwLock;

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
        });
    }
    Ok(SoundCloudAuthStatus {
        connected: true,
        username: db.get_setting(KEY_SC_USERNAME)?,
        permalink_url: db.get_setting(KEY_SC_PERMALINK)?,
        avatar_url: db.get_setting(KEY_SC_AVATAR)?,
    })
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

    db.set_setting(KEY_SC_TOKEN, &token)?;
    db.set_setting(KEY_SC_USER_ID, &user_id.to_string())?;
    db.set_setting(KEY_SC_USERNAME, &username)?;
    if let Some(ref p) = permalink_url {
        db.set_setting(KEY_SC_PERMALINK, p)?;
    }
    if let Some(ref a) = avatar_url {
        db.set_setting(KEY_SC_AVATAR, a)?;
    }

    tracing::info!("[SoundCloud] Connected account '{}' (id={})", username, user_id);
    Ok(SoundCloudAuthStatus {
        connected: true,
        username: Some(username),
        permalink_url,
        avatar_url,
    })
}

pub fn soundcloud_disconnect(db: &Database) -> Result<(), String> {
    let _ = db.delete_setting(KEY_SC_TOKEN);
    let _ = db.delete_setting(KEY_SC_USER_ID);
    let _ = db.delete_setting(KEY_SC_USERNAME);
    let _ = db.delete_setting(KEY_SC_PERMALINK);
    let _ = db.delete_setting(KEY_SC_AVATAR);
    tracing::info!("[SoundCloud] Disconnected account");
    Ok(())
}

async fn ensure_user_id(db: &Database, http: &Client, token: &str) -> Result<String, String> {
    if let Some(uid) = db.get_setting(KEY_SC_USER_ID)?.filter(|s| !s.trim().is_empty()) {
        return Ok(uid);
    }
    let me = sc_get_json(http, "/me", Some(token)).await?;
    let uid = me
        .get("id")
        .and_then(|v| v.as_i64().or_else(|| v.as_u64().map(|u| u as i64)))
        .ok_or_else(|| "SoundCloud /me missing user id".to_string())?
        .to_string();
    let _ = db.set_setting(KEY_SC_USER_ID, &uid);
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

    let (tracks_res, playlists_res, users_res) = tokio::join!(
        async {
            if want_tracks {
                sc_get_json(http, &tracks_path, None).await.ok()
            } else {
                None
            }
        },
        async {
            if want_playlists {
                sc_get_json(http, &playlists_path, None).await.ok()
            } else {
                None
            }
        },
        async {
            if want_artists {
                sc_get_json(http, &users_path, None).await.ok()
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
