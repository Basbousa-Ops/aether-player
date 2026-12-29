use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use reqwest::Client;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::{Mutex, RwLock};
use tower_http::cors::CorsLayer;

use crate::db::{AudioMatchRecord, Database};
use crate::models::{StreamResolution, Track};
use crate::ytm;

const CACHE_TTL: Duration = Duration::from_secs(9000); // 2.5 hours
const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const VARIANT_KEYWORDS: &[&str] = &[
    "live",
    "remix",
    "cover",
    "karaoke",
    "slowed",
    "reverb",
    "sped up",
    "speed up",
    "nightcore",
    "instrumental",
    "8d audio",
    "acoustic",
    "concert",
    "mashup",
    "tribute",
    "piano version",
    "orchestral",
];

#[derive(Debug, Clone)]
pub struct CachedStream {
    pub url: String,
    pub mime_type: String,
    pub duration_ms: i64,
    pub user_agent: String,
    pub fetched_at: Instant,
}

impl CachedStream {
    fn is_valid(&self) -> bool {
        self.fetched_at.elapsed() < CACHE_TTL
    }
}

pub struct ProxyState {
    pub http: Client,
    pub cache: RwLock<HashMap<String, CachedStream>>,
    pub inflight_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    pub yt_dlp_path: RwLock<Option<PathBuf>>,
}

impl ProxyState {
    pub fn new(http: Client) -> Self {
        let found = find_yt_dlp();
        if let Some(ref p) = found {
            tracing::info!("[AudioProxy] Found yt-dlp binary at {}", p.display());
        } else {
            tracing::warn!("[AudioProxy] yt-dlp binary not found at startup; will retry dynamically");
        }
        Self {
            http,
            cache: RwLock::new(HashMap::new()),
            inflight_locks: Mutex::new(HashMap::new()),
            yt_dlp_path: RwLock::new(found),
        }
    }

    pub async fn is_yt_dlp_ready(&self) -> bool {
        if self.yt_dlp_path.read().await.is_some() {
            return true;
        }
        if let Some(p) = find_yt_dlp() {
            *self.yt_dlp_path.write().await = Some(p);
            return true;
        }
        false
    }

    async fn get_yt_dlp(&self) -> Result<PathBuf, String> {
        if let Some(p) = self.yt_dlp_path.read().await.clone() {
            if p.exists() {
                return Ok(p);
            }
        }
        if let Some(p) = find_yt_dlp() {
            *self.yt_dlp_path.write().await = Some(p.clone());
            return Ok(p);
        }
        Err("yt-dlp sidecar binary not found. Place yt-dlp in src-tauri/binaries/ or PATH.".to_string())
    }

    async fn get_video_lock(&self, video_id: &str) -> Arc<Mutex<()>> {
        let mut map = self.inflight_locks.lock().await;
        map.entry(video_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    }

    pub async fn invalidate(&self, video_id: &str) {
        self.cache.write().await.remove(video_id);
    }

    pub async fn resolve_video_stream(&self, video_id: &str) -> Result<CachedStream, String> {
        // Fast path: cache hit
        if let Some(cached) = self.cache.read().await.get(video_id).cloned() {
            if cached.is_valid() {
                return Ok(cached);
            }
        }

        // Deduplicate concurrent yt-dlp invocations for the same video_id
        let lock = self.get_video_lock(video_id).await;
        let _guard = lock.lock().await;

        // Re-check cache after acquiring per-video lock
        if let Some(cached) = self.cache.read().await.get(video_id).cloned() {
            if cached.is_valid() {
                return Ok(cached);
            }
        }

        let yt_dlp = self.get_yt_dlp().await?;
        tracing::info!("[AudioProxy] Resolving stream via yt-dlp for video_id={}", video_id);

        let watch_url = format!("https://music.youtube.com/watch?v={video_id}");
        let mut cmd = tokio::process::Command::new(&yt_dlp);
        cmd.args([
            "--no-warnings",
            "--no-playlist",
            "-f",
            "bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio",
            "--print",
            "%(ext)s|%(duration)s|%(http_headers.User-Agent)s|%(url)s",
            &watch_url,
        ]);

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = cmd
            .output()
            .await
            .map_err(|e| format!("Failed to spawn yt-dlp: {e}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            tracing::warn!(
                "[AudioProxy] yt-dlp failed for {} (code={:?}): {}",
                video_id,
                output.status.code(),
                stderr.trim()
            );
            return Err(format!("yt-dlp error: {}", stderr.trim()));
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let line = stdout
            .lines()
            .rev()
            .map(str::trim)
            .find(|l| l.contains("|http"))
            .ok_or_else(|| {
                format!(
                    "yt-dlp returned unexpected output for {video_id}: {}",
                    stdout.trim()
                )
            })?;

        let mut parts = line.splitn(4, '|');
        let ext = parts.next().unwrap_or("webm").trim().to_ascii_lowercase();
        let dur_str = parts.next().unwrap_or("0").trim();
        let raw_ua = parts.next().unwrap_or("").trim();
        let stream_url = parts.next().unwrap_or("").trim().to_string();

        let user_agent = if !raw_ua.is_empty() && raw_ua != "NA" && raw_ua != "None" {
            raw_ua.to_string()
        } else {
            BROWSER_UA.to_string()
        };

        if !stream_url.starts_with("http") {
            return Err(format!("Invalid stream URL returned by yt-dlp for {video_id}"));
        }

        let mime_type = match ext.as_str() {
            "webm" | "opus" => "audio/webm",
            "m4a" | "mp4" | "aac" => "audio/mp4",
            "mp3" => "audio/mpeg",
            "ogg" | "oga" => "audio/ogg",
            _ => "audio/webm",
        }
        .to_string();

        let duration_ms = dur_str
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite() && *v > 0.0)
            .map(|s| (s * 1000.0).round() as i64)
            .unwrap_or(0);

        let entry = CachedStream {
            url: stream_url,
            mime_type,
            duration_ms,
            user_agent,
            fetched_at: Instant::now(),
        };

        self.cache
            .write()
            .await
            .insert(video_id.to_string(), entry.clone());

        tracing::info!(
            "[AudioProxy] Resolved {} -> mime={} duration_ms={}",
            video_id,
            entry.mime_type,
            entry.duration_ms
        );
        Ok(entry)
    }
}

pub fn find_yt_dlp() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    // (a) Next to current executable (installed / bundled mode)
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("yt-dlp.exe"));
            candidates.push(dir.join("yt-dlp-x86_64-pc-windows-msvc.exe"));
            candidates.push(dir.join("binaries").join("yt-dlp-x86_64-pc-windows-msvc.exe"));
            candidates.push(dir.join("binaries").join("yt-dlp.exe"));
            candidates.push(dir.join("yt-dlp"));
        }
    }

    // (b) CARGO_MANIFEST_DIR/binaries/ (dev mode!)
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(
        manifest_dir
            .join("binaries")
            .join("yt-dlp-x86_64-pc-windows-msvc.exe"),
    );
    candidates.push(manifest_dir.join("binaries").join("yt-dlp.exe"));
    candidates.push(manifest_dir.join("binaries").join("yt-dlp"));

    // (c) Relative binaries/
    candidates.push(PathBuf::from("binaries/yt-dlp-x86_64-pc-windows-msvc.exe"));
    candidates.push(PathBuf::from("binaries/yt-dlp.exe"));
    candidates.push(PathBuf::from("src-tauri/binaries/yt-dlp-x86_64-pc-windows-msvc.exe"));

    for c in candidates {
        if c.is_file() {
            return Some(c);
        }
    }

    // (d) PATH lookup
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in ["yt-dlp.exe", "yt-dlp"] {
                let p = dir.join(name);
                if p.is_file() {
                    return Some(p);
                }
            }
        }
    }

    None
}

// ─── Smart Spotify -> YTM Studio Matcher ──────────────────────────────────────

fn normalize_text(s: &str) -> String {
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

fn strip_title_extras(title: &str) -> String {
    let mut s = title.to_string();
    // Strip trailing "(feat. ...)", "[Official ...]", "- Remastered ..."
    for delim in [" (feat.", " (ft.", " [feat.", " [ft.", " - remaster", " (remaster"] {
        if let Some(idx) = s.to_ascii_lowercase().find(delim) {
            s.truncate(idx);
        }
    }
    s.trim().to_string()
}

fn token_jaccard(a: &str, b: &str) -> f64 {
    let sa: HashSet<&str> = a.split_whitespace().collect();
    let sb: HashSet<&str> = b.split_whitespace().collect();
    if sa.is_empty() || sb.is_empty() {
        return 0.0;
    }
    let inter = sa.intersection(&sb).count() as f64;
    let union = sa.union(&sb).count() as f64;
    inter / union
}

fn score_candidate(orig: &Track, cand: &Track) -> f64 {
    let orig_title_norm = normalize_text(&orig.title);
    let orig_title_clean = normalize_text(&strip_title_extras(&orig.title));
    let cand_title_norm = normalize_text(&cand.title);

    let orig_artist_norm = normalize_text(&orig.artist);
    let cand_artist_norm = normalize_text(&cand.artist);

    let mut score = 0.0;

    // Title similarity
    let title_sim = token_jaccard(&orig_title_norm, &cand_title_norm)
        .max(token_jaccard(&orig_title_clean, &cand_title_norm));
    score += title_sim * 50.0;

    if cand_title_norm == orig_title_norm || cand_title_norm == orig_title_clean {
        score += 18.0;
    } else if cand_title_norm.contains(&orig_title_clean) && !orig_title_clean.is_empty() {
        score += 8.0;
    }

    // Artist similarity (also check primary artist before first comma)
    let primary_artist = normalize_text(
        orig.artist
            .split(&[',', '&'][..])
            .next()
            .unwrap_or(&orig.artist),
    );
    let artist_sim = token_jaccard(&orig_artist_norm, &cand_artist_norm);
    score += artist_sim * 30.0;

    if !primary_artist.is_empty() && cand_artist_norm.contains(&primary_artist) {
        score += 15.0;
    } else if !primary_artist.is_empty() && cand_title_norm.contains(&primary_artist) {
        score += 6.0;
    }

    // Duration proximity
    if orig.duration_ms > 0 && cand.duration_ms > 0 {
        let diff_sec = (orig.duration_ms - cand.duration_ms).abs() as f64 / 1000.0;
        if diff_sec <= 3.0 {
            score += 25.0;
        } else if diff_sec <= 7.0 {
            score += 16.0;
        } else if diff_sec <= 15.0 {
            score += 6.0;
        } else if diff_sec > 60.0 {
            score -= 40.0;
        } else if diff_sec > 30.0 {
            score -= 22.0;
        }
    }

    // Penalize unwanted live/remix/cover/slowed variants unless requested in original title
    let orig_lower = orig.title.to_ascii_lowercase();
    let cand_lower = cand.title.to_ascii_lowercase();
    for kw in VARIANT_KEYWORDS {
        let in_orig = orig_lower.contains(kw);
        let in_cand = cand_lower.contains(kw);
        if in_cand && !in_orig {
            score -= 35.0;
        } else if in_cand && in_orig {
            score += 12.0;
        }
    }

    score
}

pub async fn match_track_to_ytm(
    db: &Database,
    http: &Client,
    track: &Track,
) -> Result<AudioMatchRecord, String> {
    // 1. Check saved match / manual user override in SQLite first
    if let Ok(Some(saved)) = db.get_audio_match(&track.id) {
        tracing::info!(
            "[Matcher] Cache hit for '{}' -> ytm_video_id={} (override={})",
            track.title,
            saved.ytm_video_id,
            saved.is_override
        );
        return Ok(saved);
    }

    // 2. If track natively has a YTM video ID, use it directly
    if let Some(ref vid) = track.ytm_video_id {
        if !vid.is_empty() {
            return Ok(AudioMatchRecord {
                track_id: track.id.clone(),
                ytm_video_id: vid.clone(),
                matched_title: Some(track.title.clone()),
                matched_artist: Some(track.artist.clone()),
                duration_ms: track.duration_ms,
                is_override: false,
            });
        }
    }

    // 3. Search YTM songs for studio match
    let primary_artist = track
        .artist
        .split(',')
        .next()
        .unwrap_or(&track.artist)
        .trim();
    let query = format!("{} {}", strip_title_extras(&track.title), primary_artist);
    tracing::info!(
        "[Matcher] Searching YTM studio match for '{}' by '{}' (query='{}')",
        track.title,
        track.artist,
        query
    );

    let mut candidates = ytm::ytm_search(http, &query, "songs").await?;
    if candidates.is_empty() {
        candidates = ytm::ytm_search(http, &query, "all").await?;
    }

    let best = candidates
        .into_iter()
        .filter(|c| c.ytm_video_id.is_some())
        .map(|c| {
            let s = score_candidate(track, &c);
            (s, c)
        })
        .max_by(|(a, _), (b, _)| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

    let Some((best_score, cand)) = best else {
        return Err(format!(
            "No YouTube Music audio match found for '{}' by '{}'",
            track.title, track.artist
        ));
    };

    let vid = cand
        .ytm_video_id
        .clone()
        .ok_or_else(|| "Matched candidate missing video_id".to_string())?;

    let rec = AudioMatchRecord {
        track_id: track.id.clone(),
        ytm_video_id: vid,
        matched_title: Some(cand.title.clone()),
        matched_artist: Some(cand.artist.clone()),
        duration_ms: cand.duration_ms,
        is_override: false,
    };

    if let Err(e) = db.save_audio_match(&rec) {
        tracing::warn!("[Matcher] Failed to persist audio match: {e}");
    }

    tracing::info!(
        "[Matcher] Matched '{}' -> {} ('{}' by '{}', score={:.1})",
        track.title,
        rec.ytm_video_id,
        cand.title,
        cand.artist,
        best_score
    );
    Ok(rec)
}

pub async fn resolve_track_stream(
    db: &Database,
    proxy: &ProxyState,
    proxy_port: u16,
    track: &Track,
) -> Result<StreamResolution, String> {
    let matched = match_track_to_ytm(db, &proxy.http, track).await?;
    let cached = proxy.resolve_video_stream(&matched.ytm_video_id).await?;

    let duration_ms = if cached.duration_ms > 0 {
        cached.duration_ms
    } else if matched.duration_ms > 0 {
        matched.duration_ms
    } else {
        track.duration_ms
    };

    Ok(StreamResolution {
        proxy_url: format!(
            "http://127.0.0.1:{}/stream/{}",
            proxy_port, matched.ytm_video_id
        ),
        ytm_video_id: matched.ytm_video_id,
        duration_ms,
        mime_type: cached.mime_type,
        matched_title: matched.matched_title,
        matched_artist: matched.matched_artist,
    })
}

// ─── Axum HTTP Audio & Artwork Proxy Server ───────────────────────────────────

#[derive(Deserialize)]
struct ArtworkQuery {
    url: String,
}

async fn health_handler() -> Json<serde_json::Value> {
    Json(json!({ "ok": true }))
}

async fn fetch_upstream_stream(
    http: &Client,
    url: &str,
    user_agent: &str,
    range_header: Option<&HeaderValue>,
) -> Result<reqwest::Response, String> {
    let mut req = http
        .get(url)
        .header("User-Agent", user_agent)
        .header("Accept", "*/*");

    if let Some(range) = range_header {
        if let Ok(r_str) = range.to_str() {
            req = req.header(reqwest::header::RANGE, r_str);
        }
    }

    req.send()
        .await
        .map_err(|e| format!("Upstream stream fetch failed: {e}"))
}

async fn stream_handler(
    State(state): State<Arc<ProxyState>>,
    Path(video_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let range = headers.get(header::RANGE);

    let mut cached = match state.resolve_video_stream(&video_id).await {
        Ok(c) => c,
        Err(e) => {
            tracing::warn!("[AudioProxy] /stream/{} resolve failed: {}", video_id, e);
            return (StatusCode::BAD_GATEWAY, e).into_response();
        }
    };

    let mut upstream = match fetch_upstream_stream(&state.http, &cached.url, &cached.user_agent, range).await {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("[AudioProxy] /stream/{} fetch failed: {}", video_id, e);
            return (StatusCode::BAD_GATEWAY, e).into_response();
        }
    };

    // Retry once with fresh yt-dlp URL if Google CDN signature expired (403/410)
    if upstream.status() == reqwest::StatusCode::FORBIDDEN
        || upstream.status() == reqwest::StatusCode::GONE
    {
        tracing::info!(
            "[AudioProxy] Upstream {} for {}; refreshing stream URL",
            upstream.status(),
            video_id
        );
        state.invalidate(&video_id).await;
        match state.resolve_video_stream(&video_id).await {
            Ok(fresh) => {
                cached = fresh;
                match fetch_upstream_stream(&state.http, &cached.url, &cached.user_agent, range).await {
                    Ok(r) => upstream = r,
                    Err(e) => return (StatusCode::BAD_GATEWAY, e).into_response(),
                }
            }
            Err(e) => return (StatusCode::BAD_GATEWAY, e).into_response(),
        }
    }

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::OK);
    let mut builder = Response::builder()
        .status(status)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Content-Length, Content-Range, Accept-Ranges",
        );

    let content_type = upstream
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .filter(|s| !s.is_empty() && !s.starts_with("application/octet-stream"))
        .unwrap_or(&cached.mime_type);
    builder = builder.header(header::CONTENT_TYPE, content_type);

    if let Some(cl) = upstream.headers().get(reqwest::header::CONTENT_LENGTH) {
        if let Ok(v) = cl.to_str() {
            builder = builder.header(header::CONTENT_LENGTH, v);
        }
    }
    if let Some(cr) = upstream.headers().get(reqwest::header::CONTENT_RANGE) {
        if let Ok(v) = cr.to_str() {
            builder = builder.header(header::CONTENT_RANGE, v);
        }
    }

    let body = Body::from_stream(upstream.bytes_stream());
    builder
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn is_safe_artwork_url(url: &str) -> bool {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return false;
    }
    let lower = url.to_ascii_lowercase();
    if lower.contains("://127.")
        || lower.contains("://localhost")
        || lower.contains("://[::1]")
        || lower.contains("://0.0.0.0")
        || lower.contains("://169.254.")
        || lower.contains("://10.")
        || lower.contains("://192.168.")
    {
        return false;
    }
    true
}

async fn artwork_handler(
    State(state): State<Arc<ProxyState>>,
    Query(query): Query<ArtworkQuery>,
) -> Response {
    if !is_safe_artwork_url(&query.url) {
        return (StatusCode::BAD_REQUEST, "Invalid artwork URL").into_response();
    }

    let resp = match state
        .http
        .get(&query.url)
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("[AudioProxy] /artwork fetch error: {e}");
            return (StatusCode::BAD_GATEWAY, "Artwork fetch failed").into_response();
        }
    };

    if !resp.status().is_success() {
        return (StatusCode::BAD_GATEWAY, "Upstream artwork error").into_response();
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/jpeg")
        .to_string();

    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(e) => {
            tracing::warn!("[AudioProxy] /artwork body read error: {e}");
            return (StatusCode::BAD_GATEWAY, "Artwork read failed").into_response();
        }
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, "public, max-age=86400")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub async fn start_proxy_server(state: Arc<ProxyState>) -> Result<u16, String> {
    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/stream/{video_id}", get(stream_handler))
        .route("/artwork", get(artwork_handler))
        .layer(CorsLayer::permissive())
        .with_state(state);

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind local audio proxy: {e}"))?;

    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read audio proxy local_addr: {e}"))?
        .port();

    tracing::info!("[AudioProxy] Axum HTTP proxy listening on http://127.0.0.1:{}", port);

    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            tracing::error!("[AudioProxy] Server terminated with error: {e}");
        }
    });

    Ok(port)
}
