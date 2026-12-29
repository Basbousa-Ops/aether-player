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
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use tokio::sync::{oneshot, Mutex};

use crate::db::Database;
use crate::models::{HomeSection, Playlist, SpotifyAuthStatus, Track};

const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const REDIRECT_URI: &str = "http://127.0.0.1:43821/callback";
const OAUTH_SCOPES: &str =
    "user-read-private user-library-read playlist-read-private playlist-read-collaborative user-top-read user-read-recently-played";

const SPOTIFY_LOGIN_URL: &str =
    "https://accounts.spotify.com/en/login?continue=https%3A%2F%2Fopen.spotify.com%2F";

const KEY_CLIENT_ID: &str = "spotify_client_id";
const KEY_ACCESS_TOKEN: &str = "spotify_access_token";
const KEY_CLIENT_TOKEN: &str = "spotify_client_token";
const KEY_SP_DC: &str = "spotify_sp_dc";
const KEY_REFRESH_TOKEN: &str = "spotify_refresh_token";
const KEY_EXPIRES_AT: &str = "spotify_expires_at";
const KEY_DISPLAY_NAME: &str = "spotify_display_name";
const KEY_PRODUCT: &str = "spotify_product";
const KEY_AVATAR_URL: &str = "spotify_avatar_url";

static SPOTIFY_URL_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(
        r"(?i)(?:open\.spotify\.com/(?:embed/|intl-[a-z-]+/)?|spotify:)(playlist|album|track)[/:]([A-Za-z0-9]{22})",
    )
    .expect("valid spotify url regex")
});

static NEXT_DATA_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"(?s)<script\s+id="__NEXT_DATA__"\s+type="application/json"[^>]*>(.*?)</script>"#)
        .expect("valid NEXT_DATA regex")
});

static TRACK_URI_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"spotify:track:([A-Za-z0-9]{22})").expect("valid track uri regex"));

#[derive(Debug, Clone, Deserialize)]
pub struct SpotifyCapturePayload {
    pub access_token: String,
    #[serde(default)]
    pub client_token: Option<String>,
    #[serde(default)]
    pub expires_at_ms: Option<i64>,
}

fn clean_nbsp(s: &str) -> String {
    s.replace('\u{00a0}', " ").trim().to_string()
}

fn extract_embed_artwork(entity: &Value) -> String {
    if let Some(imgs) = entity
        .pointer("/visualIdentity/image")
        .and_then(|v| v.as_array())
    {
        if let Some(url) = imgs
            .iter()
            .max_by_key(|img| img.get("maxWidth").and_then(|w| w.as_i64()).unwrap_or(0))
            .and_then(|img| img.get("url"))
            .and_then(|u| u.as_str())
        {
            if !url.is_empty() {
                return url.to_string();
            }
        }
    }

    if let Some(sources) = entity
        .pointer("/coverArt/sources")
        .and_then(|v| v.as_array())
    {
        if let Some(url) = sources
            .iter()
            .max_by_key(|s| s.get("width").and_then(|w| w.as_i64()).unwrap_or(0))
            .and_then(|s| s.get("url"))
            .and_then(|u| u.as_str())
        {
            if !url.is_empty() {
                return url.to_string();
            }
        }
    }

    String::new()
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

// ─── Normal Spotify WebView Login (Zero Developer Client ID!) ─────────────────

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

    let init_script = format!(
        r#"(function() {{
  if (window.location.hostname !== 'open.spotify.com') return;
  if (window.__aetherSpotifyHooked) return;
  window.__aetherSpotifyHooked = true;

  const CAPTURE_URL = 'http://127.0.0.1:{proxy_port}/auth/spotify-capture';
  const origFetch = window.fetch.bind(window);
  let lastToken = '';
  let latestClientToken = null;

  function sendCapture(token, clientToken, expiresAtMs) {{
    if (!token || typeof token !== 'string' || token.length <= 40) return;
    if (token === lastToken) return;
    lastToken = token;
    const body = JSON.stringify({{
      access_token: token,
      client_token: clientToken || latestClientToken || null,
      expires_at_ms: typeof expiresAtMs === 'number' ? expiresAtMs : null
    }});
    origFetch(CAPTURE_URL, {{
      method: 'POST',
      headers: {{ 'Content-Type': 'application/json' }},
      body
    }}).catch(function() {{}});
  }}

  function inspectHeaders(hdrs) {{
    if (!hdrs) return null;
    let auth = null;
    try {{
      if (hdrs instanceof Headers) {{
        auth = hdrs.get('authorization') || hdrs.get('Authorization');
        const ct = hdrs.get('client-token') || hdrs.get('Client-Token');
        if (ct) latestClientToken = ct;
      }} else if (Array.isArray(hdrs)) {{
        for (const pair of hdrs) {{
          if (!Array.isArray(pair) || pair.length < 2) continue;
          const k = String(pair[0]).toLowerCase();
          if (k === 'authorization') auth = String(pair[1]);
          else if (k === 'client-token') latestClientToken = String(pair[1]);
        }}
      }} else if (typeof hdrs === 'object') {{
        for (const k of Object.keys(hdrs)) {{
          const lk = k.toLowerCase();
          if (lk === 'authorization') auth = String(hdrs[k]);
          else if (lk === 'client-token') latestClientToken = String(hdrs[k]);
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
    if (urlStr.includes('/api/token') || urlStr.includes('get_access_token')) {{
      promise.then(function(resp) {{
        try {{
          resp.clone().json().then(function(data) {{
            if (data && typeof data.accessToken === 'string' && data.accessToken.length > 40) {{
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
    return origOpen.apply(this, arguments);
  }};
  XMLHttpRequest.prototype.setRequestHeader = function(name, value) {{
    try {{
      const lname = String(name).toLowerCase();
      if (lname === 'client-token' && value) {{
        latestClientToken = String(value);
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
    );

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

    // Grab sp_dc cookie and close the login window cleanly
    if let Some(ref app_handle) = app {
        if let Some(win) = app_handle.get_webview_window("auth-spotify") {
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

    // Fetch user profile via Spotify Web API (/v1/me)
    let me_resp = http
        .get("https://api.spotify.com/v1/me")
        .bearer_auth(&token)
        .header("User-Agent", BROWSER_UA)
        .send()
        .await;

    match me_resp {
        Ok(resp) if resp.status().is_success() => {
            if let Ok(me) = resp.json::<Value>().await {
                let name = me
                    .get("display_name")
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.is_empty())
                    .or_else(|| me.get("id").and_then(|v| v.as_str()))
                    .unwrap_or("Spotify User")
                    .to_string();
                let _ = db.set_setting(KEY_DISPLAY_NAME, &name);

                if let Some(prod) = me.get("product").and_then(|v| v.as_str()) {
                    let _ = db.set_setting(KEY_PRODUCT, prod);
                }

                let avatar = me
                    .get("images")
                    .and_then(|v| v.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|img| img.get("url"))
                    .and_then(|u| u.as_str());
                if let Some(av) = avatar {
                    let _ = db.set_setting(KEY_AVATAR_URL, av);
                }

                tracing::info!("[Spotify] WebView sign-in complete as '{}'", name);
            }
        }
        Ok(resp) => {
            tracing::warn!("[Spotify] /v1/me returned HTTP {} after token capture", resp.status());
            if db.get_setting(KEY_DISPLAY_NAME).ok().flatten().is_none() {
                let _ = db.set_setting(KEY_DISPLAY_NAME, "Spotify User");
            }
        }
        Err(e) => {
            tracing::warn!("[Spotify] /v1/me lookup error after token capture: {e}");
        }
    }

    if let Some(ref app_handle) = app {
        let _ = app_handle.emit(
            "aether://auth-updated",
            json!({ "provider": "spotify", "connected": true }),
        );
    }

    Ok(())
}

// ─── Personalized Spotify Home Feed & Search ──────────────────────────────────

async fn fetch_spotify_json(http: &Client, token: &str, url: &str) -> Option<Value> {
    let resp = http
        .get(url)
        .bearer_auth(token)
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        tracing::warn!("[Spotify] GET {} returned HTTP {}", url, resp.status());
        return None;
    }
    resp.json::<Value>().await.ok()
}

fn parse_wrapped_track_items(val: Option<Value>) -> Vec<Track> {
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    if let Some(items) = val
        .as_ref()
        .and_then(|v| v.get("items"))
        .and_then(|a| a.as_array())
    {
        for item in items {
            if let Some(track) = item.get("track").and_then(parse_spotify_api_track) {
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                }
            }
        }
    }
    tracks
}

fn parse_direct_track_items(val: Option<Value>) -> Vec<Track> {
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    if let Some(items) = val
        .as_ref()
        .and_then(|v| v.get("items"))
        .and_then(|a| a.as_array())
    {
        for item in items {
            if let Some(track) = parse_spotify_api_track(item) {
                if seen.insert(track.id.clone()) {
                    tracks.push(track);
                }
            }
        }
    }
    tracks
}

pub async fn spotify_home(db: &Database, http: &Client) -> Result<Vec<HomeSection>, String> {
    let token = match ensure_valid_access_token(db, http).await {
        Ok(t) => t,
        Err(_) => return Ok(Vec::new()),
    };

    tracing::info!("[Spotify] Fetching personalized home shelves");

    let (recent_json, short_top_json, med_top_json, liked_json) = tokio::join!(
        fetch_spotify_json(
            http,
            &token,
            "https://api.spotify.com/v1/me/player/recently-played?limit=20"
        ),
        fetch_spotify_json(
            http,
            &token,
            "https://api.spotify.com/v1/me/top/tracks?time_range=short_term&limit=20"
        ),
        fetch_spotify_json(
            http,
            &token,
            "https://api.spotify.com/v1/me/top/tracks?time_range=medium_term&limit=20"
        ),
        fetch_spotify_json(
            http,
            &token,
            "https://api.spotify.com/v1/me/tracks?limit=20"
        ),
    );

    let mut sections = Vec::new();

    let recent_tracks = parse_wrapped_track_items(recent_json);
    if !recent_tracks.is_empty() {
        sections.push(HomeSection {
            title: "Recently Played on Spotify".to_string(),
            source: "spotify".to_string(),
            items: recent_tracks,
        });
    }

    let short_top = parse_direct_track_items(short_top_json);
    if !short_top.is_empty() {
        sections.push(HomeSection {
            title: "On Repeat · Spotify Top Tracks".to_string(),
            source: "spotify".to_string(),
            items: short_top,
        });
    }

    let med_top = parse_direct_track_items(med_top_json);
    if !med_top.is_empty() {
        sections.push(HomeSection {
            title: "Your Spotify Favorites".to_string(),
            source: "spotify".to_string(),
            items: med_top,
        });
    }

    let liked = parse_wrapped_track_items(liked_json);
    if !liked.is_empty() {
        sections.push(HomeSection {
            title: "Liked on Spotify".to_string(),
            source: "spotify".to_string(),
            items: liked,
        });
    }

    let total: usize = sections.iter().map(|s| s.items.len()).sum();
    tracing::info!(
        "[Spotify] Home loaded {} sections ({} tracks)",
        sections.len(),
        total
    );
    Ok(sections)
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

    let token = match ensure_valid_access_token(db, http).await {
        Ok(t) => t,
        Err(_) => return Ok(Vec::new()),
    };

    let url = format!(
        "https://api.spotify.com/v1/search?q={}&type=track&limit=20",
        urlencoding::encode(trimmed)
    );
    tracing::info!("[Spotify] Searching '{}'", trimmed);

    let Some(json) = fetch_spotify_json(http, &token, &url).await else {
        return Ok(Vec::new());
    };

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

    tracing::info!("[Spotify] Search '{}' returned {} tracks", trimmed, tracks.len());
    Ok(tracks)
}

// ─── Zero-Auth Spotify Embed URL Importer ─────────────────────────────────────

pub async fn spotify_import_url(
    db: &Database,
    http: &Client,
    url: &str,
) -> Result<Playlist, String> {
    let caps = SPOTIFY_URL_RE.captures(url.trim()).ok_or_else(|| {
        "Invalid Spotify URL. Paste a Spotify playlist, album, or track link.".to_string()
    })?;

    let kind = caps.get(1).map(|m| m.as_str().to_ascii_lowercase()).unwrap_or_default();
    let spotify_id = caps.get(2).map(|m| m.as_str().to_string()).unwrap_or_default();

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
                format!("Spotify {}", if kind == "album" { "Album" } else { "Playlist" })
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
    tracing::info!("[Spotify] Disconnected Spotify session");
    Ok(())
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
            if let Some(prod) = me.get("product").and_then(|v| v.as_str()) {
                let _ = db.set_setting(KEY_PRODUCT, prod);
            }
            if let Some(av) = me
                .get("images")
                .and_then(|v| v.as_array())
                .and_then(|arr| arr.first())
                .and_then(|img| img.get("url"))
                .and_then(|u| u.as_str())
            {
                let _ = db.set_setting(KEY_AVATAR_URL, av);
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

async fn ensure_valid_access_token(db: &Database, http: &Client) -> Result<String, String> {
    let access_token = db.get_setting(KEY_ACCESS_TOKEN)?;
    let expires_at: i64 = db
        .get_setting(KEY_EXPIRES_AT)?
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);

    let now = Utc::now().timestamp();
    if let Some(ref tok) = access_token {
        if !tok.is_empty() && (expires_at == 0 || now < expires_at) {
            return Ok(tok.clone());
        }
    }

    // Try PKCE refresh token if available
    if let (Some(refresh_token), Some(client_id)) = (
        db.get_setting(KEY_REFRESH_TOKEN)?.filter(|s| !s.is_empty()),
        db.get_setting(KEY_CLIENT_ID)?.filter(|s| !s.is_empty()),
    ) {
        tracing::info!("[Spotify] Refreshing expired OAuth access token");
        let resp = http
            .post("https://accounts.spotify.com/api/token")
            .form(&[
                ("grant_type", "refresh_token"),
                ("refresh_token", refresh_token.as_str()),
                ("client_id", client_id.as_str()),
            ])
            .send()
            .await
            .map_err(|e| format!("Spotify token refresh failed: {e}"))?;

        if resp.status().is_success() {
            let tokens: SpotifyTokenResponse = resp
                .json()
                .await
                .map_err(|e| format!("Failed to parse refreshed Spotify token: {e}"))?;

            let new_expires_at = Utc::now().timestamp() + tokens.expires_in.saturating_sub(60);
            db.set_setting(KEY_ACCESS_TOKEN, &tokens.access_token)?;
            if let Some(ref rt) = tokens.refresh_token {
                db.set_setting(KEY_REFRESH_TOKEN, rt)?;
            }
            db.set_setting(KEY_EXPIRES_AT, &new_expires_at.to_string())?;
            return Ok(tokens.access_token);
        }
    }

    Err("Spotify session expired — sign in with Spotify again to refresh.".to_string())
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

    let artwork_url = album_obj
        .and_then(|a| a.get("images"))
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|img| img.get("url"))
        .and_then(|u| u.as_str())
        .unwrap_or("")
        .to_string();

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

pub async fn spotify_sync_library(db: &Database, http: &Client) -> Result<Vec<Playlist>, String> {
    let token = ensure_valid_access_token(db, http).await?;
    tracing::info!("[Spotify] Starting full Spotify library sync");

    let mut synced = Vec::new();
    let now = Utc::now().to_rfc3339();

    // 1. Sync Liked Songs (/v1/me/tracks, up to 300 tracks -> BOTH favorites AND "spotify:liked" playlist!)
    match fetch_spotify_paginated_tracks(
        http,
        &token,
        "https://api.spotify.com/v1/me/tracks?limit=50",
        300,
    )
    .await
    {
        Ok(liked_tracks) if !liked_tracks.is_empty() => {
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
                description: "Synced from your Spotify Liked Songs".to_string(),
                source: "spotify".to_string(),
                source_url: Some("https://open.spotify.com/collection/tracks".to_string()),
                artwork_url: art,
                track_count: liked_tracks.len(),
                tracks: liked_tracks,
                created_at: now.clone(),
            };
            if let Ok(saved) = db.upsert_playlist_with_tracks(&liked_pl) {
                tracing::info!(
                    "[Spotify] Synced {} Liked Songs into favorites & library",
                    saved.track_count
                );
                synced.push(saved);
            }
        }
        Ok(_) => tracing::info!("[Spotify] No Liked Songs returned"),
        Err(e) => tracing::warn!("[Spotify] Liked Songs sync skipped: {e}"),
    }

    // 2. Sync User Playlists (/v1/me/playlists)
    let mut next_pl_url = Some("https://api.spotify.com/v1/me/playlists?limit=50".to_string());
    let mut pl_count = 0usize;

    while let Some(url) = next_pl_url {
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
            tracing::warn!("[Spotify] /v1/me/playlists returned HTTP {}", resp.status());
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
                let artwork_url = item
                    .get("images")
                    .and_then(|v| v.as_array())
                    .and_then(|arr| arr.first())
                    .and_then(|img| img.get("url"))
                    .and_then(|u| u.as_str())
                    .unwrap_or("")
                    .to_string();

                let tracks_url = format!(
                    "https://api.spotify.com/v1/playlists/{pid}/tracks?limit=100"
                );
                let tracks =
                    match fetch_spotify_paginated_tracks(http, &token, &tracks_url, 300).await {
                        Ok(t) => t,
                        Err(e) => {
                            tracing::warn!(
                                "[Spotify] Failed to fetch tracks for playlist '{}': {e}",
                                name
                            );
                            continue;
                        }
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

        next_pl_url = json
            .get("next")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
    }

    tracing::info!(
        "[Spotify] Completed library sync ({} total playlists synced)",
        synced.len()
    );
    Ok(synced)
}
