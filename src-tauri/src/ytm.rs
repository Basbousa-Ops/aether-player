use std::collections::{HashMap, HashSet};
use std::sync::Arc;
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
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha1::{Digest as _, Sha1};
use sha2::Sha256;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{oneshot, Mutex};

use crate::db::Database;
use crate::models::{
    HomeSection, Playlist, SpotifyArtistDetail, SpotifySearchEntity, SpotifySearchResults, Track,
    YtmAuthStatus,
};

const YTM_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const KEY_YTM_COOKIES: &str = "ytm_cookies";
const KEY_YTM_SAPISID: &str = "ytm_sapisid";
const KEY_YTM_ACCOUNT_NAME: &str = "ytm_account_name";
const KEY_YTM_HANDLE: &str = "ytm_handle";
const KEY_YTM_AVATAR_URL: &str = "ytm_avatar_url";
const KEY_YTM_PRODUCT: &str = "ytm_product";
const KEY_YTM_OAUTH_CLIENT_ID: &str = "google_oauth_client_id";
const KEY_YTM_OAUTH_CLIENT_SECRET: &str = "google_oauth_client_secret";
const KEY_YTM_OAUTH_ACCESS_TOKEN: &str = "ytm_oauth_access_token";
const KEY_YTM_OAUTH_REFRESH_TOKEN: &str = "ytm_oauth_refresh_token";
const KEY_YTM_OAUTH_EXPIRES_AT: &str = "ytm_oauth_expires_at";
const YTM_OAUTH_REDIRECT_URI: &str = "http://127.0.0.1:43822/callback";
const YTM_OAUTH_SCOPES: &str = "openid profile email https://www.googleapis.com/auth/youtube.readonly";
const YTM_DEVICE_DEFAULT_CLIENT_ID: &str =
    "861556708454-d6dlm3lh05idd8npek18k6be8ba3oc68.apps.googleusercontent.com";
const YTM_DEVICE_DEFAULT_CLIENT_SECRET: &str = "SboVhoG9s0rNafixCSGGKXAT";
const YTM_DEVICE_SCOPE: &str = "https://www.googleapis.com/auth/youtube";
const YTM_DEVICE_CODE_URL: &str = "https://oauth2.googleapis.com/device/code";
const YTM_OAUTH_TOKEN_URL: &str = "https://oauth2.googleapis.com/token";

static ACTIVE_YTM_DEVICE_CODE: Lazy<Mutex<Option<String>>> = Lazy::new(|| Mutex::new(None));

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmDeviceAuthSession {
    pub device_code: String,
    pub user_code: String,
    pub verification_url: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct YtmDevicePollResult {
    pub status: String,
    pub auth: Option<YtmAuthStatus>,
    pub error: Option<String>,
}

fn collect_account_items<'a>(val: &'a Value, out: &mut Vec<&'a Value>) {
    match val {
        Value::Object(map) => {
            if let Some(item) = map.get("accountItem") {
                out.push(item);
            }
            for v in map.values() {
                collect_account_items(v, out);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_account_items(item, out);
            }
        }
        _ => {}
    }
}

fn find_selected_account_item(val: &Value) -> Option<&Value> {
    let mut items = Vec::new();
    collect_account_items(val, &mut items);
    items
        .iter()
        .copied()
        .find(|item| item.get("isSelected").and_then(|v| v.as_bool()) == Some(true))
        .or_else(|| items.into_iter().next())
}

fn detect_ytm_product(data: &Value) -> Option<String> {
    if let Some(item) = find_selected_account_item(data) {
        if item
            .get("shouldShowPremiumLogo")
            .and_then(|v| v.as_bool())
            == Some(true)
        {
            return Some("Premium".to_string());
        }
        if let Some(statuses) = item.get("unlimitedStatus").and_then(|v| v.as_array()) {
            for st in statuses {
                let txt = runs_text(Some(st)).to_lowercase();
                if txt.contains("premium") {
                    return Some("Premium".to_string());
                }
            }
        }
        return Some("Free".to_string());
    }

    let lower = data.to_string().to_lowercase();
    if lower.contains("get music premium")
        || lower.contains("get youtube premium")
        || lower.contains("upgrade to music premium")
        || lower.contains("upgrade to premium")
        || lower.contains("get premium")
        || lower.contains("try it free")
        || lower.contains("\"text\":\"upgrade\"")
        || lower.contains("\"simpletext\":\"upgrade\"")
    {
        return Some("Free".to_string());
    }
    if lower.contains("music premium")
        || lower.contains("youtube premium")
        || lower.contains("paid memberships")
        || lower.contains("manage membership")
        || lower.contains("purchases and memberships")
        || lower.contains("premium benefits")
        || lower.contains("youtube_music_premium")
    {
        return Some("Premium".to_string());
    }
    None
}

const GOOGLE_YTM_LOGIN_URL: &str = "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26app%3Ddesktop%26hl%3Den%26next%3Dhttps%253A%252F%252Fmusic.youtube.com%252F";

static GOOGLE_THUMB_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"=(?:w\d+-h\d+|s\d+)[^&?]*$").expect("valid thumb regex"));

static LIST_PARAM_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"[?&]list=([A-Za-z0-9_-]+)").expect("valid list param regex"));

// ─── YouTube Music SAPISIDHASH Authentication ─────────────────────────────────

#[derive(Debug, Clone)]
pub struct YtmAuth {
    pub cookies: String,
    pub sapisid: String,
}

impl YtmAuth {
    pub fn load(db: &Database) -> Option<Self> {
        let cookies = db.get_setting(KEY_YTM_COOKIES).ok().flatten()?;
        let sapisid = db.get_setting(KEY_YTM_SAPISID).ok().flatten()?;
        if cookies.trim().is_empty() || sapisid.trim().is_empty() {
            return None;
        }
        Some(Self { cookies, sapisid })
    }

    pub fn sapisid_hash(&self) -> String {
        let ts = Utc::now().timestamp();
        let input = format!("{ts} {} https://music.youtube.com", self.sapisid);
        let digest = Sha1::digest(input.as_bytes());
        let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
        format!("SAPISIDHASH {ts}_{hex}")
    }
}

fn has_ytm_oauth_tokens(db: &Database) -> bool {
    db.get_setting(KEY_YTM_OAUTH_ACCESS_TOKEN)
        .ok()
        .flatten()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
        || db
            .get_setting(KEY_YTM_OAUTH_REFRESH_TOKEN)
            .ok()
            .flatten()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
}

pub fn ytm_get_status(db: &Database) -> Result<YtmAuthStatus, String> {
    let connected = YtmAuth::load(db).is_some() || has_ytm_oauth_tokens(db);
    let account_name = db.get_setting(KEY_YTM_ACCOUNT_NAME)?;
    let handle = db.get_setting(KEY_YTM_HANDLE)?;
    let avatar_url = db.get_setting(KEY_YTM_AVATAR_URL)?;
    let product = db.get_setting(KEY_YTM_PRODUCT)?;

    Ok(YtmAuthStatus {
        connected,
        account_name,
        handle,
        avatar_url,
        product,
    })
}

fn persist_ytm_account_profile(
    db: &Database,
    account_name: &str,
    handle: &Option<String>,
    avatar_url: &Option<String>,
    product: &Option<String>,
) {
    let trimmed_name = account_name.trim();
    if !trimmed_name.is_empty() {
        let existing_name = db.get_setting(KEY_YTM_ACCOUNT_NAME).ok().flatten();
        let should_write_name = trimmed_name != "YouTube Music User"
            || existing_name
                .as_deref()
                .map(|s| s.trim().is_empty())
                .unwrap_or(true);
        if should_write_name {
            let _ = db.set_setting(KEY_YTM_ACCOUNT_NAME, trimmed_name);
        }
    }
    if let Some(ref h) = handle {
        if !h.trim().is_empty() {
            let _ = db.set_setting(KEY_YTM_HANDLE, h.trim());
        }
    }
    if let Some(ref av) = avatar_url {
        if !av.trim().is_empty() {
            let _ = db.set_setting(KEY_YTM_AVATAR_URL, av.trim());
        }
    }
    if let Some(ref prod) = product {
        if !prod.trim().is_empty() {
            let _ = db.set_setting(KEY_YTM_PRODUCT, prod.trim());
        }
    }
}

pub async fn ytm_get_status_with_backfill(
    db: &Database,
    http: &Client,
) -> Result<YtmAuthStatus, String> {
    let status = ytm_get_status(db)?;
    if !status.connected {
        return Ok(status);
    }

    let needs_backfill = status.product.is_none()
        || status
            .account_name
            .as_deref()
            .map(|s| s.trim().is_empty() || s == "YouTube Music User")
            .unwrap_or(true);
    if !needs_backfill {
        return Ok(status);
    }

    if let Some(auth) = YtmAuth::load(db) {
        let (account_name, handle, avatar_url, product) = fetch_ytm_account_info(http, &auth).await;
        persist_ytm_account_profile(db, &account_name, &handle, &avatar_url, &product);
        return Ok(ytm_get_status(db).unwrap_or(status));
    }

    if has_ytm_oauth_tokens(db) {
        match ensure_valid_ytm_oauth_token(db, http).await {
            Ok(Some(token)) if !token.trim().is_empty() => {
                let (account_name, handle, avatar_url, product) =
                    fetch_ytm_oauth_account_info(http, token.trim()).await;
                persist_ytm_account_profile(db, &account_name, &handle, &avatar_url, &product);
                tracing::info!(
                    "[YTM] Backfilled OAuth profile: name='{}', handle={:?}, product={:?}",
                    account_name,
                    handle,
                    product
                );
                return Ok(ytm_get_status(db).unwrap_or(status));
            }
            Ok(_) => {}
            Err(e) => {
                tracing::warn!("[YTM] Soft-failing status backfill token refresh: {e}");
            }
        }
    }

    Ok(status)
}

pub fn ytm_disconnect(db: &Database) -> Result<(), String> {
    let _ = db.delete_setting(KEY_YTM_COOKIES);
    let _ = db.delete_setting(KEY_YTM_SAPISID);
    let _ = db.delete_setting(KEY_YTM_ACCOUNT_NAME);
    let _ = db.delete_setting(KEY_YTM_HANDLE);
    let _ = db.delete_setting(KEY_YTM_AVATAR_URL);
    let _ = db.delete_setting(KEY_YTM_PRODUCT);
    let _ = db.delete_setting(KEY_YTM_OAUTH_ACCESS_TOKEN);
    let _ = db.delete_setting(KEY_YTM_OAUTH_REFRESH_TOKEN);
    let _ = db.delete_setting(KEY_YTM_OAUTH_EXPIRES_AT);
    tracing::info!("[YTM] Disconnected Google / YouTube Music session");
    Ok(())
}

fn resolve_google_oauth_client_id(db: &Database) -> Option<String> {
    db.get_setting(KEY_YTM_OAUTH_CLIENT_ID)
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            std::env::var("AETHER_GOOGLE_CLIENT_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            std::env::var("GOOGLE_OAUTH_CLIENT_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
}

fn resolve_google_oauth_client_secret(db: &Database) -> Option<String> {
    db.get_setting(KEY_YTM_OAUTH_CLIENT_SECRET)
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            std::env::var("AETHER_GOOGLE_CLIENT_SECRET")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .or_else(|| {
            std::env::var("GOOGLE_OAUTH_CLIENT_SECRET")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
}

fn resolve_ytm_device_client(db: &Database) -> (String, String) {
    if let Some(cid) = resolve_google_oauth_client_id(db) {
        let secret = resolve_google_oauth_client_secret(db).unwrap_or_default();
        (cid, secret)
    } else {
        (
            YTM_DEVICE_DEFAULT_CLIENT_ID.to_string(),
            YTM_DEVICE_DEFAULT_CLIENT_SECRET.to_string(),
        )
    }
}

async fn ytm_post_bearer(
    http: &Client,
    bearer_token: &str,
    endpoint: &str,
    body: Value,
) -> Result<Value, String> {
    let url = format!("https://music.youtube.com/youtubei/v1/{endpoint}?prettyPrint=false");
    let resp = http
        .post(&url)
        .header("User-Agent", YTM_USER_AGENT)
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .header("Accept-Language", "en-US,en;q=0.9")
        .header("Authorization", format!("Bearer {bearer_token}"))
        .header("X-Origin", "https://music.youtube.com")
        .header("X-Goog-AuthUser", "0")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("YTM {endpoint} Bearer request failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "YTM {endpoint} Bearer returned HTTP {}",
            resp.status()
        ));
    }

    resp.json::<Value>()
        .await
        .map_err(|e| format!("YTM {endpoint} Bearer JSON decode failed: {e}"))
}

fn ytm_tv_context() -> Value {
    json!({
        "client": {
            "clientName": "TVHTML5",
            "clientVersion": "7.20250101.00.00",
            "hl": "en",
            "gl": "US"
        }
    })
}

async fn ytm_post_tv_bearer(
    http: &Client,
    bearer_token: &str,
    endpoint: &str,
    body: Value,
) -> Result<Value, String> {
    let url = format!("https://www.youtube.com/youtubei/v1/{endpoint}?prettyPrint=false");
    let resp = http
        .post(&url)
        .header("User-Agent", YTM_USER_AGENT)
        .header("Accept-Language", "en-US,en;q=0.9")
        .header("Authorization", format!("Bearer {bearer_token}"))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("YTM TV {endpoint} Bearer request failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "YTM TV {endpoint} Bearer returned HTTP {}",
            resp.status()
        ));
    }

    resp.json::<Value>()
        .await
        .map_err(|e| format!("YTM TV {endpoint} Bearer JSON decode failed: {e}"))
}

async fn fetch_ytm_oauth_account_info(
    http: &Client,
    access_token: &str,
) -> (String, Option<String>, Option<String>, Option<String>) {
    // Primary: TVHTML5 InnerTube account/accounts_list with Bearer token (works with Device Pairing OAuth tokens)
    let tv_body = json!({
        "context": ytm_tv_context()
    });
    if let Ok(data) = ytm_post_tv_bearer(http, access_token, "account/accounts_list", tv_body).await {
        let product = detect_ytm_product(&data);
        if let Some(item) = find_selected_account_item(&data) {
            let name = runs_text(item.get("accountName"));
            let handle = runs_text(item.get("channelHandle"));
            let avatar = best_thumbnail(item.pointer("/accountPhoto/thumbnails"));
            if !name.is_empty() || !handle.is_empty() || !avatar.is_empty() || product.is_some() {
                return (
                    if name.is_empty() {
                        "YouTube Music User".to_string()
                    } else {
                        name
                    },
                    if handle.is_empty() {
                        None
                    } else {
                        Some(handle)
                    },
                    if avatar.is_empty() {
                        None
                    } else {
                        Some(avatar)
                    },
                    product,
                );
            }
        }
    }

    // Secondary: InnerTube WEB_REMIX account/account_menu with Bearer token
    let body = json!({
        "context": ytm_context(),
        "deviceTheme": "DEVICE_THEME_SUPPORTED",
        "userInterfaceTheme": "USER_INTERFACE_THEME_DARK"
    });
    if let Ok(data) = ytm_post_bearer(http, access_token, "account/account_menu", body).await {
        let product = detect_ytm_product(&data);
        if let Some(hdr) = find_active_account_header(&data) {
            let name = runs_text(hdr.get("accountName"));
            let handle = runs_text(hdr.get("channelHandle"));
            let avatar = best_thumbnail(hdr.pointer("/accountPhoto/thumbnails"));
            if !name.is_empty() || !handle.is_empty() || !avatar.is_empty() {
                return (
                    if name.is_empty() {
                        "YouTube Music User".to_string()
                    } else {
                        name
                    },
                    if handle.is_empty() {
                        None
                    } else {
                        Some(handle)
                    },
                    if avatar.is_empty() {
                        None
                    } else {
                        Some(avatar)
                    },
                    product,
                );
            }
        }
        if product.is_some() {
            // Try Data API v3 for name/handle/avatar while preserving detected product
            if let Some((name, handle, avatar)) = fetch_yt_channel_snippet(http, access_token).await {
                return (name, handle, avatar, product);
            }
            return ("YouTube Music User".to_string(), None, None, product);
        }
    }

    // Fallback: YouTube Data API v3 channels?part=snippet&mine=true
    if let Some((name, handle, avatar)) = fetch_yt_channel_snippet(http, access_token).await {
        return (name, handle, avatar, None);
    }

    ("YouTube Music User".to_string(), None, None, None)
}

async fn fetch_yt_channel_snippet(
    http: &Client,
    access_token: &str,
) -> Option<(String, Option<String>, Option<String>)> {
    let resp = http
        .get("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true")
        .bearer_auth(access_token)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let val = resp.json::<Value>().await.ok()?;
    let snippet = val.pointer("/items/0/snippet")?;
    let title = snippet
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("YouTube Music User")
        .to_string();
    let custom_url = snippet
        .get("customUrl")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let avatar = snippet
        .pointer("/thumbnails/high/url")
        .or_else(|| snippet.pointer("/thumbnails/medium/url"))
        .or_else(|| snippet.pointer("/thumbnails/default/url"))
        .and_then(|v| v.as_str())
        .map(upscale_thumbnail)
        .filter(|s| !s.is_empty());
    Some((title, custom_url, avatar))
}

pub async fn ensure_valid_ytm_oauth_token(
    db: &Database,
    http: &Client,
) -> Result<Option<String>, String> {
    let access_token = db
        .get_setting(KEY_YTM_OAUTH_ACCESS_TOKEN)
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let refresh_token = db
        .get_setting(KEY_YTM_OAUTH_REFRESH_TOKEN)
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let expires_at = db
        .get_setting(KEY_YTM_OAUTH_EXPIRES_AT)
        .ok()
        .flatten()
        .and_then(|s| s.trim().parse::<i64>().ok());

    let now = Utc::now().timestamp();
    let is_fresh = match (&access_token, expires_at) {
        (Some(_), Some(exp)) => now + 60 < exp,
        (Some(_), None) => true,
        _ => false,
    };
    if is_fresh {
        return Ok(access_token);
    }

    let Some(rt) = refresh_token else {
        return Ok(access_token);
    };

    let (client_id, client_secret) = resolve_ytm_device_client(db);
    let mut form_fields: Vec<(&str, &str)> = vec![
        ("client_id", client_id.as_str()),
        ("refresh_token", rt.as_str()),
        ("grant_type", "refresh_token"),
    ];
    if !client_secret.is_empty() {
        form_fields.push(("client_secret", client_secret.as_str()));
    }

    tracing::info!("[YTM] Refreshing expired Google OAuth access token");
    let resp = http
        .post(YTM_OAUTH_TOKEN_URL)
        .form(&form_fields)
        .send()
        .await
        .map_err(|e| format!("Google OAuth token refresh failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        tracing::warn!("[YTM] Token refresh HTTP {status}: {body}");
        return Err(format!("Google OAuth token refresh failed (HTTP {status})"));
    }

    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Google OAuth refresh JSON: {e}"))?;

    let fresh_token = val
        .get("access_token")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Google OAuth refresh response missing access_token".to_string())?
        .to_string();

    let expires_in = val
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .unwrap_or(3600);
    let new_expires_at = Utc::now().timestamp() + expires_in.saturating_sub(60);

    let _ = db.set_setting(KEY_YTM_OAUTH_ACCESS_TOKEN, &fresh_token);
    let _ = db.set_setting(KEY_YTM_OAUTH_EXPIRES_AT, &new_expires_at.to_string());
    if let Some(new_rt) = val
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let _ = db.set_setting(KEY_YTM_OAUTH_REFRESH_TOKEN, new_rt);
    }

    tracing::info!("[YTM] Refreshed Google OAuth access token successfully");
    Ok(Some(fresh_token))
}

pub async fn ytm_device_pair_start(
    db: &Database,
    http: &Client,
) -> Result<YtmDeviceAuthSession, String> {
    let (client_id, _) = resolve_ytm_device_client(db);
    let form_fields = [
        ("client_id", client_id.as_str()),
        ("scope", YTM_DEVICE_SCOPE),
    ];

    let resp = http
        .post(YTM_DEVICE_CODE_URL)
        .form(&form_fields)
        .send()
        .await
        .map_err(|e| format!("Failed to request Google device code: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Google device code request failed (HTTP {status}): {body}"
        ));
    }

    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Google device code JSON: {e}"))?;

    let device_code = val
        .get("device_code")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Google device code response missing device_code".to_string())?
        .to_string();
    let user_code = val
        .get("user_code")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Google device code response missing user_code".to_string())?
        .to_string();
    let verification_url = val
        .get("verification_url")
        .or_else(|| val.get("verification_uri"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("https://www.google.com/device")
        .to_string();
    let expires_in = val
        .get("expires_in")
        .and_then(|v| v.as_u64())
        .unwrap_or(1800);
    let interval = val.get("interval").and_then(|v| v.as_u64()).unwrap_or(5);

    {
        let mut active = ACTIVE_YTM_DEVICE_CODE.lock().await;
        *active = Some(device_code.clone());
    }

    tracing::info!(
        "[YTM] Device pairing started (user_code={}, url={}, expires_in={}s, interval={}s)",
        user_code,
        verification_url,
        expires_in,
        interval
    );

    Ok(YtmDeviceAuthSession {
        device_code,
        user_code,
        verification_url,
        expires_in,
        interval,
    })
}

pub async fn ytm_device_pair_poll(
    app: &AppHandle,
    db: &Database,
    http: &Client,
    device_code: &str,
) -> Result<YtmDevicePollResult, String> {
    let code = device_code.trim();
    if code.is_empty() {
        return Err("Missing device_code".to_string());
    }

    let (client_id, client_secret) = resolve_ytm_device_client(db);
    let mut form_fields: Vec<(&str, &str)> = vec![
        ("client_id", client_id.as_str()),
        ("device_code", code),
        ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
    ];
    if !client_secret.is_empty() {
        form_fields.push(("client_secret", client_secret.as_str()));
    }

    let resp = http
        .post(YTM_OAUTH_TOKEN_URL)
        .form(&form_fields)
        .send()
        .await
        .map_err(|e| format!("Google device token poll failed: {e}"))?;

    let status_code = resp.status();
    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse Google device token JSON: {e}"))?;

    if !status_code.is_success() {
        let err_code = val
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown_error");
        let err_desc = val
            .get("error_description")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        return match err_code {
            "authorization_pending" => Ok(YtmDevicePollResult {
                status: "pending".to_string(),
                auth: None,
                error: None,
            }),
            "slow_down" => Ok(YtmDevicePollResult {
                status: "slow_down".to_string(),
                auth: None,
                error: None,
            }),
            "access_denied" => {
                let mut active = ACTIVE_YTM_DEVICE_CODE.lock().await;
                if active.as_deref() == Some(code) {
                    *active = None;
                }
                Ok(YtmDevicePollResult {
                    status: "denied".to_string(),
                    auth: None,
                    error: err_desc.or_else(|| Some("Authorization was denied.".to_string())),
                })
            }
            "expired_token" => {
                let mut active = ACTIVE_YTM_DEVICE_CODE.lock().await;
                if active.as_deref() == Some(code) {
                    *active = None;
                }
                Ok(YtmDevicePollResult {
                    status: "expired".to_string(),
                    auth: None,
                    error: err_desc.or_else(|| Some("Pairing code expired.".to_string())),
                })
            }
            other => Err(format!(
                "Google device authorization error ({other}): {}",
                err_desc.unwrap_or_else(|| format!("HTTP {status_code}"))
            )),
        };
    }

    let access_token = val
        .get("access_token")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Google device token response missing access_token".to_string())?;

    let expires_in = val
        .get("expires_in")
        .and_then(|v| v.as_i64())
        .unwrap_or(3600);
    let expires_at = Utc::now().timestamp() + expires_in.saturating_sub(60);

    let _ = db.set_setting(KEY_YTM_OAUTH_ACCESS_TOKEN, access_token);
    let _ = db.set_setting(KEY_YTM_OAUTH_EXPIRES_AT, &expires_at.to_string());
    if let Some(rt) = val
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let _ = db.set_setting(KEY_YTM_OAUTH_REFRESH_TOKEN, rt);
    }

    {
        let mut active = ACTIVE_YTM_DEVICE_CODE.lock().await;
        if active.as_deref() == Some(code) {
            *active = None;
        }
    }

    let (account_name, handle, avatar_url, product) =
        fetch_ytm_oauth_account_info(http, access_token).await;
    let _ = db.set_setting(KEY_YTM_ACCOUNT_NAME, &account_name);
    if let Some(ref h) = handle {
        let _ = db.set_setting(KEY_YTM_HANDLE, h);
    } else {
        let _ = db.delete_setting(KEY_YTM_HANDLE);
    }
    if let Some(ref av) = avatar_url {
        let _ = db.set_setting(KEY_YTM_AVATAR_URL, av);
    } else {
        let _ = db.delete_setting(KEY_YTM_AVATAR_URL);
    }
    if let Some(ref prod) = product {
        let _ = db.set_setting(KEY_YTM_PRODUCT, prod);
    } else {
        let _ = db.delete_setting(KEY_YTM_PRODUCT);
    }

    tracing::info!(
        "[YTM] Device pairing authorized as '{}' (handle={:?}, product={:?})",
        account_name,
        handle,
        product
    );

    let auth_status = YtmAuthStatus {
        connected: true,
        account_name: Some(account_name),
        handle,
        avatar_url,
        product,
    };

    let _ = app.emit(
        "aether://auth-updated",
        json!({ "provider": "ytm", "connected": true }),
    );

    Ok(YtmDevicePollResult {
        status: "authorized".to_string(),
        auth: Some(auth_status),
        error: None,
    })
}

pub async fn ytm_device_pair_cancel(device_code: Option<String>) -> Result<(), String> {
    let mut active = ACTIVE_YTM_DEVICE_CODE.lock().await;
    match device_code {
        Some(code) => {
            if active.as_deref() == Some(code.trim()) {
                *active = None;
            }
        }
        None => {
            *active = None;
        }
    }
    tracing::info!("[YTM] Device pairing cancelled/cleared");
    Ok(())
}

fn generate_ytm_pkce_pair() -> (String, String, String) {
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

pub async fn ytm_start_oauth(
    app: &AppHandle,
    db: Arc<Database>,
    http: Client,
) -> Result<String, String> {
    let Some(client_id) = resolve_google_oauth_client_id(&db) else {
        tracing::info!("[YTM] No Google OAuth client_id configured; falling back to native sign-in window");
        ytm_login_window(app, db, http)?;
        return Ok("webview".to_string());
    };
    let client_secret = resolve_google_oauth_client_secret(&db);
    let (code_verifier, code_challenge, expected_state) = generate_ytm_pkce_pair();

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
                            let _ = tx.send(Err(format!("Google authorization denied: {err}")));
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
<head><meta charset="utf-8"><title>Aether — YouTube Connected</title>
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

    let listener = tokio::net::TcpListener::bind("127.0.0.1:43822")
        .await
        .map_err(|e| {
            format!("Could not bind Google OAuth callback port 43822 (is another login in progress?): {e}")
        })?;

    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, callback_router)
            .with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            })
            .await;
    });

    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={}&code_challenge_method=S256&state={}&access_type=offline&prompt=consent",
        urlencoding::encode(&client_id),
        urlencoding::encode(YTM_OAUTH_REDIRECT_URI),
        urlencoding::encode(YTM_OAUTH_SCOPES),
        urlencoding::encode(&code_challenge),
        urlencoding::encode(&expected_state),
    );

    tracing::info!("[YTM] Opening default browser for Google OAuth PKCE (127.0.0.1:43822)");
    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| format!("Failed to open browser for Google sign-in: {e}"))?;

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let callback_result = tokio::time::timeout(Duration::from_secs(180), code_rx).await;
        let _ = shutdown_tx.send(());
        let _ = server_handle.await;

        let (auth_code, returned_state) = match callback_result {
            Ok(Ok(Ok(pair))) => pair,
            Ok(Ok(Err(e))) => {
                tracing::warn!("[YTM] Google OAuth callback error: {e}");
                return;
            }
            Ok(Err(_)) => {
                tracing::warn!("[YTM] Google OAuth callback channel closed");
                return;
            }
            Err(_) => {
                tracing::warn!("[YTM] Google OAuth timed out after 3 minutes");
                return;
            }
        };

        if returned_state != expected_state {
            tracing::warn!("[YTM] Google OAuth state mismatch");
            return;
        }

        let mut form_fields: Vec<(&str, String)> = vec![
            ("grant_type", "authorization_code".to_string()),
            ("code", auth_code),
            ("redirect_uri", YTM_OAUTH_REDIRECT_URI.to_string()),
            ("client_id", client_id),
            ("code_verifier", code_verifier),
        ];
        if let Some(secret) = client_secret {
            form_fields.push(("client_secret", secret));
        }
        let form_refs: Vec<(&str, &str)> = form_fields
            .iter()
            .map(|(k, v)| (*k, v.as_str()))
            .collect();

        let token_resp = match http
            .post("https://oauth2.googleapis.com/token")
            .form(&form_refs)
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!("[YTM] Google token exchange request failed: {e}");
                return;
            }
        };

        if !token_resp.status().is_success() {
            let body = token_resp.text().await.unwrap_or_default();
            tracing::warn!("[YTM] Google token exchange failed: {body}");
            return;
        }

        let token_json: Value = match token_resp.json().await {
            Ok(v) => v,
            Err(e) => {
                tracing::warn!("[YTM] Failed to parse Google token JSON: {e}");
                return;
            }
        };

        let Some(access_token) = token_json
            .get("access_token")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        else {
            tracing::warn!("[YTM] Google token response missing access_token");
            return;
        };

        let expires_in = token_json
            .get("expires_in")
            .and_then(|v| v.as_i64())
            .unwrap_or(3600);
        let expires_at = Utc::now().timestamp() + expires_in.saturating_sub(60);
        let _ = db.set_setting(KEY_YTM_OAUTH_ACCESS_TOKEN, access_token);
        let _ = db.set_setting(KEY_YTM_OAUTH_EXPIRES_AT, &expires_at.to_string());
        if let Some(rt) = token_json
            .get("refresh_token")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            let _ = db.set_setting(KEY_YTM_OAUTH_REFRESH_TOKEN, rt);
        }

        if let Ok(info_resp) = http
            .get("https://www.googleapis.com/oauth2/v3/userinfo")
            .bearer_auth(access_token)
            .send()
            .await
        {
            if info_resp.status().is_success() {
                if let Ok(info) = info_resp.json::<Value>().await {
                    let name = info
                        .get("name")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                        .or_else(|| info.get("email").and_then(|v| v.as_str()))
                        .unwrap_or("YouTube User")
                        .to_string();
                    let _ = db.set_setting(KEY_YTM_ACCOUNT_NAME, &name);
                    if let Some(pic) = info
                        .get("picture")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                    {
                        let _ = db.set_setting(KEY_YTM_AVATAR_URL, pic);
                    }
                    if let Some(email) = info
                        .get("email")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                    {
                        let _ = db.set_setting(KEY_YTM_HANDLE, email);
                    }
                    tracing::info!("[YTM] Google OAuth PKCE connected as '{}'", name);
                }
            }
        }

        let _ = app_handle.emit(
            "aether://auth-updated",
            json!({ "provider": "ytm", "connected": true }),
        );
    });

    Ok("oauth".to_string())
}

fn find_active_account_header(val: &Value) -> Option<&Value> {
    match val {
        Value::Object(map) => {
            if let Some(hdr) = map.get("activeAccountHeaderRenderer") {
                return Some(hdr);
            }
            for v in map.values() {
                if let Some(found) = find_active_account_header(v) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for item in arr {
                if let Some(found) = find_active_account_header(item) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

async fn fetch_ytm_account_info(
    http: &Client,
    auth: &YtmAuth,
) -> (String, Option<String>, Option<String>, Option<String>) {
    let body = json!({
        "context": ytm_context(),
        "deviceTheme": "DEVICE_THEME_SUPPORTED",
        "userInterfaceTheme": "USER_INTERFACE_THEME_DARK"
    });

    match ytm_post(http, Some(auth), "account/account_menu", body).await {
        Ok(data) => {
            let product = detect_ytm_product(&data);
            if let Some(hdr) = find_active_account_header(&data) {
                let name = runs_text(hdr.get("accountName"));
                let handle = runs_text(hdr.get("channelHandle"));
                let avatar = best_thumbnail(hdr.pointer("/accountPhoto/thumbnails"));
                return (
                    if name.is_empty() {
                        "YouTube Music User".to_string()
                    } else {
                        name
                    },
                    if handle.is_empty() {
                        None
                    } else {
                        Some(handle)
                    },
                    if avatar.is_empty() {
                        None
                    } else {
                        Some(avatar)
                    },
                    product,
                );
            }
            if product.is_some() {
                return ("YouTube Music User".to_string(), None, None, product);
            }
        }
        Err(e) => {
            tracing::warn!("[YTM] account_menu lookup failed: {e}");
        }
    }

    ("YouTube Music User".to_string(), None, None, None)
}

#[cfg(target_os = "android")]
pub fn ytm_login_window(
    _app: &AppHandle,
    _db: Arc<Database>,
    _http: Client,
) -> Result<(), String> {
    Err("Not supported on Android".to_string())
}

#[cfg(not(target_os = "android"))]
pub fn ytm_login_window(
    app: &AppHandle,
    db: Arc<Database>,
    http: Client,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("auth-ytm") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }

    let login_url: Url = GOOGLE_YTM_LOGIN_URL
        .parse()
        .map_err(|e| format!("Invalid Google login URL: {e}"))?;

    // Use standard desktop Chrome User-Agent so Google trusts the sign-in window
    WebviewWindowBuilder::new(app, "auth-ytm", WebviewUrl::External(login_url))
        .title("Sign in to YouTube Music (Google)")
        .user_agent(YTM_USER_AGENT)
        .inner_size(520.0, 720.0)
        .center()
        .decorations(true)
        .build()
        .map_err(|e| format!("Failed to open YouTube Music sign-in window: {e}"))?;

    tracing::info!("[YTM] Opened Google / YouTube Music sign-in window");

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let ytm_url: Url = "https://music.youtube.com"
            .parse()
            .expect("valid ytm url");

        for _ in 0..300 {
            tokio::time::sleep(Duration::from_secs(1)).await;

            let Some(win) = app_handle.get_webview_window("auth-ytm") else {
                tracing::info!("[YTM] Sign-in window closed by user");
                break;
            };

            let current_host = win
                .url()
                .ok()
                .and_then(|u| u.host_str().map(|s| s.to_ascii_lowercase()));

            if current_host.as_deref() != Some("music.youtube.com") {
                continue;
            }

            let cookies = match win.cookies_for_url(ytm_url.clone()) {
                Ok(c) => c,
                Err(e) => {
                    tracing::warn!("[YTM] Failed to read WebView2 cookies: {e}");
                    continue;
                }
            };

            let mut cookie_map: HashMap<String, String> = HashMap::new();
            for c in &cookies {
                let name = c.name().to_string();
                let val = c.value().to_string();
                if !name.is_empty() && !val.is_empty() {
                    cookie_map.insert(name, val);
                }
            }

            let sapisid = cookie_map
                .get("SAPISID")
                .or_else(|| cookie_map.get("__Secure-3PAPISID"))
                .cloned();
            let has_session = cookie_map.contains_key("SID")
                || cookie_map.contains_key("__Secure-3PSID")
                || cookie_map.contains_key("LOGIN_INFO");

            let Some(sapisid) = sapisid else {
                continue;
            };
            if !has_session {
                continue;
            }

            let cookie_header = cookie_map
                .iter()
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("; ");

            let auth = YtmAuth {
                cookies: cookie_header.clone(),
                sapisid: sapisid.clone(),
            };

            let _ = db.set_setting(KEY_YTM_COOKIES, &cookie_header);
            let _ = db.set_setting(KEY_YTM_SAPISID, &sapisid);

            let (account_name, handle, avatar_url, product) = fetch_ytm_account_info(&http, &auth).await;
            let _ = db.set_setting(KEY_YTM_ACCOUNT_NAME, &account_name);
            if let Some(ref h) = handle {
                let _ = db.set_setting(KEY_YTM_HANDLE, h);
            } else {
                let _ = db.delete_setting(KEY_YTM_HANDLE);
            }
            if let Some(ref av) = avatar_url {
                let _ = db.set_setting(KEY_YTM_AVATAR_URL, av);
            } else {
                let _ = db.delete_setting(KEY_YTM_AVATAR_URL);
            }
            if let Some(ref prod) = product {
                let _ = db.set_setting(KEY_YTM_PRODUCT, prod);
            } else {
                let _ = db.delete_setting(KEY_YTM_PRODUCT);
            }

            tracing::info!(
                "[YTM] Signed in as '{}' (handle={:?})",
                account_name,
                handle
            );

            let _ = win.close();
            let _ = app_handle.emit(
                "aether://auth-updated",
                json!({ "provider": "ytm", "connected": true }),
            );
            break;
        }
    });

    Ok(())
}

// ─── InnerTube Client Helpers ─────────────────────────────────────────────────

fn ytm_context() -> Value {
    json!({
        "client": {
            "clientName": "WEB_REMIX",
            "clientVersion": "1.20250101.01.00",
            "hl": "en",
            "gl": "US"
        }
    })
}

async fn ytm_post(
    http: &Client,
    auth: Option<&YtmAuth>,
    endpoint: &str,
    body: Value,
) -> Result<Value, String> {
    let url = format!("https://music.youtube.com/youtubei/v1/{endpoint}?prettyPrint=false");
    let mut req = http
        .post(&url)
        .header("User-Agent", YTM_USER_AGENT)
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .header("Accept-Language", "en-US,en;q=0.9");

    if let Some(a) = auth {
        req = req
            .header("Authorization", a.sapisid_hash())
            .header("Cookie", &a.cookies)
            .header("X-Origin", "https://music.youtube.com")
            .header("X-Goog-AuthUser", "0");
    }

    let resp = req
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("YTM {endpoint} request failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("YTM {endpoint} returned HTTP {}", resp.status()));
    }

    resp.json::<Value>()
        .await
        .map_err(|e| format!("YTM {endpoint} JSON decode failed: {e}"))
}

pub async fn ytm_save_browser_session(
    db: &Database,
    http: &Client,
    cookies: String,
    sapisid: String,
) -> Result<YtmAuthStatus, String> {
    let cookies = cookies.trim().to_string();
    let sapisid = sapisid.trim().to_string();
    if cookies.is_empty() || sapisid.is_empty() {
        return Err("Missing YTM cookies or SAPISID".to_string());
    }

    let auth = YtmAuth {
        cookies: cookies.clone(),
        sapisid: sapisid.clone(),
    };

    let _ = db.set_setting(KEY_YTM_COOKIES, &cookies);
    let _ = db.set_setting(KEY_YTM_SAPISID, &sapisid);

    let (account_name, handle, avatar_url, product) = fetch_ytm_account_info(http, &auth).await;
    let _ = db.set_setting(KEY_YTM_ACCOUNT_NAME, &account_name);
    if let Some(ref h) = handle {
        let _ = db.set_setting(KEY_YTM_HANDLE, h);
    } else {
        let _ = db.delete_setting(KEY_YTM_HANDLE);
    }
    if let Some(ref av) = avatar_url {
        let _ = db.set_setting(KEY_YTM_AVATAR_URL, av);
    } else {
        let _ = db.delete_setting(KEY_YTM_AVATAR_URL);
    }
    if let Some(ref prod) = product {
        let _ = db.set_setting(KEY_YTM_PRODUCT, prod);
    } else {
        let _ = db.delete_setting(KEY_YTM_PRODUCT);
    }

    tracing::info!(
        "[YTM] Browser Connect saved Google session as '{}' (handle={:?})",
        account_name,
        handle
    );

    Ok(YtmAuthStatus {
        connected: true,
        account_name: Some(account_name),
        handle,
        avatar_url,
        product,
    })
}

pub fn upscale_thumbnail(url: &str) -> String {
    if url.is_empty() {
        return String::new();
    }
    if url.contains("googleusercontent.com") || url.contains("ggpht.com") {
        if GOOGLE_THUMB_RE.is_match(url) {
            return GOOGLE_THUMB_RE
                .replace(url, "=w256-h256-l85-rj")
                .to_string();
        }
    }
    url.to_string()
}

fn best_thumbnail(thumbnails: Option<&Value>) -> String {
    let Some(arr) = thumbnails.and_then(|v| v.as_array()) else {
        return String::new();
    };
    arr.iter()
        .max_by_key(|t| t.get("width").and_then(|w| w.as_i64()).unwrap_or(0))
        .and_then(|t| t.get("url"))
        .and_then(|u| u.as_str())
        .map(upscale_thumbnail)
        .unwrap_or_default()
}

fn runs_text(val: Option<&Value>) -> String {
    let Some(runs) = val.and_then(|v| v.get("runs")).and_then(|r| r.as_array()) else {
        return String::new();
    };
    runs.iter()
        .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
        .collect::<Vec<_>>()
        .join("")
        .trim()
        .to_string()
}

pub fn parse_duration_ms(text: &str) -> Option<i64> {
    let trimmed = text.trim();
    if trimmed.is_empty() || !trimmed.contains(':') {
        return None;
    }
    let parts: Vec<&str> = trimmed.split(':').collect();
    if parts.len() < 2 || parts.len() > 3 {
        return None;
    }
    let mut nums = Vec::with_capacity(parts.len());
    for p in parts {
        let n = p.parse::<i64>().ok()?;
        nums.push(n);
    }
    let secs = match nums.as_slice() {
        [m, s] => m * 60 + s,
        [h, m, s] => h * 3600 + m * 60 + s,
        _ => return None,
    };
    Some(secs * 1000)
}

fn is_release_year(text: &str) -> bool {
    let t = text.trim();
    if t.len() != 4 {
        return false;
    }
    t.parse::<u32>()
        .map(|y| (1900..=2099).contains(&y))
        .unwrap_or(false)
}

fn is_media_kind_label(text: &str) -> bool {
    matches!(
        text.trim().to_ascii_lowercase().as_str(),
        "song" | "video" | "single" | "ep" | "album" | "podcast" | "episode"
    )
}

fn is_play_count(text: &str) -> bool {
    let lower = text.trim().to_ascii_lowercase();
    lower.ends_with(" plays")
        || lower.ends_with(" views")
        || lower.ends_with(" play")
        || lower.ends_with(" view")
}

fn has_explicit_badge(badges: Option<&Value>) -> bool {
    let Some(arr) = badges.and_then(|v| v.as_array()) else {
        return false;
    };
    arr.iter().any(|b| {
        b.pointer("/musicInlineBadgeRenderer/icon/iconType")
            .and_then(|v| v.as_str())
            == Some("MUSIC_EXPLICIT_BADGE")
    })
}

fn split_runs_by_bullet(runs: &[Value]) -> Vec<Vec<&Value>> {
    let mut groups: Vec<Vec<&Value>> = Vec::new();
    let mut current: Vec<&Value> = Vec::new();

    for run in runs {
        let text = run.get("text").and_then(|t| t.as_str()).unwrap_or("");
        if text.trim() == "•" || text.trim() == "·" {
            if !current.is_empty() {
                groups.push(current);
                current = Vec::new();
            }
        } else {
            current.push(run);
        }
    }
    if !current.is_empty() {
        groups.push(current);
    }
    groups
}

fn join_group_text(group: &[&Value]) -> String {
    group
        .iter()
        .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
        .collect::<Vec<_>>()
        .join("")
        .trim()
        .to_string()
}

fn group_browse_id(group: &[&Value]) -> Option<String> {
    for r in group {
        if let Some(id) = r
            .pointer("/navigationEndpoint/browseEndpoint/browseId")
            .and_then(|v| v.as_str())
        {
            if !id.is_empty() {
                return Some(id.to_string());
            }
        }
    }
    None
}

fn parse_responsive_item(item: &Value) -> Option<Track> {
    let video_id = item
        .pointer("/playlistItemData/videoId")
        .and_then(|v| v.as_str())
        .or_else(|| {
            item.pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId")
                .and_then(|v| v.as_str())
        })
        .or_else(|| {
            item.pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs/0/navigationEndpoint/watchEndpoint/videoId")
                .and_then(|v| v.as_str())
        })?
        .to_string();

    if video_id.is_empty() {
        return None;
    }

    let flex_cols = item.get("flexColumns").and_then(|v| v.as_array());
    let title = flex_cols
        .and_then(|c| c.first())
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(|t| runs_text(Some(t)))
        .unwrap_or_default();

    if title.is_empty() {
        return None;
    }

    let mut artist = String::new();
    let mut album = String::new();
    let mut album_id: Option<String> = None;
    let mut duration_ms: i64 = 0;
    let mut release_date: Option<String> = None;
    let mut play_count_text: Option<String> = None;

    if let Some(runs) = flex_cols
        .and_then(|c| c.get(1))
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs"))
        .and_then(|r| r.as_array())
    {
        let groups = split_runs_by_bullet(runs);
        for grp in groups {
            let text = join_group_text(&grp);
            if text.is_empty() || is_media_kind_label(&text) {
                continue;
            }
            if let Some(ms) = parse_duration_ms(&text) {
                duration_ms = ms;
                continue;
            }
            if is_play_count(&text) {
                play_count_text = Some(text);
                continue;
            }
            if is_release_year(&text) {
                release_date = Some(text);
                continue;
            }
            let bid = group_browse_id(&grp);
            if let Some(ref id) = bid {
                if id.starts_with("MPREb_") {
                    album = text;
                    album_id = Some(id.clone());
                    continue;
                }
            }
            if artist.is_empty() {
                artist = text;
            } else if album.is_empty() {
                album = text;
                album_id = bid;
            }
        }
    }

    if let Some(runs) = flex_cols
        .and_then(|c| c.get(2))
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs"))
        .and_then(|r| r.as_array())
    {
        let groups = split_runs_by_bullet(runs);
        for grp in groups {
            let text = join_group_text(&grp);
            if text.is_empty() {
                continue;
            }
            if is_play_count(&text) {
                if play_count_text.is_none() {
                    play_count_text = Some(text);
                }
            } else if let Some(ms) = parse_duration_ms(&text) {
                if duration_ms == 0 {
                    duration_ms = ms;
                }
            } else if is_release_year(&text) {
                if release_date.is_none() {
                    release_date = Some(text);
                }
            } else if album.is_empty() {
                let bid = group_browse_id(&grp);
                if bid.as_deref().map(|b| b.starts_with("MPREb_")).unwrap_or(false)
                    || play_count_text.is_some()
                    || !text.is_empty()
                {
                    album = text;
                    album_id = bid;
                }
            }
        }
    }

    if duration_ms == 0 {
        if let Some(fixed) = item.get("fixedColumns").and_then(|v| v.as_array()) {
            for fc in fixed {
                let t = runs_text(fc.pointer("/musicResponsiveListItemFixedColumnRenderer/text"));
                if let Some(ms) = parse_duration_ms(&t) {
                    duration_ms = ms;
                    break;
                }
            }
        }
    }

    let artwork_url = best_thumbnail(
        item.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
    );
    let is_explicit = has_explicit_badge(item.get("badges"));

    Some(Track {
        id: format!("ytm:{video_id}"),
        source: "ytm".to_string(),
        title,
        artist: if artist.is_empty() {
            "Unknown Artist".to_string()
        } else {
            artist
        },
        album,
        album_id,
        duration_ms,
        artwork_url,
        release_date,
        added_at: None,
        ytm_video_id: Some(video_id),
        spotify_id: None,
        is_explicit,
        play_count_text,
    })
}

fn parse_two_row_item(item: &Value) -> Option<Track> {
    let video_id = item
        .pointer("/navigationEndpoint/watchEndpoint/videoId")
        .and_then(|v| v.as_str())
        .or_else(|| {
            item.pointer("/thumbnailOverlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId")
                .and_then(|v| v.as_str())
        })?
        .to_string();

    if video_id.is_empty() {
        return None;
    }

    let title = runs_text(item.get("title"));
    if title.is_empty() {
        return None;
    }

    let mut artist = String::new();
    let mut album = String::new();
    let mut album_id: Option<String> = None;
    let mut duration_ms: i64 = 0;
    let mut release_date: Option<String> = None;
    let mut play_count_text: Option<String> = None;

    if let Some(runs) = item.pointer("/subtitle/runs").and_then(|r| r.as_array()) {
        let groups = split_runs_by_bullet(runs);
        for grp in groups {
            let text = join_group_text(&grp);
            if text.is_empty() || is_media_kind_label(&text) {
                continue;
            }
            if let Some(ms) = parse_duration_ms(&text) {
                duration_ms = ms;
                continue;
            }
            if is_play_count(&text) {
                play_count_text = Some(text);
                continue;
            }
            if is_release_year(&text) {
                release_date = Some(text);
                continue;
            }
            let bid = group_browse_id(&grp);
            if let Some(ref id) = bid {
                if id.starts_with("MPREb_") {
                    album = text;
                    album_id = Some(id.clone());
                    continue;
                }
            }
            if artist.is_empty() {
                artist = text;
            } else if album.is_empty() {
                album = text;
                album_id = bid;
            }
        }
    }

    let artwork_url = best_thumbnail(
        item.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails"),
    );
    let is_explicit = has_explicit_badge(item.get("subtitleBadges"));

    Some(Track {
        id: format!("ytm:{video_id}"),
        source: "ytm".to_string(),
        title,
        artist: if artist.is_empty() {
            "Unknown Artist".to_string()
        } else {
            artist
        },
        album,
        album_id,
        duration_ms,
        artwork_url,
        release_date,
        added_at: None,
        ytm_video_id: Some(video_id),
        spotify_id: None,
        is_explicit,
        play_count_text,
    })
}

fn extract_sections_from_contents(contents: &[Value]) -> Vec<HomeSection> {
    let mut sections = Vec::new();

    for sec in contents {
        if let Some(carousel) = sec.get("musicCarouselShelfRenderer") {
            let title = runs_text(
                carousel.pointer("/header/musicCarouselShelfBasicHeaderRenderer/title"),
            );
            let mut items = Vec::new();
            let mut seen = HashSet::new();

            if let Some(arr) = carousel.get("contents").and_then(|v| v.as_array()) {
                for entry in arr {
                    let parsed = entry
                        .get("musicResponsiveListItemRenderer")
                        .and_then(parse_responsive_item)
                        .or_else(|| {
                            entry
                                .get("musicTwoRowItemRenderer")
                                .and_then(parse_two_row_item)
                        });
                    if let Some(track) = parsed {
                        if seen.insert(track.id.clone()) {
                            items.push(track);
                        }
                    }
                }
            }

            if !items.is_empty() {
                sections.push(HomeSection {
                    title: if title.is_empty() {
                        "Quick Picks".to_string()
                    } else {
                        title
                    },
                    source: "ytm".to_string(),
                    items,
                    cards: Vec::new(),
                });
            }
        } else if let Some(shelf) = sec.get("musicShelfRenderer") {
            let title = runs_text(shelf.get("title"));
            let mut items = Vec::new();
            let mut seen = HashSet::new();
            if let Some(arr) = shelf.get("contents").and_then(|v| v.as_array()) {
                for entry in arr {
                    let parsed = entry
                        .get("musicResponsiveListItemRenderer")
                        .and_then(parse_responsive_item)
                        .or_else(|| {
                            entry
                                .get("musicTwoRowItemRenderer")
                                .and_then(parse_two_row_item)
                        });
                    if let Some(track) = parsed {
                        if seen.insert(track.id.clone()) {
                            items.push(track);
                        }
                    }
                }
            }
            if !items.is_empty() {
                sections.push(HomeSection {
                    title: if title.is_empty() {
                        "Featured".to_string()
                    } else {
                        title
                    },
                    source: "ytm".to_string(),
                    items,
                    cards: Vec::new(),
                });
            }
        }
    }

    sections
}

fn extract_sections_from_browse(data: &Value) -> Vec<HomeSection> {
    if let Some(contents) = data
        .pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .and_then(|v| v.as_array())
    {
        return extract_sections_from_contents(contents);
    }
    if let Some(contents) = data
        .pointer("/continuationContents/sectionListContinuation/contents")
        .and_then(|v| v.as_array())
    {
        return extract_sections_from_contents(contents);
    }
    Vec::new()
}

pub async fn ytm_home(db: &Database, http: &Client) -> Result<Vec<HomeSection>, String> {
    let auth = YtmAuth::load(db);
    let is_signed_in = auth.is_some();

    tracing::info!(
        "[YTM] Fetching home shelves (authenticated={})",
        is_signed_in
    );

    let mut sections = Vec::new();
    let mut seen_titles = HashSet::new();

    if let Some(ref ytm_auth) = auth {
        // Signed-in personalized home (Quick picks, Listen again, Mixed for you, etc.)
        let home_body = json!({
            "context": ytm_context(),
            "browseId": "FEmusic_home"
        });
        match ytm_post(http, Some(ytm_auth), "browse", home_body).await {
            Ok(home_json) => {
                for sec in extract_sections_from_browse(&home_json) {
                    if seen_titles.insert(sec.title.to_ascii_lowercase()) {
                        sections.push(sec);
                    }
                }
                // Fetch 1 continuation page if fewer than 4 playable shelves loaded
                if sections.len() < 4 {
                    if let Some(cont) = home_json
                        .pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/continuations/0/nextContinuationData/continuation")
                        .and_then(|v| v.as_str())
                    {
                        let cont_body = json!({
                            "context": ytm_context(),
                            "continuation": cont
                        });
                        if let Ok(cont_json) =
                            ytm_post(http, Some(ytm_auth), "browse", cont_body).await
                        {
                            for sec in extract_sections_from_browse(&cont_json) {
                                if seen_titles.insert(sec.title.to_ascii_lowercase()) {
                                    sections.push(sec);
                                }
                            }
                        }
                    }
                }
            }
            Err(e) => {
                tracing::warn!("[YTM] Authenticated FEmusic_home failed: {e}");
            }
        }

        // Fall back to FEmusic_explore if personalized home returned empty
        if sections.is_empty() {
            let explore_body = json!({
                "context": ytm_context(),
                "browseId": "FEmusic_explore"
            });
            if let Ok(explore_json) = ytm_post(http, Some(ytm_auth), "browse", explore_body).await {
                for sec in extract_sections_from_browse(&explore_json) {
                    if seen_titles.insert(sec.title.to_ascii_lowercase()) {
                        sections.push(sec);
                    }
                }
            }
        }
    } else {
        // Anonymous home + explore merged
        let home_body = json!({
            "context": ytm_context(),
            "browseId": "FEmusic_home"
        });
        let explore_body = json!({
            "context": ytm_context(),
            "browseId": "FEmusic_explore"
        });

        let (home_res, explore_res) = tokio::join!(
            ytm_post(http, None, "browse", home_body),
            ytm_post(http, None, "browse", explore_body)
        );

        if let Ok(home_json) = home_res {
            for sec in extract_sections_from_browse(&home_json) {
                if seen_titles.insert(sec.title.to_ascii_lowercase()) {
                    sections.push(sec);
                }
            }
        } else if let Err(e) = home_res {
            tracing::warn!("[YTM] FEmusic_home failed: {e}");
        }

        if let Ok(explore_json) = explore_res {
            for sec in extract_sections_from_browse(&explore_json) {
                if seen_titles.insert(sec.title.to_ascii_lowercase()) {
                    sections.push(sec);
                }
            }
        } else if let Err(e) = explore_res {
            tracing::warn!("[YTM] FEmusic_explore failed: {e}");
        }
    }

    let total_tracks: usize = sections.iter().map(|s| s.items.len()).sum();
    tracing::info!(
        "[YTM] Home loaded {} sections ({} playable tracks, auth={})",
        sections.len(),
        total_tracks,
        is_signed_in
    );
    Ok(sections)
}

pub async fn ytm_search(
    db: &Database,
    http: &Client,
    query: &str,
    filter: &str,
) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let auth = YtmAuth::load(db);
    let filter_lower = filter.to_ascii_lowercase();
    tracing::info!("[YTM] Searching '{}' (filter={})", trimmed, filter_lower);

    if filter_lower == "videos" {
        return youtube_video_search(http, trimmed, 24).await;
    }

    let mut body = json!({
        "context": ytm_context(),
        "query": trimmed
    });

    if filter_lower == "songs" {
        body["params"] = json!("EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D");
    }

    let timeout_dur = Duration::from_secs(6);
    let (ytm_res, web_res) = tokio::join!(
        tokio::time::timeout(timeout_dur, ytm_post(http, auth.as_ref(), "search", body)),
        tokio::time::timeout(timeout_dur, youtube_video_search(http, trimmed, 14)),
    );

    let mut tracks = Vec::new();
    let mut seen = HashSet::new();

    let data_opt = match ytm_res {
        Ok(Ok(d)) => Some(d),
        Ok(Err(e)) => {
            tracing::warn!("[YTM] WEB_REMIX search '{}' failed: {}", trimmed, e);
            None
        }
        Err(_) => {
            tracing::warn!("[YTM] WEB_REMIX search '{}' timed out", trimmed);
            None
        }
    };

    let sections = data_opt
        .as_ref()
        .and_then(|data| {
            data.pointer("/contents/tabbedSearchResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        })
        .and_then(|v| v.as_array());

    if let Some(secs) = sections {
        for sec in secs {
            if let Some(card) = sec.get("musicCardShelfRenderer") {
                if let Some(vid) = card
                    .pointer("/title/runs/0/navigationEndpoint/watchEndpoint/videoId")
                    .and_then(|v| v.as_str())
                {
                    let title = runs_text(card.get("title"));
                    if !vid.is_empty() && !title.is_empty() {
                        let mut artist = String::new();
                        let mut album = String::new();
                        let mut duration_ms = 0i64;
                        if let Some(runs) =
                            card.pointer("/subtitle/runs").and_then(|r| r.as_array())
                        {
                            for grp in split_runs_by_bullet(runs) {
                                let t = join_group_text(&grp);
                                if t.is_empty() || is_media_kind_label(&t) {
                                    continue;
                                }
                                if let Some(ms) = parse_duration_ms(&t) {
                                    duration_ms = ms;
                                } else if artist.is_empty() {
                                    artist = t;
                                } else if album.is_empty() {
                                    album = t;
                                }
                            }
                        }
                        let art = best_thumbnail(
                            card.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
                        );
                        let id = format!("ytm:{vid}");
                        if seen.insert(id.clone()) {
                            tracks.push(Track {
                                id,
                                source: "ytm".to_string(),
                                title,
                                artist: if artist.is_empty() {
                                    "Unknown Artist".to_string()
                                } else {
                                    artist
                                },
                                album,
                                album_id: None,
                                duration_ms,
                                artwork_url: art,
                                release_date: None,
                                added_at: None,
                                ytm_video_id: Some(vid.to_string()),
                                spotify_id: None,
                                is_explicit: has_explicit_badge(card.get("subtitleBadges")),
                                play_count_text: None,
                            });
                        }
                    }
                }
            }

            if let Some(contents) = sec
                .pointer("/musicShelfRenderer/contents")
                .and_then(|v| v.as_array())
            {
                for entry in contents {
                    if let Some(track) = entry
                        .get("musicResponsiveListItemRenderer")
                        .and_then(parse_responsive_item)
                    {
                        if seen.insert(track.id.clone()) {
                            tracks.push(track);
                        }
                    }
                }
            }
        }
    }

    let web_tracks = match web_res {
        Ok(Ok(wt)) => wt,
        _ => Vec::new(),
    };

    let merged = rank_and_merge_yt_tracks(trimmed, tracks, web_tracks);
    tracing::info!("[YTM] Dual search '{}' returned {} tracks", trimmed, merged.len());
    Ok(merged)
}

async fn youtube_web_search_fallback(http: &Client, query: &str) -> Result<Vec<Track>, String> {
    let body = json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20250101.00.00",
                "hl": "en",
                "gl": "US"
            }
        },
        "query": query
    });

    let resp = http
        .post("https://www.youtube.com/youtubei/v1/search?prettyPrint=false")
        .header("User-Agent", YTM_USER_AGENT)
        .header("Origin", "https://www.youtube.com")
        .header("Referer", "https://www.youtube.com/")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("YouTube WEB search failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("YouTube WEB search HTTP {}", resp.status()));
    }

    let data: Value = resp
        .json()
        .await
        .map_err(|e| format!("YouTube WEB search JSON decode failed: {e}"))?;

    let mut out = Vec::new();
    let mut seen = HashSet::new();

    let sections = data
        .pointer("/contents/twoColumnSearchResultsRenderer/primaryContents/sectionListRenderer/contents")
        .and_then(|v| v.as_array());

    if let Some(secs) = sections {
        for sec in secs {
            let Some(items) = sec
                .pointer("/itemSectionRenderer/contents")
                .and_then(|v| v.as_array())
            else {
                continue;
            };
            for entry in items {
                let Some(vr) = entry.get("videoRenderer") else {
                    continue;
                };
                let Some(vid) = vr.get("videoId").and_then(|v| v.as_str()) else {
                    continue;
                };
                if vid.is_empty() || !seen.insert(vid.to_string()) {
                    continue;
                }
                let title = runs_text(vr.get("title"));
                if title.is_empty() {
                    continue;
                }
                let artist = {
                    let a = runs_text(vr.get("ownerText"));
                    if a.is_empty() {
                        runs_text(vr.get("longBylineText"))
                    } else {
                        a
                    }
                };
                let duration_text = vr
                    .pointer("/lengthText/simpleText")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let duration_ms = parse_duration_ms(duration_text).unwrap_or(0);
                // Skip livestreams or huge 1h+ compilations
                if duration_ms == 0 || duration_ms > 15 * 60 * 1000 {
                    continue;
                }
                let artwork_url = best_thumbnail(vr.pointer("/thumbnail/thumbnails"));
                out.push(Track {
                    id: format!("ytm:{vid}"),
                    source: "ytm".to_string(),
                    title,
                    artist: if artist.is_empty() {
                        "Unknown Artist".to_string()
                    } else {
                        artist
                    },
                    album: String::new(),
                    album_id: None,
                    duration_ms,
                    artwork_url,
                    release_date: None,
                    added_at: None,
                    ytm_video_id: Some(vid.to_string()),
                    spotify_id: None,
                    is_explicit: false,
                    play_count_text: None,
                });
                if out.len() >= 10 {
                    break;
                }
            }
            if out.len() >= 10 {
                break;
            }
        }
    }

    Ok(out)
}

fn parse_panel_video_renderer(item: &Value) -> Option<Track> {
    let video_id = item.get("videoId").and_then(|v| v.as_str())?.to_string();
    if video_id.is_empty() {
        return None;
    }
    let title = runs_text(item.get("title"));
    if title.is_empty() {
        return None;
    }

    let duration_ms = parse_duration_ms(&runs_text(item.get("lengthText"))).unwrap_or(0);
    let artwork_url = best_thumbnail(item.pointer("/thumbnail/thumbnails"));
    let is_explicit = has_explicit_badge(item.get("badges"));

    let mut artist = String::new();
    let mut album = String::new();
    let mut album_id: Option<String> = None;
    let mut release_date: Option<String> = None;

    if let Some(runs) = item.pointer("/longBylineText/runs").and_then(|r| r.as_array()) {
        for grp in split_runs_by_bullet(runs) {
            let text = join_group_text(&grp);
            if text.is_empty() || is_media_kind_label(&text) || is_play_count(&text) {
                continue;
            }
            if is_release_year(&text) {
                release_date = Some(text);
                continue;
            }
            let bid = group_browse_id(&grp);
            if let Some(ref id) = bid {
                if id.starts_with("MPREb_") {
                    album = text;
                    album_id = Some(id.clone());
                    continue;
                }
            }
            if artist.is_empty() {
                artist = text;
            } else if album.is_empty() {
                album = text;
                album_id = bid;
            }
        }
    }

    if artist.is_empty() {
        artist = runs_text(item.get("shortBylineText"));
    }

    Some(Track {
        id: format!("ytm:{video_id}"),
        source: "ytm".to_string(),
        title,
        artist: if artist.is_empty() {
            "Unknown Artist".to_string()
        } else {
            artist
        },
        album,
        album_id,
        duration_ms,
        artwork_url,
        release_date,
        added_at: None,
        ytm_video_id: Some(video_id),
        spotify_id: None,
        is_explicit,
        play_count_text: None,
    })
}

pub async fn ytm_up_next(
    db: &Database,
    http: &Client,
    video_id: &str,
) -> Result<Vec<Track>, String> {
    let auth = YtmAuth::load(db);
    tracing::info!("[YTM] Fetching Up Next radio queue for {}", video_id);
    let body = json!({
        "context": ytm_context(),
        "videoId": video_id,
        "playlistId": format!("RDAMVM{video_id}")
    });

    let data = ytm_post(http, auth.as_ref(), "next", body).await?;
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();

    if let Some(tabs) = data
        .pointer("/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer/watchNextTabbedResultsRenderer/tabs")
        .and_then(|v| v.as_array())
    {
        for tab in tabs {
            if let Some(contents) = tab
                .pointer("/tabRenderer/content/musicQueueRenderer/content/playlistPanelRenderer/contents")
                .and_then(|v| v.as_array())
            {
                for entry in contents {
                    let renderer = entry.get("playlistPanelVideoRenderer").or_else(|| {
                        entry.pointer(
                            "/playlistPanelVideoWrapperRenderer/primaryRenderer/playlistPanelVideoRenderer",
                        )
                    });
                    if let Some(track) = renderer.and_then(parse_panel_video_renderer) {
                        if seen.insert(track.id.clone()) {
                            tracks.push(track);
                        }
                    }
                }
            }
        }
    }

    tracing::info!(
        "[YTM] Up Next for {} returned {} tracks",
        video_id,
        tracks.len()
    );
    Ok(tracks)
}

pub async fn ytm_lyrics(
    db: &Database,
    http: &Client,
    video_id: &str,
) -> Result<Option<String>, String> {
    let auth = YtmAuth::load(db);
    tracing::info!("[YTM] Fetching lyrics tab for {}", video_id);
    let next_body = json!({
        "context": ytm_context(),
        "videoId": video_id
    });

    let next_data = ytm_post(http, auth.as_ref(), "next", next_body).await?;
    let tabs = next_data
        .pointer("/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer/watchNextTabbedResultsRenderer/tabs")
        .and_then(|v| v.as_array());

    let mut lyrics_browse_id: Option<String> = None;
    if let Some(tabs) = tabs {
        for tab in tabs {
            let title = tab
                .pointer("/tabRenderer/title")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let bid = tab
                .pointer("/tabRenderer/endpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str());
            if let Some(id) = bid {
                if title.eq_ignore_ascii_case("lyrics") || id.starts_with("MPLYt_") {
                    lyrics_browse_id = Some(id.to_string());
                    break;
                }
            }
        }
    }

    let Some(browse_id) = lyrics_browse_id else {
        tracing::info!("[YTM] No lyrics tab available for {}", video_id);
        return Ok(None);
    };

    let browse_body = json!({
        "context": ytm_context(),
        "browseId": browse_id
    });
    let browse_data = ytm_post(http, auth.as_ref(), "browse", browse_body).await?;

    if let Some(secs) = browse_data
        .pointer("/contents/sectionListRenderer/contents")
        .and_then(|v| v.as_array())
    {
        for sec in secs {
            if let Some(desc) = sec.pointer("/musicDescriptionShelfRenderer/description") {
                let text = runs_text(Some(desc));
                if !text.is_empty() {
                    tracing::info!(
                        "[YTM] Found lyrics for {} ({} chars)",
                        video_id,
                        text.len()
                    );
                    return Ok(Some(text));
                }
            }
        }
    }

    Ok(None)
}

fn extract_ytm_playlist_id(input: &str) -> String {
    let trimmed = input.trim();
    if let Some(caps) = LIST_PARAM_RE.captures(trimmed) {
        if let Some(m) = caps.get(1) {
            return m.as_str().to_string();
        }
    }
    trimmed.to_string()
}

async fn ytm_playlist_inner(
    http: &Client,
    auth: Option<&YtmAuth>,
    playlist_id_or_url: &str,
) -> Result<Playlist, String> {
    let raw_id = extract_ytm_playlist_id(playlist_id_or_url);
    if raw_id.is_empty() {
        return Err("Empty YouTube Music playlist ID or URL".to_string());
    }

    let browse_id = if raw_id.starts_with("VL")
        || raw_id.starts_with("MPREb_")
        || raw_id.starts_with("FEmusic_")
    {
        raw_id.clone()
    } else {
        format!("VL{raw_id}")
    };
    let clean_id = raw_id.strip_prefix("VL").unwrap_or(&raw_id).to_string();

    tracing::info!("[YTM] Fetching playlist browseId={}", browse_id);
    let body = json!({
        "context": ytm_context(),
        "browseId": browse_id
    });

    let data = ytm_post(http, auth, "browse", body).await?;

    let mut name = String::new();
    let mut description = String::new();
    let mut artwork_url = String::new();

    if let Some(hdr) = data.pointer("/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0/musicResponsiveHeaderRenderer") {
        name = runs_text(hdr.get("title"));
        description = runs_text(hdr.pointer("/description/musicDescriptionShelfRenderer/description"));
        artwork_url = best_thumbnail(hdr.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"));
    } else if let Some(hdr) = data.pointer("/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0/musicEditablePlaylistDetailHeaderRenderer/header/musicResponsiveHeaderRenderer") {
        name = runs_text(hdr.get("title"));
        description = runs_text(hdr.pointer("/description/musicDescriptionShelfRenderer/description"));
        artwork_url = best_thumbnail(hdr.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"));
    } else {
        let hdr = data
            .pointer("/header/musicDetailHeaderRenderer")
            .or_else(|| {
                data.pointer(
                    "/header/musicEditablePlaylistDetailHeaderRenderer/header/musicDetailHeaderRenderer",
                )
            });
        if let Some(hdr) = hdr {
            name = runs_text(hdr.get("title"));
            description = runs_text(hdr.get("description"));
            artwork_url = best_thumbnail(
                hdr.pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail/thumbnails")
                    .or_else(|| hdr.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")),
            );
        }
    }

    let mut tracks = Vec::new();
    let mut seen = HashSet::new();

    let candidate_sections = data
        .pointer("/contents/twoColumnBrowseResultsRenderer/secondaryContents/sectionListRenderer/contents")
        .or_else(|| {
            data.pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        })
        .and_then(|v| v.as_array());

    if let Some(secs) = candidate_sections {
        for sec in secs {
            let items = sec
                .pointer("/musicPlaylistShelfRenderer/contents")
                .or_else(|| sec.pointer("/musicShelfRenderer/contents"))
                .and_then(|v| v.as_array());

            if let Some(arr) = items {
                for entry in arr {
                    if let Some(mut track) = entry
                        .get("musicResponsiveListItemRenderer")
                        .and_then(parse_responsive_item)
                    {
                        if track.artwork_url.is_empty() && !artwork_url.is_empty() {
                            track.artwork_url = artwork_url.clone();
                        }
                        if seen.insert(track.id.clone()) {
                            tracks.push(track);
                        }
                    }
                }
            }
        }
    }

    if tracks.is_empty() && name.is_empty() {
        return Err(format!(
            "Could not load YouTube Music playlist '{clean_id}' — verify the link is public"
        ));
    }

    if artwork_url.is_empty() {
        if let Some(first) = tracks.first() {
            artwork_url = first.artwork_url.clone();
        }
    }

    let track_count = tracks.len();
    tracing::info!(
        "[YTM] Loaded playlist '{}' ({} tracks)",
        name,
        track_count
    );

    Ok(Playlist {
        id: format!("ytm:{clean_id}"),
        name: if name.is_empty() {
            "YouTube Music Playlist".to_string()
        } else {
            name
        },
        description,
        source: "ytm".to_string(),
        source_url: Some(format!(
            "https://music.youtube.com/playlist?list={clean_id}"
        )),
        artwork_url,
        track_count,
        tracks,
        created_at: Utc::now().to_rfc3339(),
    })
}

pub async fn ytm_playlist(
    db: &Database,
    http: &Client,
    playlist_id_or_url: &str,
) -> Result<Playlist, String> {
    let auth = YtmAuth::load(db);
    ytm_playlist_inner(http, auth.as_ref(), playlist_id_or_url).await
}

fn collect_playlist_browse_ids(val: &Value, out: &mut Vec<String>, seen: &mut HashSet<String>) {
    match val {
        Value::Object(map) => {
            if let Some(two_row) = map.get("musicTwoRowItemRenderer") {
                if let Some(bid) = two_row
                    .pointer("/navigationEndpoint/browseEndpoint/browseId")
                    .and_then(|v| v.as_str())
                {
                    if bid.starts_with("VL")
                        && bid != "VLLM"
                        && bid != "VLSE"
                        && bid != "VLSS"
                        && seen.insert(bid.to_string())
                    {
                        out.push(bid.to_string());
                    }
                }
            }
            for v in map.values() {
                collect_playlist_browse_ids(v, out, seen);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_playlist_browse_ids(item, out, seen);
            }
        }
        _ => {}
    }
}

pub async fn ytm_sync_library(db: &Database, http: &Client) -> Result<Vec<Playlist>, String> {
    let Some(auth) = YtmAuth::load(db) else {
        // OAuth-only session (Device Pairing or PKCE): auto-refresh Bearer token if needed
        if let Some(oauth_token) = ensure_valid_ytm_oauth_token(db, http).await? {
            let token = oauth_token.trim();
            if !token.is_empty() {
                tracing::info!("[YTM] OAuth-only session detected; syncing Liked Songs + Playlists with Bearer token");
                let missing_profile = db.get_setting(KEY_YTM_PRODUCT).ok().flatten().is_none()
                    || db
                        .get_setting(KEY_YTM_ACCOUNT_NAME)
                        .ok()
                        .flatten()
                        .map(|s| s.trim().is_empty() || s == "YouTube Music User")
                        .unwrap_or(true);
                if missing_profile {
                    let (account_name, handle, avatar_url, product) =
                        fetch_ytm_oauth_account_info(http, token).await;
                    persist_ytm_account_profile(db, &account_name, &handle, &avatar_url, &product);
                }
                let mut synced = Vec::new();
                let now = Utc::now().to_rfc3339();

                // 1. Try InnerTube Liked Songs (VLLM / FEmusic_liked_videos) with Bearer token
                let mut liked_tracks: Vec<Track> = Vec::new();
                for browse_id in ["VLLM", "FEmusic_liked_videos"] {
                    let body = json!({
                        "context": ytm_context(),
                        "browseId": browse_id
                    });
                    if let Ok(data) = ytm_post_bearer(http, token, "browse", body).await {
                        let mut seen = HashSet::new();
                        let candidate_sections = data
                            .pointer("/contents/twoColumnBrowseResultsRenderer/secondaryContents/sectionListRenderer/contents")
                            .or_else(|| {
                                data.pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
                            })
                            .and_then(|v| v.as_array());
                        if let Some(secs) = candidate_sections {
                            for sec in secs {
                                let items = sec
                                    .pointer("/musicPlaylistShelfRenderer/contents")
                                    .or_else(|| sec.pointer("/musicShelfRenderer/contents"))
                                    .and_then(|v| v.as_array());
                                if let Some(arr) = items {
                                    for entry in arr {
                                        if let Some(track) = entry
                                            .get("musicResponsiveListItemRenderer")
                                            .and_then(parse_responsive_item)
                                        {
                                            if seen.insert(track.id.clone()) {
                                                liked_tracks.push(track);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if !liked_tracks.is_empty() {
                            break;
                        }
                    }
                }
                if !liked_tracks.is_empty() {
                    if let Err(e) = db.add_favorites_batch(&liked_tracks) {
                        tracing::warn!("[YTM] Failed to add OAuth liked songs to favorites: {e}");
                    }
                    let artwork = liked_tracks
                        .first()
                        .map(|t| t.artwork_url.clone())
                        .unwrap_or_default();
                    let liked = Playlist {
                        id: "ytm:liked".to_string(),
                        name: "YouTube Music Liked Songs".to_string(),
                        description: "Synced from your YouTube Music Liked Songs".to_string(),
                        artwork_url: artwork,
                        source: "ytm".to_string(),
                        source_url: Some("https://music.youtube.com/playlist?list=LM".to_string()),
                        track_count: liked_tracks.len(),
                        tracks: liked_tracks,
                        created_at: now.clone(),
                    };
                    if let Ok(saved) = db.upsert_playlist_with_tracks(&liked) {
                        tracing::info!("[YTM] Synced {} Liked Songs via OAuth", saved.track_count);
                        synced.push(saved);
                    }
                }

                // 2. Sync playlists via InnerTube FEmusic_liked_playlists with Bearer token, falling back to Data API v3
                let mut playlist_ids: Vec<String> = Vec::new();
                let mut seen_ids: HashSet<String> = HashSet::new();
                let pl_body = json!({
                    "context": ytm_context(),
                    "browseId": "FEmusic_liked_playlists"
                });
                if let Ok(data) = ytm_post_bearer(http, token, "browse", pl_body).await {
                    collect_playlist_browse_ids(&data, &mut playlist_ids, &mut seen_ids);
                }

                if playlist_ids.is_empty() {
                    if let Ok(resp) = http
                        .get("https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=50")
                        .bearer_auth(token)
                        .send()
                        .await
                    {
                        if resp.status().is_success() {
                            if let Ok(val) = resp.json::<Value>().await {
                                if let Some(items) = val.get("items").and_then(|v| v.as_array()) {
                                    for item in items.iter().take(15) {
                                        if let Some(pl_id) = item.get("id").and_then(|v| v.as_str()) {
                                            if seen_ids.insert(pl_id.to_string()) {
                                                playlist_ids.push(pl_id.to_string());
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                for pl_id in playlist_ids.into_iter().take(15) {
                    if let Ok(mut pl) = ytm_playlist_inner(http, None, &pl_id).await {
                        if !pl.tracks.is_empty() {
                            pl.created_at = now.clone();
                            if let Ok(saved) = db.upsert_playlist_with_tracks(&pl) {
                                synced.push(saved);
                            }
                        }
                    }
                }
                return Ok(synced);
            }
        }
        return Err("Sign in to YouTube Music first to sync your library.".to_string());
    };

    tracing::info!("[YTM] Starting YouTube Music library sync (Liked Songs + Playlists)");
    let mut synced = Vec::new();
    let now = Utc::now().to_rfc3339();

    // 1. Pull YTM Liked Songs (VLLM, fallback FEmusic_liked_videos)
    let liked_result = match ytm_playlist_inner(http, Some(&auth), "VLLM").await {
        Ok(pl) if !pl.tracks.is_empty() => Ok(pl),
        _ => ytm_playlist_inner(http, Some(&auth), "FEmusic_liked_videos").await,
    };

    match liked_result {
        Ok(mut liked) if !liked.tracks.is_empty() => {
            if let Err(e) = db.add_favorites_batch(&liked.tracks) {
                tracing::warn!("[YTM] Failed to add liked songs to favorites: {e}");
            }
            liked.id = "ytm:liked".to_string();
            liked.name = "YouTube Music Liked Songs".to_string();
            liked.description = "Synced from your YouTube Music Liked Songs".to_string();
            liked.source = "ytm".to_string();
            liked.source_url = Some("https://music.youtube.com/playlist?list=LM".to_string());
            liked.created_at = now.clone();
            if liked.artwork_url.is_empty() {
                liked.artwork_url = liked
                    .tracks
                    .first()
                    .map(|t| t.artwork_url.clone())
                    .unwrap_or_default();
            }
            if let Ok(saved) = db.upsert_playlist_with_tracks(&liked) {
                tracing::info!("[YTM] Synced {} Liked Songs", saved.track_count);
                synced.push(saved);
            }
        }
        Ok(_) => tracing::info!("[YTM] No Liked Songs found on account"),
        Err(e) => tracing::warn!("[YTM] Liked Songs sync skipped: {e}"),
    }

    // 2. Pull YTM Library Playlists (FEmusic_liked_playlists)
    let pl_body = json!({
        "context": ytm_context(),
        "browseId": "FEmusic_liked_playlists"
    });
    match ytm_post(http, Some(&auth), "browse", pl_body).await {
        Ok(data) => {
            let mut browse_ids = Vec::new();
            let mut seen = HashSet::new();
            collect_playlist_browse_ids(&data, &mut browse_ids, &mut seen);
            tracing::info!(
                "[YTM] Found {} library playlists to sync (capping at 15)",
                browse_ids.len()
            );

            for bid in browse_ids.into_iter().take(15) {
                match ytm_playlist_inner(http, Some(&auth), &bid).await {
                    Ok(mut pl) if !pl.tracks.is_empty() => {
                        pl.created_at = now.clone();
                        if let Ok(saved) = db.upsert_playlist_with_tracks(&pl) {
                            synced.push(saved);
                        }
                    }
                    Ok(_) => {}
                    Err(e) => tracing::warn!("[YTM] Skipped playlist {}: {}", bid, e),
                }
            }
        }
        Err(e) => {
            tracing::warn!("[YTM] FEmusic_liked_playlists failed: {e}");
        }
    }

    tracing::info!(
        "[YTM] Library sync complete ({} playlists persisted)",
        synced.len()
    );
    Ok(synced)
}

pub async fn ytm_toggle_like(
    db: &Database,
    http: &Client,
    video_id: &str,
    liked: bool,
) -> Result<(), String> {
    let vid = video_id.trim();
    if vid.is_empty() {
        return Ok(());
    }
    let Some(auth) = YtmAuth::load(db) else {
        return Ok(());
    };
    let endpoint = if liked { "like/like" } else { "like/removelike" };
    let body = json!({
        "context": ytm_context(),
        "target": {
            "videoId": vid
        }
    });
    match ytm_post(http, Some(&auth), endpoint, body).await {
        Ok(_) => {
            tracing::info!(
                "[YTM] {} video_id={} via {} -> OK",
                if liked { "Liked" } else { "Unliked" },
                vid,
                endpoint
            );
            Ok(())
        }
        Err(e) => {
            tracing::warn!("[YTM] {} failed for {}: {}", endpoint, vid, e);
            Err(e)
        }
    }
}

// ─── Rich Entity Search, Preview & Artist Detail ──────────────────────────────

fn parse_ytm_count(text: &str) -> Option<i64> {
    let cleaned = text
        .to_ascii_lowercase()
        .replace("subscribers", "")
        .replace("subscriber", "")
        .replace("monthly audience", "")
        .replace(',', "")
        .trim()
        .to_string();
    if cleaned.is_empty() {
        return None;
    }
    let token = cleaned.split_whitespace().next().unwrap_or(&cleaned);
    if let Some(num_str) = token.strip_suffix('b') {
        return num_str.parse::<f64>().ok().map(|v| (v * 1_000_000_000.0) as i64);
    }
    if let Some(num_str) = token.strip_suffix('m') {
        return num_str.parse::<f64>().ok().map(|v| (v * 1_000_000.0) as i64);
    }
    if let Some(num_str) = token.strip_suffix('k') {
        return num_str.parse::<f64>().ok().map(|v| (v * 1_000.0) as i64);
    }
    token.parse::<i64>().ok()
}

fn classify_ytm_browse_id(bid: &str) -> Option<(&'static str, String)> {
    if bid.starts_with("MPREb_") {
        Some(("album", format!("ytm:album:{bid}")))
    } else if bid.starts_with("VL") || bid.starts_with("PL") || bid.starts_with("OLAK") {
        let clean = bid.strip_prefix("VL").unwrap_or(bid);
        Some(("playlist", format!("ytm:playlist:{clean}")))
    } else if bid.starts_with("UC") {
        Some(("artist", format!("ytm:artist:{bid}")))
    } else {
        None
    }
}

fn parse_ytm_responsive_entity(item: &Value) -> Option<SpotifySearchEntity> {
    let browse_id = item
        .pointer("/navigationEndpoint/browseEndpoint/browseId")
        .and_then(|v| v.as_str())
        .or_else(|| {
            item.pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs/0/navigationEndpoint/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
        })?;

    let (kind, uri) = classify_ytm_browse_id(browse_id)?;

    let flex_cols = item.get("flexColumns").and_then(|v| v.as_array());
    let title = flex_cols
        .and_then(|c| c.first())
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(|t| runs_text(Some(t)))
        .unwrap_or_default();
    if title.is_empty() {
        return None;
    }

    let mut subtitle_parts: Vec<String> = Vec::new();
    let mut release_year: Option<String> = None;
    if let Some(runs) = flex_cols
        .and_then(|c| c.get(1))
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs"))
        .and_then(|r| r.as_array())
    {
        for grp in split_runs_by_bullet(runs) {
            let t = join_group_text(&grp);
            if t.is_empty() {
                continue;
            }
            if is_release_year(&t) && release_year.is_none() {
                release_year = Some(t.clone());
            }
            subtitle_parts.push(t);
        }
    }

    let subtitle = if subtitle_parts.is_empty() {
        match kind {
            "artist" => "Artist".to_string(),
            "album" => "Album".to_string(),
            _ => "Playlist".to_string(),
        }
    } else {
        subtitle_parts.join(" · ")
    };

    let artwork_url = best_thumbnail(
        item.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
    );

    Some(SpotifySearchEntity {
        id: uri.clone(),
        kind: kind.to_string(),
        title,
        subtitle,
        description: None,
        artwork_url,
        uri,
        release_year,
        track: None,
        source: Some("ytm".to_string()),
    })
}

fn parse_ytm_card_shelf_top_result(card: &Value) -> Option<SpotifySearchEntity> {
    let title = runs_text(card.get("title"));
    if title.is_empty() {
        return None;
    }
    let artwork_url = best_thumbnail(
        card.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
    );
    let subtitle_raw = runs_text(card.get("subtitle"));

    // Check if top result is a track (watchEndpoint)
    if let Some(vid) = card
        .pointer("/title/runs/0/navigationEndpoint/watchEndpoint/videoId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        let mut artist = String::new();
        let mut album = String::new();
        let mut duration_ms = 0i64;
        if let Some(runs) = card.pointer("/subtitle/runs").and_then(|r| r.as_array()) {
            for grp in split_runs_by_bullet(runs) {
                let t = join_group_text(&grp);
                if t.is_empty() || is_media_kind_label(&t) {
                    continue;
                }
                if let Some(ms) = parse_duration_ms(&t) {
                    duration_ms = ms;
                } else if artist.is_empty() {
                    artist = t;
                } else if album.is_empty() {
                    album = t;
                }
            }
        }
        let track = Track {
            id: format!("ytm:{vid}"),
            source: "ytm".to_string(),
            title: title.clone(),
            artist: if artist.is_empty() {
                "Unknown Artist".to_string()
            } else {
                artist.clone()
            },
            album,
            album_id: None,
            duration_ms,
            artwork_url: artwork_url.clone(),
            release_date: None,
            added_at: None,
            ytm_video_id: Some(vid.to_string()),
            spotify_id: None,
            is_explicit: has_explicit_badge(card.get("subtitleBadges")),
            play_count_text: None,
        };
        return Some(SpotifySearchEntity {
            id: track.id.clone(),
            kind: "track".to_string(),
            title,
            subtitle: if artist.is_empty() { subtitle_raw } else { artist },
            description: None,
            artwork_url,
            uri: format!("ytm:track:{vid}"),
            release_year: None,
            track: Some(track),
            source: Some("ytm".to_string()),
        });
    }

    // Check if top result is a browseable entity (artist / album / playlist)
    let browse_id = card
        .pointer("/title/runs/0/navigationEndpoint/browseEndpoint/browseId")
        .and_then(|v| v.as_str())
        .or_else(|| {
            card.pointer("/onTap/browseEndpoint/browseId")
                .and_then(|v| v.as_str())
        })?;
    let (kind, uri) = classify_ytm_browse_id(browse_id)?;

    Some(SpotifySearchEntity {
        id: uri.clone(),
        kind: kind.to_string(),
        title,
        subtitle: if subtitle_raw.is_empty() {
            kind.to_string()
        } else {
            subtitle_raw.replace(" • ", " · ")
        },
        description: None,
        artwork_url,
        uri,
        release_year: None,
        track: None,
        source: Some("ytm".to_string()),
    })
}

fn collect_ytm_search_response(
    data: &Value,
    top_result: &mut Option<SpotifySearchEntity>,
    tracks: &mut Vec<Track>,
    playlists: &mut Vec<SpotifySearchEntity>,
    albums: &mut Vec<SpotifySearchEntity>,
    artists: &mut Vec<SpotifySearchEntity>,
    seen_tracks: &mut HashSet<String>,
    seen_entities: &mut HashSet<String>,
) {
    let Some(secs) = data
        .pointer("/contents/tabbedSearchResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .and_then(|v| v.as_array())
    else {
        return;
    };

    for sec in secs {
        if let Some(card) = sec.get("musicCardShelfRenderer") {
            if let Some(ent) = parse_ytm_card_shelf_top_result(card) {
                if top_result.is_none() {
                    *top_result = Some(ent.clone());
                }
                if let Some(ref t) = ent.track {
                    if seen_tracks.insert(t.id.clone()) {
                        tracks.push(t.clone());
                    }
                } else if seen_entities.insert(ent.uri.clone()) {
                    match ent.kind.as_str() {
                        "playlist" => playlists.push(ent),
                        "album" => albums.push(ent),
                        "artist" => artists.push(ent),
                        _ => {}
                    }
                }
            }
        }

        if let Some(contents) = sec
            .pointer("/musicShelfRenderer/contents")
            .and_then(|v| v.as_array())
        {
            for entry in contents {
                let Some(item) = entry.get("musicResponsiveListItemRenderer") else {
                    continue;
                };
                if let Some(track) = parse_responsive_item(item) {
                    if seen_tracks.insert(track.id.clone()) {
                        tracks.push(track);
                    }
                } else if let Some(ent) = parse_ytm_responsive_entity(item) {
                    if seen_entities.insert(ent.uri.clone()) {
                        match ent.kind.as_str() {
                            "playlist" => playlists.push(ent),
                            "album" => albums.push(ent),
                            "artist" => artists.push(ent),
                            _ => {}
                        }
                    }
                }
            }
        }
    }
}

async fn ytm_search_raw(
    http: &Client,
    auth: Option<&YtmAuth>,
    query: &str,
    params: Option<&str>,
) -> Result<Value, String> {
    let mut body = json!({
        "context": ytm_context(),
        "query": query
    });
    if let Some(p) = params {
        body["params"] = json!(p);
    }
    ytm_post(http, auth, "search", body).await
}

fn collect_video_renderers<'a>(val: &'a Value, out: &mut Vec<&'a Value>) {
    match val {
        Value::Object(map) => {
            if let Some(vr) = map.get("videoRenderer") {
                out.push(vr);
            }
            for v in map.values() {
                collect_video_renderers(v, out);
            }
        }
        Value::Array(arr) => {
            for item in arr {
                collect_video_renderers(item, out);
            }
        }
        _ => {}
    }
}

fn is_live_video_renderer(vr: &Value) -> bool {
    if let Some(badges) = vr.get("badges").and_then(|v| v.as_array()) {
        for b in badges {
            let style = b
                .pointer("/metadataBadgeRenderer/style")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let label = b
                .pointer("/metadataBadgeRenderer/label")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if style.contains("LIVE") || label.eq_ignore_ascii_case("LIVE") {
                return true;
            }
        }
    }
    if let Some(overlays) = vr.get("thumbnailOverlays").and_then(|v| v.as_array()) {
        for ov in overlays {
            let style = ov
                .pointer("/thumbnailOverlayTimeStatusRenderer/style")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if style.eq_ignore_ascii_case("LIVE") {
                return true;
            }
        }
    }
    false
}

pub async fn youtube_video_search(
    http: &Client,
    query: &str,
    limit: usize,
) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let cap = limit.clamp(1, 50);
    const PARAMS_VIDEOS: &str = "EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D";

    let body = json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20250219.01.00",
                "hl": "en",
                "gl": "US"
            }
        },
        "query": trimmed
    });

    let web_result: Result<Vec<Track>, String> = async {
        let resp = http
            .post("https://www.youtube.com/youtubei/v1/search?prettyPrint=false")
            .header("User-Agent", YTM_USER_AGENT)
            .header("Origin", "https://www.youtube.com")
            .header("Referer", "https://www.youtube.com/")
            .header("Accept-Language", "en-US,en;q=0.9")
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("YouTube WEB search request failed: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!(
                "YouTube WEB search returned HTTP {}",
                resp.status()
            ));
        }

        let data: Value = resp
            .json()
            .await
            .map_err(|e| format!("YouTube WEB search JSON decode failed: {e}"))?;

        let mut renderers = Vec::new();
        collect_video_renderers(&data, &mut renderers);

        let mut tracks = Vec::new();
        let mut seen = HashSet::new();

        for vr in renderers {
            if tracks.len() >= cap {
                break;
            }
            if is_live_video_renderer(vr) {
                continue;
            }
            let Some(video_id) = vr
                .get("videoId")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            let length_str = runs_text(vr.get("lengthText"));
            let Some(duration_ms) = parse_duration_ms(&length_str) else {
                // Skip live streams / premieres with no finite duration
                continue;
            };
            if duration_ms <= 0 {
                continue;
            }
            let title = runs_text(vr.get("title"));
            if title.is_empty() {
                continue;
            }
            let artist = {
                let owner = runs_text(vr.get("ownerText"));
                if !owner.is_empty() {
                    owner
                } else {
                    let byline = runs_text(vr.get("longBylineText"));
                    if !byline.is_empty() {
                        byline
                    } else {
                        "YouTube".to_string()
                    }
                }
            };
            let artwork_url = {
                let best = best_thumbnail(vr.pointer("/thumbnail/thumbnails"));
                if best.is_empty() {
                    format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg")
                } else {
                    best
                }
            };
            let play_count_text = {
                let short_views = runs_text(vr.get("shortViewCountText"));
                if !short_views.is_empty() {
                    Some(short_views)
                } else {
                    let full_views = runs_text(vr.get("viewCountText"));
                    if !full_views.is_empty() {
                        Some(full_views)
                    } else {
                        None
                    }
                }
            };
            if !seen.insert(video_id.to_string()) {
                continue;
            }
            tracks.push(Track {
                id: format!("ytm:{video_id}"),
                source: "ytm".to_string(),
                title,
                artist,
                album: "YouTube".to_string(),
                album_id: None,
                duration_ms,
                artwork_url,
                release_date: None,
                added_at: None,
                ytm_video_id: Some(video_id.to_string()),
                spotify_id: None,
                is_explicit: false,
                play_count_text,
            });
        }

        Ok(tracks)
    }
    .await;

    match web_result {
        Ok(tracks) if !tracks.is_empty() => {
            tracing::info!(
                "[YouTube] WEB video search '{}' -> {} tracks",
                trimmed,
                tracks.len()
            );
            return Ok(tracks);
        }
        Ok(_) => {
            tracing::warn!(
                "[YouTube] WEB video search '{}' returned 0 tracks; falling back to WEB_REMIX videos",
                trimmed
            );
        }
        Err(e) => {
            tracing::warn!(
                "[YouTube] WEB video search '{}' failed ({}); falling back to WEB_REMIX videos",
                trimmed,
                e
            );
        }
    }

    // Fallback: WEB_REMIX videos filter
    let data = ytm_search_raw(http, None, trimmed, Some(PARAMS_VIDEOS)).await?;
    let mut top_result = None;
    let mut tracks = Vec::new();
    let mut playlists = Vec::new();
    let mut albums = Vec::new();
    let mut artists = Vec::new();
    let mut seen_tracks = HashSet::new();
    let mut seen_entities = HashSet::new();
    collect_ytm_search_response(
        &data,
        &mut top_result,
        &mut tracks,
        &mut playlists,
        &mut albums,
        &mut artists,
        &mut seen_tracks,
        &mut seen_entities,
    );
    for t in &mut tracks {
        if t.album.is_empty() {
            t.album = "YouTube".to_string();
        }
    }
    tracks.truncate(cap);
    Ok(tracks)
}

fn score_yt_track_relevance(query_lower: &str, q_tokens: &[String], track: &Track, rank_idx: usize, is_ytm: bool) -> i32 {
    let title_lower = track.title.to_ascii_lowercase();
    let artist_lower = track.artist.to_ascii_lowercase();
    let combined = format!("{title_lower} {artist_lower}");

    let mut score: i32 = 0;
    if !query_lower.is_empty() {
        if title_lower == query_lower {
            score += 55;
        } else if title_lower.contains(query_lower) {
            score += 38;
        } else if combined.contains(query_lower) {
            score += 24;
        }
    }

    if !q_tokens.is_empty() {
        let title_hits = q_tokens.iter().filter(|tok| title_lower.contains(tok.as_str())).count();
        let combined_hits = q_tokens.iter().filter(|tok| combined.contains(tok.as_str())).count();
        score += ((title_hits * 28) / q_tokens.len()) as i32;
        score += ((combined_hits * 18) / q_tokens.len()) as i32;
    }

    // Gentle position decay so YouTube's own relevance order is respected
    score += (20i32 - (rank_idx as i32).min(20)).max(0);

    // Slight preference for rich YTM studio tracks when relevance is otherwise tied
    if is_ytm {
        score += 6;
    }
    score
}

fn rank_and_merge_yt_tracks(query: &str, ytm_tracks: Vec<Track>, yt_web_tracks: Vec<Track>) -> Vec<Track> {
    let query_lower = query.trim().to_ascii_lowercase();
    let q_tokens: Vec<String> = query_lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 2)
        .map(|w| w.to_string())
        .collect();

    // Map videoId -> play_count_text from regular YouTube so we can backfill YTM tracks
    let mut web_views_by_vid: HashMap<String, String> = HashMap::new();
    for wt in &yt_web_tracks {
        if let (Some(vid), Some(views)) = (&wt.ytm_video_id, &wt.play_count_text) {
            if !views.is_empty() {
                web_views_by_vid.entry(vid.clone()).or_insert_with(|| views.clone());
            }
        }
    }

    let mut seen_vids: HashSet<String> = HashSet::new();
    let mut scored: Vec<(i32, usize, Track)> = Vec::with_capacity(ytm_tracks.len() + yt_web_tracks.len());
    let mut seq = 0usize;

    // Prefer rich YTM metadata when the same videoId appears in both
    for (idx, mut t) in ytm_tracks.into_iter().enumerate() {
        let key = t.ytm_video_id.clone().unwrap_or_else(|| t.id.clone());
        if !seen_vids.insert(key.clone()) {
            continue;
        }
        if t.play_count_text.is_none() {
            if let Some(views) = web_views_by_vid.get(&key) {
                t.play_count_text = Some(views.clone());
            }
        }
        let s = score_yt_track_relevance(&query_lower, &q_tokens, &t, idx, true);
        scored.push((s, seq, t));
        seq += 1;
    }

    // Keep unique regular YouTube videos (remixes, live, slowed+reverb, covers, podcasts, music videos)
    for (idx, t) in yt_web_tracks.into_iter().enumerate() {
        let key = t.ytm_video_id.clone().unwrap_or_else(|| t.id.clone());
        if !seen_vids.insert(key) {
            continue;
        }
        let s = score_yt_track_relevance(&query_lower, &q_tokens, &t, idx, false);
        scored.push((s, seq, t));
        seq += 1;
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    scored.into_iter().map(|(_, _, t)| t).collect()
}

pub async fn ytm_search_all(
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

    let auth = YtmAuth::load(db);
    let f = filter.trim().to_ascii_lowercase();
    tracing::info!("[YTM] Rich search '{}' (filter={})", trimmed, f);

    const PARAMS_SONGS: &str = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D";
    const PARAMS_ALBUMS: &str = "EgWKAQIYAWoKEAkQBRAKEAMQBA%3D%3D";
    const PARAMS_ARTISTS: &str = "EgWKAQIgAWoKEAkQBRAKEAMQBA%3D%3D";
    const PARAMS_PLAYLISTS: &str = "EgeKAQQoAEABagoQAxAEEAoQCRAF";
    let timeout_dur = Duration::from_secs(7);

    let mut top_result: Option<SpotifySearchEntity> = None;
    let mut tracks: Vec<Track> = Vec::new();
    let mut playlists: Vec<SpotifySearchEntity> = Vec::new();
    let mut albums: Vec<SpotifySearchEntity> = Vec::new();
    let mut artists: Vec<SpotifySearchEntity> = Vec::new();
    let mut seen_tracks: HashSet<String> = HashSet::new();
    let mut seen_entities: HashSet<String> = HashSet::new();

    match f.as_str() {
        "videos" => {
            if let Ok(Ok(video_tracks)) =
                tokio::time::timeout(timeout_dur, youtube_video_search(http, trimmed, 20)).await
            {
                for t in video_tracks {
                    let dedup_key = t
                        .ytm_video_id
                        .clone()
                        .unwrap_or_else(|| t.id.clone());
                    if seen_tracks.insert(dedup_key) && seen_tracks.insert(t.id.clone()) {
                        tracks.push(t);
                    }
                }
            }
        }
        "songs" => {
            let (songs_res, videos_res) = tokio::join!(
                tokio::time::timeout(
                    timeout_dur,
                    ytm_search_raw(http, auth.as_ref(), trimmed, Some(PARAMS_SONGS)),
                ),
                tokio::time::timeout(timeout_dur, youtube_video_search(http, trimmed, 14)),
            );
            if let Ok(Ok(data)) = songs_res {
                collect_ytm_search_response(
                    &data,
                    &mut top_result,
                    &mut tracks,
                    &mut playlists,
                    &mut albums,
                    &mut artists,
                    &mut seen_tracks,
                    &mut seen_entities,
                );
            }
            let video_tracks = match videos_res {
                Ok(Ok(vt)) => vt,
                _ => Vec::new(),
            };
            tracks = rank_and_merge_yt_tracks(trimmed, tracks, video_tracks);
        }
        "albums" => {
            if let Ok(Ok(data)) = tokio::time::timeout(
                timeout_dur,
                ytm_search_raw(http, auth.as_ref(), trimmed, Some(PARAMS_ALBUMS)),
            )
            .await
            {
                collect_ytm_search_response(
                    &data,
                    &mut top_result,
                    &mut tracks,
                    &mut playlists,
                    &mut albums,
                    &mut artists,
                    &mut seen_tracks,
                    &mut seen_entities,
                );
            }
        }
        "artists" => {
            if let Ok(Ok(data)) = tokio::time::timeout(
                timeout_dur,
                ytm_search_raw(http, auth.as_ref(), trimmed, Some(PARAMS_ARTISTS)),
            )
            .await
            {
                collect_ytm_search_response(
                    &data,
                    &mut top_result,
                    &mut tracks,
                    &mut playlists,
                    &mut albums,
                    &mut artists,
                    &mut seen_tracks,
                    &mut seen_entities,
                );
            }
        }
        "playlists" => {
            if let Ok(Ok(data)) = tokio::time::timeout(
                timeout_dur,
                ytm_search_raw(http, auth.as_ref(), trimmed, Some(PARAMS_PLAYLISTS)),
            )
            .await
            {
                collect_ytm_search_response(
                    &data,
                    &mut top_result,
                    &mut tracks,
                    &mut playlists,
                    &mut albums,
                    &mut artists,
                    &mut seen_tracks,
                    &mut seen_entities,
                );
            }
        }
        _ => {
            let (all_res, songs_res, albums_res, artists_res, playlists_res, videos_res) =
                tokio::join!(
                    tokio::time::timeout(timeout_dur, ytm_search_raw(http, auth.as_ref(), trimmed, None)),
                    tokio::time::timeout(
                        timeout_dur,
                        ytm_search_raw(http, auth.as_ref(), trimmed, Some(PARAMS_SONGS)),
                    ),
                    tokio::time::timeout(
                        timeout_dur,
                        ytm_search_raw(http, auth.as_ref(), trimmed, Some(PARAMS_ALBUMS)),
                    ),
                    tokio::time::timeout(
                        timeout_dur,
                        ytm_search_raw(http, auth.as_ref(), trimmed, Some(PARAMS_ARTISTS)),
                    ),
                    tokio::time::timeout(
                        timeout_dur,
                        ytm_search_raw(http, auth.as_ref(), trimmed, Some(PARAMS_PLAYLISTS)),
                    ),
                    tokio::time::timeout(timeout_dur, youtube_video_search(http, trimmed, 14)),
                );
            for res in [all_res, songs_res, albums_res, artists_res, playlists_res] {
                if let Ok(Ok(data)) = res {
                    collect_ytm_search_response(
                        &data,
                        &mut top_result,
                        &mut tracks,
                        &mut playlists,
                        &mut albums,
                        &mut artists,
                        &mut seen_tracks,
                        &mut seen_entities,
                    );
                }
            }
            let video_tracks = match videos_res {
                Ok(Ok(vt)) => vt,
                _ => Vec::new(),
            };
            tracks = rank_and_merge_yt_tracks(trimmed, tracks, video_tracks);
        }
    }

    if top_result.is_none() {
        if let Some(first_artist) = artists.first() {
            top_result = Some(first_artist.clone());
        } else if let Some(first_track) = tracks.first() {
            top_result = Some(SpotifySearchEntity {
                id: first_track.id.clone(),
                kind: "track".to_string(),
                title: first_track.title.clone(),
                subtitle: first_track.artist.clone(),
                description: if first_track.album.is_empty() {
                    None
                } else {
                    Some(first_track.album.clone())
                },
                artwork_url: first_track.artwork_url.clone(),
                uri: first_track
                    .ytm_video_id
                    .as_deref()
                    .map(|v| format!("ytm:track:{v}"))
                    .unwrap_or_else(|| first_track.id.clone()),
                release_year: first_track.release_date.clone(),
                track: Some(first_track.clone()),
                source: Some("ytm".to_string()),
            });
        } else if let Some(first_album) = albums.first() {
            top_result = Some(first_album.clone());
        } else if let Some(first_pl) = playlists.first() {
            top_result = Some(first_pl.clone());
        }
    }

    tracing::info!(
        "[YTM] Rich search '{}' -> tracks={}, playlists={}, albums={}, artists={}",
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

pub async fn ytm_preview_entity(
    db: &Database,
    http: &Client,
    uri: &str,
) -> Result<Playlist, String> {
    let trimmed = uri.trim();
    let is_album = trimmed.starts_with("ytm:album:") || trimmed.starts_with("MPREb_");
    let raw_id = trimmed
        .strip_prefix("ytm:playlist:")
        .or_else(|| trimmed.strip_prefix("ytm:album:"))
        .unwrap_or(trimmed);
    let auth = YtmAuth::load(db);
    let mut pl = ytm_playlist_inner(http, auth.as_ref(), raw_id).await?;
    if is_album {
        let clean = raw_id.trim();
        pl.id = format!("ytm:album:{clean}");
        pl.source_url = Some(format!("https://music.youtube.com/browse/{clean}"));
    } else {
        let clean = raw_id.strip_prefix("VL").unwrap_or(raw_id).trim();
        pl.id = format!("ytm:playlist:{clean}");
    }
    Ok(pl)
}

fn parse_ytm_two_row_album(item: &Value) -> Option<SpotifySearchEntity> {
    let browse_id = item
        .pointer("/navigationEndpoint/browseEndpoint/browseId")
        .and_then(|v| v.as_str())?;
    if !browse_id.starts_with("MPREb_") {
        return None;
    }
    let title = runs_text(item.get("title"));
    if title.is_empty() {
        return None;
    }
    let subtitle_raw = runs_text(item.get("subtitle"));
    let mut release_year: Option<String> = None;
    if let Some(runs) = item.pointer("/subtitle/runs").and_then(|r| r.as_array()) {
        for grp in split_runs_by_bullet(runs) {
            let t = join_group_text(&grp);
            if is_release_year(&t) {
                release_year = Some(t);
                break;
            }
        }
    }
    let artwork_url = best_thumbnail(
        item.pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails"),
    );
    let uri = format!("ytm:album:{browse_id}");
    Some(SpotifySearchEntity {
        id: uri.clone(),
        kind: "album".to_string(),
        title,
        subtitle: if subtitle_raw.is_empty() {
            "Album".to_string()
        } else {
            subtitle_raw.replace(" • ", " · ")
        },
        description: None,
        artwork_url,
        uri,
        release_year,
        track: None,
        source: Some("ytm".to_string()),
    })
}

pub async fn ytm_get_artist(
    db: &Database,
    http: &Client,
    uri: &str,
) -> Result<SpotifyArtistDetail, String> {
    let trimmed = uri.trim();
    let browse_id = trimmed
        .strip_prefix("ytm:artist:")
        .unwrap_or(trimmed)
        .trim()
        .to_string();
    if browse_id.is_empty() {
        return Err("Empty YouTube Music artist ID".to_string());
    }

    let auth = YtmAuth::load(db);
    tracing::info!("[YTM] Fetching artist browseId={}", browse_id);
    let body = json!({
        "context": ytm_context(),
        "browseId": browse_id
    });
    let data = ytm_post(http, auth.as_ref(), "browse", body).await?;

    let hdr = data
        .pointer("/header/musicImmersiveHeaderRenderer")
        .or_else(|| data.pointer("/header/musicVisualHeaderRenderer"));

    let name = hdr
        .and_then(|h| h.get("title"))
        .map(|t| runs_text(Some(t)))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "YouTube Music Artist".to_string());

    let bio = hdr
        .and_then(|h| h.get("description"))
        .map(|d| runs_text(Some(d)))
        .unwrap_or_default();

    let header_url = hdr
        .map(|h| {
            best_thumbnail(
                h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails"),
            )
        })
        .filter(|s| !s.is_empty());

    let artwork_url = hdr
        .map(|h| {
            best_thumbnail(
                h.pointer("/foregroundThumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                    .or_else(|| h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")),
            )
        })
        .unwrap_or_default();

    let followers = hdr
        .and_then(|h| {
            let sub_text = runs_text(
                h.pointer("/subscriptionButton/subscribeButtonRenderer/subscriberCountText")
                    .or_else(|| {
                        h.pointer(
                            "/subscriptionButton/subscribeButtonRenderer/longSubscriberCountText",
                        )
                    }),
            );
            parse_ytm_count(&sub_text)
        });

    let mut top_tracks: Vec<Track> = Vec::new();
    let mut seen_tracks: HashSet<String> = HashSet::new();
    let mut albums: Vec<SpotifySearchEntity> = Vec::new();
    let mut seen_albums: HashSet<String> = HashSet::new();

    if let Some(secs) = data
        .pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .and_then(|v| v.as_array())
    {
        for sec in secs {
            if let Some(contents) = sec
                .pointer("/musicShelfRenderer/contents")
                .and_then(|v| v.as_array())
            {
                for entry in contents {
                    if let Some(track) = entry
                        .get("musicResponsiveListItemRenderer")
                        .and_then(parse_responsive_item)
                    {
                        if seen_tracks.insert(track.id.clone()) {
                            top_tracks.push(track);
                        }
                    }
                }
            }

            if let Some(contents) = sec
                .pointer("/musicCarouselShelfRenderer/contents")
                .and_then(|v| v.as_array())
            {
                for entry in contents {
                    if let Some(al) = entry
                        .get("musicTwoRowItemRenderer")
                        .and_then(parse_ytm_two_row_album)
                    {
                        if seen_albums.insert(al.uri.clone()) {
                            albums.push(al);
                        }
                    }
                }
            }
        }
    }

    tracing::info!(
        "[YTM] Loaded artist '{}' (top_tracks={}, albums={})",
        name,
        top_tracks.len(),
        albums.len()
    );

    Ok(SpotifyArtistDetail {
        id: browse_id.clone(),
        uri: format!("ytm:artist:{browse_id}"),
        name,
        artwork_url,
        header_url,
        bio,
        followers,
        monthly_listeners: None,
        top_tracks,
        albums,
        source: Some("ytm".to_string()),
    })
}

fn normalize_release_date(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let date_part = trimmed.split('T').next().unwrap_or(trimmed).trim();
    let bytes = date_part.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let year_str = &date_part[0..4];
    let month_str = &date_part[5..7];
    let day_str = &date_part[8..10];
    if !year_str.bytes().all(|b| b.is_ascii_digit())
        || !month_str.bytes().all(|b| b.is_ascii_digit())
        || !day_str.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let year: u32 = year_str.parse().ok()?;
    let month: u32 = month_str.parse().ok()?;
    let day: u32 = day_str.parse().ok()?;
    if !(1900..=2099).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    Some(date_part.to_string())
}

fn extract_release_date_from_player_json(val: &Value) -> Option<String> {
    const POINTERS: [&str; 4] = [
        "/microformat/microformatDataRenderer/publishDate",
        "/microformat/microformatDataRenderer/uploadDate",
        "/microformat/playerMicroformatRenderer/publishDate",
        "/microformat/playerMicroformatRenderer/uploadDate",
    ];
    for ptr in POINTERS {
        if let Some(date) = val
            .pointer(ptr)
            .and_then(|v| v.as_str())
            .and_then(normalize_release_date)
        {
            return Some(date);
        }
    }
    None
}

pub async fn fetch_ytm_release_date(http: &Client, video_id: &str) -> Option<String> {
    let vid = video_id.trim();
    if vid.is_empty() {
        return None;
    }

    let body = json!({
        "videoId": vid,
        "contentCheckOk": true,
        "racyCheckOk": true,
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20250101.01.00",
                "hl": "en",
                "gl": "US"
            }
        }
    });

    let resp = match http
        .post("https://music.youtube.com/youtubei/v1/player?prettyPrint=false")
        .header("User-Agent", YTM_USER_AGENT)
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .header("Accept-Language", "en-US,en;q=0.9")
        .header("X-YouTube-Client-Name", "67")
        .header("X-YouTube-Client-Version", "1.20250101.01.00")
        .json(&body)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("[YTM] player release_date request failed for {vid}: {e}");
            return None;
        }
    };

    if !resp.status().is_success() {
        tracing::warn!(
            "[YTM] player release_date HTTP {} for {vid}",
            resp.status()
        );
        return None;
    }

    let val: Value = match resp.json().await {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("[YTM] player release_date JSON decode failed for {vid}: {e}");
            return None;
        }
    };

    extract_release_date_from_player_json(&val)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{extract_release_date_from_player_json, normalize_release_date};

    #[test]
    fn normalizes_plain_yyyy_mm_dd() {
        assert_eq!(
            normalize_release_date("2014-05-19"),
            Some("2014-05-19".to_string())
        );
        assert_eq!(
            normalize_release_date("  2023-11-03  "),
            Some("2023-11-03".to_string())
        );
    }

    #[test]
    fn normalizes_iso8601_timestamps() {
        assert_eq!(
            normalize_release_date("2014-05-19T00:00:00-07:00"),
            Some("2014-05-19".to_string())
        );
        assert_eq!(
            normalize_release_date("2021-08-15T14:30:00Z"),
            Some("2021-08-15".to_string())
        );
    }

    #[test]
    fn rejects_invalid_or_partial_dates() {
        assert_eq!(normalize_release_date(""), None);
        assert_eq!(normalize_release_date("2014"), None);
        assert_eq!(normalize_release_date("2014-13-01"), None);
        assert_eq!(normalize_release_date("2014-00-10"), None);
        assert_eq!(normalize_release_date("2014-05-32"), None);
        assert_eq!(normalize_release_date("2014/05/19"), None);
        assert_eq!(normalize_release_date("not-a-date"), None);
    }

    #[test]
    fn extracts_from_microformat_data_and_player_microformat_renderers() {
        let ytm_payload = json!({
            "microformat": {
                "microformatDataRenderer": {
                    "publishDate": "2014-03-21T09:09:22-07:00"
                }
            }
        });
        assert_eq!(
            extract_release_date_from_player_json(&ytm_payload),
            Some("2014-03-21".to_string())
        );

        let yt_payload = json!({
            "microformat": {
                "playerMicroformatRenderer": {
                    "publishDate": "2019-11-08T00:00:00-08:00"
                }
            }
        });
        assert_eq!(
            extract_release_date_from_player_json(&yt_payload),
            Some("2019-11-08".to_string())
        );
    }
}
