use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use axum::extract::Query;
use axum::response::Html;
use axum::routing::get;
use axum::Router;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use chrono::Utc;
use once_cell::sync::Lazy;
use rand::RngCore;
use regex::Regex;
use reqwest::Client;
use ring::rand::SystemRandom;
use ring::signature::{EcdsaKeyPair, KeyPair, ECDSA_P256_SHA256_FIXED_SIGNING};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{oneshot, Mutex, RwLock};
use uuid::Uuid;

use crate::db::Database;
use crate::models::{
    HomeCard, HomeSection, Playlist, SpotifyArtistDetail, SpotifyAuthStatus, SpotifySearchEntity,
    SpotifySearchResults, Track,
};

const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REDIRECT_URI: &str = "http://127.0.0.1:43821/callback";
const OAUTH_SCOPES: &str =
    "user-read-private user-library-read playlist-read-private playlist-read-collaborative user-top-read user-read-recently-played";

const SPOTIFY_LOGIN_URL: &str =
    "https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2F";
const PATHFINDER_URL: &str = "https://api-partner.spotify.com/pathfinder/v2/query";

// Verified live 2026 Pathfinder v2 persisted query hashes
const HASH_PROFILE_ATTRIBUTES: &str =
    "08ffb4730af3746e04a8301396f20875dbbce10c75243803091a9274eacc8ac0";
const HASH_ACCOUNT_ATTRIBUTES: &str =
    "24aaa3057b69fa91492de26841ad199bd0b330ca95817b7a4d6715150de01827";
const HASH_LIBRARY_V3: &str =
    "83c39c86ce0bd2f045ba068154ef1bf7a75483951fa1c7f1bf28a77b9540f38c";
const HASH_FETCH_LIBRARY_TRACKS: &str =
    "087278b20b743578a6262c2b0b4bcd20d879c503cc359a2285baf083ef944240";
const HASH_FETCH_PLAYLIST: &str =
    "5c94045b048151be305a86df3e5c339309cbe07082e2f7975dbf14b055b06e6b";
const HASH_HOME: &str =
    "b15801631eddd11480e2ffff75f2e7e68678c3f2fa4e9893829ee6b7dff1ff0b";
const HASH_SEARCH_TRACKS: &str =
    "b02683192a98dde7966b5e6655a79eeb62713eab703eda9902c932818dd52751";
const HASH_SEARCH_DESKTOP: &str =
    "dd4baf2c2759133c5422531bda654eadd8363589991778e0496abb8b9d9a40bc";
const HASH_SEARCH_PLAYLISTS: &str =
    "d520014e748f9ea44f7707d8df1819867ac1205e8b7f3e28f22fe5fc858921b1";
const HASH_SEARCH_ALBUMS: &str =
    "202cb3305e31e5a0767ba7925f28bd728cf8f8b0217e6da43909056071cd70e9";
const HASH_SEARCH_ARTISTS: &str =
    "7bf95d754fdbe32c8b161fbbe54d1ae50974900df4dce4c8f1afcbcad153224d";
const HASH_GET_ALBUM: &str =
    "0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f";
const HASH_ARTIST_OVERVIEW: &str =
    "eafb1620d783ece118e72fbfede2b0064483e029d3c1aafafa1c2de0e25a89e7";
const HASH_ADD_TO_LIBRARY: &str =
    "896ebcb47815681340860d121cb5d494e157e2a78d3950385cd54e0393c67148";
const HASH_REMOVE_FROM_LIBRARY: &str =
    "896ebcb47815681340860d121cb5d494e157e2a78d3950385cd54e0393c67148";

const KEY_CLIENT_ID: &str = "spotify_client_id";
const KEY_ACCESS_TOKEN: &str = "spotify_access_token";
const KEY_CLIENT_TOKEN: &str = "spotify_client_token";
const KEY_SP_DC: &str = "spotify_sp_dc";
const KEY_REFRESH_TOKEN: &str = "spotify_refresh_token";
const KEY_EXPIRES_AT: &str = "spotify_expires_at";
const KEY_DISPLAY_NAME: &str = "spotify_display_name";
const KEY_PRODUCT: &str = "spotify_product";
const KEY_AVATAR_URL: &str = "spotify_avatar_url";
const KEY_DPOP_PKCS8: &str = "spotify_dpop_pkcs8_b64";

const SPOTIFY_TOKEN_URL: &str = "https://accounts.spotify.com/api/token";
const SPOTIFY_DEVICE_AUTH_URL: &str = "https://accounts.spotify.com/oauth2/device/authorize";
const SPOTIFY_CLIENT_TOKEN_URL: &str = "https://clienttoken.spotify.com/v1/clienttoken";
const SPOTIFY_DESKTOP_CLIENT_ID: &str = "65b708073fc0480ea92a077233ca87bd";
const SPOTIFY_CLIENT_VERSION: &str = "1.3.14.3042";
const SPOTIFY_USER_AGENT: &str = "Spotify/1.3.14.3042";
const SPOTIFY_DEVICE_SCOPES: &str = "streaming playlist-read-private playlist-modify-private playlist-modify-public ugc-image-upload user-read-private user-read-email user-library-read user-follow-read user-follow-modify user-library-modify user-read-playback-state user-modify-playback-state user-read-currently-playing user-read-recently-played user-top-read";

static DYNAMIC_HASHES: Lazy<RwLock<HashMap<String, String>>> =
    Lazy::new(|| RwLock::new(HashMap::new()));

static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static PROXY_PORT: OnceLock<u16> = OnceLock::new();
static SILENT_REFRESH_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));
static SILENT_REFRESH_WAITER: Lazy<Mutex<Option<oneshot::Sender<SpotifyCapturePayload>>>> =
    Lazy::new(|| Mutex::new(None));
static SILENT_REFRESH_FAILED_TOKEN: Lazy<std::sync::Mutex<Option<String>>> =
    Lazy::new(|| std::sync::Mutex::new(None));

pub fn init_runtime(app: AppHandle, proxy_port: u16) {
    let _ = APP_HANDLE.set(app);
    let _ = PROXY_PORT.set(proxy_port);
}

static SPOTIFY_URL_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?i)(?:open\.spotify\.com/(?:embed/|intl-[a-z-]+/)?|spotify:)(playlist|album|track|artist)[/:]([A-Za-z0-9]{22})",
    )
    .expect("valid spotify url regex")
});

static NEXT_DATA_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"(?s)<script\s+id="__NEXT_DATA__"\s+type="application/json"[^>]*>(.*?)</script>"#)
        .expect("valid NEXT_DATA regex")
});

static TRACK_URI_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"spotify:track:([A-Za-z0-9]{22})").expect("valid track uri regex"));

static HTML_TAG_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"<[^>]+>").expect("valid html tag regex"));

static JS_BUNDLE_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"https://open\.spotifycdn\.com/cdn/build/web-player/[A-Za-z0-9._-]+\.js"#)
        .expect("valid js bundle regex")
});

static GRAPHQL_HASH_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"["']([A-Za-z0-9_]+)["']\s*,\s*["'](?:query|mutation)["']\s*,\s*["']([0-9a-f]{64})["']"#)
        .expect("valid graphql hash regex")
});

#[derive(Debug, Clone, Deserialize)]
pub struct SpotifyCapturePayload {
    pub access_token: String,
    #[serde(default)]
    pub client_token: Option<String>,
    #[serde(default)]
    pub expires_at_ms: Option<i64>,
    #[serde(default)]
    pub sp_dc: Option<String>,
}

fn clean_nbsp(s: &str) -> String {
    s.replace('\u{00a0}', " ").trim().to_string()
}

fn strip_html_tags(s: &str) -> String {
    let stripped = HTML_TAG_RE.replace_all(s, "");
    clean_nbsp(
        &stripped
            .replace("&amp;", "&")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&lt;", "<")
            .replace("&gt;", ">"),
    )
}

/// Picks a crisp 640px HiDPI cover image (500..=800px), falling back to largest width or first URL.
fn pick_spotify_image(sources: Option<&Value>) -> String {
    let Some(arr) = sources.and_then(|v| v.as_array()) else {
        return String::new();
    };
    if arr.is_empty() {
        return String::new();
    }

    // Prefer crisp ~640px HiDPI image (500..=800) if available
    if let Some(best_640) = arr
        .iter()
        .filter_map(|s| {
            let url = s.get("url")?.as_str()?.trim();
            if url.is_empty() {
                return None;
            }
            let w = s
                .get("width")
                .or_else(|| s.get("maxWidth"))
                .and_then(|v| v.as_i64())?;
            if (500..=800).contains(&w) {
                Some((w, url))
            } else {
                None
            }
        })
        .max_by_key(|(w, _)| *w)
    {
        return best_640.1.to_string();
    }

    // Otherwise largest width overall, or first valid URL
    if let Some((_, url)) = arr
        .iter()
        .filter_map(|s| {
            let url = s.get("url")?.as_str()?.trim();
            if url.is_empty() {
                return None;
            }
            let w = s
                .get("width")
                .or_else(|| s.get("maxWidth"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            Some((w, url))
        })
        .max_by_key(|(w, _)| *w)
    {
        return url.to_string();
    }

    String::new()
}

fn extract_embed_artwork(entity: &Value) -> String {
    let via_visual = pick_spotify_image(entity.pointer("/visualIdentity/image"));
    if !via_visual.is_empty() {
        return via_visual;
    }
    pick_spotify_image(entity.pointer("/coverArt/sources"))
}

fn extract_iso_date(entity: &Value) -> Option<String> {
    let iso = entity
        .pointer("/releaseDate/isoString")
        .and_then(|v| v.as_str())?;
    let trimmed = iso.trim();
    if trimmed.len() >= 10 {
        Some(trimmed[..10].to_string())
    } else if !trimmed.is_empty() {
        Some(trimmed.to_string())
    } else {
        None
    }
}

// ─── Pathfinder v2 GraphQL Client + Dynamic Hash Self-Healing ─────────────────

async fn scrape_fresh_pathfinder_hashes(http: &Client) -> usize {
    tracing::info!("[Spotify] Scraping fresh Pathfinder v2 persisted query hashes from open.spotify.com");
    let html = match http
        .get("https://open.spotify.com/")
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
    {
        Ok(r) => r.text().await.unwrap_or_default(),
        Err(e) => {
            tracing::warn!("[Spotify] Failed to fetch open.spotify.com for hash scrape: {e}");
            return 0;
        }
    };

    let mut urls: Vec<String> = Vec::new();
    let mut seen = HashSet::new();
    for m in JS_BUNDLE_RE.find_iter(&html) {
        let u = m.as_str().to_string();
        if seen.insert(u.clone()) {
            urls.push(u);
        }
    }

    let mut discovered: HashMap<String, String> = HashMap::new();
    for js_url in urls.into_iter().take(8) {
        if let Ok(resp) = http.get(&js_url).header("User-Agent", BROWSER_UA).send().await {
            if let Ok(body) = resp.text().await {
                for cap in GRAPHQL_HASH_RE.captures_iter(&body) {
                    if let (Some(op), Some(h)) = (cap.get(1), cap.get(2)) {
                        discovered.insert(op.as_str().to_string(), h.as_str().to_string());
                    }
                }
            }
        }
    }

    let count = discovered.len();
    if count > 0 {
        let mut cache = DYNAMIC_HASHES.write().await;
        for (k, v) in discovered {
            cache.insert(k, v);
        }
        tracing::info!("[Spotify] Scraped {} fresh Pathfinder v2 operation hashes", count);
    }
    count
}

async fn pathfinder_post_once(
    http: &Client,
    access_token: &str,
    client_token: Option<&str>,
    operation_name: &str,
    hash: &str,
    variables: &Value,
) -> Result<Value, String> {
    let payload = json!({
        "variables": variables,
        "operationName": operation_name,
        "extensions": {
            "persistedQuery": {
                "version": 1,
                "sha256Hash": hash
            }
        }
    });

    let mut req = http
        .post(PATHFINDER_URL)
        .bearer_auth(access_token)
        .header("app-platform", "WebPlayer")
        .header("Origin", "https://open.spotify.com")
        .header("Referer", "https://open.spotify.com/")
        .header("User-Agent", BROWSER_UA)
        .header("Accept", "application/json");

    if let Some(ct) = client_token {
        if !ct.trim().is_empty() {
            req = req.header("client-token", ct.trim());
        }
    }

    let resp = req
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Pathfinder {operation_name} request failed: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Pathfinder {operation_name} HTTP {}: {}",
            status,
            text.chars().take(200).collect::<String>()
        ));
    }

    resp.json::<Value>()
        .await
        .map_err(|e| format!("Pathfinder {operation_name} JSON decode failed: {e}"))
}

fn is_persisted_query_not_found(val: &Value) -> bool {
    val.get("errors")
        .and_then(|v| v.as_array())
        .map(|errs| {
            errs.iter().any(|e| {
                let msg = e.get("message").and_then(|m| m.as_str()).unwrap_or("");
                let code = e
                    .pointer("/extensions/code")
                    .and_then(|c| c.as_str())
                    .unwrap_or("");
                msg.contains("PersistedQueryNotFound") || code == "PERSISTED_QUERY_NOT_FOUND"
            })
        })
        .unwrap_or(false)
}

async fn pathfinder_query(
    db: &Database,
    http: &Client,
    operation_name: &str,
    default_hash: &str,
    variables: Value,
) -> Result<Value, String> {
    let mut token = ensure_fresh_spotify_token(db, http, false).await?;
    let mut client_token = db.get_setting(KEY_CLIENT_TOKEN)?.filter(|s| !s.is_empty());

    let active_hash = {
        let cache = DYNAMIC_HASHES.read().await;
        cache
            .get(operation_name)
            .cloned()
            .unwrap_or_else(|| default_hash.to_string())
    };

    let data = match pathfinder_post_once(
        http,
        &token,
        client_token.as_deref(),
        operation_name,
        &active_hash,
        &variables,
    )
    .await
    {
        Ok(v) => v,
        Err(err) if err.contains("HTTP 401") => {
            tracing::warn!(
                "[Spotify] Pathfinder '{}' returned 401; forcing silent token refresh & retrying once",
                operation_name
            );
            token = ensure_fresh_spotify_token_after_401(db, http, &token).await?;
            client_token = db.get_setting(KEY_CLIENT_TOKEN)?.filter(|s| !s.is_empty());
            pathfinder_post_once(
                http,
                &token,
                client_token.as_deref(),
                operation_name,
                &active_hash,
                &variables,
            )
            .await?
        }
        Err(err) => return Err(err),
    };

    if is_persisted_query_not_found(&data) {
        tracing::warn!(
            "[Spotify] PersistedQueryNotFound for '{}'; refreshing hashes dynamically",
            operation_name
        );
        if scrape_fresh_pathfinder_hashes(http).await > 0 {
            let fresh_hash = DYNAMIC_HASHES
                .read()
                .await
                .get(operation_name)
                .cloned();
            if let Some(fh) = fresh_hash {
                return pathfinder_post_once(
                    http,
                    &token,
                    client_token.as_deref(),
                    operation_name,
                    &fh,
                    &variables,
                )
                .await;
            }
        }
    }

    Ok(data)
}

fn has_web_client_token(db: &Database) -> bool {
    db.get_setting(KEY_CLIENT_TOKEN)
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
}

// ─── Pathfinder v2 Entity & Track Parsers ─────────────────────────────────────

fn extract_artists_from_pathfinder(data: &Value) -> String {
    let from_node = |ptr: &str| -> Option<String> {
        let arr = data.pointer(ptr)?.as_array()?;
        let names: Vec<String> = arr
            .iter()
            .filter_map(|a| {
                a.pointer("/profile/name")
                    .or_else(|| a.get("name"))
                    .and_then(|n| n.as_str())
                    .map(clean_nbsp)
                    .filter(|s| !s.is_empty())
            })
            .collect();
        if names.is_empty() {
            None
        } else {
            Some(names.join(", "))
        }
    };

    from_node("/artists/items")
        .or_else(|| from_node("/albumOfTrack/artists/items"))
        .unwrap_or_else(|| "Unknown Artist".to_string())
}

fn parse_pathfinder_track(data: &Value, fallback_uri: Option<&str>) -> Option<Track> {
    let uri = data
        .get("uri")
        .and_then(|v| v.as_str())
        .or(fallback_uri)?;
    let sid = TRACK_URI_RE
        .captures(uri)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())?;

    let title = clean_nbsp(data.get("name").and_then(|v| v.as_str()).unwrap_or(""));
    if title.is_empty() {
        return None;
    }

    let artist = extract_artists_from_pathfinder(data);
    let album_obj = data.get("albumOfTrack");
    let album = clean_nbsp(
        album_obj
            .and_then(|a| a.get("name"))
            .and_then(|v| v.as_str())
            .unwrap_or(""),
    );
    let album_id = album_obj
        .and_then(|a| a.get("uri"))
        .and_then(|v| v.as_str())
        .and_then(|u| u.rsplit(':').next())
        .map(|s| s.to_string());

    let artwork_url = pick_spotify_image(data.pointer("/albumOfTrack/coverArt/sources"));

    let duration_ms = data
        .pointer("/duration/totalMilliseconds")
        .or_else(|| data.pointer("/trackDuration/totalMilliseconds"))
        .and_then(|v| v.as_i64())
        .unwrap_or(0);

    let release_date = data
        .pointer("/albumOfTrack/date/isoString")
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| if s.len() >= 10 { s[..10].to_string() } else { s.to_string() });

    let is_explicit = data
        .pointer("/contentRating/label")
        .and_then(|v| v.as_str())
        .map(|s| s.eq_ignore_ascii_case("EXPLICIT"))
        .unwrap_or(false);

    Some(Track {
        id: format!("spotify:{sid}"),
        source: "spotify".to_string(),
        title,
        artist,
        album,
        album_id,
        duration_ms,
        artwork_url,
        release_date,
        added_at: None,
        ytm_video_id: None,
        spotify_id: Some(sid),
        is_explicit,
        play_count_text: None,
    })
}

fn track_to_home_card(track: &Track) -> HomeCard {
    let uri = track
        .spotify_id
        .as_deref()
        .map(|sid| format!("spotify:track:{sid}"))
        .unwrap_or_else(|| track.id.clone());
    HomeCard {
        id: track.id.clone(),
        kind: "track".to_string(),
        source: "spotify".to_string(),
        title: track.title.clone(),
        subtitle: track.artist.clone(),
        artwork_url: track.artwork_url.clone(),
        uri,
        track: Some(track.clone()),
    }
}

fn extract_playlist_card_artwork(content: &Value) -> String {
    let via_images = pick_spotify_image(content.pointer("/images/items/0/sources"));
    if !via_images.is_empty() {
        return via_images;
    }
    let via_image = pick_spotify_image(content.pointer("/image/sources"));
    if !via_image.is_empty() {
        return via_image;
    }
    if let Some(attrs) = content.get("attributes").and_then(|v| v.as_array()) {
        for attr in attrs {
            if attr.get("key").and_then(|k| k.as_str()) == Some("image_url") {
                if let Some(val) = attr.get("value").and_then(|v| v.as_str()) {
                    if !val.is_empty() {
                        return val.to_string();
                    }
                }
            }
        }
    }
    String::new()
}

fn normalize_spotify_product(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_lowercase();
    match lower.as_str() {
        "open" | "free" => Some("Free".to_string()),
        "premium" => Some("Premium".to_string()),
        _ => {
            let mut chars = lower.chars();
            chars.next().map(|first| {
                let mut s = first.to_uppercase().to_string();
                s.push_str(chars.as_str());
                s
            })
        }
    }
}

fn parse_product_state_body(body: &str) -> Option<String> {
    if let Ok(json_val) = serde_json::from_str::<Value>(body) {
        for ptr in ["/product", "/type", "/catalogue", "/name"] {
            if let Some(s) = json_val.pointer(ptr).and_then(|v| v.as_str()) {
                if let Some(norm) = normalize_spotify_product(s) {
                    return Some(norm);
                }
            }
        }
    }
    // XML / key-value format from spclient product-state/v1/values
    let lower = body.to_lowercase();
    for key in ["key=\"catalogue\"", "key=\"type\"", "key=\"product\""] {
        if let Some(idx) = lower.find(key) {
            let rest = &lower[idx + key.len()..];
            if let Some(gt) = rest.find('>') {
                let after_gt = &rest[gt + 1..];
                if let Some(lt) = after_gt.find('<') {
                    let val = after_gt[..lt].trim();
                    if let Some(norm) = normalize_spotify_product(val) {
                        return Some(norm);
                    }
                }
            }
        }
    }
    None
}

pub async fn ensure_spotify_product_backfill(
    db: &Database,
    http: &Client,
) -> Option<String> {
    if let Ok(Some(existing)) = db.get_setting(KEY_PRODUCT) {
        if let Some(norm) = normalize_spotify_product(&existing) {
            if norm != existing {
                let _ = db.set_setting(KEY_PRODUCT, &norm);
            }
            return Some(norm);
        }
    }

    let token = ensure_valid_access_token(db, http).await.ok()?;
    let mut resolved: Option<String> = None;

    // 1. Primary: GET https://api.spotify.com/v1/me (regardless of has_web_client_token)
    if let Ok(resp) = http
        .get("https://api.spotify.com/v1/me")
        .bearer_auth(&token)
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(me) = resp.json::<Value>().await {
                if let Some(prod) = me
                    .get("product")
                    .and_then(|v| v.as_str())
                    .and_then(normalize_spotify_product)
                {
                    resolved = Some(prod);
                }
                if db
                    .get_setting(KEY_AVATAR_URL)
                    .ok()
                    .flatten()
                    .map(|s| s.trim().is_empty())
                    .unwrap_or(true)
                {
                    let img = pick_spotify_image(me.get("images"));
                    if !img.is_empty() {
                        let _ = db.set_setting(KEY_AVATAR_URL, &img);
                    }
                }
            }
        } else {
            tracing::debug!("[Spotify] /v1/me product lookup returned HTTP {}", resp.status());
        }
    }

    // 2. Fallback: GET https://spclient.wg.spotify.com/product-state/v1/values
    if resolved.is_none() {
        let mut req = http
            .get("https://spclient.wg.spotify.com/product-state/v1/values")
            .bearer_auth(&token)
            .header("Accept", "application/json")
            .header("User-Agent", BROWSER_UA);
        if let Ok(Some(ct)) = db.get_setting(KEY_CLIENT_TOKEN) {
            let ct = ct.trim();
            if !ct.is_empty() {
                req = req.header("client-token", ct);
            }
        }
        if let Ok(resp) = req.send().await {
            if resp.status().is_success() {
                if let Ok(body) = resp.text().await {
                    resolved = parse_product_state_body(&body);
                }
            }
        }
    }

    // 3. Fallback: Pathfinder accountAttributes (data.me.account.product)
    if resolved.is_none() {
        if let Ok(data) = pathfinder_query(
            db,
            http,
            "accountAttributes",
            HASH_ACCOUNT_ATTRIBUTES,
            json!({}),
        )
        .await
        {
            resolved = data
                .pointer("/data/me/account/product")
                .and_then(|v| v.as_str())
                .and_then(normalize_spotify_product)
                .or_else(|| {
                    data.pointer("/data/me/account/isPremium")
                        .and_then(|v| v.as_bool())
                        .map(|p| if p { "Premium" } else { "Free" }.to_string())
                });
        }
    }

    if let Some(ref prod) = resolved {
        let _ = db.set_setting(KEY_PRODUCT, prod);
        tracing::info!("[Spotify] Backfilled subscription tier: '{}'", prod);
    }
    resolved
}

async fn fetch_and_save_pathfinder_profile(
    db: &Database,
    http: &Client,
) -> Result<String, String> {
    let data = pathfinder_query(db, http, "profileAttributes", HASH_PROFILE_ATTRIBUTES, json!({}))
        .await?;

    let profile = data
        .pointer("/data/me/profile")
        .ok_or_else(|| "Pathfinder profileAttributes missing data.me.profile".to_string())?;

    let name = profile
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            profile
                .get("username")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .unwrap_or("Spotify User")
        .to_string();

    let _ = db.set_setting(KEY_DISPLAY_NAME, &name);

    let mut avatar = pick_spotify_image(profile.pointer("/avatar/sources"));
    if avatar.is_empty() {
        avatar = pick_spotify_image(profile.pointer("/avatarImage/sources"));
    }
    if avatar.is_empty() {
        avatar = profile
            .pointer("/avatar/url")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_default()
            .to_string();
    }
    if avatar.is_empty() {
        avatar = pick_spotify_image(profile.get("images"));
    }
    if !avatar.is_empty() {
        let _ = db.set_setting(KEY_AVATAR_URL, &avatar);
    }

    let mut product: Option<String> = profile
        .get("product")
        .and_then(|v| v.as_str())
        .or_else(|| profile.pointer("/subscription/plan").and_then(|v| v.as_str()))
        .or_else(|| profile.pointer("/subscription/tier").and_then(|v| v.as_str()))
        .or_else(|| data.pointer("/data/me/account/product").and_then(|v| v.as_str()))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if product.is_none() {
        if let Some(is_prem) = profile
            .get("isPremium")
            .and_then(|v| v.as_bool())
            .or_else(|| data.pointer("/data/me/account/isPremium").and_then(|v| v.as_bool()))
        {
            product = Some(if is_prem { "premium" } else { "free" }.to_string());
        }
    }

    if let Some(prod) = product.as_deref().and_then(normalize_spotify_product) {
        let _ = db.set_setting(KEY_PRODUCT, &prod);
        product = Some(prod);
    }

    // Backfill product tier (and avatar if missing) via /v1/me -> product-state -> accountAttributes
    let need_avatar = avatar.is_empty()
        && db
            .get_setting(KEY_AVATAR_URL)
            .ok()
            .flatten()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true);
    let need_product = product.is_none()
        && db
            .get_setting(KEY_PRODUCT)
            .ok()
            .flatten()
            .map(|s| s.trim().is_empty())
            .unwrap_or(true);
    if need_product || need_avatar {
        let _ = ensure_spotify_product_backfill(db, http).await;
    }

    tracing::info!("[Spotify] Pathfinder profile loaded as '{}'", name);
    Ok(name)
}

async fn fetch_pathfinder_liked_tracks(
    db: &Database,
    http: &Client,
    max_tracks: usize,
) -> Result<(Vec<Track>, usize), String> {
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    let mut offset = 0usize;
    let mut total_count = 0usize;

    while tracks.len() < max_tracks {
        let limit = 50usize.min(max_tracks - tracks.len());
        let data = pathfinder_query(
            db,
            http,
            "fetchLibraryTracks",
            HASH_FETCH_LIBRARY_TRACKS,
            json!({ "offset": offset, "limit": limit }),
        )
        .await?;

        let lib_tracks = match data.pointer("/data/me/library/tracks") {
            Some(v) => v,
            None => break,
        };
        if total_count == 0 {
            total_count = lib_tracks
                .get("totalCount")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as usize;
        }

        let Some(items) = lib_tracks.get("items").and_then(|v| v.as_array()) else {
            break;
        };
        if items.is_empty() {
            break;
        }

        for entry in items {
            let fallback_uri = entry.pointer("/track/_uri").and_then(|v| v.as_str());
            let added_iso = entry
                .pointer("/addedAt/isoString")
                .and_then(|v| v.as_str())
                .map(|s| s.get(0..10).unwrap_or(s).to_string());
            if let Some(track_data) = entry.pointer("/track/data") {
                if let Some(mut track) = parse_pathfinder_track(track_data, fallback_uri) {
                    track.added_at = added_iso;
                    if seen.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
            }
        }

        offset += items.len();
        if total_count > 0 && offset >= total_count {
            break;
        }
    }

    Ok((tracks, total_count))
}

async fn fetch_pathfinder_playlist(
    db: &Database,
    http: &Client,
    playlist_id: &str,
    max_tracks: usize,
) -> Result<Playlist, String> {
    let uri = format!("spotify:playlist:{playlist_id}");
    let mut name = String::new();
    let mut description = String::new();
    let mut artwork_url = String::new();
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    let mut offset = 0usize;
    let mut total_count = 0usize;

    while tracks.len() < max_tracks {
        let page_limit = 100usize.min(max_tracks - tracks.len());
        let data = pathfinder_query(
            db,
            http,
            "fetchPlaylist",
            HASH_FETCH_PLAYLIST,
            json!({
                "uri": uri,
                "offset": offset,
                "limit": page_limit,
                "enableWatchFeedEntrypoint": false
            }),
        )
        .await?;

        let pl = data
            .pointer("/data/playlistV2")
            .ok_or_else(|| format!("Pathfinder fetchPlaylist missing playlistV2 for {playlist_id}"))?;

        if offset == 0 {
            name = clean_nbsp(pl.get("name").and_then(|v| v.as_str()).unwrap_or(""));
            description = strip_html_tags(
                pl.get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or(""),
            );
            artwork_url = extract_playlist_card_artwork(pl);
            total_count = pl
                .pointer("/content/totalCount")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as usize;
        }

        let Some(items) = pl.pointer("/content/items").and_then(|v| v.as_array()) else {
            break;
        };
        if items.is_empty() {
            break;
        }

        for entry in items {
            let Some(item_data) = entry.pointer("/itemV2/data") else {
                continue;
            };
            let typename = item_data
                .get("__typename")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if !typename.is_empty() && typename != "Track" {
                continue;
            }
            let added_iso = entry
                .pointer("/addedAt/isoString")
                .and_then(|v| v.as_str())
                .map(|s| s.get(0..10).unwrap_or(s).to_string());
            if let Some(mut track) = parse_pathfinder_track(item_data, None) {
                track.added_at = added_iso;
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                }
            }
        }

        offset += items.len();
        if total_count > 0 && offset >= total_count {
            break;
        }
        if items.len() < page_limit {
            break;
        }
    }

    if artwork_url.is_empty() {
        if let Some(first) = tracks.first() {
            artwork_url = first.artwork_url.clone();
        }
    }

    let track_count = tracks.len();
    Ok(Playlist {
        id: format!("spotify:playlist:{playlist_id}"),
        name: if name.is_empty() {
            "Spotify Playlist".to_string()
        } else {
            name
        },
        description,
        source: "spotify".to_string(),
        source_url: Some(format!("https://open.spotify.com/playlist/{playlist_id}")),
        artwork_url,
        track_count,
        tracks,
        created_at: Utc::now().to_rfc3339(),
    })
}

// ─── Normal Spotify WebView Login (Zero Developer Client ID!) ─────────────────

fn build_spotify_capture_script(proxy_port: u16) -> String {
    format!(
        r#"(function() {{
  if (window.location.hostname !== 'open.spotify.com') return;
  if (window.__aetherSpotifyHooked) return;
  window.__aetherSpotifyHooked = true;

  const CAPTURE_URL = 'http://127.0.0.1:{proxy_port}/auth/spotify-capture';
  const origFetch = window.fetch.bind(window);
  let lastKey = '';
  let latestClientToken = null;
  let pendingCapture = null;

  function flushCapture(token, clientToken, expiresAtMs) {{
    if (!token || typeof token !== 'string' || token.length <= 40) return;
    const ct = clientToken || latestClientToken || null;
    const key = token + '|' + (ct || '');
    if (key === lastKey) return;
    lastKey = key;
    const body = JSON.stringify({{
      access_token: token,
      client_token: ct,
      expires_at_ms: typeof expiresAtMs === 'number' ? expiresAtMs : null
    }});
    origFetch(CAPTURE_URL, {{
      method: 'POST',
      headers: {{ 'Content-Type': 'application/json' }},
      body
    }}).catch(function() {{}});
  }}

  function onClientToken(ct) {{
    if (!ct || typeof ct !== 'string') return;
    const trimmed = ct.trim();
    if (!trimmed) return;
    latestClientToken = trimmed;
    if (pendingCapture) {{
      const pc = pendingCapture;
      pendingCapture = null;
      clearTimeout(pc.timer);
      flushCapture(pc.token, latestClientToken, pc.expiresAtMs);
    }}
  }}

  function sendCapture(token, clientToken, expiresAtMs) {{
    if (!token || typeof token !== 'string' || token.length <= 40) return;
    const ct = clientToken || latestClientToken || null;
    if (ct) {{
      if (pendingCapture) {{
        clearTimeout(pendingCapture.timer);
        pendingCapture = null;
      }}
      flushCapture(token, ct, expiresAtMs);
      return;
    }}
    const key = token + '|';
    if (key === lastKey) return;
    if (pendingCapture) {{
      clearTimeout(pendingCapture.timer);
      const prevExp = pendingCapture.expiresAtMs;
      pendingCapture = null;
      if (expiresAtMs == null && typeof prevExp === 'number') {{
        expiresAtMs = prevExp;
      }}
    }}
    const capturedExp = typeof expiresAtMs === 'number' ? expiresAtMs : null;
    const timer = setTimeout(function() {{
      if (pendingCapture && pendingCapture.token === token) {{
        pendingCapture = null;
      }}
      flushCapture(token, latestClientToken, capturedExp);
    }}, 600);
    pendingCapture = {{ token: token, expiresAtMs: capturedExp, timer: timer }};
  }}

  function inspectHeaders(hdrs) {{
    if (!hdrs) return null;
    let auth = null;
    try {{
      if (hdrs instanceof Headers) {{
        auth = hdrs.get('authorization') || hdrs.get('Authorization');
        const ct = hdrs.get('client-token') || hdrs.get('Client-Token');
        if (ct) onClientToken(ct);
      }} else if (Array.isArray(hdrs)) {{
        for (const pair of hdrs) {{
          if (!Array.isArray(pair) || pair.length < 2) continue;
          const k = String(pair[0]).toLowerCase();
          if (k === 'authorization') auth = String(pair[1]);
          else if (k === 'client-token') onClientToken(String(pair[1]));
        }}
      }} else if (typeof hdrs === 'object') {{
        for (const k of Object.keys(hdrs)) {{
          const lk = k.toLowerCase();
          if (lk === 'authorization') auth = String(hdrs[k]);
          else if (lk === 'client-token') onClientToken(String(hdrs[k]));
        }}
      }}
    }} catch (_) {{}}
    if (auth && auth.startsWith('Bearer ')) {{
      return auth.slice(7).trim();
    }}
    return null;
  }}

  window.fetch = function(input, init) {{
    let urlStr = '';
    try {{
      urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (urlStr.includes('api.spotify.com') || urlStr.includes('api-partner.spotify.com')) {{
        const t1 = inspectHeaders(init && init.headers);
        const t2 = (input && typeof input === 'object' && input.headers) ? inspectHeaders(input.headers) : null;
        const tok = t1 || t2;
        if (tok) sendCapture(tok, latestClientToken, null);
      }}
    }} catch (_) {{}}

    const promise = origFetch(input, init);
    if (urlStr.includes('clienttoken.spotify.com')) {{
      promise.then(function(resp) {{
        try {{
          resp.clone().json().then(function(data) {{
            const ct = data && data.granted_token && data.granted_token.token;
            if (ct) onClientToken(ct);
          }}).catch(function() {{}});
        }} catch (_) {{}}
      }}).catch(function() {{}});
    }} else if (urlStr.includes('/api/token') || urlStr.includes('get_access_token')) {{
      promise.then(function(resp) {{
        try {{
          resp.clone().json().then(function(data) {{
            if (data && !data.isAnonymous && typeof data.accessToken === 'string' && data.accessToken.length > 40) {{
              sendCapture(data.accessToken, latestClientToken, data.accessTokenExpirationTimestampMs || null);
            }}
          }}).catch(function() {{}});
        }} catch (_) {{}}
      }}).catch(function() {{}});
    }}
    return promise;
  }};

  const origOpen = XMLHttpRequest.prototype.open;
  const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function(method, url) {{
    this.__aetherUrl = typeof url === 'string' ? url : '';
    if (this.__aetherUrl.includes('clienttoken.spotify.com') && !this.__aetherCtHooked) {{
      this.__aetherCtHooked = true;
      this.addEventListener('load', function() {{
        try {{
          const data = JSON.parse(this.responseText);
          const ct = data && data.granted_token && data.granted_token.token;
          if (ct) onClientToken(ct);
        }} catch (_) {{}}
      }});
    }}
    return origOpen.apply(this, arguments);
  }};
  XMLHttpRequest.prototype.setRequestHeader = function(name, value) {{
    try {{
      const lname = String(name).toLowerCase();
      if (lname === 'client-token' && value) {{
        onClientToken(String(value));
      }} else if (lname === 'authorization' && typeof value === 'string' && value.startsWith('Bearer ')) {{
        const u = this.__aetherUrl || '';
        if (u.includes('api.spotify.com') || u.includes('api-partner.spotify.com')) {{
          sendCapture(value.slice(7).trim(), latestClientToken, null);
        }}
      }}
    }} catch (_) {{}}
    return origSetHeader.apply(this, arguments);
  }};
}})();"#
    )
}

#[cfg(target_os = "android")]
pub fn spotify_login_window(_app: &AppHandle, _proxy_port: u16) -> Result<(), String> {
    Err("Not supported on Android".to_string())
}

#[cfg(not(target_os = "android"))]
pub fn spotify_login_window(app: &AppHandle, proxy_port: u16) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("auth-spotify") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    let login_url: Url = SPOTIFY_LOGIN_URL
        .parse()
        .map_err(|e| format!("Invalid Spotify login URL: {e}"))?;

    let init_script = build_spotify_capture_script(proxy_port);

    WebviewWindowBuilder::new(app, "auth-spotify", WebviewUrl::External(login_url))
        .title("Sign in to Spotify")
        .inner_size(520.0, 740.0)
        .center()
        .decorations(true)
        .initialization_script(&init_script)
        .build()
        .map_err(|e| format!("Failed to open Spotify sign-in window: {e}"))?;

    tracing::info!(
        "[Spotify] Opened Spotify web sign-in window (capture proxy port={})",
        proxy_port
    );
    Ok(())
}

pub async fn complete_webview_login(
    app: Option<AppHandle>,
    db: Arc<Database>,
    http: Client,
    payload: SpotifyCapturePayload,
) -> Result<(), String> {
    let token = payload.access_token.trim().to_string();
    if token.len() <= 40 {
        return Err("Captured Spotify token is too short".to_string());
    }

    {
        let failed_guard = SILENT_REFRESH_FAILED_TOKEN
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if failed_guard.as_deref() == Some(token.as_str()) {
            tracing::info!(
                "[Spotify] Ignoring captured token matching active failed_token while hidden refresh awaits a fresh token"
            );
            return Ok(());
        }
    }

    let expires_at = match payload.expires_at_ms {
        Some(ms) if ms > 0 => (ms / 1000).saturating_sub(60),
        _ => Utc::now().timestamp() + 3500,
    };

    db.set_setting(KEY_ACCESS_TOKEN, &token)?;
    db.set_setting(KEY_EXPIRES_AT, &expires_at.to_string())?;
    if let Some(ref ct) = payload.client_token {
        if !ct.trim().is_empty() {
            let _ = db.set_setting(KEY_CLIENT_TOKEN, ct.trim());
        }
    }
    if let Some(ref sp_dc) = payload.sp_dc {
        if !sp_dc.trim().is_empty() {
            let _ = db.set_setting(KEY_SP_DC, sp_dc.trim());
        }
    }

    // Grab sp_dc cookie from WebView2 if auth-spotify or spotify-silent-refresh window is open, then close cleanly
    #[cfg(not(target_os = "android"))]
    if let Some(ref app_handle) = app {
        for label in ["auth-spotify", "spotify-silent-refresh"] {
            if let Some(win) = app_handle.get_webview_window(label) {
                if let Ok(sp_url) = "https://open.spotify.com".parse::<Url>() {
                    if let Ok(cookies) = win.cookies_for_url(sp_url) {
                        for c in cookies {
                            if c.name() == "sp_dc" && !c.value().is_empty() {
                                let _ = db.set_setting(KEY_SP_DC, c.value());
                                break;
                            }
                        }
                    }
                }
                let _ = win.close();
            }
        }
    }

    // If a background silent-refresh waiter is listening, resolve it immediately!
    let was_silent_refresh = {
        let mut guard = SILENT_REFRESH_WAITER.lock().await;
        if let Some(tx) = guard.take() {
            let _ = tx.send(payload.clone());
            true
        } else {
            false
        }
    };
    if was_silent_refresh {
        tracing::info!("[Spotify] Silent hidden-WebView refresh captured fresh token + client-token");
        return Ok(());
    }

    // Fetch real profile via Pathfinder v2 GraphQL first (avoids /v1/me HTTP 429!)
    if let Err(pf_err) = fetch_and_save_pathfinder_profile(&db, &http).await {
        tracing::warn!("[Spotify] Pathfinder profileAttributes failed ({pf_err})");
        if let Ok(resp) = http
            .get("https://api.spotify.com/v1/me")
            .bearer_auth(&token)
            .header("User-Agent", BROWSER_UA)
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(me) = resp.json::<Value>().await {
                    let name = me
                        .get("display_name")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .or_else(|| me.get("id").and_then(|v| v.as_str()))
                        .unwrap_or("Spotify User")
                        .to_string();
                    let _ = db.set_setting(KEY_DISPLAY_NAME, &name);
                    if let Some(prod) = me
                        .get("product")
                        .and_then(|v| v.as_str())
                        .and_then(normalize_spotify_product)
                    {
                        let _ = db.set_setting(KEY_PRODUCT, &prod);
                    }
                    let avatar = pick_spotify_image(me.get("images"));
                    if !avatar.is_empty() {
                        let _ = db.set_setting(KEY_AVATAR_URL, &avatar);
                    }
                }
            }
        }
        let _ = ensure_spotify_product_backfill(&db, &http).await;
    }

    if let Some(ref app_handle) = app {
        let _ = app_handle.emit(
            "aether://auth-updated",
            json!({ "provider": "spotify", "connected": true }),
        );
    }

    Ok(())
}

// ─── Personalized Spotify Home Feed & Search (Pathfinder v2) ──────────────────

static HOME_INFLIGHT_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));
static HOME_CACHE: Lazy<RwLock<Option<(Vec<HomeSection>, std::time::Instant)>>> =
    Lazy::new(|| RwLock::new(None));

pub async fn spotify_home(db: &Database, http: &Client) -> Result<Vec<HomeSection>, String> {
    if let Some((ref cached, ts)) = *HOME_CACHE.read().await {
        if ts.elapsed() < Duration::from_secs(15) {
            return Ok(cached.clone());
        }
    }
    let _guard = HOME_INFLIGHT_LOCK.lock().await;
    if let Some((ref cached, ts)) = *HOME_CACHE.read().await {
        if ts.elapsed() < Duration::from_secs(15) {
            return Ok(cached.clone());
        }
    }
    let sections = spotify_home_inner(db, http).await?;
    if !sections.is_empty() {
        *HOME_CACHE.write().await = Some((sections.clone(), std::time::Instant::now()));
    }
    Ok(sections)
}

async fn spotify_home_inner(db: &Database, http: &Client) -> Result<Vec<HomeSection>, String> {
    if ensure_valid_access_token(db, http).await.is_err() {
        return Ok(Vec::new());
    }

    tracing::info!("[Spotify] Fetching personalized home shelves via Pathfinder v2");

    let home_vars = json!({
        "timeZone": "Africa/Cairo",
        "sp_t": "",
        "facet": "",
        "sectionItemsLimit": 12,
        "homeEndUserIntegration": "INTEGRATION_WEB_PLAYER",
        "includeHomeChapterVideoCards": false,
        "includeEpisodeContentRatingsV2": false
    });

    let (home_res, liked_res) = tokio::join!(
        pathfinder_query(db, http, "home", HASH_HOME, home_vars),
        fetch_pathfinder_liked_tracks(db, http, 20),
    );

    let mut sections: Vec<HomeSection> = Vec::new();

    // Top playable shelf: Liked on Spotify (tracks + mirrored cards)
    if let Ok((liked_tracks, _total)) = liked_res {
        if !liked_tracks.is_empty() {
            let cards: Vec<HomeCard> = liked_tracks.iter().map(track_to_home_card).collect();
            sections.push(HomeSection {
                title: "Liked on Spotify".to_string(),
                source: "spotify".to_string(),
                items: liked_tracks,
                cards,
            });
        }
    } else if let Err(e) = liked_res {
        tracing::warn!("[Spotify] fetchLibraryTracks for Home failed: {e}");
    }

    // Personalized Pathfinder Home shelves (Made For You, Daily Mixes, Discover Weekly, Jump back in, Radios, Albums...)
    match home_res {
        Ok(data) => {
            if let Some(raw_sections) = data
                .pointer("/data/home/sectionContainer/sections/items")
                .and_then(|v| v.as_array())
            {
                let mut seen_titles = HashSet::new();
                seen_titles.insert("liked on spotify".to_string());

                for sec in raw_sections {
                    if sections.len() >= 18 {
                        break;
                    }
                    let sec_typename = sec
                        .pointer("/data/__typename")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let raw_title = sec
                        .pointer("/data/title/transformedLabel")
                        .or_else(|| sec.pointer("/data/title/text"))
                        .and_then(|v| v.as_str())
                        .map(clean_nbsp)
                        .unwrap_or_default();

                    let title = if !raw_title.is_empty() {
                        raw_title
                    } else if sec_typename == "HomeShortsSectionData" {
                        "Quick Picks".to_string()
                    } else {
                        continue;
                    };

                    let mut cards: Vec<HomeCard> = Vec::new();
                    let mut items: Vec<Track> = Vec::new();
                    let mut seen_uris = HashSet::new();

                    if let Some(sec_items) = sec
                        .pointer("/sectionItems/items")
                        .and_then(|v| v.as_array())
                    {
                        for item in sec_items {
                            let uri = item
                                .get("uri")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .to_string();
                            let Some(content) = item.pointer("/content/data") else {
                                continue;
                            };
                            let typename = content
                                .get("__typename")
                                .and_then(|v| v.as_str())
                                .unwrap_or("");

                            if uri.is_empty() || !seen_uris.insert(uri.clone()) {
                                continue;
                            }

                            match typename {
                                "Playlist" => {
                                    let name = clean_nbsp(
                                        content
                                            .get("name")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or(""),
                                    );
                                    if name.is_empty() {
                                        continue;
                                    }
                                    let desc = strip_html_tags(
                                        content
                                            .get("description")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or(""),
                                    );
                                    let subtitle = if desc.is_empty() {
                                        "Spotify Mix".to_string()
                                    } else {
                                        desc
                                    };
                                    let artwork_url = extract_playlist_card_artwork(content);
                                    cards.push(HomeCard {
                                        id: uri.clone(),
                                        kind: "playlist".to_string(),
                                        source: "spotify".to_string(),
                                        title: name,
                                        subtitle,
                                        artwork_url,
                                        uri,
                                        track: None,
                                    });
                                }
                                "Album" => {
                                    let name = clean_nbsp(
                                        content
                                            .get("name")
                                            .and_then(|v| v.as_str())
                                            .unwrap_or(""),
                                    );
                                    if name.is_empty() {
                                        continue;
                                    }
                                    let artist = extract_artists_from_pathfinder(content);
                                    let artwork_url =
                                        pick_spotify_image(content.pointer("/coverArt/sources"));
                                    cards.push(HomeCard {
                                        id: uri.clone(),
                                        kind: "album".to_string(),
                                        source: "spotify".to_string(),
                                        title: name,
                                        subtitle: artist,
                                        artwork_url,
                                        uri,
                                        track: None,
                                    });
                                }
                                "Track" => {
                                    if let Some(track) = parse_pathfinder_track(content, Some(&uri))
                                    {
                                        cards.push(track_to_home_card(&track));
                                        items.push(track);
                                    }
                                }
                                "Artist" => {
                                    let name = clean_nbsp(
                                        content
                                            .pointer("/profile/name")
                                            .or_else(|| content.get("name"))
                                            .and_then(|v| v.as_str())
                                            .unwrap_or(""),
                                    );
                                    if !name.is_empty() {
                                        let artwork_url = pick_spotify_image(
                                            content.pointer("/visuals/avatarImage/sources"),
                                        );
                                        cards.push(HomeCard {
                                            id: uri.clone(),
                                            kind: "artist".to_string(),
                                            source: "spotify".to_string(),
                                            title: name,
                                            subtitle: "Artist".to_string(),
                                            artwork_url,
                                            uri,
                                            track: None,
                                        });
                                    }
                                }
                                _ => {}
                            }
                        }
                    }

                    if !cards.is_empty() || !items.is_empty() {
                        if seen_titles.insert(title.to_ascii_lowercase()) {
                            sections.push(HomeSection {
                                title,
                                source: "spotify".to_string(),
                                items,
                                cards,
                            });
                        }
                    }
                }
            }
        }
        Err(e) => {
            tracing::warn!("[Spotify] Pathfinder home failed: {e}");
        }
    }

    let total_cards: usize = sections.iter().map(|s| s.cards.len()).sum();
    tracing::info!(
        "[Spotify] Pathfinder Home loaded {} sections ({} cards)",
        sections.len(),
        total_cards
    );
    Ok(sections)
}

fn has_spotify_credentials(db: &Database) -> bool {
    let has = |key: &str| -> bool {
        db.get_setting(key)
            .ok()
            .flatten()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
    };
    has(KEY_ACCESS_TOKEN) || has(KEY_SP_DC) || has(KEY_REFRESH_TOKEN)
}

pub async fn spotify_search(
    db: &Database,
    http: &Client,
    query: &str,
) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    if !has_spotify_credentials(db) {
        return Ok(Vec::new());
    }

    tracing::info!("[Spotify] Pathfinder searchTracks '{}'", trimmed);

    let vars = json!({
        "searchTerm": trimmed,
        "offset": 0,
        "limit": 20,
        "numberOfTopResults": 5,
        "includeAudiobooks": false,
        "includeArtistHasConcertsField": false,
        "includePreReleases": false,
        "includeAuthors": false
    });

    match pathfinder_query(db, http, "searchTracks", HASH_SEARCH_TRACKS, vars).await {
        Ok(data) => {
            let mut tracks = Vec::new();
            let mut seen = HashSet::new();

            if let Some(items) = data
                .pointer("/data/searchV2/tracksV2/items")
                .and_then(|v| v.as_array())
            {
                for entry in items {
                    let t_data = entry
                        .pointer("/item/data")
                        .or_else(|| entry.get("data"))
                        .or_else(|| entry.get("item"));
                    if let Some(t_data) = t_data {
                        if let Some(track) = parse_pathfinder_track(t_data, None) {
                            if seen.insert(track.id.clone()) {
                                tracks.push(track);
                            }
                        }
                    }
                }
            }

            if !tracks.is_empty() {
                tracing::info!(
                    "[Spotify] Pathfinder searchTracks '{}' returned {} tracks",
                    trimmed,
                    tracks.len()
                );
                return Ok(tracks);
            }
            tracing::warn!(
                "[Spotify] Pathfinder searchTracks '{}' returned 0 tracks (keys={:?}); trying /v1/search fallback",
                trimmed,
                data.as_object().map(|m| m.keys().collect::<Vec<_>>())
            );
        }
        Err(e) => {
            tracing::warn!("[Spotify] Pathfinder searchTracks failed: {e}; trying /v1/search fallback");
        }
    }

    // Fallback to Spotify Web API /v1/search (works with both web Bearer + client-token and PKCE OAuth)
    if let Ok(token) = ensure_valid_access_token(db, http).await {
        let client_token = db.get_setting(KEY_CLIENT_TOKEN).ok().flatten();
        let url = format!(
            "https://api.spotify.com/v1/search?q={}&type=track&limit=20",
            urlencoding::encode(trimmed)
        );
        let mut req = http
            .get(&url)
            .bearer_auth(&token)
            .header("User-Agent", BROWSER_UA)
            .header("Accept", "application/json");
        if let Some(ref ct) = client_token {
            if !ct.trim().is_empty() {
                req = req
                    .header("client-token", ct.trim())
                    .header("app-platform", "WebPlayer");
            }
        }
        match req.send().await {
            Ok(resp) if resp.status().is_success() => {
                if let Ok(json) = resp.json::<Value>().await {
                    let mut tracks = Vec::new();
                    let mut seen = HashSet::new();
                    if let Some(items) = json.pointer("/tracks/items").and_then(|v| v.as_array()) {
                        for item in items {
                            if let Some(track) = parse_spotify_api_track(item) {
                                if seen.insert(track.id.clone()) {
                                    tracks.push(track);
                                }
                            }
                        }
                    }
                    tracing::info!(
                        "[Spotify] /v1/search '{}' returned {} tracks",
                        trimmed,
                        tracks.len()
                    );
                    return Ok(tracks);
                }
            }
            Ok(resp) => {
                tracing::warn!(
                    "[Spotify] /v1/search '{}' returned HTTP {}",
                    trimmed,
                    resp.status()
                );
            }
            Err(e) => {
                tracing::warn!("[Spotify] /v1/search '{}' request failed: {e}", trimmed);
            }
        }
    }

    Ok(Vec::new())
}

// ─── Rich Spotify Search (All / Songs / Playlists / Albums / Artists) ────────

fn parse_pathfinder_playlist_entity(data: &Value) -> Option<SpotifySearchEntity> {
    let uri = data.get("uri").and_then(|v| v.as_str())?.to_string();
    if !uri.starts_with("spotify:playlist:") {
        return None;
    }
    let title = clean_nbsp(data.get("name").and_then(|v| v.as_str()).unwrap_or(""));
    if title.is_empty() {
        return None;
    }
    let owner = data
        .pointer("/ownerV2/data/name")
        .or_else(|| data.pointer("/ownerV2/data/username"))
        .and_then(|v| v.as_str())
        .map(clean_nbsp)
        .unwrap_or_default();
    let desc = strip_html_tags(
        data.get("description")
            .and_then(|v| v.as_str())
            .unwrap_or(""),
    );
    let subtitle = if !owner.is_empty() {
        format!("By {owner}")
    } else if !desc.is_empty() {
        desc.clone()
    } else {
        "Spotify Playlist".to_string()
    };
    let artwork_url = extract_playlist_card_artwork(data);
    Some(SpotifySearchEntity {
        id: uri.clone(),
        kind: "playlist".to_string(),
        title,
        subtitle,
        description: if desc.is_empty() { None } else { Some(desc) },
        artwork_url,
        uri,
        release_year: None,
        track: None,
        source: Some("spotify".to_string()),
    })
}

fn parse_pathfinder_album_entity(data: &Value) -> Option<SpotifySearchEntity> {
    let uri = data.get("uri").and_then(|v| v.as_str())?.to_string();
    if !uri.starts_with("spotify:album:") {
        return None;
    }
    let title = clean_nbsp(data.get("name").and_then(|v| v.as_str()).unwrap_or(""));
    if title.is_empty() {
        return None;
    }
    let artist = extract_artists_from_pathfinder(data);
    let release_year = data
        .pointer("/date/year")
        .and_then(|v| v.as_i64())
        .map(|y| y.to_string())
        .or_else(|| {
            data.pointer("/date/isoString")
                .and_then(|v| v.as_str())
                .and_then(|s| s.get(0..4))
                .map(|s| s.to_string())
        });
    let album_type = data
        .get("type")
        .and_then(|v| v.as_str())
        .map(|t| match t.to_ascii_uppercase().as_str() {
            "SINGLE" => "Single",
            "EP" => "EP",
            "COMPILATION" => "Compilation",
            _ => "Album",
        })
        .unwrap_or("Album");
    let subtitle = match (&release_year, artist.as_str()) {
        (Some(yr), a) if a != "Unknown Artist" && !a.is_empty() => format!("{yr} · {a}"),
        (None, a) if a != "Unknown Artist" && !a.is_empty() => format!("{album_type} · {a}"),
        (Some(yr), _) => format!("{yr} · {album_type}"),
        _ => album_type.to_string(),
    };
    let artwork_url = pick_spotify_image(data.pointer("/coverArt/sources"));
    Some(SpotifySearchEntity {
        id: uri.clone(),
        kind: "album".to_string(),
        title,
        subtitle,
        description: Some(album_type.to_string()),
        artwork_url,
        uri,
        release_year,
        track: None,
        source: Some("spotify".to_string()),
    })
}

fn parse_pathfinder_artist_entity(data: &Value) -> Option<SpotifySearchEntity> {
    let uri = data.get("uri").and_then(|v| v.as_str())?.to_string();
    if !uri.starts_with("spotify:artist:") {
        return None;
    }
    let name = clean_nbsp(
        data.pointer("/profile/name")
            .or_else(|| data.get("name"))
            .and_then(|v| v.as_str())
            .unwrap_or(""),
    );
    if name.is_empty() {
        return None;
    }
    let artwork_url = pick_spotify_image(data.pointer("/visuals/avatarImage/sources"));
    Some(SpotifySearchEntity {
        id: uri.clone(),
        kind: "artist".to_string(),
        title: name,
        subtitle: "Artist".to_string(),
        description: None,
        artwork_url,
        uri,
        release_year: None,
        track: None,
        source: Some("spotify".to_string()),
    })
}

fn parse_pathfinder_search_entity(data: &Value) -> Option<SpotifySearchEntity> {
    let typename = data
        .get("__typename")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    match typename {
        "Playlist" => parse_pathfinder_playlist_entity(data),
        "Album" => parse_pathfinder_album_entity(data),
        "Artist" => parse_pathfinder_artist_entity(data),
        "Track" => {
            let t = parse_pathfinder_track(data, None)?;
            let uri = t
                .spotify_id
                .as_deref()
                .map(|sid| format!("spotify:track:{sid}"))
                .unwrap_or_else(|| t.id.clone());
            Some(SpotifySearchEntity {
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
                uri,
                release_year: t
                    .release_date
                    .as_deref()
                    .and_then(|d| d.get(0..4))
                    .map(|s| s.to_string()),
                track: Some(t),
                source: Some("spotify".to_string()),
            })
        }
        _ => None,
    }
}

pub async fn spotify_search_all(
    db: &Database,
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
    if !has_spotify_credentials(db) {
        return Ok(SpotifySearchResults {
            top_result: None,
            tracks: Vec::new(),
            playlists: Vec::new(),
            albums: Vec::new(),
            artists: Vec::new(),
        });
    }

    let norm_filter = filter.trim().to_ascii_lowercase();
    let (op_name, hash, limit) = match norm_filter.as_str() {
        "songs" | "tracks" => ("searchTracks", HASH_SEARCH_TRACKS, 25),
        "playlists" => ("searchPlaylists", HASH_SEARCH_PLAYLISTS, 24),
        "albums" => ("searchAlbums", HASH_SEARCH_ALBUMS, 24),
        "artists" => ("searchArtists", HASH_SEARCH_ARTISTS, 24),
        _ => ("searchDesktop", HASH_SEARCH_DESKTOP, 12),
    };

    tracing::info!(
        "[Spotify] Pathfinder {} '{}' (filter={})",
        op_name,
        trimmed,
        norm_filter
    );

    let vars = json!({
        "searchTerm": trimmed,
        "offset": 0,
        "limit": limit,
        "numberOfTopResults": 5,
        "includeAudiobooks": false,
        "includeArtistHasConcertsField": false,
        "includePreReleases": false,
        "includeAuthors": false
    });

    let data = pathfinder_query(db, http, op_name, hash, vars).await?;
    let sv2 = data.pointer("/data/searchV2").unwrap_or(&Value::Null);

    let mut top_result: Option<SpotifySearchEntity> = None;
    if let Some(top_items) = sv2
        .pointer("/topResultsV2/itemsV2")
        .and_then(|v| v.as_array())
    {
        for entry in top_items {
            if let Some(item_data) = entry.pointer("/item/data") {
                if let Some(ent) = parse_pathfinder_search_entity(item_data) {
                    top_result = Some(ent);
                    break;
                }
            }
        }
    }

    let mut tracks = Vec::new();
    let mut seen_tracks = HashSet::new();
    if let Some(items) = sv2.pointer("/tracksV2/items").and_then(|v| v.as_array()) {
        for entry in items {
            let t_data = entry
                .pointer("/item/data")
                .or_else(|| entry.get("data"))
                .or_else(|| entry.get("item"));
            if let Some(t_data) = t_data {
                if let Some(track) = parse_pathfinder_track(t_data, None) {
                    if seen_tracks.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                }
            }
        }
    }

    let mut playlists = Vec::new();
    let mut seen_playlists = HashSet::new();
    if let Some(items) = sv2.pointer("/playlists/items").and_then(|v| v.as_array()) {
        for entry in items {
            if let Some(p_data) = entry.get("data").or_else(|| entry.pointer("/item/data")) {
                if let Some(ent) = parse_pathfinder_playlist_entity(p_data) {
                    if seen_playlists.insert(ent.uri.clone()) {
                        playlists.push(ent);
                    }
                }
            }
        }
    }

    let mut albums = Vec::new();
    let mut seen_albums = HashSet::new();
    if let Some(items) = sv2.pointer("/albumsV2/items").and_then(|v| v.as_array()) {
        for entry in items {
            if let Some(a_data) = entry.get("data").or_else(|| entry.pointer("/item/data")) {
                if let Some(ent) = parse_pathfinder_album_entity(a_data) {
                    if seen_albums.insert(ent.uri.clone()) {
                        albums.push(ent);
                    }
                }
            }
        }
    }

    let mut artists = Vec::new();
    let mut seen_artists = HashSet::new();
    if let Some(items) = sv2.pointer("/artists/items").and_then(|v| v.as_array()) {
        for entry in items {
            if let Some(ar_data) = entry.get("data").or_else(|| entry.pointer("/item/data")) {
                if let Some(ent) = parse_pathfinder_artist_entity(ar_data) {
                    if seen_artists.insert(ent.uri.clone()) {
                        artists.push(ent);
                    }
                }
            }
        }
    }

    tracing::info!(
        "[Spotify] Pathfinder {} '{}' -> tracks={} playlists={} albums={} artists={}",
        op_name,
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

async fn fetch_pathfinder_album(
    db: &Database,
    http: &Client,
    album_id: &str,
) -> Result<Playlist, String> {
    let uri = format!("spotify:album:{album_id}");
    let data = pathfinder_query(
        db,
        http,
        "getAlbum",
        HASH_GET_ALBUM,
        json!({
            "uri": uri,
            "locale": "",
            "offset": 0,
            "limit": 100
        }),
    )
    .await?;

    let album = data
        .pointer("/data/albumUnion")
        .ok_or_else(|| format!("Pathfinder getAlbum missing albumUnion for {album_id}"))?;

    let name = clean_nbsp(album.get("name").and_then(|v| v.as_str()).unwrap_or(""));
    let album_artist = extract_artists_from_pathfinder(album);
    let artwork_url = pick_spotify_image(album.pointer("/coverArt/sources"));
    let release_date = album
        .pointer("/date/isoString")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.get(0..10).unwrap_or(s).to_string());
    let label = clean_nbsp(album.get("label").and_then(|v| v.as_str()).unwrap_or(""));
    let album_type = album
        .get("type")
        .and_then(|v| v.as_str())
        .map(|t| match t.to_ascii_uppercase().as_str() {
            "SINGLE" => "Single",
            "EP" => "EP",
            "COMPILATION" => "Compilation",
            _ => "Album",
        })
        .unwrap_or("Album");

    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    let raw_items = album
        .pointer("/tracksV2/items")
        .or_else(|| album.pointer("/tracks/items"))
        .and_then(|v| v.as_array());

    if let Some(items) = raw_items {
        for entry in items {
            let Some(t_data) = entry.get("track") else {
                continue;
            };
            let Some(t_uri) = t_data.get("uri").and_then(|v| v.as_str()) else {
                continue;
            };
            let Some(sid) = TRACK_URI_RE
                .captures(t_uri)
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().to_string())
            else {
                continue;
            };
            let title = clean_nbsp(t_data.get("name").and_then(|v| v.as_str()).unwrap_or(""));
            if title.is_empty() {
                continue;
            }
            let artist_str = extract_artists_from_pathfinder(t_data);
            let artist = if artist_str == "Unknown Artist" && album_artist != "Unknown Artist" {
                album_artist.clone()
            } else {
                artist_str
            };
            let duration_ms = t_data
                .pointer("/duration/totalMilliseconds")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let is_explicit = t_data
                .pointer("/contentRating/label")
                .and_then(|v| v.as_str())
                .map(|s| s.eq_ignore_ascii_case("EXPLICIT"))
                .unwrap_or(false);
            let play_count_text = t_data
                .get("playcount")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            let track = Track {
                id: format!("spotify:{sid}"),
                source: "spotify".to_string(),
                title,
                artist,
                album: name.clone(),
                album_id: Some(album_id.to_string()),
                duration_ms,
                artwork_url: artwork_url.clone(),
                release_date: release_date.clone(),
                added_at: None,
                ytm_video_id: None,
                spotify_id: Some(sid),
                is_explicit,
                play_count_text,
            };
            if seen.insert(track.id.clone()) {
                tracks.push(track);
            }
        }
    }

    let description = match (&release_date, label.as_str()) {
        (Some(d), l) if !l.is_empty() => format!("{album_type} by {album_artist} · {d} · {l}"),
        (Some(d), _) => format!("{album_type} by {album_artist} · {d}"),
        _ => format!("{album_type} by {album_artist}"),
    };

    let track_count = tracks.len();
    Ok(Playlist {
        id: format!("spotify:album:{album_id}"),
        name: if name.is_empty() {
            "Spotify Album".to_string()
        } else {
            name
        },
        description,
        source: "spotify".to_string(),
        source_url: Some(format!("https://open.spotify.com/album/{album_id}")),
        artwork_url,
        track_count,
        tracks,
        created_at: Utc::now().to_rfc3339(),
    })
}

pub async fn spotify_get_artist(
    db: &Database,
    http: &Client,
    uri: &str,
) -> Result<SpotifyArtistDetail, String> {
    let trimmed = uri.trim();
    let artist_id = if let Some(caps) = SPOTIFY_URL_RE.captures(trimmed) {
        caps.get(2).map(|m| m.as_str().to_string()).unwrap_or_default()
    } else if trimmed.len() == 22 && trimmed.chars().all(|c| c.is_ascii_alphanumeric()) {
        trimmed.to_string()
    } else {
        return Err(format!("Invalid Spotify artist URI: '{trimmed}'"));
    };

    let canonical_uri = format!("spotify:artist:{artist_id}");
    tracing::info!("[Spotify] Loading artist overview for {}", canonical_uri);

    let data = pathfinder_query(
        db,
        http,
        "queryArtistOverview",
        HASH_ARTIST_OVERVIEW,
        json!({
            "uri": canonical_uri,
            "locale": "",
            "includePrerelease": false
        }),
    )
    .await?;

    let artist = data
        .pointer("/data/artistUnion")
        .ok_or_else(|| format!("Pathfinder queryArtistOverview missing artistUnion for {artist_id}"))?;

    let name = clean_nbsp(
        artist
            .pointer("/profile/name")
            .and_then(|v| v.as_str())
            .unwrap_or("Artist"),
    );
    let bio = strip_html_tags(
        artist
            .pointer("/profile/biography/text")
            .and_then(|v| v.as_str())
            .unwrap_or(""),
    );
    let followers = artist.pointer("/stats/followers").and_then(|v| v.as_i64());
    let monthly_listeners = artist
        .pointer("/stats/monthlyListeners")
        .and_then(|v| v.as_i64());

    let artwork_url = pick_spotify_image(artist.pointer("/visuals/avatarImage/sources"));
    let header_url = artist
        .pointer("/headerImage/data/sources")
        .and_then(|v| v.as_array())
        .and_then(|arr| {
            arr.iter()
                .max_by_key(|s| {
                    s.get("maxWidth")
                        .or_else(|| s.get("width"))
                        .and_then(|w| w.as_i64())
                        .unwrap_or(0)
                })
                .and_then(|s| s.get("url"))
                .and_then(|u| u.as_str())
                .map(|s| s.to_string())
        })
        .filter(|s| !s.is_empty());

    let mut top_tracks = Vec::new();
    let mut seen_tracks = HashSet::new();
    if let Some(items) = artist
        .pointer("/discography/topTracks/items")
        .and_then(|v| v.as_array())
    {
        for entry in items {
            let Some(t_data) = entry.get("track") else {
                continue;
            };
            let Some(t_uri) = t_data.get("uri").and_then(|v| v.as_str()) else {
                continue;
            };
            let Some(sid) = TRACK_URI_RE
                .captures(t_uri)
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().to_string())
            else {
                continue;
            };
            let title = clean_nbsp(t_data.get("name").and_then(|v| v.as_str()).unwrap_or(""));
            if title.is_empty() {
                continue;
            }
            let artist_str = extract_artists_from_pathfinder(t_data);
            let album_art = pick_spotify_image(t_data.pointer("/albumOfTrack/coverArt/sources"));
            let album_id = t_data
                .pointer("/albumOfTrack/uri")
                .and_then(|v| v.as_str())
                .and_then(|u| u.rsplit(':').next())
                .map(|s| s.to_string());
            let duration_ms = t_data
                .pointer("/duration/totalMilliseconds")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let is_explicit = t_data
                .pointer("/contentRating/label")
                .and_then(|v| v.as_str())
                .map(|s| s.eq_ignore_ascii_case("EXPLICIT"))
                .unwrap_or(false);
            let play_count_text = t_data
                .get("playcount")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            let track = Track {
                id: format!("spotify:{sid}"),
                source: "spotify".to_string(),
                title,
                artist: if artist_str == "Unknown Artist" {
                    name.clone()
                } else {
                    artist_str
                },
                album: String::new(),
                album_id,
                duration_ms,
                artwork_url: if album_art.is_empty() {
                    artwork_url.clone()
                } else {
                    album_art
                },
                release_date: None,
                added_at: None,
                ytm_video_id: None,
                spotify_id: Some(sid),
                is_explicit,
                play_count_text,
            };
            if seen_tracks.insert(track.id.clone()) {
                top_tracks.push(track);
            }
        }
    }

    let mut albums = Vec::new();
    let mut seen_albums = HashSet::new();
    for ptr in [
        "/discography/popularReleasesAlbums/items",
        "/discography/albums/items",
        "/discography/singles/items",
    ] {
        if let Some(items) = artist.pointer(ptr).and_then(|v| v.as_array()) {
            for entry in items {
                let candidate = entry
                    .pointer("/releases/items/0")
                    .unwrap_or(entry);
                if let Some(mut ent) = parse_pathfinder_album_entity(candidate) {
                    if ent.subtitle.is_empty() || ent.subtitle == "Album" {
                        ent.subtitle = ent
                            .release_year
                            .clone()
                            .unwrap_or_else(|| name.clone());
                    }
                    if seen_albums.insert(ent.uri.clone()) {
                        albums.push(ent);
                    }
                }
            }
        }
    }

    tracing::info!(
        "[Spotify] Loaded artist '{}' (top_tracks={}, albums={})",
        name,
        top_tracks.len(),
        albums.len()
    );

    Ok(SpotifyArtistDetail {
        id: artist_id,
        uri: canonical_uri,
        name,
        artwork_url,
        header_url,
        bio,
        followers,
        monthly_listeners,
        top_tracks,
        albums,
        source: Some("spotify".to_string()),
    })
}

pub async fn spotify_save_to_library(
    db: &Database,
    http: &Client,
    playlist: Playlist,
) -> Result<Playlist, String> {
    let saved = db.upsert_playlist_with_tracks(&playlist)?;

    // Also follow/save on Spotify via Pathfinder addToLibrary mutation when it's a Spotify playlist/album
    let uri = if saved.id.starts_with("spotify:playlist:") || saved.id.starts_with("spotify:album:")
    {
        Some(saved.id.clone())
    } else {
        None
    };

    if let Some(target_uri) = uri {
        if ensure_valid_access_token(db, http).await.is_ok() {
            match pathfinder_query(
                db,
                http,
                "addToLibrary",
                HASH_ADD_TO_LIBRARY,
                json!({
                    "libraryItemUris": [target_uri],
                    "interactionId": Value::Null
                }),
            )
            .await
            {
                Ok(_) => tracing::info!(
                    "[Spotify] Added {} to user's Spotify Library via Pathfinder",
                    saved.id
                ),
                Err(e) => tracing::warn!(
                    "[Spotify] Pathfinder addToLibrary skipped for {}: {}",
                    saved.id,
                    e
                ),
            }
        }
    }

    Ok(saved)
}

// ─── Real 2-Way Like / Unlike Sync on Spotify ─────────────────────────────────

pub async fn spotify_toggle_like(
    db: &Database,
    http: &Client,
    spotify_id: &str,
    liked: bool,
) -> Result<(), String> {
    let sid = spotify_id.trim();
    if sid.is_empty() {
        return Ok(());
    }
    let uri = format!("spotify:track:{sid}");

    // Primary: Pathfinder v2 addToLibrary / removeFromLibrary (avoids /v1/me/tracks HTTP 429!)
    if ensure_valid_access_token(db, http).await.is_ok() {
        let (op, hash, vars) = if liked {
            (
                "addToLibrary",
                HASH_ADD_TO_LIBRARY,
                json!({ "libraryItemUris": [uri], "interactionId": Value::Null }),
            )
        } else {
            (
                "removeFromLibrary",
                HASH_REMOVE_FROM_LIBRARY,
                json!({ "libraryItemUris": [uri] }),
            )
        };
        match pathfinder_query(db, http, op, hash, vars).await {
            Ok(val) if val.get("errors").is_none() => {
                tracing::info!(
                    "[Spotify] {} track {} via Pathfinder {}",
                    if liked { "Liked" } else { "Unliked" },
                    uri,
                    op
                );
                return Ok(());
            }
            Ok(val) => {
                tracing::warn!("[Spotify] Pathfinder {} returned errors: {}", op, val);
            }
            Err(e) => {
                tracing::warn!("[Spotify] Pathfinder {} failed ({}); falling back to /v1/me/tracks", op, e);
            }
        }
    }

    let token = ensure_valid_access_token(db, http).await?;
    let client_token = db.get_setting(KEY_CLIENT_TOKEN).ok().flatten();
    let url = format!(
        "https://api.spotify.com/v1/me/tracks?ids={}",
        urlencoding::encode(sid)
    );

    let mut req = if liked {
        http.put(&url).json(&json!({ "ids": [sid] }))
    } else {
        http.delete(&url).json(&json!({ "ids": [sid] }))
    };
    req = req
        .bearer_auth(&token)
        .header("User-Agent", BROWSER_UA)
        .header("Accept", "application/json");
    if let Some(ref ct) = client_token {
        if !ct.trim().is_empty() {
            req = req
                .header("client-token", ct.trim())
                .header("app-platform", "WebPlayer")
                .header("Origin", "https://open.spotify.com")
                .header("Referer", "https://open.spotify.com/");
        }
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Spotify like/unlike request failed: {e}"))?;
    let status = resp.status();
    tracing::info!(
        "[Spotify] {} track {} -> HTTP {}",
        if liked { "Liked" } else { "Unliked" },
        uri,
        status
    );
    if !status.is_success() {
        return Err(format!("Spotify like/unlike HTTP {status}"));
    }
    Ok(())
}

// ─── Open / Preview Any Spotify Playlist/Mix/Album/Track (Pathfinder + Embed) ─

static PREVIEW_INFLIGHT_LOCKS: Lazy<Mutex<HashMap<String, Arc<Mutex<()>>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));
static PREVIEW_CACHE: Lazy<RwLock<HashMap<String, (Playlist, std::time::Instant)>>> =
    Lazy::new(|| RwLock::new(HashMap::new()));

pub async fn spotify_preview_entity(
    db: &Database,
    http: &Client,
    uri: &str,
) -> Result<Playlist, String> {
    let key = uri.trim().to_string();
    if let Some((cached, ts)) = PREVIEW_CACHE.read().await.get(&key) {
        if ts.elapsed() < Duration::from_secs(30) {
            return Ok(cached.clone());
        }
    }
    let lock = {
        let mut map = PREVIEW_INFLIGHT_LOCKS.lock().await;
        map.entry(key.clone())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    };
    let _guard = lock.lock().await;
    if let Some((cached, ts)) = PREVIEW_CACHE.read().await.get(&key) {
        if ts.elapsed() < Duration::from_secs(30) {
            return Ok(cached.clone());
        }
    }
    let pl = spotify_preview_entity_inner(db, http, &key).await?;
    PREVIEW_CACHE
        .write()
        .await
        .insert(key, (pl.clone(), std::time::Instant::now()));
    Ok(pl)
}

async fn spotify_preview_entity_inner(
    db: &Database,
    http: &Client,
    uri: &str,
) -> Result<Playlist, String> {
    let trimmed = uri.trim();
    let caps = SPOTIFY_URL_RE.captures(trimmed).ok_or_else(|| {
        format!("Unsupported Spotify URI or URL: '{trimmed}'")
    })?;

    let kind = caps
        .get(1)
        .map(|m| m.as_str().to_ascii_lowercase())
        .unwrap_or_default();
    let spotify_id = caps
        .get(2)
        .map(|m| m.as_str().to_string())
        .unwrap_or_default();

    tracing::info!("[Spotify] Previewing entity {}:{}", kind, spotify_id);

    if ensure_valid_access_token(db, http).await.is_ok() {
        if kind == "playlist" {
            match fetch_pathfinder_playlist(db, http, &spotify_id, 5000).await {
                Ok(pl) if !pl.tracks.is_empty() => {
                    tracing::info!(
                        "[Spotify] Previewed playlist '{}' via Pathfinder v2 ({} tracks)",
                        pl.name,
                        pl.track_count
                    );
                    return Ok(pl);
                }
                Ok(_) => tracing::warn!(
                    "[Spotify] Pathfinder fetchPlaylist returned 0 tracks for {}; falling back to Embed",
                    spotify_id
                ),
                Err(e) => tracing::warn!(
                    "[Spotify] Pathfinder fetchPlaylist failed for {} ({e}); falling back to Embed",
                    spotify_id
                ),
            }
        } else if kind == "album" {
            match fetch_pathfinder_album(db, http, &spotify_id).await {
                Ok(pl) if !pl.tracks.is_empty() => {
                    tracing::info!(
                        "[Spotify] Previewed album '{}' via Pathfinder getAlbum ({} tracks)",
                        pl.name,
                        pl.track_count
                    );
                    return Ok(pl);
                }
                Ok(_) => tracing::warn!(
                    "[Spotify] Pathfinder getAlbum returned 0 tracks for {}; falling back to Embed",
                    spotify_id
                ),
                Err(e) => tracing::warn!(
                    "[Spotify] Pathfinder getAlbum failed for {} ({e}); falling back to Embed",
                    spotify_id
                ),
            }
        }
    }

    let url = format!("https://open.spotify.com/{kind}/{spotify_id}");
    fetch_spotify_embed_playlist(http, &url).await
}

pub async fn spotify_open_entity(
    db: &Database,
    http: &Client,
    uri: &str,
) -> Result<Playlist, String> {
    let pl = spotify_preview_entity(db, http, uri).await?;
    let saved = db.upsert_playlist_with_tracks(&pl)?;
    tracing::info!(
        "[Spotify] Opened & persisted '{}' ({} tracks)",
        saved.name,
        saved.track_count
    );
    Ok(saved)
}

// ─── Zero-Auth Spotify Embed URL Importer ─────────────────────────────────────

async fn fetch_spotify_embed_playlist(http: &Client, url: &str) -> Result<Playlist, String> {
    let caps = SPOTIFY_URL_RE.captures(url.trim()).ok_or_else(|| {
        "Invalid Spotify URL. Paste a Spotify playlist, album, or track link.".to_string()
    })?;

    let kind = caps
        .get(1)
        .map(|m| m.as_str().to_ascii_lowercase())
        .unwrap_or_default();
    let spotify_id = caps
        .get(2)
        .map(|m| m.as_str().to_string())
        .unwrap_or_default();

    let embed_url = format!("https://open.spotify.com/embed/{kind}/{spotify_id}");
    tracing::info!(
        "[Spotify] Importing {} {} via Embed __NEXT_DATA__",
        kind,
        spotify_id
    );

    let resp = http
        .get(&embed_url)
        .header("User-Agent", BROWSER_UA)
        .header("Accept-Language", "en-US,en;q=0.9")
        .send()
        .await
        .map_err(|e| format!("Failed to fetch Spotify embed page: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Spotify embed returned HTTP {} — ensure the link is public.",
            resp.status()
        ));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read Spotify embed body: {e}"))?;

    let next_caps = NEXT_DATA_RE.captures(&html).ok_or_else(|| {
        "Could not parse Spotify embed data (__NEXT_DATA__ missing).".to_string()
    })?;

    let json_str = next_caps.get(1).map(|m| m.as_str()).unwrap_or("");
    let parsed: Value = serde_json::from_str(json_str)
        .map_err(|e| format!("Failed to decode Spotify __NEXT_DATA__ JSON: {e}"))?;

    let entity = parsed
        .pointer("/props/pageProps/state/data/entity")
        .ok_or_else(|| "Spotify embed JSON did not contain entity payload.".to_string())?;

    let artwork_url = extract_embed_artwork(entity);
    let entity_release_date = extract_iso_date(entity);
    let entity_name = clean_nbsp(entity.get("name").and_then(|v| v.as_str()).unwrap_or(""));
    let entity_subtitle = clean_nbsp(entity.get("subtitle").and_then(|v| v.as_str()).unwrap_or(""));
    let now = Utc::now().to_rfc3339();

    let playlist = if kind == "track" {
        let artists_joined = entity
            .get("artists")
            .and_then(|a| a.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.get("name").and_then(|n| n.as_str()))
                    .map(clean_nbsp)
                    .filter(|s| !s.is_empty())
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .unwrap_or_default();

        let artist = if !artists_joined.is_empty() {
            artists_joined
        } else if !entity_subtitle.is_empty() {
            entity_subtitle.clone()
        } else {
            "Unknown Artist".to_string()
        };

        let title = if !entity_name.is_empty() {
            entity_name.clone()
        } else {
            "Spotify Track".to_string()
        };

        let duration_ms = entity.get("duration").and_then(|d| d.as_i64()).unwrap_or(0);
        let is_explicit = entity
            .get("isExplicit")
            .and_then(|b| b.as_bool())
            .unwrap_or(false);

        let track = Track {
            id: format!("spotify:{spotify_id}"),
            source: "spotify".to_string(),
            title: title.clone(),
            artist: artist.clone(),
            album: String::new(),
            album_id: None,
            duration_ms,
            artwork_url: artwork_url.clone(),
            release_date: entity_release_date,
            added_at: None,
            ytm_video_id: None,
            spotify_id: Some(spotify_id.clone()),
            is_explicit,
            play_count_text: None,
        };

        Playlist {
            id: format!("spotify:track:{spotify_id}"),
            name: format!("{title} — {artist}"),
            description: "Imported Spotify Track".to_string(),
            source: "spotify".to_string(),
            source_url: Some(format!("https://open.spotify.com/track/{spotify_id}")),
            artwork_url,
            track_count: 1,
            tracks: vec![track],
            created_at: now,
        }
    } else {
        let track_list = entity
            .get("trackList")
            .and_then(|v| v.as_array())
            .ok_or_else(|| "Spotify playlist/album contained no tracks.".to_string())?;

        let mut tracks = Vec::with_capacity(track_list.len());
        for item in track_list {
            let uri = item.get("uri").and_then(|v| v.as_str()).unwrap_or("");
            let sid = TRACK_URI_RE
                .captures(uri)
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().to_string())
                .or_else(|| {
                    item.get("uid")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                });
            let Some(sid) = sid else {
                continue;
            };

            let title = clean_nbsp(item.get("title").and_then(|v| v.as_str()).unwrap_or(""));
            if title.is_empty() {
                continue;
            }
            let raw_sub = clean_nbsp(item.get("subtitle").and_then(|v| v.as_str()).unwrap_or(""));
            let artist = if !raw_sub.is_empty() {
                raw_sub
            } else if kind == "album" && !entity_subtitle.is_empty() {
                entity_subtitle.clone()
            } else {
                "Unknown Artist".to_string()
            };

            let duration_ms = item.get("duration").and_then(|d| d.as_i64()).unwrap_or(0);
            let is_explicit = item
                .get("isExplicit")
                .and_then(|b| b.as_bool())
                .unwrap_or(false);

            tracks.push(Track {
                id: format!("spotify:{sid}"),
                source: "spotify".to_string(),
                title,
                artist,
                album: if kind == "album" {
                    entity_name.clone()
                } else {
                    String::new()
                },
                album_id: if kind == "album" {
                    Some(spotify_id.clone())
                } else {
                    None
                },
                duration_ms,
                artwork_url: artwork_url.clone(),
                release_date: if kind == "album" {
                    entity_release_date.clone()
                } else {
                    None
                },
                added_at: None,
                ytm_video_id: None,
                spotify_id: Some(sid),
                is_explicit,
                play_count_text: None,
            });
        }

        let track_count = tracks.len();
        Playlist {
            id: format!("spotify:{kind}:{spotify_id}"),
            name: if entity_name.is_empty() {
                format!(
                    "Spotify {}",
                    if kind == "album" { "Album" } else { "Playlist" }
                )
            } else {
                entity_name
            },
            description: if !entity_subtitle.is_empty() {
                entity_subtitle
            } else {
                format!("Imported Spotify {kind}")
            },
            source: "spotify".to_string(),
            source_url: Some(format!("https://open.spotify.com/{kind}/{spotify_id}")),
            artwork_url,
            track_count,
            tracks,
            created_at: now,
        }
    };

    Ok(playlist)
}

pub async fn spotify_import_url(
    db: &Database,
    http: &Client,
    url: &str,
) -> Result<Playlist, String> {
    let playlist = fetch_spotify_embed_playlist(http, url).await?;
    let saved = db.upsert_playlist_with_tracks(&playlist)?;
    tracing::info!(
        "[Spotify] Imported '{}' ({} tracks) into local library",
        saved.name,
        saved.track_count
    );
    Ok(saved)
}

// ─── Status, Optional PKCE OAuth Flow & Full Library Sync ─────────────────────

pub fn spotify_get_status(db: &Database) -> Result<SpotifyAuthStatus, String> {
    let client_id = db.get_setting(KEY_CLIENT_ID)?;
    let access_token = db.get_setting(KEY_ACCESS_TOKEN)?;
    let refresh_token = db.get_setting(KEY_REFRESH_TOKEN)?;
    let display_name = db.get_setting(KEY_DISPLAY_NAME)?;
    let product = db.get_setting(KEY_PRODUCT)?;
    let avatar_url = db.get_setting(KEY_AVATAR_URL)?;

    let connected = access_token
        .as_deref()
        .map(|s| !s.is_empty())
        .unwrap_or(false)
        || refresh_token
            .as_deref()
            .map(|s| !s.is_empty())
            .unwrap_or(false);

    Ok(SpotifyAuthStatus {
        connected,
        display_name,
        product,
        client_id,
        avatar_url,
    })
}

pub fn spotify_save_client_id(db: &Database, client_id: &str) -> Result<(), String> {
    let trimmed = client_id.trim();
    if trimmed.is_empty() {
        return Err("Spotify Client ID cannot be empty".to_string());
    }
    db.set_setting(KEY_CLIENT_ID, trimmed)?;
    tracing::info!("[Spotify] Saved custom Spotify OAuth Client ID");
    Ok(())
}

pub fn spotify_disconnect(db: &Database) -> Result<(), String> {
    let _ = db.delete_setting(KEY_ACCESS_TOKEN);
    let _ = db.delete_setting(KEY_CLIENT_TOKEN);
    let _ = db.delete_setting(KEY_SP_DC);
    let _ = db.delete_setting(KEY_REFRESH_TOKEN);
    let _ = db.delete_setting(KEY_EXPIRES_AT);
    let _ = db.delete_setting(KEY_DISPLAY_NAME);
    let _ = db.delete_setting(KEY_PRODUCT);
    let _ = db.delete_setting(KEY_AVATAR_URL);
    let _ = db.delete_setting(KEY_DPOP_PKCS8);
    tracing::info!("[Spotify] Disconnected Spotify session");
    Ok(())
}

// ─── Spotify Device Pairing + ES256 DPoP (RFC 9449) + ClientToken ────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpotifyDeviceAuthSession {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub verification_uri_complete: String,
    pub expires_in: i64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpotifyDevicePollResult {
    pub status: String,
    pub auth: Option<SpotifyAuthStatus>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawDeviceAuthResponse {
    device_code: String,
    user_code: String,
    #[serde(default = "default_verification_uri")]
    verification_uri: String,
    #[serde(default)]
    verification_uri_complete: Option<String>,
    #[serde(default = "default_device_expires_in")]
    expires_in: i64,
    #[serde(default = "default_poll_interval")]
    interval: u64,
}

fn default_verification_uri() -> String {
    "https://spotify.com/pair".to_string()
}

fn default_device_expires_in() -> i64 {
    600
}

fn default_poll_interval() -> u64 {
    5
}

struct DpopKey {
    pkcs8_bytes: Vec<u8>,
    keypair: EcdsaKeyPair,
    x_b64: String,
    y_b64: String,
}

impl DpopKey {
    fn generate() -> Result<Self, String> {
        let rng = SystemRandom::new();
        let pkcs8 = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, &rng)
            .map_err(|_| "Failed to generate DPoP P-256 keypair".to_string())?;
        Self::from_pkcs8(pkcs8.as_ref())
    }

    fn from_pkcs8(pkcs8: &[u8]) -> Result<Self, String> {
        let rng = SystemRandom::new();
        let keypair = EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_FIXED_SIGNING, pkcs8, &rng)
            .map_err(|_| "Invalid DPoP PKCS#8 key".to_string())?;
        let pub_bytes = keypair.public_key().as_ref();
        if pub_bytes.len() != 65 || pub_bytes[0] != 0x04 {
            return Err("Unexpected P-256 public key format".to_string());
        }
        let x_b64 = URL_SAFE_NO_PAD.encode(&pub_bytes[1..33]);
        let y_b64 = URL_SAFE_NO_PAD.encode(&pub_bytes[33..65]);
        Ok(Self {
            pkcs8_bytes: pkcs8.to_vec(),
            keypair,
            x_b64,
            y_b64,
        })
    }

    fn to_pkcs8_b64(&self) -> String {
        URL_SAFE_NO_PAD.encode(&self.pkcs8_bytes)
    }

    fn create_proof(&self, htm: &str, htu: &str, nonce: Option<&str>) -> Result<String, String> {
        let header = json!({
            "typ": "dpop+jwt",
            "alg": "ES256",
            "jwk": {
                "kty": "EC",
                "crv": "P-256",
                "x": self.x_b64,
                "y": self.y_b64,
            }
        });

        let mut payload = json!({
            "jti": Uuid::new_v4().to_string(),
            "htm": htm,
            "htu": htu,
            "iat": Utc::now().timestamp(),
        });
        if let Some(n) = nonce {
            payload["nonce"] = Value::String(n.to_string());
        }

        let header_b64 = URL_SAFE_NO_PAD.encode(
            serde_json::to_vec(&header).map_err(|e| format!("DPoP header encode failed: {e}"))?,
        );
        let payload_b64 = URL_SAFE_NO_PAD.encode(
            serde_json::to_vec(&payload).map_err(|e| format!("DPoP payload encode failed: {e}"))?,
        );
        let signing_input = format!("{header_b64}.{payload_b64}");

        let rng = SystemRandom::new();
        let sig = self
            .keypair
            .sign(&rng, signing_input.as_bytes())
            .map_err(|_| "Failed to sign DPoP proof".to_string())?;
        let sig_b64 = URL_SAFE_NO_PAD.encode(sig.as_ref());

        Ok(format!("{signing_input}.{sig_b64}"))
    }
}

fn load_or_create_dpop_key(db: &Database) -> Result<DpopKey, String> {
    if let Ok(Some(b64)) = db.get_setting(KEY_DPOP_PKCS8) {
        let trimmed = b64.trim();
        if !trimmed.is_empty() {
            if let Ok(bytes) = URL_SAFE_NO_PAD.decode(trimmed) {
                if let Ok(key) = DpopKey::from_pkcs8(&bytes) {
                    return Ok(key);
                }
            }
        }
    }
    let key = DpopKey::generate()?;
    db.set_setting(KEY_DPOP_PKCS8, &key.to_pkcs8_b64())?;
    Ok(key)
}

async fn post_token_with_dpop(
    http: &Client,
    dpop: &DpopKey,
    form: &[(&str, &str)],
) -> Result<reqwest::Response, String> {
    let mut nonce: Option<String> = None;
    for attempt in 0..2 {
        let dpop_proof = dpop.create_proof("POST", SPOTIFY_TOKEN_URL, nonce.as_deref())?;
        let resp = http
            .post(SPOTIFY_TOKEN_URL)
            .header(reqwest::header::USER_AGENT, SPOTIFY_USER_AGENT)
            .header("DPoP", &dpop_proof)
            .form(form)
            .send()
            .await
            .map_err(|e| format!("Spotify token request failed: {e}"))?;

        if attempt == 0 && resp.status().as_u16() == 400 {
            if let Some(server_nonce) = resp
                .headers()
                .get("dpop-nonce")
                .and_then(|v| v.to_str().ok())
                .map(String::from)
            {
                let body = resp.text().await.unwrap_or_default();
                if body.contains("use_dpop_nonce") {
                    nonce = Some(server_nonce);
                    continue;
                }
                return Err(format!("Spotify token endpoint error: {body}"));
            }
        }
        return Ok(resp);
    }
    Err("DPoP nonce retry exhausted on Spotify token endpoint".to_string())
}

fn pb_write_varint(buf: &mut Vec<u8>, mut val: u64) {
    loop {
        let mut byte = (val & 0x7f) as u8;
        val >>= 7;
        if val != 0 {
            byte |= 0x80;
        }
        buf.push(byte);
        if val == 0 {
            break;
        }
    }
}

fn pb_write_field_varint(buf: &mut Vec<u8>, field_num: u32, val: u64) {
    pb_write_varint(buf, ((field_num as u64) << 3) | 0);
    pb_write_varint(buf, val);
}

fn pb_write_field_bytes(buf: &mut Vec<u8>, field_num: u32, data: &[u8]) {
    pb_write_varint(buf, ((field_num as u64) << 3) | 2);
    pb_write_varint(buf, data.len() as u64);
    buf.extend_from_slice(data);
}

fn encode_client_token_request(client_version: &str, client_id: &str, device_id: &str) -> Vec<u8> {
    let mut desktop_windows = Vec::new();
    pb_write_field_varint(&mut desktop_windows, 1, 10);
    pb_write_field_varint(&mut desktop_windows, 3, 22631);
    pb_write_field_varint(&mut desktop_windows, 4, 2);
    pb_write_field_varint(&mut desktop_windows, 6, 9);
    pb_write_field_varint(&mut desktop_windows, 7, 0x8664);
    pb_write_field_varint(&mut desktop_windows, 8, 0x8664);
    pb_write_field_varint(&mut desktop_windows, 10, 1);

    let mut platform_data = Vec::new();
    pb_write_field_bytes(&mut platform_data, 4, &desktop_windows);

    let mut sdk_data = Vec::new();
    pb_write_field_bytes(&mut sdk_data, 1, &platform_data);
    pb_write_field_bytes(&mut sdk_data, 2, device_id.as_bytes());

    let mut client_data = Vec::new();
    pb_write_field_bytes(&mut client_data, 1, client_version.as_bytes());
    pb_write_field_bytes(&mut client_data, 2, client_id.as_bytes());
    pb_write_field_bytes(&mut client_data, 3, &sdk_data);

    let mut req = Vec::new();
    pb_write_field_varint(&mut req, 1, 1);
    pb_write_field_bytes(&mut req, 2, &client_data);
    req
}

fn pb_read_varint(data: &[u8], pos: &mut usize) -> Option<u64> {
    let mut result = 0u64;
    let mut shift = 0u32;
    while *pos < data.len() && shift < 64 {
        let byte = data[*pos];
        *pos += 1;
        result |= ((byte & 0x7f) as u64) << shift;
        if (byte & 0x80) == 0 {
            return Some(result);
        }
        shift += 7;
    }
    None
}

fn pb_skip_field(data: &[u8], pos: &mut usize, wire_type: u64) -> Option<()> {
    match wire_type {
        0 => {
            pb_read_varint(data, pos)?;
        }
        1 => {
            *pos = pos.checked_add(8)?;
            if *pos > data.len() {
                return None;
            }
        }
        2 => {
            let len = pb_read_varint(data, pos)? as usize;
            *pos = pos.checked_add(len)?;
            if *pos > data.len() {
                return None;
            }
        }
        5 => {
            *pos = pos.checked_add(4)?;
            if *pos > data.len() {
                return None;
            }
        }
        _ => return None,
    }
    Some(())
}

fn decode_client_token_response(data: &[u8]) -> Result<String, String> {
    let mut pos = 0;
    let mut granted_bytes: Option<&[u8]> = None;
    while pos < data.len() {
        let tag = pb_read_varint(data, &mut pos)
            .ok_or_else(|| "clienttoken: malformed protobuf tag".to_string())?;
        let field_num = tag >> 3;
        let wire_type = tag & 0x7;
        if field_num == 2 && wire_type == 2 {
            let len = pb_read_varint(data, &mut pos)
                .ok_or_else(|| "clienttoken: malformed length".to_string())?
                as usize;
            if pos + len > data.len() {
                return Err("clienttoken: truncated granted field".to_string());
            }
            granted_bytes = Some(&data[pos..pos + len]);
            break;
        }
        pb_skip_field(data, &mut pos, wire_type)
            .ok_or_else(|| "clienttoken: skip failed".to_string())?;
    }

    let granted = granted_bytes.ok_or_else(|| "clienttoken: no granted field".to_string())?;

    let mut gpos = 0;
    let mut token: Option<String> = None;
    while gpos < granted.len() {
        let tag = pb_read_varint(granted, &mut gpos)
            .ok_or_else(|| "clienttoken: malformed granted tag".to_string())?;
        let field_num = tag >> 3;
        let wire_type = tag & 0x7;
        if field_num == 1 && wire_type == 2 {
            let len = pb_read_varint(granted, &mut gpos)
                .ok_or_else(|| "clienttoken: malformed token length".to_string())?
                as usize;
            if gpos + len > granted.len() {
                return Err("clienttoken: truncated token".to_string());
            }
            let s = std::str::from_utf8(&granted[gpos..gpos + len])
                .map_err(|_| "clienttoken: token not utf8".to_string())?;
            token = Some(s.to_string());
            gpos += len;
        } else {
            pb_skip_field(granted, &mut gpos, wire_type)
                .ok_or_else(|| "clienttoken: granted skip failed".to_string())?;
        }
    }

    let token = token.ok_or_else(|| "clienttoken: no token field".to_string())?;
    if token.is_empty() {
        return Err("clienttoken: empty token".to_string());
    }
    Ok(token)
}

async fn fetch_spotify_client_token(http: &Client, client_id: &str) -> Result<String, String> {
    let device_id = Uuid::new_v4().simple().to_string();
    let pb_body = encode_client_token_request(SPOTIFY_CLIENT_VERSION, client_id, &device_id);

    if let Ok(resp) = http
        .post(SPOTIFY_CLIENT_TOKEN_URL)
        .header(reqwest::header::CONTENT_TYPE, "application/x-protobuf")
        .header(reqwest::header::ACCEPT, "application/x-protobuf")
        .header(reqwest::header::USER_AGENT, SPOTIFY_USER_AGENT)
        .body(pb_body)
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(bytes) = resp.bytes().await {
                if let Ok(token) = decode_client_token_response(&bytes) {
                    return Ok(token);
                }
            }
        }
    }

    // JSON fallback
    let payload = json!({
        "client_data": {
            "client_version": SPOTIFY_CLIENT_VERSION,
            "client_id": client_id,
            "js_sdk_data": {
                "device_brand": "unknown",
                "device_model": "unknown",
                "os": "windows",
                "os_version": "NT 10.0",
                "device_id": device_id,
                "device_type": "computer",
            }
        }
    });

    let resp = http
        .post(SPOTIFY_CLIENT_TOKEN_URL)
        .header(reqwest::header::ACCEPT, "application/json")
        .header(reqwest::header::USER_AGENT, SPOTIFY_USER_AGENT)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("ClientToken request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("ClientToken request failed ({status}): {body}"));
    }

    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("ClientToken JSON decode failed: {e}"))?;
    val.pointer("/granted_token/token")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .ok_or_else(|| "Missing granted_token.token in ClientToken response".to_string())
}

pub async fn spotify_device_auth_start(
    db: &Database,
    http: &Client,
) -> Result<SpotifyDeviceAuthSession, String> {
    // Ensure a persisted P-256 DPoP keypair is ready before polling
    let _ = load_or_create_dpop_key(db)?;

    let resp = http
        .post(SPOTIFY_DEVICE_AUTH_URL)
        .header(reqwest::header::USER_AGENT, SPOTIFY_USER_AGENT)
        .form(&[
            ("client_id", SPOTIFY_DESKTOP_CLIENT_ID),
            ("scope", SPOTIFY_DEVICE_SCOPES),
        ])
        .send()
        .await
        .map_err(|e| format!("Spotify device auth request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Spotify device auth failed ({status}): {body}"));
    }

    let raw: RawDeviceAuthResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Spotify device auth JSON: {e}"))?;

    let verification_uri_complete = raw
        .verification_uri_complete
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            format!(
                "{}?code={}",
                raw.verification_uri,
                urlencoding::encode(&raw.user_code)
            )
        });

    tracing::info!(
        "[Spotify] Started device pairing session (user_code={}, expires_in={}s, interval={}s)",
        raw.user_code,
        raw.expires_in,
        raw.interval
    );

    Ok(SpotifyDeviceAuthSession {
        device_code: raw.device_code,
        user_code: raw.user_code,
        verification_uri: raw.verification_uri,
        verification_uri_complete,
        expires_in: raw.expires_in,
        interval: raw.interval.max(2),
    })
}

pub async fn spotify_device_auth_poll(
    app: &AppHandle,
    db: &Database,
    http: &Client,
    device_code: &str,
) -> Result<SpotifyDevicePollResult, String> {
    let code = device_code.trim();
    if code.is_empty() {
        return Err("Missing device_code".to_string());
    }

    let dpop = load_or_create_dpop_key(db)?;
    let resp = post_token_with_dpop(
        http,
        &dpop,
        &[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("device_code", code),
            ("client_id", SPOTIFY_DESKTOP_CLIENT_ID),
        ],
    )
    .await?;

    let status_code = resp.status().as_u16();
    if status_code == 400 {
        let body = resp.text().await.unwrap_or_default();
        if body.contains("authorization_pending") {
            return Ok(SpotifyDevicePollResult {
                status: "pending".to_string(),
                auth: None,
                error: None,
            });
        }
        if body.contains("slow_down") {
            return Ok(SpotifyDevicePollResult {
                status: "slow_down".to_string(),
                auth: None,
                error: None,
            });
        }
        if body.contains("expired_token") {
            return Ok(SpotifyDevicePollResult {
                status: "expired".to_string(),
                auth: None,
                error: Some("Pairing code expired. Request a new code to continue.".to_string()),
            });
        }
        if body.contains("access_denied") {
            return Ok(SpotifyDevicePollResult {
                status: "denied".to_string(),
                auth: None,
                error: Some("Spotify pairing was denied.".to_string()),
            });
        }
        return Err(format!("Spotify device token error: {body}"));
    }

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Spotify device token exchange failed ({status_code}): {body}"
        ));
    }

    let tokens: SpotifyTokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Spotify device token JSON: {e}"))?;

    let expires_at = Utc::now().timestamp() + tokens.expires_in.saturating_sub(60);
    db.set_setting(KEY_CLIENT_ID, SPOTIFY_DESKTOP_CLIENT_ID)?;
    db.set_setting(KEY_ACCESS_TOKEN, &tokens.access_token)?;
    if let Some(ref rt) = tokens.refresh_token {
        db.set_setting(KEY_REFRESH_TOKEN, rt)?;
    }
    db.set_setting(KEY_EXPIRES_AT, &expires_at.to_string())?;
    db.set_setting(KEY_DPOP_PKCS8, &dpop.to_pkcs8_b64())?;

    // Fetch Spotify ClientToken (protobuf + JSON fallback) for spclient/pathfinder
    match fetch_spotify_client_token(http, SPOTIFY_DESKTOP_CLIENT_ID).await {
        Ok(ct) => {
            let _ = db.set_setting(KEY_CLIENT_TOKEN, &ct);
            tracing::info!("[Spotify] Fetched and persisted Spotify ClientToken");
        }
        Err(e) => {
            tracing::warn!("[Spotify] ClientToken fetch after device auth failed: {e}");
        }
    }

    // Fetch profile, avatar, and subscription product tier via /v1/me
    if let Ok(me_resp) = http
        .get("https://api.spotify.com/v1/me")
        .bearer_auth(&tokens.access_token)
        .header(reqwest::header::USER_AGENT, SPOTIFY_USER_AGENT)
        .send()
        .await
    {
        if me_resp.status().is_success() {
            if let Ok(me) = me_resp.json::<Value>().await {
                let name = me
                    .get("display_name")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .or_else(|| me.get("id").and_then(|v| v.as_str()))
                    .unwrap_or("Spotify User")
                    .to_string();
                let _ = db.set_setting(KEY_DISPLAY_NAME, &name);
                if let Some(prod) = me
                    .get("product")
                    .and_then(|v| v.as_str())
                    .and_then(normalize_spotify_product)
                {
                    let _ = db.set_setting(KEY_PRODUCT, &prod);
                }
                let avatar = pick_spotify_image(me.get("images"));
                if !avatar.is_empty() {
                    let _ = db.set_setting(KEY_AVATAR_URL, &avatar);
                }
                tracing::info!(
                    "[Spotify] Device pairing authorized as '{}' (product={:?})",
                    name,
                    db.get_setting(KEY_PRODUCT).ok().flatten()
                );
            }
        }
    }

    let _ = app.emit(
        "aether://auth-updated",
        json!({ "provider": "spotify", "connected": true }),
    );

    let status = spotify_get_status(db)?;
    Ok(SpotifyDevicePollResult {
        status: "authorized".to_string(),
        auth: Some(status),
        error: None,
    })
}

pub async fn spotify_get_access_token(
    db: &Database,
    http: &Client,
) -> Result<Option<String>, String> {
    let has_token = db
        .get_setting(KEY_ACCESS_TOKEN)?
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
        || db
            .get_setting(KEY_REFRESH_TOKEN)?
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
        || db
            .get_setting(KEY_SP_DC)?
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
    if !has_token {
        return Ok(None);
    }
    match ensure_valid_access_token(db, http).await {
        Ok(tok) if !tok.trim().is_empty() => Ok(Some(tok)),
        _ => Ok(None),
    }
}

pub async fn spotify_play_track(
    db: &Database,
    http: &Client,
    device_id: &str,
    track_uri: &str,
) -> Result<(), String> {
    let mut token = ensure_valid_access_token(db, http).await?;
    let mut client_token = db.get_setting(KEY_CLIENT_TOKEN)?.filter(|s| !s.trim().is_empty());
    let url = format!(
        "https://api.spotify.com/v1/me/player/play?device_id={}",
        urlencoding::encode(device_id)
    );
    let payload = json!({ "uris": [track_uri] });

    for attempt in 0..3 {
        let mut req = http
            .put(&url)
            .header("Authorization", format!("Bearer {token}"))
            .header("Content-Type", "application/json")
            .header("User-Agent", SPOTIFY_USER_AGENT)
            .json(&payload);
        if let Some(ref ct) = client_token {
            req = req.header("client-token", ct);
        }

        let resp = tokio::time::timeout(Duration::from_secs(6), req.send())
            .await
            .map_err(|_| "Spotify play API timed out after 6s".to_string())?
            .map_err(|e| format!("Spotify play API request failed: {e}"))?;

        let status = resp.status();
        if status.is_success() || status == reqwest::StatusCode::NO_CONTENT {
            return Ok(());
        }

        if status == reqwest::StatusCode::UNAUTHORIZED && attempt == 0 {
            tracing::warn!("[Spotify] /me/player/play returned 401; refreshing token and retrying");
            if let Ok(fresh) = ensure_fresh_spotify_token_after_401(db, http, &token).await {
                token = fresh;
                client_token = db.get_setting(KEY_CLIENT_TOKEN)?.filter(|s| !s.trim().is_empty());
                continue;
            }
        }

        if status == reqwest::StatusCode::NOT_FOUND && attempt < 2 {
            tracing::info!("[Spotify] /me/player/play returned 404 (device registering); retrying in 350ms");
            tokio::time::sleep(Duration::from_millis(350)).await;
            continue;
        }

        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Spotify play API HTTP {}{}",
            status,
            if body.is_empty() {
                String::new()
            } else {
                format!(": {}", &body[..body.len().min(160)])
            }
        ));
    }

    Err("Spotify play API failed after retries".to_string())
}

fn generate_pkce_pair() -> (String, String, String) {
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

#[derive(Debug, Deserialize)]
struct SpotifyTokenResponse {
    access_token: String,
    expires_in: i64,
    refresh_token: Option<String>,
}

pub async fn spotify_start_oauth(
    app: &AppHandle,
    db: &Database,
    http: &Client,
) -> Result<SpotifyAuthStatus, String> {
    let client_id = db
        .get_setting(KEY_CLIENT_ID)?
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            "Save your Spotify Developer Client ID first (Settings -> Spotify Sync).".to_string()
        })?;

    let (code_verifier, code_challenge, expected_state) = generate_pkce_pair();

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
                            let _ = tx.send(Err(format!("Spotify authorization denied: {err}")));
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
<head><meta charset="utf-8"><title>Aether — Spotify Connected</title>
<style>
body { background:#0b0c12; color:#f4f4f8; font-family:system-ui,sans-serif; display:flex; align-items:center; justify-content:center; height:100vh; margin:0; }
.card { background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); border-radius:20px; padding:32px 40px; text-align:center; backdrop-filter:blur(24px); }
h1 { margin:0 0 8px; font-size:20px; font-weight:600; }
p { margin:0; color:#a1a1b5; font-size:14px; }
</style></head>
<body><div class="card"><h1>Spotify Connected to Aether</h1><p>You can close this browser tab and return to Aether.</p></div></body>
</html>"#,
                    )
                }
            }
        }),
    );

    let listener = tokio::net::TcpListener::bind("127.0.0.1:43821")
        .await
        .map_err(|e| {
            format!("Could not bind OAuth callback port 43821 (is another login in progress?): {e}")
        })?;

    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, callback_router)
            .with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            })
            .await;
    });

    let auth_url = format!(
        "https://accounts.spotify.com/authorize?client_id={}&response_type=code&redirect_uri={}&scope={}&code_challenge_method=S256&code_challenge={}&state={}&show_dialog=false",
        urlencoding::encode(&client_id),
        urlencoding::encode(REDIRECT_URI),
        urlencoding::encode(OAUTH_SCOPES),
        urlencoding::encode(&code_challenge),
        urlencoding::encode(&expected_state),
    );

    tracing::info!("[Spotify] Opening system browser for PKCE OAuth (show_dialog=false)");
    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| format!("Failed to open browser for Spotify login: {e}"))?;

    let callback_result = tokio::time::timeout(Duration::from_secs(180), code_rx).await;
    let _ = shutdown_tx.send(());
    let _ = server_handle.await;

    let (auth_code, returned_state) = match callback_result {
        Ok(Ok(Ok(pair))) => pair,
        Ok(Ok(Err(e))) => return Err(e),
        Ok(Err(_)) => return Err("OAuth callback channel closed unexpectedly".to_string()),
        Err(_) => return Err("Spotify login timed out after 3 minutes".to_string()),
    };

    if returned_state != expected_state {
        return Err("OAuth state mismatch — please try connecting again.".to_string());
    }

    let token_resp = http
        .post("https://accounts.spotify.com/api/token")
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", auth_code.as_str()),
            ("redirect_uri", REDIRECT_URI),
            ("client_id", client_id.as_str()),
            ("code_verifier", code_verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Spotify token exchange request failed: {e}"))?;

    if !token_resp.status().is_success() {
        let body = token_resp.text().await.unwrap_or_default();
        return Err(format!("Spotify token exchange failed: {body}"));
    }

    let tokens: SpotifyTokenResponse = token_resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Spotify token JSON: {e}"))?;

    let expires_at = Utc::now().timestamp() + tokens.expires_in.saturating_sub(60);
    db.set_setting(KEY_ACCESS_TOKEN, &tokens.access_token)?;
    if let Some(ref rt) = tokens.refresh_token {
        db.set_setting(KEY_REFRESH_TOKEN, rt)?;
    }
    db.set_setting(KEY_EXPIRES_AT, &expires_at.to_string())?;

    let me_resp = http
        .get("https://api.spotify.com/v1/me")
        .bearer_auth(&tokens.access_token)
        .send()
        .await
        .map_err(|e| format!("Spotify /v1/me request failed: {e}"))?;

    if me_resp.status().is_success() {
        if let Ok(me) = me_resp.json::<Value>().await {
            let name = me
                .get("display_name")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .or_else(|| me.get("id").and_then(|v| v.as_str()))
                .unwrap_or("Spotify User")
                .to_string();
            let _ = db.set_setting(KEY_DISPLAY_NAME, &name);
            if let Some(prod) = me
                .get("product")
                .and_then(|v| v.as_str())
                .and_then(normalize_spotify_product)
            {
                let _ = db.set_setting(KEY_PRODUCT, &prod);
            }
            let avatar = pick_spotify_image(me.get("images"));
            if !avatar.is_empty() {
                let _ = db.set_setting(KEY_AVATAR_URL, &avatar);
            }
            tracing::info!("[Spotify] OAuth connected as '{}'", name);
        }
    }

    let _ = app.emit(
        "aether://auth-updated",
        json!({ "provider": "spotify", "connected": true }),
    );
    spotify_get_status(db)
}

async fn refresh_spotify_token_via_sp_dc(
    db: &Database,
    http: &Client,
    failed_token: Option<&str>,
) -> Result<String, String> {
    let sp_dc = db
        .get_setting(KEY_SP_DC)?
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "No saved spotify_sp_dc cookie for silent refresh".to_string())?;

    let cookie_header = format!("sp_dc={sp_dc}");
    tracing::info!("[Spotify] Attempting silent token refresh via saved sp_dc cookie");

    let mut new_access_token: Option<String> = None;
    let mut new_expires_at: i64 = Utc::now().timestamp() + 3000;
    let mut client_id_opt: Option<String> = None;

    // Strategy 1: Official web player get_access_token endpoint
    if let Ok(resp) = http
        .get("https://open.spotify.com/get_access_token?reason=transport&productType=web-player")
        .header("Cookie", &cookie_header)
        .header("User-Agent", BROWSER_UA)
        .header("Accept", "application/json")
        .header("App-Platform", "WebPlayer")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(data) = resp.json::<Value>().await {
                let is_anon = data
                    .get("isAnonymous")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if !is_anon {
                    if let Some(tok) = data
                        .get("accessToken")
                        .and_then(|v| v.as_str())
                        .filter(|s| s.len() > 40)
                    {
                        new_access_token = Some(tok.to_string());
                        if let Some(exp_ms) = data
                            .get("accessTokenExpirationTimestampMs")
                            .and_then(|v| v.as_i64())
                        {
                            new_expires_at = (exp_ms / 1000).saturating_sub(60);
                        }
                        client_id_opt = data
                            .get("clientId")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                    }
                }
            }
        } else {
            tracing::warn!(
                "[Spotify] get_access_token returned HTTP {}; trying open.spotify.com session scrape",
                resp.status()
            );
        }
    }

    // Strategy 2: Extract session JSON from https://open.spotify.com/ HTML with sp_dc cookie
    if new_access_token.is_none() {
        if let Ok(resp) = http
            .get("https://open.spotify.com/")
            .header("Cookie", &cookie_header)
            .header("User-Agent", BROWSER_UA)
            .header("Accept", "text/html,application/xhtml+xml")
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(html) = resp.text().await {
                    if let Some(start_idx) = html.find("id=\"session\"") {
                        let tail = &html[start_idx..];
                        if let Some(gt) = tail.find('>') {
                            let after_gt = &tail[gt + 1..];
                            if let Some(end_script) = after_gt.find("</script>") {
                                let json_str = after_gt[..end_script].trim();
                                if let Ok(sess) = serde_json::from_str::<Value>(json_str) {
                                    let is_anon = sess
                                        .get("isAnonymous")
                                        .and_then(|v| v.as_bool())
                                        .unwrap_or(false);
                                    if !is_anon {
                                        if let Some(tok) = sess
                                            .get("accessToken")
                                            .and_then(|v| v.as_str())
                                            .filter(|s| s.len() > 40)
                                        {
                                            new_access_token = Some(tok.to_string());
                                            if let Some(exp_ms) = sess
                                                .get("accessTokenExpirationTimestampMs")
                                                .and_then(|v| v.as_i64())
                                            {
                                                new_expires_at = (exp_ms / 1000).saturating_sub(60);
                                            }
                                            client_id_opt = sess
                                                .get("clientId")
                                                .and_then(|v| v.as_str())
                                                .map(|s| s.to_string());
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let token = new_access_token
        .ok_or_else(|| "Silent sp_dc token refresh did not yield a valid accessToken".to_string())?;

    if let Some(ft) = failed_token.map(str::trim).filter(|s| !s.is_empty()) {
        if token.trim() == ft {
            tracing::warn!("[Spotify] sp_dc refresh returned the same failed token; treating as stale");
            return Err("Silent sp_dc token refresh returned the same failed accessToken".to_string());
        }
    }

    db.set_setting(KEY_ACCESS_TOKEN, &token)?;
    db.set_setting(KEY_EXPIRES_AT, &new_expires_at.to_string())?;

    // Refresh client-token too if we have a clientId
    if let Some(cid) = client_id_opt.filter(|s| !s.is_empty()) {
        let ct_payload = json!({
            "client_data": {
                "client_version": "1.2.52.442.g0158585b",
                "client_id": cid,
                "js_sdk_data": {
                    "device_brand": "unknown",
                    "device_model": "unknown",
                    "os": "windows",
                    "os_version": "NT 10.0",
                    "device_id": "aether-desktop-v2",
                    "device_type": "computer"
                }
            }
        });
        if let Ok(ct_resp) = http
            .post("https://clienttoken.spotify.com/v1/clienttoken")
            .header("Accept", "application/json")
            .header("User-Agent", BROWSER_UA)
            .json(&ct_payload)
            .send()
            .await
        {
            if ct_resp.status().is_success() {
                if let Ok(ct_json) = ct_resp.json::<Value>().await {
                    if let Some(ct_tok) = ct_json
                        .pointer("/granted_token/token")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                    {
                        let _ = db.set_setting(KEY_CLIENT_TOKEN, ct_tok);
                        tracing::info!("[Spotify] Silently refreshed spotify_client_token");
                    }
                }
            }
        }
    }

    tracing::info!(
        "[Spotify] Silently refreshed spotify_access_token via sp_dc (expires_at={})",
        new_expires_at
    );
    Ok(token)
}

struct FailedTokenResetGuard;

impl Drop for FailedTokenResetGuard {
    fn drop(&mut self) {
        let mut guard = SILENT_REFRESH_FAILED_TOKEN
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        *guard = None;
    }
}

async fn refresh_spotify_token_via_hidden_webview(
    db: &Database,
    failed_token: Option<&str>,
) -> Result<String, String> {
    let app = APP_HANDLE
        .get()
        .ok_or_else(|| "AppHandle not initialized for silent WebView refresh".to_string())?;
    let proxy_port = *PROXY_PORT
        .get()
        .ok_or_else(|| "Proxy port not initialized for silent WebView refresh".to_string())?;

    // Single-flight guard so concurrent 401s don't spawn multiple hidden windows
    let _guard = SILENT_REFRESH_LOCK.lock().await;

    let failed_trimmed = failed_token.map(str::trim).filter(|s| !s.is_empty());

    // Re-check DB in case another task just finished refreshing while we waited for the lock
    let now = Utc::now().timestamp();
    if let (Ok(Some(tok)), Ok(Some(exp_str))) = (
        db.get_setting(KEY_ACCESS_TOKEN),
        db.get_setting(KEY_EXPIRES_AT),
    ) {
        let tok_trimmed = tok.trim();
        if !tok_trimmed.is_empty() {
            if let Ok(exp) = exp_str.parse::<i64>() {
                let not_failed = failed_trimmed.map_or(true, |ft| tok_trimmed != ft);
                if exp > now + 900 && not_failed {
                    tracing::info!("[Spotify] Silent refresh already completed by peer task");
                    return Ok(tok);
                }
            }
        }
    }

    let _ = db.invalidate_expiry_if_token_matches(KEY_ACCESS_TOKEN, KEY_EXPIRES_AT, failed_trimmed);

    {
        let mut failed_guard = SILENT_REFRESH_FAILED_TOKEN
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        *failed_guard = failed_trimmed.map(|s| s.to_string());
    }
    let _failed_reset_guard = FailedTokenResetGuard;

    tracing::info!(
        "[Spotify] Starting automatic silent hidden-WebView token refresh (port={})",
        proxy_port
    );

    #[cfg(target_os = "android")]
    {
        let _ = (app, proxy_port);
        return Err("Hidden WebView refresh is not supported on Android".to_string());
    }

    #[cfg(not(target_os = "android"))]
    let result = {
        // Close any stale hidden window first
        if let Some(old) = app.get_webview_window("spotify-silent-refresh") {
            let _ = old.close();
        }

        let (tx, rx) = oneshot::channel::<SpotifyCapturePayload>();
        {
            let mut waiter = SILENT_REFRESH_WAITER.lock().await;
            *waiter = Some(tx);
        }

        let open_url: Url = "https://open.spotify.com/"
            .parse()
            .map_err(|e| format!("Invalid open.spotify.com URL: {e}"))?;
        let init_script = build_spotify_capture_script(proxy_port);

        let win = match WebviewWindowBuilder::new(
            app,
            "spotify-silent-refresh",
            WebviewUrl::External(open_url),
        )
        .title("Aether Spotify Refresh")
        .inner_size(800.0, 600.0)
        .visible(false)
        .skip_taskbar(true)
        .decorations(false)
        .initialization_script(&init_script)
        .build()
        {
            Ok(w) => w,
            Err(e) => {
                let mut waiter = SILENT_REFRESH_WAITER.lock().await;
                *waiter = None;
                return Err(format!("Failed to create hidden Spotify refresh WebView: {e}"));
            }
        };

        let res = tokio::time::timeout(Duration::from_secs(15), rx).await;

        // Always clean up waiter and destroy hidden window immediately (0 MB lingering RAM!)
        {
            let mut waiter = SILENT_REFRESH_WAITER.lock().await;
            *waiter = None;
        }
        let _ = win.close();
        if let Some(w) = app.get_webview_window("spotify-silent-refresh") {
            let _ = w.close();
        }
        res
    };

    #[cfg(not(target_os = "android"))]
    match result {
        Ok(Ok(captured)) => {
            let tok = captured.access_token.trim().to_string();
            if tok.len() > 40 {
                tracing::info!("[Spotify] Hidden-WebView silent refresh succeeded; hidden window destroyed");
                Ok(tok)
            } else {
                Err("Hidden-WebView captured invalid short token".to_string())
            }
        }
        Ok(Err(_)) => {
            tracing::warn!("[Spotify] Hidden-WebView silent refresh channel closed");
            Err("Silent refresh channel closed".to_string())
        }
        Err(_) => {
            tracing::warn!("[Spotify] Hidden-WebView silent refresh timed out after 15s (user may need to sign in)");
            Err("Silent WebView refresh timed out after 15 seconds".to_string())
        }
    }
}

pub async fn ensure_fresh_spotify_token(
    db: &Database,
    http: &Client,
    force_refresh: bool,
) -> Result<String, String> {
    ensure_fresh_spotify_token_inner(db, http, force_refresh, None).await
}

pub async fn ensure_fresh_spotify_token_after_401(
    db: &Database,
    http: &Client,
    failed_token: &str,
) -> Result<String, String> {
    ensure_fresh_spotify_token_inner(db, http, true, Some(failed_token)).await
}

async fn ensure_fresh_spotify_token_inner(
    db: &Database,
    http: &Client,
    force_refresh: bool,
    failed_token: Option<&str>,
) -> Result<String, String> {
    let access_token = db.get_setting(KEY_ACCESS_TOKEN)?;
    let expires_at: i64 = db
        .get_setting(KEY_EXPIRES_AT)?
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);

    let now = Utc::now().timestamp();
    let failed_trimmed = failed_token.map(str::trim).filter(|s| !s.is_empty());

    if let Some(ft) = failed_trimmed {
        if let Some(ref cur) = access_token {
            let cur_t = cur.trim();
            if !cur_t.is_empty()
                && cur_t != ft
                && expires_at > 0
                && now < expires_at.saturating_sub(900)
            {
                return Ok(cur.clone());
            }
        }
        db.invalidate_expiry_if_token_matches(KEY_ACCESS_TOKEN, KEY_EXPIRES_AT, Some(ft))?;
    } else if force_refresh {
        let cur_tok = access_token
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        db.invalidate_expiry_if_token_matches(KEY_ACCESS_TOKEN, KEY_EXPIRES_AT, cur_tok)?;
    }

    let effective_failed: Option<String> = failed_trimmed.map(|s| s.to_string()).or_else(|| {
        if force_refresh {
            access_token
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
        } else {
            None
        }
    });

    // Consider token stale if within 15 minutes of expiry (i.e. >45 min old on a 60 min token) or force_refresh
    let is_fresh = !force_refresh
        && access_token
            .as_deref()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
        && (expires_at > 0 && now < expires_at.saturating_sub(900));

    if is_fresh {
        return Ok(access_token.unwrap());
    }

    // 1. Try silent web refresh via saved sp_dc cookie
    if let Ok(refreshed) =
        refresh_spotify_token_via_sp_dc(db, http, effective_failed.as_deref()).await
    {
        return Ok(refreshed);
    }

    // 2. Fallback: Automatic silent hidden-WebView refresh (handles Spotify's TOTP requirement seamlessly!)
    if access_token
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
        || db
            .get_setting(KEY_SP_DC)?
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
    {
        if let Ok(refreshed) =
            refresh_spotify_token_via_hidden_webview(db, effective_failed.as_deref()).await
        {
            return Ok(refreshed);
        }
    }

    // 3. Try OAuth / Device-Pairing refresh token (with ES256 DPoP when keypair is persisted)
    if let Some(refresh_token) = db.get_setting(KEY_REFRESH_TOKEN)?.filter(|s| !s.is_empty()) {
        let has_dpop = db
            .get_setting(KEY_DPOP_PKCS8)?
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        let client_id = db
            .get_setting(KEY_CLIENT_ID)?
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| SPOTIFY_DESKTOP_CLIENT_ID.to_string());

        tracing::info!(
            "[Spotify] Refreshing expired OAuth access token (dpop={})",
            has_dpop
        );

        let form = [
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh_token.as_str()),
            ("client_id", client_id.as_str()),
        ];

        let resp = if has_dpop {
            let dpop = load_or_create_dpop_key(db)?;
            post_token_with_dpop(http, &dpop, &form).await?
        } else {
            http.post(SPOTIFY_TOKEN_URL)
                .form(&form)
                .send()
                .await
                .map_err(|e| format!("Spotify token refresh failed: {e}"))?
        };

        if resp.status().is_success() {
            let tokens: SpotifyTokenResponse = resp
                .json()
                .await
                .map_err(|e| format!("Failed to parse refreshed Spotify token: {e}"))?;

            let is_same_failed = effective_failed
                .as_deref()
                .map(|ft| tokens.access_token.trim() == ft)
                .unwrap_or(false);
            if !is_same_failed {
                let new_expires_at =
                    Utc::now().timestamp() + tokens.expires_in.saturating_sub(60);
                db.set_setting(KEY_ACCESS_TOKEN, &tokens.access_token)?;
                if let Some(ref rt) = tokens.refresh_token {
                    db.set_setting(KEY_REFRESH_TOKEN, rt)?;
                }
                db.set_setting(KEY_EXPIRES_AT, &new_expires_at.to_string())?;
                if !has_web_client_token(db) {
                    if let Ok(ct) = fetch_spotify_client_token(http, &client_id).await {
                        let _ = db.set_setting(KEY_CLIENT_TOKEN, &ct);
                    }
                }
                return Ok(tokens.access_token);
            }
        }
    }

    // 4. Fallback to existing token if not forced
    if !force_refresh {
        if let Some(tok) = access_token.filter(|s| !s.trim().is_empty()) {
            return Ok(tok);
        }
    }

    Err("Spotify session expired — sign in with Spotify again to refresh.".to_string())
}

async fn ensure_valid_access_token(db: &Database, http: &Client) -> Result<String, String> {
    ensure_fresh_spotify_token(db, http, false).await
}

fn parse_spotify_api_track(track_obj: &Value) -> Option<Track> {
    let sid = track_obj.get("id").and_then(|v| v.as_str())?;
    if sid.is_empty() {
        return None;
    }
    let title = track_obj
        .get("name")
        .and_then(|v| v.as_str())?
        .trim()
        .to_string();
    if title.is_empty() {
        return None;
    }

    let artist = track_obj
        .get("artists")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_else(|| "Unknown Artist".to_string());

    let album_obj = track_obj.get("album");
    let album = album_obj
        .and_then(|a| a.get("name"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let album_id = album_obj
        .and_then(|a| a.get("id"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let release_date = album_obj
        .and_then(|a| a.get("release_date"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let artwork_url = pick_spotify_image(album_obj.and_then(|a| a.get("images")));

    let duration_ms = track_obj
        .get("duration_ms")
        .and_then(|d| d.as_i64())
        .unwrap_or(0);
    let is_explicit = track_obj
        .get("explicit")
        .and_then(|b| b.as_bool())
        .unwrap_or(false);

    Some(Track {
        id: format!("spotify:{sid}"),
        source: "spotify".to_string(),
        title,
        artist,
        album,
        album_id,
        duration_ms,
        artwork_url,
        release_date,
        added_at: None,
        ytm_video_id: None,
        spotify_id: Some(sid.to_string()),
        is_explicit,
        play_count_text: None,
    })
}

async fn fetch_spotify_paginated_tracks(
    http: &Client,
    token: &str,
    initial_url: &str,
    max_tracks: usize,
) -> Result<Vec<Track>, String> {
    let mut tracks = Vec::new();
    let mut next_url = Some(initial_url.to_string());

    while let Some(url) = next_url {
        if tracks.len() >= max_tracks {
            break;
        }
        let resp = http
            .get(&url)
            .bearer_auth(token)
            .header("User-Agent", BROWSER_UA)
            .send()
            .await
            .map_err(|e| format!("Spotify API request failed: {e}"))?;

        if !resp.status().is_success() {
            tracing::warn!("[Spotify] Track page returned HTTP {}", resp.status());
            break;
        }

        let json: Value = resp
            .json()
            .await
            .map_err(|e| format!("Spotify API JSON decode failed: {e}"))?;

        if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
            for item in items {
                if let Some(t_obj) = item.get("track") {
                    if let Some(track) = parse_spotify_api_track(t_obj) {
                        tracks.push(track);
                        if tracks.len() >= max_tracks {
                            break;
                        }
                    }
                }
            }
        }

        next_url = json
            .get("next")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
    }

    Ok(tracks)
}

async fn spotify_sync_library_pathfinder(
    db: &Database,
    http: &Client,
) -> Result<Vec<Playlist>, String> {
    tracing::info!("[Spotify] Starting full library sync via Pathfinder v2 GraphQL");
    let _ = fetch_and_save_pathfinder_profile(db, http).await;

    let mut synced = Vec::new();
    let now = Utc::now().to_rfc3339();

    // 1. Sync ALL Liked Songs via Pathfinder fetchLibraryTracks (full pagination up to 10,000 tracks)
    match fetch_pathfinder_liked_tracks(db, http, 10_000).await {
        Ok((liked_tracks, total_count)) if !liked_tracks.is_empty() => {
            if let Err(e) = db.add_favorites_batch(&liked_tracks) {
                tracing::warn!("[Spotify] Failed to add liked songs to favorites: {e}");
            }
            let art = liked_tracks
                .first()
                .map(|t| t.artwork_url.clone())
                .unwrap_or_default();
            let liked_pl = Playlist {
                id: "spotify:liked".to_string(),
                name: "Spotify Liked Songs".to_string(),
                description: format!("Synced from your Spotify Liked Songs ({total_count} total)"),
                source: "spotify".to_string(),
                source_url: Some("https://open.spotify.com/collection/tracks".to_string()),
                artwork_url: art,
                track_count: liked_tracks.len(),
                tracks: liked_tracks,
                created_at: now.clone(),
            };
            if let Ok(saved) = db.upsert_playlist_with_tracks(&liked_pl) {
                tracing::info!(
                    "[Spotify] Synced {} / {} Liked Songs via Pathfinder v2",
                    saved.track_count,
                    total_count
                );
                synced.push(saved);
            }
        }
        Ok(_) => tracing::info!("[Spotify] No Liked Songs found in library"),
        Err(e) => tracing::warn!("[Spotify] Pathfinder fetchLibraryTracks skipped: {e}"),
    }

    // 2. Sync User Playlists via Pathfinder libraryV3 + fetchPlaylist (up to 25 playlists)
    let lib_vars = json!({
        "filters": ["Playlists"],
        "order": null,
        "textFilter": "",
        "features": ["LIKED_SONGS", "YOUR_EPISODES_V2", "PRERELEASES", "EVENTS"],
        "limit": 50,
        "offset": 0,
        "flatten": false,
        "expandedFolders": [],
        "folderUri": null,
        "includeFoldersWhenFlattening": true
    });

    match pathfinder_query(db, http, "libraryV3", HASH_LIBRARY_V3, lib_vars).await {
        Ok(data) => {
            if let Some(items) = data
                .pointer("/data/me/libraryV3/items")
                .and_then(|v| v.as_array())
            {
                let mut pl_ids: Vec<(String, String, String, String)> = Vec::new();
                let mut seen = HashSet::new();

                for entry in items {
                    let uri = entry
                        .pointer("/item/_uri")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    if !uri.starts_with("spotify:playlist:") {
                        continue;
                    }
                    let Some(pid) = uri.strip_prefix("spotify:playlist:") else {
                        continue;
                    };
                    if pid.is_empty() || !seen.insert(pid.to_string()) {
                        continue;
                    }
                    let pdata = entry.pointer("/item/data");
                    let fallback_name = pdata
                        .and_then(|d| d.get("name"))
                        .and_then(|v| v.as_str())
                        .map(clean_nbsp)
                        .unwrap_or_default();
                    let fallback_desc = pdata
                        .and_then(|d| d.get("description"))
                        .and_then(|v| v.as_str())
                        .map(strip_html_tags)
                        .unwrap_or_default();
                    let fallback_art = pdata
                        .map(extract_playlist_card_artwork)
                        .unwrap_or_default();
                    pl_ids.push((pid.to_string(), fallback_name, fallback_desc, fallback_art));
                }

                tracing::info!(
                    "[Spotify] Pathfinder libraryV3 found {} playlists (syncing up to 25)",
                    pl_ids.len()
                );

                for (pid, fb_name, fb_desc, fb_art) in pl_ids.into_iter().take(50) {
                    match fetch_pathfinder_playlist(db, http, &pid, 5000).await {
                        Ok(mut pl) => {
                            if pl.name == "Spotify Playlist" && !fb_name.is_empty() {
                                pl.name = fb_name;
                            }
                            if pl.description.is_empty() && !fb_desc.is_empty() {
                                pl.description = fb_desc;
                            }
                            if pl.artwork_url.is_empty() && !fb_art.is_empty() {
                                pl.artwork_url = fb_art;
                            }
                            pl.created_at = now.clone();
                            if let Ok(saved) = db.upsert_playlist_with_tracks(&pl) {
                                synced.push(saved);
                            }
                        }
                        Err(e) => {
                            tracing::warn!("[Spotify] Skipped playlist {}: {}", pid, e);
                        }
                    }
                }
            }
        }
        Err(e) => tracing::warn!("[Spotify] Pathfinder libraryV3 failed: {e}"),
    }

    tracing::info!(
        "[Spotify] Pathfinder library sync complete ({} playlists persisted)",
        synced.len()
    );
    Ok(synced)
}

pub async fn spotify_sync_library(db: &Database, http: &Client) -> Result<Vec<Playlist>, String> {
    let token = ensure_valid_access_token(db, http).await?;

    // Primary: Pathfinder v2 GraphQL (avoids HTTP 429 on Web Player tokens!)
    if has_web_client_token(db) || db.get_setting(KEY_REFRESH_TOKEN)?.is_none() {
        let res = spotify_sync_library_pathfinder(db, http).await?;
        if !res.is_empty() || has_web_client_token(db) {
            let _ = ensure_spotify_product_backfill(db, http).await;
            return Ok(res);
        }
    }

    // Fallback: Standard Web API /v1/me/* ONLY for PKCE Developer OAuth tokens without client-token
    tracing::info!("[Spotify] Starting PKCE OAuth /v1/me library sync");
    let _ = ensure_spotify_product_backfill(db, http).await;
    let mut synced = Vec::new();
    let now = Utc::now().to_rfc3339();

    match fetch_spotify_paginated_tracks(
        http,
        &token,
        "https://api.spotify.com/v1/me/tracks?limit=50",
        10_000,
    )
    .await
    {
        Ok(liked_tracks) if !liked_tracks.is_empty() => {
            let _ = db.add_favorites_batch(&liked_tracks);
            let art = liked_tracks
                .first()
                .map(|t| t.artwork_url.clone())
                .unwrap_or_default();
            let liked_pl = Playlist {
                id: "spotify:liked".to_string(),
                name: "Spotify Liked Songs".to_string(),
                description: "Synced from your Spotify Liked Songs".to_string(),
                source: "spotify".to_string(),
                source_url: Some("https://open.spotify.com/collection/tracks".to_string()),
                artwork_url: art,
                track_count: liked_tracks.len(),
                tracks: liked_tracks,
                created_at: now.clone(),
            };
            if let Ok(saved) = db.upsert_playlist_with_tracks(&liked_pl) {
                synced.push(saved);
            }
        }
        Ok(_) => {}
        Err(e) => tracing::warn!("[Spotify] PKCE Liked Songs sync skipped: {e}"),
    }

    let mut next_pl_url = Some("https://api.spotify.com/v1/me/playlists?limit=50".to_string());
    let mut pl_count = 0usize;

    while let Some(url) = next_pl_url.take() {
        if pl_count >= 50 {
            break;
        }
        let resp = http
            .get(&url)
            .bearer_auth(&token)
            .header("User-Agent", BROWSER_UA)
            .send()
            .await
            .map_err(|e| format!("Spotify /v1/me/playlists failed: {e}"))?;

        if !resp.status().is_success() {
            break;
        }

        let json: Value = resp
            .json()
            .await
            .map_err(|e| format!("Failed to decode playlists JSON: {e}"))?;

        if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
            for item in items {
                if pl_count >= 50 {
                    break;
                }
                let Some(pid) = item.get("id").and_then(|v| v.as_str()) else {
                    continue;
                };
                let name = item
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Spotify Playlist")
                    .to_string();
                let description = item
                    .get("description")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let artwork_url = pick_spotify_image(item.get("images"));

                let tracks_url = format!("https://api.spotify.com/v1/playlists/{pid}/tracks?limit=100");
                let tracks =
                    match fetch_spotify_paginated_tracks(http, &token, &tracks_url, 5000).await {
                        Ok(t) => t,
                        Err(_) => continue,
                    };

                let pl = Playlist {
                    id: format!("spotify:playlist:{pid}"),
                    name,
                    description,
                    source: "spotify".to_string(),
                    source_url: Some(format!("https://open.spotify.com/playlist/{pid}")),
                    artwork_url,
                    track_count: tracks.len(),
                    tracks,
                    created_at: now.clone(),
                };

                if let Ok(saved) = db.upsert_playlist_with_tracks(&pl) {
                    pl_count += 1;
                    synced.push(saved);
                }
            }
        }

        next_url_assign(&mut next_pl_url, &json);
    }

    Ok(synced)
}

fn next_url_assign(target: &mut Option<String>, json: &Value) {
    *target = json
        .get("next")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
}
