use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures_util::StreamExt;
use once_cell::sync::Lazy;
use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock};
use tower_http::cors::CorsLayer;

use crate::db::{AudioMatchRecord, Database};
use crate::models::{StreamResolution, Track};
use crate::soundcloud;
use crate::spotify::{self, SpotifyCapturePayload};
use crate::ytm;

const CACHE_TTL: Duration = Duration::from_secs(9000); // 2.5 hours
const VISITOR_TTL: Duration = Duration::from_secs(7200); // 2 hours
const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const VISIONOS_UA: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const ANDROID_VR_UA: &str =
    "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
const IOS_USER_AGENT: &str =
    "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";
const MIN_ACCEPTABLE_SCORE: f64 = 35.0;

static VIDEO_ID_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#""videoId"\s*:\s*"([A-Za-z0-9_-]{11})""#).expect("valid videoId regex")
});
static VISITOR_DATA_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#""(Cg[A-Za-z0-9%_-]{15,})""#).expect("valid visitorData regex")
});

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
    "8d",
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
    pub content_length: Option<u64>,
    pub itag: Option<u32>,
    pub user_agent: String,
    pub is_ios: bool,
    pub fetched_at: Instant,
}

impl CachedStream {
    fn is_valid(&self) -> bool {
        self.fetched_at.elapsed() < CACHE_TTL
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioCacheInfo {
    pub used_bytes: u64,
    pub max_bytes: u64,
    pub file_count: usize,
    pub cache_dir: String,
}

const MIN_CACHE_MB: u64 = 128;
const MAX_CACHE_MB: u64 = 2048;

pub fn sanitize_video_id(video_id: &str) -> String {
    video_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect()
}

pub fn cache_ext_for_mime(mime: &str) -> &'static str {
    let lower = mime.to_ascii_lowercase();
    if lower.contains("webm") || lower.contains("opus") {
        "webm"
    } else if lower.contains("mpeg") || lower.contains("mp3") {
        "mp3"
    } else if lower.contains("ogg") {
        "ogg"
    } else {
        "m4a"
    }
}

pub struct ProxyState {
    pub http: Arc<RwLock<Client>>,
    pub cache: RwLock<HashMap<String, CachedStream>>,
    pub inflight_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    pub yt_dlp_path: RwLock<Option<PathBuf>>,
    pub visitor_data: RwLock<Option<(String, Instant)>>,
    pub app_handle: RwLock<Option<AppHandle>>,
    pub db: RwLock<Option<Arc<Database>>>,
    pub disk_cache_dir: PathBuf,
    pub max_cache_bytes: AtomicU64,
}

impl ProxyState {
    pub fn new(http: Arc<RwLock<Client>>, disk_cache_dir: PathBuf, max_cache_bytes: u64) -> Self {
        let _ = std::fs::create_dir_all(&disk_cache_dir);
        let found = find_yt_dlp();
        if let Some(ref p) = found {
            tracing::info!("[AudioProxy] Found yt-dlp fallback binary at {}", p.display());
        } else {
            tracing::warn!("[AudioProxy] yt-dlp fallback binary not found at startup; InnerTube VISIONOS primary active");
        }
        Self {
            http,
            cache: RwLock::new(HashMap::new()),
            inflight_locks: Mutex::new(HashMap::new()),
            yt_dlp_path: RwLock::new(found),
            visitor_data: RwLock::new(None),
            app_handle: RwLock::new(None),
            db: RwLock::new(None),
            disk_cache_dir,
            max_cache_bytes: AtomicU64::new(max_cache_bytes),
        }
    }

    pub async fn client(&self) -> Client {
        self.http.read().await.clone()
    }

    pub fn find_cached_file(&self, video_id: &str) -> Option<(PathBuf, &'static str)> {
        let safe = sanitize_video_id(video_id);
        if safe.is_empty() {
            return None;
        }
        for (ext, mime) in [
            ("m4a", "audio/mp4"),
            ("webm", "audio/webm"),
            ("mp3", "audio/mpeg"),
            ("ogg", "audio/ogg"),
        ] {
            let path = self.disk_cache_dir.join(format!("{safe}.{ext}"));
            if path.is_file() {
                if let Ok(meta) = std::fs::metadata(&path) {
                    if meta.len() > 0 {
                        return Some((path, mime));
                    }
                }
            }
        }
        None
    }

    pub async fn get_audio_cache_info(&self) -> AudioCacheInfo {
        let dir = self.disk_cache_dir.clone();
        let max_bytes = self.max_cache_bytes.load(Ordering::Relaxed);
        let (used_bytes, file_count) = tokio::task::spawn_blocking(move || {
            let mut total = 0u64;
            let mut count = 0usize;
            if let Ok(entries) = std::fs::read_dir(&dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if !path.is_file() {
                        continue;
                    }
                    if path.extension().and_then(|e| e.to_str()) == Some("tmp") {
                        continue;
                    }
                    if let Ok(meta) = entry.metadata() {
                        total = total.saturating_add(meta.len());
                        count += 1;
                    }
                }
            }
            (total, count)
        })
        .await
        .unwrap_or((0, 0));

        AudioCacheInfo {
            used_bytes,
            max_bytes,
            file_count,
            cache_dir: self.disk_cache_dir.to_string_lossy().to_string(),
        }
    }

    pub async fn set_audio_cache_limit(&self, max_mb: u64) -> Result<(), String> {
        let clamped = max_mb.clamp(MIN_CACHE_MB, MAX_CACHE_MB);
        let max_bytes = clamped.saturating_mul(1024 * 1024);
        self.max_cache_bytes.store(max_bytes, Ordering::Relaxed);
        self.evict_disk_cache().await;
        Ok(())
    }

    pub async fn clear_audio_cache(&self) -> Result<AudioCacheInfo, String> {
        let dir = self.disk_cache_dir.clone();
        tokio::task::spawn_blocking(move || {
            if let Ok(entries) = std::fs::read_dir(&dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.is_file() {
                        let _ = std::fs::remove_file(path);
                    }
                }
            }
        })
        .await
        .map_err(|e| format!("Failed to clear audio cache: {e}"))?;
        Ok(self.get_audio_cache_info().await)
    }

    pub async fn evict_disk_cache(&self) {
        let dir = self.disk_cache_dir.clone();
        let max_bytes = self.max_cache_bytes.load(Ordering::Relaxed);
        let _ = tokio::task::spawn_blocking(move || {
            let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
            let mut total = 0u64;
            if let Ok(entries) = std::fs::read_dir(&dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if !path.is_file() {
                        continue;
                    }
                    if path.extension().and_then(|e| e.to_str()) == Some("tmp") {
                        continue;
                    }
                    if let Ok(meta) = entry.metadata() {
                        let len = meta.len();
                        let mtime = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
                        total = total.saturating_add(len);
                        files.push((path, len, mtime));
                    }
                }
            }
            if total <= max_bytes {
                return;
            }
            files.sort_by_key(|(_, _, mtime)| *mtime);
            for (path, len, _) in files {
                if total <= max_bytes {
                    break;
                }
                if std::fs::remove_file(&path).is_ok() {
                    total = total.saturating_sub(len);
                }
            }
        })
        .await;
    }

    pub async fn warm_disk_cache(&self, video_id: &str) -> Result<PathBuf, String> {
        if let Some((path, _)) = self.find_cached_file(video_id) {
            let touch_path = path.clone();
            let _ = tokio::task::spawn_blocking(move || {
                if let Ok(f) = std::fs::OpenOptions::new().write(true).open(&touch_path) {
                    let _ = f.set_modified(SystemTime::now());
                }
            })
            .await;
            return Ok(path);
        }

        let safe = sanitize_video_id(video_id);
        if safe.is_empty() {
            return Err("Invalid video_id for disk cache".to_string());
        }

        let mut cached = self.resolve_video_stream(video_id).await?;
        let http = self.client().await;
        let ext = cache_ext_for_mime(&cached.mime_type);
        let tmp_path = self.disk_cache_dir.join(format!("{safe}.{ext}.tmp"));
        let final_path = self.disk_cache_dir.join(format!("{safe}.{ext}"));

        let mut file = tokio::fs::File::create(&tmp_path)
            .await
            .map_err(|e| format!("Failed to create cache tmp file: {e}"))?;

        const CHUNK_SIZE: u64 = 1024 * 1024; // 1 MiB ranged chunks like YouTube's own player
        const MAX_CHUNK_RETRIES: u32 = 4;

        let mut offset: u64 = 0;
        let mut total_len: Option<u64> = cached.content_length;

        loop {
            if let Some(total) = total_len {
                if offset >= total {
                    break;
                }
            }

            let end = match total_len {
                Some(total) => (offset + CHUNK_SIZE - 1).min(total.saturating_sub(1)),
                None => offset + CHUNK_SIZE - 1,
            };
            let expected_len = end.saturating_sub(offset) + 1;
            let range_header = format!("bytes={offset}-{end}");

            let mut chunk_data: Option<(Vec<u8>, bool)> = None;
            let mut hit_eof = false;
            let mut last_err = String::new();

            for attempt in 1..=MAX_CHUNK_RETRIES {
                let resp_res = http
                    .get(&cached.url)
                    .header("User-Agent", &cached.user_agent)
                    .header("Accept", "*/*")
                    .header("Accept-Encoding", "identity")
                    .header(reqwest::header::RANGE, &range_header)
                    .send()
                    .await;

                match resp_res {
                    Ok(resp) => {
                        let status = resp.status();
                        if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
                            if offset > 0 {
                                hit_eof = true;
                                break;
                            } else {
                                last_err = "Upstream returned HTTP 416 at offset 0".to_string();
                            }
                        } else if status == reqwest::StatusCode::PARTIAL_CONTENT
                            || status == reqwest::StatusCode::OK
                        {
                            let is_full_body = status == reqwest::StatusCode::OK;
                            if total_len.is_none() {
                                if let Some(cr) = resp
                                    .headers()
                                    .get(reqwest::header::CONTENT_RANGE)
                                    .and_then(|v| v.to_str().ok())
                                {
                                    if let Some(slash_idx) = cr.rfind('/') {
                                        if let Ok(parsed_total) = cr[slash_idx + 1..].trim().parse::<u64>() {
                                            if parsed_total > 0 {
                                                total_len = Some(parsed_total);
                                            }
                                        }
                                    }
                                } else if is_full_body {
                                    if let Some(cl) = resp.content_length().filter(|&n| n > 0) {
                                        total_len = Some(cl);
                                    }
                                }
                            }

                            match resp.bytes().await {
                                Ok(bytes) => {
                                    chunk_data = Some((bytes.to_vec(), is_full_body));
                                    break;
                                }
                                Err(e) => {
                                    last_err = format!("Cache download stream error: {e}");
                                    tracing::warn!(
                                        "[AudioProxy] warm_disk_cache {} chunk {} attempt {}/{} body error: {}",
                                        video_id,
                                        range_header,
                                        attempt,
                                        MAX_CHUNK_RETRIES,
                                        e
                                    );
                                }
                            }
                        } else if status == reqwest::StatusCode::FORBIDDEN
                            || status == reqwest::StatusCode::GONE
                            || status == reqwest::StatusCode::UNAUTHORIZED
                        {
                            last_err = format!("Upstream returned HTTP {status}");
                            tracing::warn!(
                                "[AudioProxy] warm_disk_cache {} chunk {} got HTTP {}; re-resolving fresh URL (attempt {}/{})",
                                video_id,
                                range_header,
                                status,
                                attempt,
                                MAX_CHUNK_RETRIES
                            );
                            self.invalidate(video_id).await;
                            if let Ok(fresh) = self.resolve_video_stream(video_id).await {
                                if total_len.is_none() {
                                    total_len = fresh.content_length;
                                }
                                cached = fresh;
                            }
                        } else {
                            last_err = format!("Upstream returned HTTP {status}");
                            tracing::warn!(
                                "[AudioProxy] warm_disk_cache {} chunk {} unexpected HTTP {} (attempt {}/{})",
                                video_id,
                                range_header,
                                status,
                                attempt,
                                MAX_CHUNK_RETRIES
                            );
                        }
                    }
                    Err(e) => {
                        last_err = format!("Cache download request error: {e}");
                        tracing::warn!(
                            "[AudioProxy] warm_disk_cache {} chunk {} attempt {}/{} request error: {}",
                            video_id,
                            range_header,
                            attempt,
                            MAX_CHUNK_RETRIES,
                            e
                        );
                    }
                }

                if attempt < MAX_CHUNK_RETRIES {
                    if attempt >= 2 {
                        self.invalidate(video_id).await;
                        if let Ok(fresh) = self.resolve_video_stream(video_id).await {
                            if total_len.is_none() {
                                total_len = fresh.content_length;
                            }
                            cached = fresh;
                        }
                    }
                    tokio::time::sleep(Duration::from_millis(250 * u64::from(attempt))).await;
                }
            }

            if hit_eof {
                break;
            }

            let Some((bytes, is_full_body)) = chunk_data else {
                drop(file);
                let _ = tokio::fs::remove_file(&tmp_path).await;
                return Err(if last_err.is_empty() {
                    "Cache download failed after retries".to_string()
                } else {
                    last_err
                });
            };

            if bytes.is_empty() {
                break;
            }

            if let Err(e) = tokio::io::AsyncWriteExt::write_all(&mut file, &bytes).await {
                drop(file);
                let _ = tokio::fs::remove_file(&tmp_path).await;
                return Err(format!("Cache file write error: {e}"));
            }

            let written = bytes.len() as u64;
            offset = offset.saturating_add(written);

            if is_full_body || written < expected_len {
                break;
            }
        }

        if offset == 0 {
            drop(file);
            let _ = tokio::fs::remove_file(&tmp_path).await;
            return Err("Cache download returned 0 bytes".to_string());
        }

        tokio::io::AsyncWriteExt::flush(&mut file)
            .await
            .map_err(|e| format!("Cache file flush error: {e}"))?;
        drop(file);
        tokio::fs::rename(&tmp_path, &final_path)
            .await
            .map_err(|e| format!("Cache file rename error: {e}"))?;
        self.evict_disk_cache().await;
        tracing::info!(
            "[AudioProxy] Warmed disk cache for {} ({} bytes, ranged chunks)",
            video_id,
            offset
        );
        Ok(final_path)
    }

    pub async fn warm_soundcloud_disk_cache(&self, numeric_id: &str) -> Result<PathBuf, String> {
        let clean_id = sanitize_video_id(numeric_id);
        if clean_id.is_empty() {
            return Err("Invalid SoundCloud track ID for disk cache".to_string());
        }
        let cache_key = format!("sc_{clean_id}");
        if let Some((path, _)) = self.find_cached_file(&cache_key) {
            let touch_path = path.clone();
            let _ = tokio::task::spawn_blocking(move || {
                if let Ok(f) = std::fs::OpenOptions::new().write(true).open(&touch_path) {
                    let _ = f.set_modified(SystemTime::now());
                }
            })
            .await;
            return Ok(path);
        }

        let db = self
            .db
            .read()
            .await
            .clone()
            .ok_or_else(|| "Database not attached to ProxyState".to_string())?;
        let http = self.client().await;
        let resolved = soundcloud::resolve_stream_url(&db, &http, &clean_id).await?;
        let ext = cache_ext_for_mime(&resolved.mime_type);
        let tmp_path = self.disk_cache_dir.join(format!("{cache_key}.{ext}.tmp"));
        let final_path = self.disk_cache_dir.join(format!("{cache_key}.{ext}"));

        if resolved.is_hls {
            download_hls_to_cache_file(&http, &resolved.url, &tmp_path, &final_path).await?;
        } else {
            let resp = http
                .get(&resolved.url)
                .header("User-Agent", BROWSER_UA)
                .header("Accept", "*/*")
                .header("Accept-Encoding", "identity")
                .send()
                .await
                .map_err(|e| format!("SoundCloud progressive fetch failed: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("SoundCloud upstream returned HTTP {}", resp.status()));
            }
            let mut file = tokio::fs::File::create(&tmp_path)
                .await
                .map_err(|e| format!("Failed to create SC cache tmp file: {e}"))?;
            let mut stream = resp.bytes_stream();
            while let Some(chunk_res) = stream.next().await {
                let chunk = match chunk_res {
                    Ok(c) => c,
                    Err(e) => {
                        drop(file);
                        let _ = tokio::fs::remove_file(&tmp_path).await;
                        return Err(format!("SC cache download stream error: {e}"));
                    }
                };
                if let Err(e) = tokio::io::AsyncWriteExt::write_all(&mut file, &chunk).await {
                    drop(file);
                    let _ = tokio::fs::remove_file(&tmp_path).await;
                    return Err(format!("SC cache file write error: {e}"));
                }
            }
            tokio::io::AsyncWriteExt::flush(&mut file)
                .await
                .map_err(|e| format!("SC cache file flush error: {e}"))?;
            drop(file);
            tokio::fs::rename(&tmp_path, &final_path)
                .await
                .map_err(|e| format!("SC cache file rename error: {e}"))?;
        }

        self.evict_disk_cache().await;
        Ok(final_path)
    }

    pub async fn get_visitor_data(&self) -> Option<String> {
        if let Some((ref v, ts)) = *self.visitor_data.read().await {
            if ts.elapsed() < VISITOR_TTL && !v.is_empty() {
                return Some(v.clone());
            }
        }
        let http = self.client().await;
        let resp = tokio::time::timeout(
            Duration::from_millis(2500),
            http.get("https://www.youtube.com/sw.js_data")
                .header("User-Agent", VISIONOS_UA)
                .send(),
        )
        .await
        .ok()?
        .ok()?;
        let body = resp.text().await.ok()?;
        let vis = VISITOR_DATA_RE
            .captures(&body)
            .and_then(|c| c.get(1))
            .map(|m| m.as_str().to_string())?;
        *self.visitor_data.write().await = Some((vis.clone(), Instant::now()));
        tracing::info!("[AudioProxy] Cached YouTube visitorData for instant VISIONOS streaming");
        Some(vis)
    }

    /// Ultra-fast native Rust InnerTube VISIONOS 1.02 `/player` extractor (~350ms, unbroken full-file stream to EOF, zero 403s!).
    async fn resolve_via_innertube_visionos(&self, video_id: &str) -> Result<CachedStream, String> {
        let started = Instant::now();
        let visitor = self.get_visitor_data().await;

        let body = json!({
            "context": {
                "client": {
                    "clientName": "VISIONOS",
                    "clientVersion": "1.02",
                    "deviceMake": "Apple",
                    "deviceModel": "RealityDevice17,1",
                    "userAgent": VISIONOS_UA,
                    "osName": "visionOS",
                    "osVersion": "26.5.23O471",
                    "hl": "en",
                    "timeZone": "UTC",
                    "utcOffsetMinutes": 0
                }
            },
            "videoId": video_id,
            "playbackContext": {
                "contentPlaybackContext": {
                    "html5Preference": "HTML5_PREF_WANTS"
                }
            },
            "contentCheckOk": true,
            "racyCheckOk": true
        });

        let http = self.client().await;
        let mut req = http
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header("Content-Type", "application/json")
            .header("User-Agent", VISIONOS_UA)
            .header("X-Youtube-Client-Name", "101")
            .header("X-Youtube-Client-Version", "1.02")
            .header("Origin", "https://www.youtube.com");

        if let Some(ref vis) = visitor {
            req = req.header("X-Goog-Visitor-Id", vis);
        }

        let resp = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("InnerTube VISIONOS request failed: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("InnerTube VISIONOS returned HTTP {}", resp.status()));
        }

        let data: Value = resp
            .json()
            .await
            .map_err(|e| format!("InnerTube VISIONOS JSON decode failed: {e}"))?;

        let status = data
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("UNKNOWN");
        if status != "OK" {
            let reason = data
                .pointer("/playabilityStatus/reason")
                .and_then(|v| v.as_str())
                .unwrap_or("not playable");
            return Err(format!(
                "InnerTube VISIONOS playabilityStatus={status}: {reason}"
            ));
        }

        let formats = data
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
            .ok_or_else(|| "InnerTube VISIONOS missing adaptiveFormats".to_string())?;

        let mut best: Option<(u8, i64, String, String, i64, Option<u64>, Option<u32>)> = None;
        for fmt in formats {
            let Some(raw_mime) = fmt.get("mimeType").and_then(|v| v.as_str()) else {
                continue;
            };
            if !raw_mime.starts_with("audio/") {
                continue;
            }
            let Some(url) = fmt
                .get("url")
                .and_then(|v| v.as_str())
                .filter(|u| u.starts_with("http"))
            else {
                continue;
            };

            let clean_mime = raw_mime
                .split(';')
                .next()
                .unwrap_or("audio/mp4")
                .trim()
                .to_string();
            let itag = fmt.get("itag").and_then(|v| v.as_u64()).map(|n| n as u32);
            let pref_tier: u8 = if itag == Some(140) {
                3
            } else if clean_mime == "audio/mp4" || clean_mime == "audio/webm" {
                2
            } else {
                1
            };
            let bitrate = fmt.get("bitrate").and_then(|v| v.as_i64()).unwrap_or(0);
            let approx_ms = fmt
                .get("approxDurationMs")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .unwrap_or(0);
            let content_length = fmt
                .get("contentLength")
                .and_then(|v| {
                    v.as_u64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
                })
                .filter(|&cl| cl > 0);

            let replace = match &best {
                None => true,
                Some((b_tier, b_rate, _, _, _, _, _)) => (pref_tier, bitrate) > (*b_tier, *b_rate),
            };
            if replace {
                best = Some((
                    pref_tier,
                    bitrate,
                    clean_mime,
                    url.to_string(),
                    approx_ms,
                    content_length,
                    itag,
                ));
            }
        }

        let (_, bitrate, mime_type, url, mut duration_ms, content_length, itag) = best
            .ok_or_else(|| "InnerTube VISIONOS returned no direct audio format URLs".to_string())?;

        if duration_ms == 0 {
            duration_ms = data
                .pointer("/videoDetails/lengthSeconds")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .map(|s| s * 1000)
                .unwrap_or(0);
        }

        tracing::info!(
            "[AudioProxy] Resolved {} in {}ms via InnerTube VISIONOS (itag={:?} mime={} bitrate={} cl={:?})",
            video_id,
            started.elapsed().as_millis(),
            itag,
            mime_type,
            bitrate,
            content_length
        );

        Ok(CachedStream {
            url,
            mime_type,
            duration_ms,
            content_length,
            itag,
            user_agent: VISIONOS_UA.to_string(),
            is_ios: false,
            fetched_at: Instant::now(),
        })
    }

    pub async fn set_app_context(&self, app: AppHandle, db: Arc<Database>) {
        *self.app_handle.write().await = Some(app);
        *self.db.write().await = Some(db);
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

    /// Ultra-fast native Rust InnerTube IOS `/player` extractor (~250–400ms vs 5–6s for yt-dlp).
    async fn resolve_via_innertube_ios(&self, video_id: &str) -> Result<CachedStream, String> {
        let started = Instant::now();
        let body = json!({
            "context": {
                "client": {
                    "clientName": "IOS",
                    "clientVersion": "20.10.4",
                    "deviceMake": "Apple",
                    "deviceModel": "iPhone16,2",
                    "osName": "iPhone",
                    "osVersion": "18.3.2.22D82",
                    "hl": "en",
                    "gl": "US"
                }
            },
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true
        });

        let http = self.client().await;
        let resp = http
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header("Content-Type", "application/json")
            .header("User-Agent", IOS_USER_AGENT)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("InnerTube IOS request failed: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("InnerTube IOS returned HTTP {}", resp.status()));
        }

        let data: Value = resp
            .json()
            .await
            .map_err(|e| format!("InnerTube IOS JSON decode failed: {e}"))?;

        let status = data
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("UNKNOWN");
        if status != "OK" {
            let reason = data
                .pointer("/playabilityStatus/reason")
                .and_then(|v| v.as_str())
                .unwrap_or("not playable");
            return Err(format!("InnerTube IOS playabilityStatus={status}: {reason}"));
        }

        let formats = data
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
            .ok_or_else(|| "InnerTube IOS missing adaptiveFormats".to_string())?;

        // Prefer itag=140 (fast-start M4A/AAC with moov atom at byte 0 so Chromium plays immediately from first 512KB chunk!)
        let mut best: Option<(u8, i64, String, String, i64, Option<u64>, Option<u32>)> = None;
        for fmt in formats {
            let Some(raw_mime) = fmt.get("mimeType").and_then(|v| v.as_str()) else {
                continue;
            };
            if !raw_mime.starts_with("audio/") {
                continue;
            }
            let Some(url) = fmt
                .get("url")
                .and_then(|v| v.as_str())
                .filter(|u| u.starts_with("http"))
            else {
                continue;
            };

            let clean_mime = raw_mime
                .split(';')
                .next()
                .unwrap_or("audio/mp4")
                .trim()
                .to_string();
            let itag = fmt.get("itag").and_then(|v| v.as_u64()).map(|n| n as u32);

            let pref_tier: u8 = if itag == Some(140) {
                3
            } else if clean_mime == "audio/mp4" || clean_mime == "audio/webm" {
                2
            } else {
                1
            };
            let bitrate = fmt.get("bitrate").and_then(|v| v.as_i64()).unwrap_or(0);
            let approx_ms = fmt
                .get("approxDurationMs")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .unwrap_or(0);
            let content_length = fmt
                .get("contentLength")
                .and_then(|v| {
                    v.as_u64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
                })
                .filter(|&cl| cl > 0);

            let replace = match &best {
                None => true,
                Some((b_tier, b_rate, _, _, _, _, _)) => (pref_tier, bitrate) > (*b_tier, *b_rate),
            };
            if replace {
                best = Some((
                    pref_tier,
                    bitrate,
                    clean_mime,
                    url.to_string(),
                    approx_ms,
                    content_length,
                    itag,
                ));
            }
        }

        let (_, bitrate, mime_type, url, mut duration_ms, content_length, itag) = best
            .ok_or_else(|| "InnerTube IOS returned no direct audio format URLs".to_string())?;

        if duration_ms == 0 {
            duration_ms = data
                .pointer("/videoDetails/lengthSeconds")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .map(|s| s * 1000)
                .unwrap_or(0);
        }

        tracing::info!(
            "[AudioProxy] Resolved {} in {}ms via InnerTube IOS (itag={:?} mime={} bitrate={} cl={:?})",
            video_id,
            started.elapsed().as_millis(),
            itag,
            mime_type,
            bitrate,
            content_length
        );

        Ok(CachedStream {
            url,
            mime_type,
            duration_ms,
            content_length,
            itag,
            user_agent: IOS_USER_AGENT.to_string(),
            is_ios: true,
            fetched_at: Instant::now(),
        })
    }

    /// Native Rust InnerTube ANDROID_VR 1.65.10 `/player` fallback (bypasses VISIONOS 403 / LOGIN_REQUIRED).
    async fn resolve_via_innertube_android_vr(&self, video_id: &str) -> Result<CachedStream, String> {
        let started = Instant::now();
        let visitor = self.get_visitor_data().await;

        let body = json!({
            "context": {
                "client": {
                    "clientName": "ANDROID_VR",
                    "clientVersion": "1.65.10",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "osName": "Android",
                    "osVersion": "12L",
                    "androidSdkVersion": 32,
                    "userAgent": ANDROID_VR_UA,
                    "hl": "en",
                    "gl": "US"
                }
            },
            "videoId": video_id,
            "contentCheckOk": true,
            "racyCheckOk": true
        });

        let http = self.client().await;
        let mut req = http
            .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
            .header("Content-Type", "application/json")
            .header("User-Agent", ANDROID_VR_UA)
            .header("X-Youtube-Client-Name", "28")
            .header("X-Youtube-Client-Version", "1.65.10")
            .header("Origin", "https://www.youtube.com");

        if let Some(ref vis) = visitor {
            req = req.header("X-Goog-Visitor-Id", vis);
        }

        let resp = req
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("InnerTube ANDROID_VR request failed: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!("InnerTube ANDROID_VR returned HTTP {}", resp.status()));
        }

        let data: Value = resp
            .json()
            .await
            .map_err(|e| format!("InnerTube ANDROID_VR JSON decode failed: {e}"))?;

        let status = data
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("UNKNOWN");
        if status != "OK" {
            let reason = data
                .pointer("/playabilityStatus/reason")
                .and_then(|v| v.as_str())
                .unwrap_or("not playable");
            return Err(format!(
                "InnerTube ANDROID_VR playabilityStatus={status}: {reason}"
            ));
        }

        let formats = data
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
            .ok_or_else(|| "InnerTube ANDROID_VR missing adaptiveFormats".to_string())?;

        let mut best: Option<(u8, i64, String, String, i64, Option<u64>, Option<u32>)> = None;
        for fmt in formats {
            let Some(raw_mime) = fmt.get("mimeType").and_then(|v| v.as_str()) else {
                continue;
            };
            if !raw_mime.starts_with("audio/") {
                continue;
            }
            let Some(url) = fmt
                .get("url")
                .and_then(|v| v.as_str())
                .filter(|u| u.starts_with("http"))
            else {
                continue;
            };

            let clean_mime = raw_mime
                .split(';')
                .next()
                .unwrap_or("audio/mp4")
                .trim()
                .to_string();
            let itag = fmt.get("itag").and_then(|v| v.as_u64()).map(|n| n as u32);
            let pref_tier: u8 = if itag == Some(140) {
                3
            } else if clean_mime == "audio/mp4" || clean_mime == "audio/webm" {
                2
            } else {
                1
            };
            let bitrate = fmt.get("bitrate").and_then(|v| v.as_i64()).unwrap_or(0);
            let approx_ms = fmt
                .get("approxDurationMs")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .unwrap_or(0);
            let content_length = fmt
                .get("contentLength")
                .and_then(|v| {
                    v.as_u64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
                })
                .filter(|&cl| cl > 0);

            let replace = match &best {
                None => true,
                Some((b_tier, b_rate, _, _, _, _, _)) => (pref_tier, bitrate) > (*b_tier, *b_rate),
            };
            if replace {
                best = Some((
                    pref_tier,
                    bitrate,
                    clean_mime,
                    url.to_string(),
                    approx_ms,
                    content_length,
                    itag,
                ));
            }
        }

        let (_, bitrate, mime_type, url, mut duration_ms, content_length, itag) = best
            .ok_or_else(|| "InnerTube ANDROID_VR returned no direct audio format URLs".to_string())?;

        if duration_ms == 0 {
            duration_ms = data
                .pointer("/videoDetails/lengthSeconds")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .map(|s| s * 1000)
                .unwrap_or(0);
        }

        tracing::info!(
            "[AudioProxy] Resolved {} in {}ms via InnerTube ANDROID_VR (itag={:?} mime={} bitrate={} cl={:?})",
            video_id,
            started.elapsed().as_millis(),
            itag,
            mime_type,
            bitrate,
            content_length
        );

        Ok(CachedStream {
            url,
            mime_type,
            duration_ms,
            content_length,
            itag,
            user_agent: ANDROID_VR_UA.to_string(),
            is_ios: false,
            fetched_at: Instant::now(),
        })
    }

    /// Extract the best direct audio format from an InnerTube `/player` JSON response.
    fn extract_best_innertube_audio(
        data: &Value,
        client_label: &str,
        user_agent: &str,
        video_id: &str,
        started: Instant,
    ) -> Result<CachedStream, String> {
        let status = data
            .pointer("/playabilityStatus/status")
            .and_then(|v| v.as_str())
            .unwrap_or("UNKNOWN");
        if status != "OK" {
            let reason = data
                .pointer("/playabilityStatus/reason")
                .and_then(|v| v.as_str())
                .unwrap_or("not playable");
            return Err(format!(
                "InnerTube {client_label} playabilityStatus={status}: {reason}"
            ));
        }

        let formats = data
            .pointer("/streamingData/adaptiveFormats")
            .and_then(|v| v.as_array())
            .ok_or_else(|| format!("InnerTube {client_label} missing adaptiveFormats"))?;

        let mut best: Option<(u8, i64, String, String, i64, Option<u64>, Option<u32>)> = None;
        for fmt in formats {
            let Some(raw_mime) = fmt.get("mimeType").and_then(|v| v.as_str()) else {
                continue;
            };
            if !raw_mime.starts_with("audio/") {
                continue;
            }
            let Some(url) = fmt
                .get("url")
                .and_then(|v| v.as_str())
                .filter(|u| u.starts_with("http"))
            else {
                continue;
            };

            let clean_mime = raw_mime
                .split(';')
                .next()
                .unwrap_or("audio/mp4")
                .trim()
                .to_string();
            let itag = fmt.get("itag").and_then(|v| v.as_u64()).map(|n| n as u32);
            let pref_tier: u8 = if itag == Some(140) {
                3
            } else if clean_mime == "audio/mp4" || clean_mime == "audio/webm" {
                2
            } else {
                1
            };
            let bitrate = fmt.get("bitrate").and_then(|v| v.as_i64()).unwrap_or(0);
            let approx_ms = fmt
                .get("approxDurationMs")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .unwrap_or(0);
            let content_length = fmt
                .get("contentLength")
                .and_then(|v| {
                    v.as_u64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
                })
                .filter(|&cl| cl > 0);

            let replace = match &best {
                None => true,
                Some((b_tier, b_rate, _, _, _, _, _)) => (pref_tier, bitrate) > (*b_tier, *b_rate),
            };
            if replace {
                best = Some((
                    pref_tier,
                    bitrate,
                    clean_mime,
                    url.to_string(),
                    approx_ms,
                    content_length,
                    itag,
                ));
            }
        }

        let (_, bitrate, mime_type, url, mut duration_ms, content_length, itag) = best
            .ok_or_else(|| format!("InnerTube {client_label} returned no direct audio format URLs"))?;

        if duration_ms == 0 {
            duration_ms = data
                .pointer("/videoDetails/lengthSeconds")
                .and_then(|v| {
                    v.as_i64()
                        .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
                })
                .map(|s| s * 1000)
                .unwrap_or(0);
        }

        tracing::info!(
            "[AudioProxy] Resolved {} in {}ms via InnerTube {} (itag={:?} mime={} bitrate={} cl={:?})",
            video_id,
            started.elapsed().as_millis(),
            client_label,
            itag,
            mime_type,
            bitrate,
            content_length
        );

        Ok(CachedStream {
            url,
            mime_type,
            duration_ms,
            content_length,
            itag,
            user_agent: user_agent.to_string(),
            is_ios: false,
            fetched_at: Instant::now(),
        })
    }

    /// Authenticated YTM OAuth InnerTube fallback (TVHTML5 -> ANDROID_VR -> WEB_REMIX)
    /// when guest clients return LOGIN_REQUIRED or UNPLAYABLE.
    async fn resolve_via_innertube_oauth(&self, video_id: &str) -> Result<CachedStream, String> {
        let db = self
            .db
            .read()
            .await
            .clone()
            .ok_or_else(|| "Database not attached for YTM OAuth fallback".to_string())?;
        let http = self.client().await;
        let token = match ytm::ensure_valid_ytm_oauth_token(&db, &http).await {
            Ok(Some(t)) if !t.trim().is_empty() => t.trim().to_string(),
            Ok(_) => return Err("No YTM OAuth token available".to_string()),
            Err(e) => return Err(format!("Failed to obtain YTM OAuth token: {e}")),
        };

        let visitor = self.get_visitor_data().await;
        let auth_header = format!("Bearer {token}");
        let mut last_err = String::new();

        let clients: [(&str, &str, &str, &str, &str, &str, Value); 3] = [
            (
                "TVHTML5 (OAuth)",
                "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
                "7",
                "7.20250101.00.00",
                BROWSER_UA,
                "https://www.youtube.com",
                json!({
                    "context": {
                        "client": {
                            "clientName": "TVHTML5",
                            "clientVersion": "7.20250101.00.00",
                            "hl": "en",
                            "gl": "US"
                        }
                    },
                    "videoId": video_id,
                    "contentCheckOk": true,
                    "racyCheckOk": true
                }),
            ),
            (
                "ANDROID_VR (OAuth)",
                "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
                "28",
                "1.65.10",
                ANDROID_VR_UA,
                "https://www.youtube.com",
                json!({
                    "context": {
                        "client": {
                            "clientName": "ANDROID_VR",
                            "clientVersion": "1.65.10",
                            "deviceMake": "Oculus",
                            "deviceModel": "Quest 3",
                            "osName": "Android",
                            "osVersion": "12L",
                            "androidSdkVersion": 32,
                            "userAgent": ANDROID_VR_UA,
                            "hl": "en",
                            "gl": "US"
                        }
                    },
                    "videoId": video_id,
                    "contentCheckOk": true,
                    "racyCheckOk": true
                }),
            ),
            (
                "WEB_REMIX (OAuth)",
                "https://music.youtube.com/youtubei/v1/player?prettyPrint=false",
                "67",
                "1.20250219.01.00",
                BROWSER_UA,
                "https://music.youtube.com",
                json!({
                    "context": {
                        "client": {
                            "clientName": "WEB_REMIX",
                            "clientVersion": "1.20250219.01.00",
                            "hl": "en",
                            "gl": "US"
                        }
                    },
                    "videoId": video_id,
                    "contentCheckOk": true,
                    "racyCheckOk": true
                }),
            ),
        ];

        for (label, endpoint, client_id, client_ver, ua, origin, body) in clients {
            let started = Instant::now();
            let mut req = http
                .post(endpoint)
                .header("Content-Type", "application/json")
                .header("User-Agent", ua)
                .header("Authorization", &auth_header)
                .header("X-Youtube-Client-Name", client_id)
                .header("X-Youtube-Client-Version", client_ver)
                .header("Origin", origin);
            if origin == "https://music.youtube.com" {
                req = req.header("Referer", "https://music.youtube.com/");
            }
            if let Some(ref vis) = visitor {
                req = req.header("X-Goog-Visitor-Id", vis);
            }

            let resp = match req.json(&body).send().await {
                Ok(r) => r,
                Err(e) => {
                    last_err = format!("InnerTube {label} request failed: {e}");
                    tracing::warn!("[AudioProxy] {last_err} for {video_id}");
                    continue;
                }
            };

            if !resp.status().is_success() {
                last_err = format!("InnerTube {label} returned HTTP {}", resp.status());
                tracing::warn!("[AudioProxy] {last_err} for {video_id}");
                continue;
            }

            let data: Value = match resp.json().await {
                Ok(v) => v,
                Err(e) => {
                    last_err = format!("InnerTube {label} JSON decode failed: {e}");
                    tracing::warn!("[AudioProxy] {last_err} for {video_id}");
                    continue;
                }
            };

            match Self::extract_best_innertube_audio(&data, label, ua, video_id, started) {
                Ok(stream) => return Ok(stream),
                Err(e) => {
                    tracing::warn!("[AudioProxy] {e} for {video_id}");
                    last_err = e;
                }
            }
        }

        Err(if last_err.is_empty() {
            "All authenticated InnerTube OAuth clients failed".to_string()
        } else {
            last_err
        })
    }

    /// Export DB `ytm_cookies` into a Netscape cookies.txt file for yt-dlp fallback to bypass LOGIN_REQUIRED.
    async fn export_yt_cookies_file(&self) -> Option<PathBuf> {
        let db = self.db.read().await.clone()?;
        let raw_cookies = db.get_setting("ytm_cookies").ok().flatten()?;
        if raw_cookies.trim().is_empty() {
            return None;
        }
        let path = std::env::temp_dir().join("aether_yt_cookies.txt");
        let mut out = String::from("# Netscape HTTP Cookie File\n");
        for part in raw_cookies.split(';') {
            let trimmed = part.trim();
            if let Some((k, v)) = trimmed.split_once('=') {
                let name = k.trim();
                let val = v.trim();
                if !name.is_empty() && !val.is_empty() {
                    out.push_str(&format!(".youtube.com\tTRUE\t/\tTRUE\t2147483647\t{name}\t{val}\n"));
                }
            }
        }
        if tokio::fs::write(&path, out).await.is_ok() {
            Some(path)
        } else {
            None
        }
    }

    async fn resolve_via_yt_dlp(
        &self,
        video_id: &str,
        prefer_itag: Option<u32>,
    ) -> Result<CachedStream, String> {
        self.resolve_via_yt_dlp_with_client(video_id, prefer_itag, None)
            .await
    }

    async fn resolve_via_yt_dlp_with_client(
        &self,
        video_id: &str,
        prefer_itag: Option<u32>,
        player_client: Option<&str>,
    ) -> Result<CachedStream, String> {
        let started = Instant::now();
        let yt_dlp = self.get_yt_dlp().await?;
        let node_runtime = find_node_runtime();
        tracing::info!(
            "[AudioProxy] Resolving full stream via yt-dlp for video_id={} (prefer_itag={:?}, client={:?}, js={})",
            video_id,
            prefer_itag,
            player_client,
            node_runtime
        );

        let fmt_selector = match prefer_itag {
            Some(it) => format!("{it}/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio"),
            None => "140/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio".to_string(),
        };

        let cookies_file = self.export_yt_cookies_file().await;
        let watch_url = format!("https://music.youtube.com/watch?v={video_id}");
        let mut cmd = tokio::process::Command::new(&yt_dlp);
        cmd.args([
            "--no-warnings",
            "--no-playlist",
            "--force-ipv4",
            "--js-runtimes",
            &node_runtime,
            "--remote-components",
            "ejs:github",
            "-f",
            &fmt_selector,
            "--print",
            "%(ext)s|%(duration)s|%(http_headers.User-Agent)s|%(url)s",
        ]);
        if let Some(client) = player_client {
            cmd.arg("--extractor-args")
                .arg(format!("youtube:player_client={client}"));
        }
        if let Some(ref ck_path) = cookies_file {
            cmd.arg("--cookies").arg(ck_path);
        }
        cmd.arg(&watch_url);

        #[cfg(windows)]
        {
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = tokio::time::timeout(Duration::from_secs(12), cmd.output())
            .await
            .map_err(|_| format!("yt-dlp timed out after 12s for {video_id}"))?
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
        let ext = parts.next().unwrap_or("m4a").trim().to_ascii_lowercase();
        let dur_str = parts.next().unwrap_or("0").trim();
        let raw_ua = parts.next().unwrap_or("").trim();
        let stream_url = parts.next().unwrap_or("").trim().to_string();

        let user_agent = if !raw_ua.is_empty() && raw_ua != "NA" && raw_ua != "None" {
            raw_ua.to_string()
        } else {
            BROWSER_UA.to_string()
        };

        if !stream_url.starts_with("http") {
            return Err(format!(
                "Invalid stream URL returned by yt-dlp for {video_id}"
            ));
        }

        let mime_type = match ext.as_str() {
            "webm" | "opus" => "audio/webm",
            "m4a" | "mp4" | "aac" => "audio/mp4",
            "mp3" => "audio/mpeg",
            "ogg" | "oga" => "audio/ogg",
            _ => "audio/mp4",
        }
        .to_string();

        let duration_ms = dur_str
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite() && *v > 0.0)
            .map(|s| (s * 1000.0).round() as i64)
            .unwrap_or(0);

        tracing::info!(
            "[AudioProxy] Upgraded {} in {}ms via yt-dlp (mime={} duration_ms={})",
            video_id,
            started.elapsed().as_millis(),
            mime_type,
            duration_ms
        );

        Ok(CachedStream {
            url: stream_url,
            mime_type,
            duration_ms,
            content_length: None,
            itag: prefer_itag,
            user_agent,
            is_ios: false,
            fetched_at: Instant::now(),
        })
    }

    pub async fn upgrade_to_full_stream(
        &self,
        video_id: &str,
        prefer_itag: Option<u32>,
    ) -> Result<CachedStream, String> {
        if let Some(cached) = self.cache.read().await.get(video_id).cloned() {
            if cached.is_valid() && !cached.is_ios {
                return Ok(cached);
            }
        }

        let lock = self.get_video_lock(video_id).await;
        let _guard = lock.lock().await;

        if let Some(cached) = self.cache.read().await.get(video_id).cloned() {
            if cached.is_valid() && !cached.is_ios {
                return Ok(cached);
            }
        }

        let full = self.resolve_via_yt_dlp(video_id, prefer_itag).await?;
        self.cache
            .write()
            .await
            .insert(video_id.to_string(), full.clone());
        Ok(full)
    }

    pub async fn resolve_video_stream(&self, video_id: &str) -> Result<CachedStream, String> {
        // Fast path: cache hit
        if let Some(cached) = self.cache.read().await.get(video_id).cloned() {
            if cached.is_valid() {
                return Ok(cached);
            }
        }

        // Deduplicate concurrent resolutions for the same video_id
        let lock = self.get_video_lock(video_id).await;
        let _guard = lock.lock().await;

        if let Some(cached) = self.cache.read().await.get(video_id).cloned() {
            if cached.is_valid() {
                return Ok(cached);
            }
        }

        // 1. Parallel Race: InnerTube VISIONOS 1.02 vs ANDROID_VR (4s cap each) -> fast IOS (4s) -> OAuth (4s) -> yt-dlp (12s)
        let vis_fut = tokio::time::timeout(
            Duration::from_secs(4),
            self.resolve_via_innertube_visionos(video_id),
        );
        let vr_fut = tokio::time::timeout(
            Duration::from_secs(4),
            self.resolve_via_innertube_android_vr(video_id),
        );
        tokio::pin!(vis_fut);
        tokio::pin!(vr_fut);

        let fast_entry: Option<CachedStream> = tokio::select! {
            res = &mut vis_fut => match res {
                Ok(Ok(e)) => Some(e),
                _ => match vr_fut.await {
                    Ok(Ok(e)) => Some(e),
                    _ => None,
                },
            },
            res = &mut vr_fut => match res {
                Ok(Ok(e)) => Some(e),
                _ => match vis_fut.await {
                    Ok(Ok(e)) => Some(e),
                    _ => None,
                },
            },
        };

        let entry = if let Some(fast) = fast_entry {
            fast
        } else {
            tracing::warn!(
                "[AudioProxy] InnerTube VISIONOS & ANDROID_VR both failed/timed out for {}; trying fast IOS -> OAuth -> yt-dlp",
                video_id
            );
            match tokio::time::timeout(
                Duration::from_secs(4),
                self.resolve_via_innertube_ios(video_id),
            )
            .await
            {
                Ok(Ok(ios_entry)) => ios_entry,
                _ => match tokio::time::timeout(
                    Duration::from_secs(4),
                    self.resolve_via_innertube_oauth(video_id),
                )
                .await
                {
                    Ok(Ok(oauth_entry)) => oauth_entry,
                    _ => self.resolve_via_yt_dlp(video_id, Some(140)).await?,
                },
            }
        };

        self.cache
            .write()
            .await
            .insert(video_id.to_string(), entry.clone());

        Ok(entry)
    }
}

pub fn find_yt_dlp() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("yt-dlp.exe"));
            candidates.push(dir.join("yt-dlp-x86_64-pc-windows-msvc.exe"));
            candidates.push(dir.join("binaries").join("yt-dlp-x86_64-pc-windows-msvc.exe"));
            candidates.push(dir.join("binaries").join("yt-dlp.exe"));
            candidates.push(
                dir.join("src-tauri")
                    .join("binaries")
                    .join("yt-dlp-x86_64-pc-windows-msvc.exe"),
            );
            candidates.push(dir.join("src-tauri").join("binaries").join("yt-dlp.exe"));
            candidates.push(dir.join("yt-dlp"));
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(
        manifest_dir
            .join("binaries")
            .join("yt-dlp-x86_64-pc-windows-msvc.exe"),
    );
    candidates.push(manifest_dir.join("binaries").join("yt-dlp.exe"));
    candidates.push(manifest_dir.join("binaries").join("yt-dlp"));

    candidates.push(PathBuf::from("binaries/yt-dlp-x86_64-pc-windows-msvc.exe"));
    candidates.push(PathBuf::from("binaries/yt-dlp.exe"));
    candidates.push(PathBuf::from("src-tauri/binaries/yt-dlp-x86_64-pc-windows-msvc.exe"));

    for c in candidates {
        if c.is_file() {
            return Some(c);
        }
    }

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

fn find_node_runtime() -> String {
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in ["node.exe", "node"] {
                let p = dir.join(name);
                if p.is_file() {
                    return format!("node:{}", p.display());
                }
            }
        }
    }
    #[cfg(windows)]
    {
        let mut candidates = vec![
            PathBuf::from(r"C:\Program Files\nodejs\node.exe"),
            PathBuf::from(r"C:\Program Files (x86)\nodejs\node.exe"),
        ];
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(PathBuf::from(local).join("Programs").join("nodejs").join("node.exe"));
        }
        for p in candidates {
            if p.is_file() {
                return format!("node:{}", p.display());
            }
        }
    }
    "node".to_string()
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

fn score_candidate(orig: &Track, cand: &Track, rank: usize) -> f64 {
    let orig_title_norm = normalize_text(&orig.title);
    let orig_title_clean = normalize_text(&strip_title_extras(&orig.title));
    let cand_title_norm = normalize_text(&cand.title);

    let orig_artist_norm = normalize_text(&orig.artist);
    let cand_artist_norm = normalize_text(&cand.artist);

    let mut score = 0.0;

    // Trust YouTube's own top-3 relevance rank (handles Arabic/transliterated titles like "Mal Hbibi" -> "مال حبيبي")
    if rank == 0 {
        score += 18.0;
    } else if rank == 1 {
        score += 10.0;
    } else if rank == 2 {
        score += 5.0;
    }

    let orig_has_non_ascii = orig.title.chars().any(|c| !c.is_ascii());
    let cand_has_non_ascii = cand.title.chars().any(|c| !c.is_ascii());
    let cross_script = orig_has_non_ascii != cand_has_non_ascii;
    let orig_artist_non_ascii = orig.artist.chars().any(|c| !c.is_ascii());
    let cand_artist_non_ascii = cand.artist.chars().any(|c| !c.is_ascii());
    let cross_script_artist = orig_artist_non_ascii != cand_artist_non_ascii;

    let title_sim = token_jaccard(&orig_title_norm, &cand_title_norm)
        .max(token_jaccard(&orig_title_clean, &cand_title_norm));
    score += title_sim * 60.0;

    if cand_title_norm == orig_title_norm || cand_title_norm == orig_title_clean {
        score += 22.0;
    } else if (!orig_title_clean.is_empty() && cand_title_norm.contains(&orig_title_clean))
        || (!cand_title_norm.is_empty() && orig_title_clean.contains(&cand_title_norm))
    {
        score += 12.0;
    } else if title_sim == 0.0 && !cross_script {
        // Zero title overlap in the same script = completely different song by the same artist!
        score -= 85.0;
    }

    let primary_artist = normalize_text(
        orig.artist
            .split(&[',', '&'][..])
            .next()
            .unwrap_or(&orig.artist),
    );
    let primary_first_token = primary_artist.split_whitespace().next().unwrap_or("");
    let artist_sim = token_jaccard(&orig_artist_norm, &cand_artist_norm);
    score += artist_sim * 30.0;

    let artist_token_matched = !primary_first_token.is_empty()
        && (cand_artist_norm.contains(primary_first_token)
            || cand_title_norm.contains(primary_first_token));

    if !primary_artist.is_empty() && cand_artist_norm.contains(&primary_artist) {
        // Channel/artist name itself matches the real artist (official artist or Topic channel!)
        score += 45.0;
    } else if !primary_artist.is_empty() && cand_title_norm.contains(&primary_artist) {
        // Random third-party re-upload channel that just put the artist name in the video title
        score -= 10.0;
    } else if !artist_token_matched && !primary_first_token.is_empty() {
        // Strictly penalize unrelated same-script artists; apply lighter penalty for cross-script romanization
        if cross_script_artist {
            score -= 15.0;
        } else {
            score -= 55.0;
        }
    }

    if orig.duration_ms > 0 && cand.duration_ms > 0 {
        let diff_sec = (orig.duration_ms - cand.duration_ms).abs() as f64 / 1000.0;
        if diff_sec <= 5.0 {
            score += 36.0;
        } else if diff_sec <= 12.0 {
            score += 24.0;
        } else if diff_sec <= 20.0 {
            score += 2.0;
        } else if diff_sec > 60.0 {
            score -= 70.0;
        } else if diff_sec > 30.0 {
            score -= 48.0;
        } else {
            score -= 22.0;
        }
    }

    // Prefer official Topic / studio audio tracks over random music videos
    let cand_artist_lower = cand.artist.to_ascii_lowercase();
    if cand_artist_lower.ends_with(" - topic") || cand_artist_lower.contains("topic") {
        score += 14.0;
    }
    if cand.album.trim().len() > 1 && !cand.album.eq_ignore_ascii_case("single") {
        score += 6.0;
    }

    let orig_lower = orig.title.to_ascii_lowercase();
    let cand_lower = cand.title.to_ascii_lowercase();
    for kw in VARIANT_KEYWORDS {
        let in_orig = orig_lower.contains(kw);
        let in_cand = cand_lower.contains(kw);
        if in_cand && !in_orig {
            score -= 60.0;
        } else if in_cand && in_orig {
            score += 14.0;
        }
    }

    score
}

#[derive(Debug, Clone)]
struct DeezerCandidate {
    id: u64,
    title: String,
    artist: String,
    duration_ms: i64,
    isrc: Option<String>,
}

async fn fetch_deezer_candidates(http: &Client, query: &str) -> Vec<DeezerCandidate> {
    let url = format!(
        "https://api.deezer.com/search?q={}",
        urlencoding::encode(query)
    );
    let resp = match http
        .get(&url)
        .header("User-Agent", BROWSER_UA)
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            tracing::warn!(
                "[ISRC] Deezer search returned HTTP {} for query='{}'",
                r.status(),
                query
            );
            return Vec::new();
        }
        Err(e) => {
            tracing::warn!(
                "[ISRC] Deezer search request error for query='{}': {}",
                query,
                e
            );
            return Vec::new();
        }
    };

    let data: Value = match resp.json().await {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("[ISRC] Deezer search JSON decode error: {}", e);
            return Vec::new();
        }
    };

    let Some(items) = data.get("data").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    items
        .iter()
        .filter_map(|item| {
            let id = item.get("id").and_then(|v| v.as_u64())?;
            let title = item
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let artist = item
                .pointer("/artist/name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let duration_ms = item
                .get("duration")
                .and_then(|v| v.as_i64())
                .unwrap_or(0)
                .saturating_mul(1000);
            let isrc = item
                .get("isrc")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            Some(DeezerCandidate {
                id,
                title,
                artist,
                duration_ms,
                isrc,
            })
        })
        .collect()
}

async fn fetch_deezer_track_isrc(http: &Client, deezer_id: u64) -> Option<String> {
    let url = format!("https://api.deezer.com/track/{deezer_id}");
    let resp = match http
        .get(&url)
        .header("User-Agent", BROWSER_UA)
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            tracing::warn!(
                "[ISRC] Deezer /track/{} returned HTTP {}",
                deezer_id,
                r.status()
            );
            return None;
        }
        Err(e) => {
            tracing::warn!("[ISRC] Deezer /track/{} request error: {}", deezer_id, e);
            return None;
        }
    };

    let data: Value = resp.json().await.ok()?;
    data.get("isrc")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn has_text_overlap_or_cross_script(a: &str, b: &str) -> bool {
    let a_trim = a.trim();
    let b_trim = b.trim();
    if a_trim.is_empty() || b_trim.is_empty() {
        return true;
    }
    let a_non_ascii = a_trim.chars().any(|c| !c.is_ascii());
    let b_non_ascii = b_trim.chars().any(|c| !c.is_ascii());
    if a_non_ascii != b_non_ascii {
        return true;
    }
    let na = normalize_text(a_trim);
    let nb = normalize_text(b_trim);
    if na.is_empty() || nb.is_empty() {
        return true;
    }
    if na.contains(&nb) || nb.contains(&na) {
        return true;
    }
    token_jaccard(&na, &nb) > 0.0
}

async fn search_ytm_by_isrc(
    http: &Client,
    isrc: &str,
    orig_title: &str,
    orig_artist: &str,
) -> Option<String> {
    let body = json!({
        "context": {
            "client": {
                "clientName": "WEB_REMIX",
                "clientVersion": "1.20250219.01.00",
                "hl": "en",
                "gl": "US"
            }
        },
        "query": format!("\"{isrc}\""),
        "params": "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D"
    });

    let resp = match http
        .post("https://music.youtube.com/youtubei/v1/search?prettyPrint=false")
        .header("Content-Type", "application/json")
        .header("User-Agent", BROWSER_UA)
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .header("Accept-Language", "en-US,en;q=0.9")
        .timeout(Duration::from_secs(10))
        .json(&body)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            tracing::warn!(
                "[ISRC] YTM ISRC search returned HTTP {} for isrc={}",
                r.status(),
                isrc
            );
            return None;
        }
        Err(e) => {
            tracing::warn!("[ISRC] YTM ISRC search error for isrc={}: {}", isrc, e);
            return None;
        }
    };

    let text = resp.text().await.ok()?;
    let vid = VIDEO_ID_RE
        .captures(&text)
        .and_then(|caps| caps.get(1))
        .map(|m| m.as_str().to_string())?;

    // Verify that the YTM ISRC response actually references the expected title or artist (when same-script)
    let lower_text = text.to_ascii_lowercase();
    let title_norm = normalize_text(&strip_title_extras(orig_title));
    let artist_norm = normalize_text(orig_artist);
    let title_ascii = !orig_title.chars().any(|c| !c.is_ascii());
    let artist_ascii = !orig_artist.chars().any(|c| !c.is_ascii());
    if title_ascii && artist_ascii {
        let title_hit = title_norm
            .split_whitespace()
            .filter(|t| t.len() >= 2)
            .any(|t| lower_text.contains(t));
        let artist_hit = artist_norm
            .split_whitespace()
            .filter(|t| t.len() >= 2)
            .any(|t| lower_text.contains(t));
        if !title_norm.is_empty() && !artist_norm.is_empty() && !title_hit && !artist_hit {
            tracing::warn!(
                "[ISRC] Rejecting YTM ISRC video_id={} for '{}' by '{}' (no title/artist match in response)",
                vid,
                orig_title,
                orig_artist
            );
            return None;
        }
    }

    Some(vid)
}

fn pick_best_deezer_candidate(
    candidates: Vec<DeezerCandidate>,
    target_duration_ms: i64,
    orig_title: &str,
    orig_artist: &str,
) -> Option<DeezerCandidate> {
    let cleaned_title = strip_title_extras(orig_title);
    let filtered: Vec<DeezerCandidate> = candidates
        .into_iter()
        .take(10)
        .filter(|c| {
            let title_ok = has_text_overlap_or_cross_script(&cleaned_title, &c.title);
            let artist_ok = has_text_overlap_or_cross_script(orig_artist, &c.artist);
            title_ok && artist_ok
        })
        .collect();

    if target_duration_ms > 0 {
        filtered
            .into_iter()
            .filter(|c| c.duration_ms > 0 && c.duration_ms.abs_diff(target_duration_ms) <= 15_000)
            .min_by_key(|c| c.duration_ms.abs_diff(target_duration_ms))
    } else {
        filtered.into_iter().next()
    }
}

async fn try_match_via_deezer_isrc(
    http: &Client,
    track: &Track,
    cleaned_title: &str,
    primary_artist: &str,
) -> Option<AudioMatchRecord> {
    let safe_title = cleaned_title.replace('"', " ");
    let safe_title = safe_title.trim();
    let safe_artist = primary_artist.replace('"', " ");
    let safe_artist = safe_artist.trim();
    if safe_title.is_empty() {
        return None;
    }

    let strict_query = if !safe_artist.is_empty() {
        format!("track:\"{safe_title}\" artist:\"{safe_artist}\"")
    } else {
        format!("track:\"{safe_title}\"")
    };

    let mut chosen = pick_best_deezer_candidate(
        fetch_deezer_candidates(http, &strict_query).await,
        track.duration_ms,
        cleaned_title,
        primary_artist,
    );

    if chosen.is_none() {
        let fallback_query = format!("{safe_title} {safe_artist}");
        let fallback_query = fallback_query.trim();
        if !fallback_query.is_empty() {
            chosen = pick_best_deezer_candidate(
                fetch_deezer_candidates(http, fallback_query).await,
                track.duration_ms,
                cleaned_title,
                primary_artist,
            );
        }
    }

    let chosen = chosen?;

    let isrc = match chosen.isrc {
        Some(ref s) if !s.is_empty() => s.clone(),
        _ => fetch_deezer_track_isrc(http, chosen.id).await?,
    };

    let Some(vid) = search_ytm_by_isrc(http, &isrc, cleaned_title, primary_artist).await else {
        tracing::info!(
            "[ISRC] No YTM match for '{}' (isrc={}); falling back to YTM search",
            track.title,
            isrc
        );
        return None;
    };

    tracing::info!(
        "[ISRC] Exact official match for '{}' (isrc={}) -> video_id={}",
        track.title,
        isrc,
        vid
    );

    Some(AudioMatchRecord {
        track_id: track.id.clone(),
        ytm_video_id: vid,
        matched_title: if !chosen.title.is_empty() {
            Some(chosen.title)
        } else {
            Some(track.title.clone())
        },
        matched_artist: if !chosen.artist.is_empty() {
            Some(chosen.artist)
        } else {
            Some(track.artist.clone())
        },
        duration_ms: if chosen.duration_ms > 0 {
            chosen.duration_ms
        } else {
            track.duration_ms
        },
        is_override: false,
    })
}

pub async fn match_track_to_ytm(
    db: &Database,
    http: &Client,
    track: &Track,
) -> Result<AudioMatchRecord, String> {
    if let Ok(Some(saved)) = db.get_audio_match(&track.id) {
        let duration_mismatch = !saved.is_override
            && track.duration_ms > 0
            && saved.duration_ms > 0
            && (track.duration_ms - saved.duration_ms).abs() > 20_000;
        if duration_mismatch {
            tracing::warn!(
                "[Matcher] Invalidating stale cache for '{}' (saved_dur={}ms vs track_dur={}ms, delta>20s)",
                track.title,
                saved.duration_ms,
                track.duration_ms
            );
        } else {
            tracing::info!(
                "[Matcher] Cache hit for '{}' -> ytm_video_id={} (override={})",
                track.title,
                saved.ytm_video_id,
                saved.is_override
            );
            return Ok(saved);
        }
    }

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

    let primary_artist = track
        .artist
        .split(',')
        .next()
        .unwrap_or(&track.artist)
        .trim();
    let cleaned_title = strip_title_extras(&track.title);

    // Run Deezer ISRC lookup (2.5s cap) and YTM Songs search (4s cap) in parallel
    // so uncached Spotify tracks never block sequentially on Deezer before searching YTM.
    let primary_query = format!("{cleaned_title} {primary_artist}");
    tracing::info!(
        "[Matcher] Parallel ISRC + YTM studio match for '{}' by '{}' (query='{}')",
        track.title,
        track.artist,
        primary_query
    );

    let (isrc_res, ytm_res) = tokio::join!(
        tokio::time::timeout(
            Duration::from_millis(2500),
            try_match_via_deezer_isrc(http, track, &cleaned_title, primary_artist),
        ),
        tokio::time::timeout(
            Duration::from_secs(4),
            ytm::ytm_search(db, http, &primary_query, "songs"),
        ),
    );

    if let Ok(Some(rec)) = isrc_res {
        if let Err(e) = db.save_audio_match(&rec) {
            tracing::warn!("[ISRC] Failed to persist ISRC audio match: {e}");
        }
        return Ok(rec);
    }

    let mut candidates = ytm_res
        .ok()
        .and_then(|r| r.ok())
        .unwrap_or_default();

    let best_songs_score = candidates
        .iter()
        .enumerate()
        .filter(|(_, c)| c.ytm_video_id.is_some())
        .map(|(i, c)| score_candidate(track, c, i))
        .fold(f64::NEG_INFINITY, f64::max);

    if candidates.is_empty() || best_songs_score < 90.0 {
        let alt_query = format!("{primary_artist} {cleaned_title}");
        let (more_ytm, web_videos) = tokio::join!(
            tokio::time::timeout(
                Duration::from_secs(4),
                ytm::ytm_search(db, http, &alt_query, "all"),
            ),
            tokio::time::timeout(
                Duration::from_secs(4),
                ytm::youtube_video_search(http, &primary_query, 12),
            ),
        );
        let mut seen_vids: HashSet<String> = candidates
            .iter()
            .filter_map(|c| c.ytm_video_id.clone())
            .collect();
        if let Ok(Ok(more)) = more_ytm {
            for c in more {
                if let Some(ref vid) = c.ytm_video_id {
                    if seen_vids.insert(vid.clone()) {
                        candidates.push(c);
                    }
                }
            }
        }
        if let Ok(Ok(web)) = web_videos {
            for c in web {
                if let Some(ref vid) = c.ytm_video_id {
                    if seen_vids.insert(vid.clone()) {
                        candidates.push(c);
                    }
                }
            }
        }
    }

    let best = candidates
        .into_iter()
        .enumerate()
        .filter(|(_, c)| c.ytm_video_id.is_some())
        .map(|(i, c)| {
            let s = score_candidate(track, &c, i);
            (s, c)
        })
        .max_by(|(a, _), (b, _)| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

    let Some((best_score, cand)) = best else {
        return Err(format!(
            "No YouTube Music audio match found for '{}' by '{}'",
            track.title, track.artist
        ));
    };

    if best_score < MIN_ACCEPTABLE_SCORE {
        tracing::warn!(
            "[Matcher] Rejecting low-confidence match for '{}' by '{}' -> '{}' by '{}' (score={:.1} < {:.1})",
            track.title,
            track.artist,
            cand.title,
            cand.artist,
            best_score,
            MIN_ACCEPTABLE_SCORE
        );
        return Err(format!(
            "No confident YouTube Music audio match found for '{}' by '{}' (best score {:.1})",
            track.title, track.artist, best_score
        ));
    }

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
    // Native local file streaming via /stream/local/{encoded_path}
    if track.source == "local" || track.id.starts_with("local:") {
        if let Some(raw_path) = track.id.strip_prefix("local:") {
            let path = std::path::Path::new(raw_path);
            if path.is_file() {
                let mime_type = local_audio_mime(path).unwrap_or("audio/mpeg").to_string();
                let encoded = urlencoding::encode(raw_path);
                return Ok(StreamResolution {
                    proxy_url: format!("http://127.0.0.1:{}/stream/local/{}", proxy_port, encoded),
                    ytm_video_id: String::new(),
                    duration_ms: track.duration_ms,
                    mime_type,
                    matched_title: Some(track.title.clone()),
                    matched_artist: Some(track.artist.clone()),
                });
            }
        }
    }

    // Native SoundCloud streaming via /stream/soundcloud/{numeric_id}
    if track.source == "soundcloud" || track.id.starts_with("soundcloud:") {
        let numeric_id = track
            .id
            .strip_prefix("soundcloud:")
            .unwrap_or(&track.id)
            .trim();
        if numeric_id.is_empty() {
            return Err("Invalid SoundCloud track ID".to_string());
        }
        let http = proxy.client().await;
        let resolved = soundcloud::resolve_stream_url(db, &http, numeric_id).await?;
        let duration_ms = if resolved.duration_ms > 0 {
            resolved.duration_ms
        } else {
            track.duration_ms
        };
        return Ok(StreamResolution {
            proxy_url: format!(
                "http://127.0.0.1:{}/stream/soundcloud/{}",
                proxy_port, numeric_id
            ),
            ytm_video_id: String::new(),
            duration_ms,
            mime_type: resolved.mime_type,
            matched_title: resolved.title.or_else(|| Some(track.title.clone())),
            matched_artist: resolved.artist.or_else(|| Some(track.artist.clone())),
        });
    }

    let http = proxy.client().await;
    let matched = match_track_to_ytm(db, &http, track).await?;
    match proxy.resolve_video_stream(&matched.ytm_video_id).await {
        Ok(cached) => {
            let duration_ms = if cached.duration_ms > 0 {
                cached.duration_ms
            } else if matched.duration_ms > 0 {
                matched.duration_ms
            } else {
                track.duration_ms
            };

            return Ok(StreamResolution {
                proxy_url: format!(
                    "http://127.0.0.1:{}/stream/{}",
                    proxy_port, matched.ytm_video_id
                ),
                ytm_video_id: matched.ytm_video_id,
                duration_ms,
                mime_type: cached.mime_type,
                matched_title: matched.matched_title,
                matched_artist: matched.matched_artist,
            });
        }
        Err(primary_err) => {
            tracing::warn!(
                "[AudioProxy] Primary video_id={} unplayable for '{}' by '{}' ({}); trying alternative YouTube & SoundCloud matches",
                matched.ytm_video_id,
                track.title,
                track.artist,
                primary_err
            );

            let primary_artist = track
                .artist
                .split(',')
                .next()
                .unwrap_or(&track.artist)
                .trim();
            let cleaned_title = strip_title_extras(&track.title);
            let primary_query = format!("{cleaned_title} {primary_artist}");
            let alt_query = format!("{primary_artist} {cleaned_title}");

            let (songs_res, all_res, web_res) = tokio::join!(
                tokio::time::timeout(
                    Duration::from_secs(4),
                    ytm::ytm_search(db, &http, &primary_query, "songs"),
                ),
                tokio::time::timeout(
                    Duration::from_secs(4),
                    ytm::ytm_search(db, &http, &alt_query, "all"),
                ),
                tokio::time::timeout(
                    Duration::from_secs(4),
                    ytm::youtube_video_search(&http, &primary_query, 12),
                ),
            );
            let mut ytm_candidates = songs_res.ok().and_then(|r| r.ok()).unwrap_or_default();
            if let Ok(Ok(more)) = all_res {
                ytm_candidates.extend(more);
            }
            if let Ok(Ok(web)) = web_res {
                ytm_candidates.extend(web);
            }

            let mut seen_vids: HashSet<String> = HashSet::new();
            seen_vids.insert(matched.ytm_video_id.clone());

            let mut scored_alts: Vec<(f64, String, Track)> = ytm_candidates
                .into_iter()
                .enumerate()
                .filter_map(|(idx, cand)| {
                    let vid = cand.ytm_video_id.clone()?;
                    if vid.is_empty() || !seen_vids.insert(vid.clone()) {
                        return None;
                    }
                    let score = score_candidate(track, &cand, idx);
                    if score >= MIN_ACCEPTABLE_SCORE {
                        Some((score, vid, cand))
                    } else {
                        None
                    }
                })
                .collect();

            scored_alts.sort_by(|(a, _, _), (b, _, _)| {
                b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal)
            });

            for (score, alt_vid, cand) in scored_alts.into_iter().take(4) {
                tracing::info!(
                    "[AudioProxy] Trying alternative YTM candidate {} ('{}' by '{}', score={:.1}) for '{}'",
                    alt_vid,
                    cand.title,
                    cand.artist,
                    score,
                    track.title
                );
                match proxy.resolve_video_stream(&alt_vid).await {
                    Ok(cached) => {
                        let duration_ms = if cached.duration_ms > 0 {
                            cached.duration_ms
                        } else if cand.duration_ms > 0 {
                            cand.duration_ms
                        } else {
                            track.duration_ms
                        };
                        if !matched.is_override {
                            let rec = AudioMatchRecord {
                                track_id: track.id.clone(),
                                ytm_video_id: alt_vid.clone(),
                                matched_title: Some(cand.title.clone()),
                                matched_artist: Some(cand.artist.clone()),
                                duration_ms,
                                is_override: false,
                            };
                            if let Err(e) = db.save_audio_match(&rec) {
                                tracing::warn!(
                                    "[AudioProxy] Failed to persist fallback YTM audio match: {e}"
                                );
                            }
                        }
                        tracing::info!(
                            "[AudioProxy] Fallback YTM candidate {} succeeded for '{}'",
                            alt_vid,
                            track.title
                        );
                        return Ok(StreamResolution {
                            proxy_url: format!(
                                "http://127.0.0.1:{}/stream/{}",
                                proxy_port, alt_vid
                            ),
                            ytm_video_id: alt_vid,
                            duration_ms,
                            mime_type: cached.mime_type,
                            matched_title: Some(cand.title),
                            matched_artist: Some(cand.artist),
                        });
                    }
                    Err(alt_err) => {
                        tracing::warn!(
                            "[AudioProxy] Alternative YTM candidate {} failed for '{}': {}",
                            alt_vid,
                            track.title,
                            alt_err
                        );
                    }
                }
            }

            // SoundCloud fallback when all YouTube candidates are unplayable
            tracing::info!(
                "[AudioProxy] All YouTube candidates failed for '{}'; trying SoundCloud fallback",
                track.title
            );
            let sc_query = primary_query.trim();
            if let Ok(sc_candidates) = soundcloud::soundcloud_search(&http, sc_query, 10).await {
                let mut scored_sc: Vec<(f64, String, Track)> = sc_candidates
                    .into_iter()
                    .enumerate()
                    .filter_map(|(idx, cand)| {
                        let numeric_id = cand
                            .id
                            .strip_prefix("soundcloud:")
                            .unwrap_or(&cand.id)
                            .trim()
                            .to_string();
                        if numeric_id.is_empty() {
                            return None;
                        }
                        let score = score_candidate(track, &cand, idx);
                        if score >= MIN_ACCEPTABLE_SCORE {
                            Some((score, numeric_id, cand))
                        } else {
                            None
                        }
                    })
                    .collect();

                scored_sc.sort_by(|(a, _, _), (b, _, _)| {
                    b.partial_cmp(a).unwrap_or(std::cmp::Ordering::Equal)
                });

                for (score, numeric_id, cand) in scored_sc.into_iter().take(4) {
                    tracing::info!(
                        "[AudioProxy] Trying SoundCloud fallback {} ('{}' by '{}', score={:.1}) for '{}'",
                        numeric_id,
                        cand.title,
                        cand.artist,
                        score,
                        track.title
                    );
                    match soundcloud::resolve_stream_url(db, &http, &numeric_id).await {
                        Ok(resolved) => {
                            let duration_ms = if resolved.duration_ms > 0 {
                                resolved.duration_ms
                            } else if cand.duration_ms > 0 {
                                cand.duration_ms
                            } else {
                                track.duration_ms
                            };
                            tracing::info!(
                                "[AudioProxy] SoundCloud fallback {} succeeded for '{}'",
                                numeric_id,
                                track.title
                            );
                            return Ok(StreamResolution {
                                proxy_url: format!(
                                    "http://127.0.0.1:{}/stream/soundcloud/{}",
                                    proxy_port, numeric_id
                                ),
                                ytm_video_id: String::new(),
                                duration_ms,
                                mime_type: resolved.mime_type,
                                matched_title: resolved.title.or(Some(cand.title)),
                                matched_artist: resolved.artist.or(Some(cand.artist)),
                            });
                        }
                        Err(sc_err) => {
                            tracing::warn!(
                                "[AudioProxy] SoundCloud fallback {} failed for '{}': {}",
                                numeric_id,
                                track.title,
                                sc_err
                            );
                        }
                    }
                }
            }

            Err(format!(
                "Primary YouTube stream ({}) failed ({}) and all YouTube/SoundCloud fallbacks failed",
                matched.ytm_video_id, primary_err
            ))
        }
    }
}

// ─── Axum HTTP Audio, Artwork & Auth Capture Proxy Server ─────────────────────

#[derive(Deserialize)]
struct ArtworkQuery {
    url: String,
}

async fn health_handler() -> Json<Value> {
    Json(json!({ "ok": true }))
}

async fn spotify_capture_handler(
    State(state): State<Arc<ProxyState>>,
    Json(payload): Json<SpotifyCapturePayload>,
) -> Response {
    let app = state.app_handle.read().await.clone();
    let db = state.db.read().await.clone();
    let http = state.client().await;

    if let Some(db) = db {
        tracing::info!("[Spotify] Received captured WebView Bearer token on local proxy");
        tokio::spawn(async move {
            if let Err(e) = spotify::complete_webview_login(app, db, http, payload).await {
                tracing::warn!("[Spotify] complete_webview_login error: {e}");
            }
        });
        (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "ok": false, "error": "Database not attached" })),
        )
            .into_response()
    }
}

fn bound_ios_range(range_header: Option<&HeaderValue>, content_length: Option<u64>) -> String {
    const CHUNK_SIZE: u64 = 524_288; // 512 KiB instant-start chunk (~32s of 128kbps M4A audio)
    let mut start: u64 = 0;

    if let Some(raw) = range_header.and_then(|v| v.to_str().ok()) {
        if let Some(spec) = raw.trim().strip_prefix("bytes=") {
            if let Some((s_str, e_str)) = spec.split_once('-') {
                let s_trim = s_str.trim();
                let e_trim = e_str.trim();
                if let Ok(s_val) = s_trim.parse::<u64>() {
                    if !e_trim.is_empty() {
                        if let Ok(e_val) = e_trim.parse::<u64>() {
                            let max_e = s_val.saturating_add(CHUNK_SIZE - 1);
                            let clamped = content_length
                                .map(|cl| e_val.min(max_e).min(cl.saturating_sub(1)))
                                .unwrap_or_else(|| e_val.min(max_e));
                            return format!("bytes={s_val}-{clamped}");
                        }
                    }
                    start = s_val;
                }
            }
        }
    }

    let mut end = start.saturating_add(CHUNK_SIZE - 1);
    if let Some(cl) = content_length {
        if cl > 0 {
            let max_end = cl - 1;
            if start > max_end {
                start = max_end.saturating_sub(CHUNK_SIZE - 1);
            }
            end = end.min(max_end);
        }
    }
    format!("bytes={start}-{end}")
}

async fn fetch_upstream_stream(
    http: &Client,
    cached: &CachedStream,
    range_header: Option<&HeaderValue>,
) -> Result<reqwest::Response, String> {
    let mut req = http
        .get(&cached.url)
        .header("User-Agent", &cached.user_agent)
        .header("Accept", "*/*")
        .header("Accept-Encoding", "identity");

    if !cached.is_ios {
        req = req
            .header("Origin", "https://www.youtube.com")
            .header("Referer", "https://www.youtube.com/");
    }

    if cached.is_ios {
        // YouTube IOS CDN strictly requires a bounded Range (bytes=start-end), rejecting open-ended bytes=0- with 403!
        let bounded = bound_ios_range(range_header, cached.content_length);
        req = req.header(reqwest::header::RANGE, bounded);
    } else if let Some(range) = range_header {
        if let Ok(r_str) = range.to_str() {
            req = req.header(reqwest::header::RANGE, r_str);
        }
    }

    tokio::time::timeout(Duration::from_secs(6), req.send())
        .await
        .map_err(|_| "Upstream stream fetch timed out after 6s".to_string())?
        .map_err(|e| format!("Upstream stream fetch failed: {e}"))
}

#[derive(Deserialize, Default)]
struct StreamQuery {
    #[serde(default)]
    retry: Option<u8>,
}

async fn stream_handler(
    State(state): State<Arc<ProxyState>>,
    Path(video_id): Path<String>,
    Query(query): Query<StreamQuery>,
    headers: HeaderMap,
) -> Response {
    let range = headers.get(header::RANGE);
    let force_yt_dlp = query.retry.unwrap_or(0) > 0;

    // Fast path: serve from local LRU disk audio cache with Range / 206 support
    if !force_yt_dlp {
        if let Some((cached_path, mime)) = state.find_cached_file(&video_id) {
            let touch_path = cached_path.clone();
            tokio::spawn(async move {
                let _ = tokio::task::spawn_blocking(move || {
                    if let Ok(f) = std::fs::OpenOptions::new().write(true).open(&touch_path) {
                        let _ = f.set_modified(SystemTime::now());
                    }
                })
                .await;
            });
            return serve_file_with_range(&cached_path, mime, &headers).await;
        }
    }

    let http = state.client().await;
    let mut cached = if force_yt_dlp {
        tracing::info!(
            "[AudioProxy] /stream/{} retry={:?} -> bypassing cached IOS URL, resolving fresh via yt-dlp",
            video_id,
            query.retry
        );
        state.invalidate(&video_id).await;
        match state.upgrade_to_full_stream(&video_id, None).await {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!(
                    "[AudioProxy] /stream/{} fresh yt-dlp resolve failed: {}; falling back to standard resolver",
                    video_id,
                    e
                );
                match state.resolve_video_stream(&video_id).await {
                    Ok(c) => c,
                    Err(e2) => return (StatusCode::BAD_GATEWAY, e2).into_response(),
                }
            }
        }
    } else {
        match state.resolve_video_stream(&video_id).await {
            Ok(c) => c,
            Err(e) => {
                tracing::warn!("[AudioProxy] /stream/{} resolve failed: {}", video_id, e);
                return (StatusCode::BAD_GATEWAY, e).into_response();
            }
        }
    };

    // If serving an instant-start InnerTube IOS stream, immediately warm the full-file yt-dlp
    // stream (matching exact same itag!) silently in the background while the first 32s play!
    if cached.is_ios {
        let bg_state = Arc::clone(&state);
        let bg_vid = video_id.clone();
        let bg_itag = cached.itag;
        tokio::spawn(async move {
            let _ = bg_state.upgrade_to_full_stream(&bg_vid, bg_itag).await;
        });
    }

    let mut upstream_res = fetch_upstream_stream(&http, &cached, range).await;

    let needs_upgrade = match &upstream_res {
        Err(_) => true,
        Ok(resp) => {
            let st = resp.status();
            st == reqwest::StatusCode::FORBIDDEN
                || st == reqwest::StatusCode::GONE
                || st.is_server_error()
        }
    };

    // Transparently upgrade to yt-dlp full stream on 403 / 410 / 5xx / network failure
    if needs_upgrade {
        let reason = match &upstream_res {
            Ok(r) => format!("HTTP {}", r.status()),
            Err(e) => e.clone(),
        };
        tracing::info!(
            "[AudioProxy] Upstream {} for {} (is_ios={}); transparently upgrading via yt-dlp and retrying range",
            reason,
            video_id,
            cached.is_ios
        );
        let prefer_itag = if cached.is_ios { cached.itag } else { None };
        state.invalidate(&video_id).await;
        match state.upgrade_to_full_stream(&video_id, prefer_itag).await {
            Ok(fresh) => {
                cached = fresh;
                upstream_res = fetch_upstream_stream(&http, &cached, range).await;
                if matches!(&upstream_res, Ok(r) if r.status() == reqwest::StatusCode::FORBIDDEN) {
                    tracing::warn!(
                        "[AudioProxy] yt-dlp default client still got 403 for {}; retrying with tv,mweb,web",
                        video_id
                    );
                    state.invalidate(&video_id).await;
                    if let Ok(alt) = state
                        .resolve_via_yt_dlp_with_client(&video_id, prefer_itag, Some("tv,mweb,web"))
                        .await
                    {
                        state
                            .cache
                            .write()
                            .await
                            .insert(video_id.clone(), alt.clone());
                        cached = alt;
                        upstream_res = fetch_upstream_stream(&http, &cached, range).await;
                    }
                }
            }
            Err(e) => {
                tracing::warn!(
                    "[AudioProxy] yt-dlp upgrade failed for {}: {}",
                    video_id,
                    e
                );
                if upstream_res.is_err() {
                    return (StatusCode::BAD_GATEWAY, e).into_response();
                }
            }
        }
    }

    let upstream = match upstream_res {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("[AudioProxy] /stream/{} final fetch failed: {}", video_id, e);
            return (StatusCode::BAD_GATEWAY, e).into_response();
        }
    };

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
            if v.parse::<u64>().map(|n| n > 0).unwrap_or(false) {
                builder = builder.header(header::CONTENT_LENGTH, v);
            }
        }
    }
    if let Some(cr) = upstream.headers().get(reqwest::header::CONTENT_RANGE) {
        if let Ok(v) = cr.to_str() {
            if v.starts_with("bytes ") {
                builder = builder.header(header::CONTENT_RANGE, v);
            }
        }
    }

    let is_full_request = match range.and_then(|v| v.to_str().ok()) {
        None => true,
        Some(r) => r.trim().eq_ignore_ascii_case("bytes=0-"),
    };
    let safe_id = sanitize_video_id(&video_id);
    let should_tee = !cached.is_ios && status.is_success() && is_full_request && !safe_id.is_empty();

    let body = if should_tee {
        let ext = cache_ext_for_mime(content_type);
        let tmp_path = state.disk_cache_dir.join(format!("{safe_id}.{ext}.tmp"));
        let final_path = state.disk_cache_dir.join(format!("{safe_id}.{ext}"));
        let tmp_file = tokio::fs::File::create(&tmp_path).await.ok();
        let st_evict = Arc::clone(&state);
        let upstream_stream = upstream.bytes_stream();
        let tee_stream = futures_util::stream::unfold(
            (upstream_stream, tmp_file, tmp_path, final_path, st_evict, false),
            |(mut stream, mut file_opt, tmp_p, final_p, st, mut had_err)| async move {
                match stream.next().await {
                    Some(Ok(chunk)) => {
                        if let Some(ref mut f) = file_opt {
                            if tokio::io::AsyncWriteExt::write_all(f, &chunk).await.is_err() {
                                had_err = true;
                                file_opt = None;
                                let _ = tokio::fs::remove_file(&tmp_p).await;
                            }
                        }
                        Some((
                            Ok::<_, reqwest::Error>(chunk),
                            (stream, file_opt, tmp_p, final_p, st, had_err),
                        ))
                    }
                    Some(Err(e)) => {
                        if file_opt.take().is_some() {
                            let _ = tokio::fs::remove_file(&tmp_p).await;
                        }
                        Some((Err(e), (stream, None, tmp_p, final_p, st, true)))
                    }
                    None => {
                        if let Some(mut f) = file_opt.take() {
                            if !had_err && tokio::io::AsyncWriteExt::flush(&mut f).await.is_ok() {
                                drop(f);
                                if tokio::fs::rename(&tmp_p, &final_p).await.is_ok() {
                                    tokio::spawn(async move {
                                        st.evict_disk_cache().await;
                                    });
                                } else {
                                    let _ = tokio::fs::remove_file(&tmp_p).await;
                                }
                            } else {
                                drop(f);
                                let _ = tokio::fs::remove_file(&tmp_p).await;
                            }
                        }
                        None
                    }
                }
            },
        );
        Body::from_stream(tee_stream)
    } else {
        Body::from_stream(upstream.bytes_stream())
    };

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

    const ARTWORK_ACCEPT: &str = "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";
    const RETRY_DELAYS_MS: [u64; 2] = [150, 350];

    let http = state.client().await;
    let mut resp_res: Option<Result<reqwest::Response, reqwest::Error>> = None;

    for attempt in 0..=RETRY_DELAYS_MS.len() {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(RETRY_DELAYS_MS[attempt - 1])).await;
        }
        let res = http
            .get(&query.url)
            .header("User-Agent", BROWSER_UA)
            .header("Accept", ARTWORK_ACCEPT)
            .send()
            .await;

        let should_retry = match &res {
            Ok(r) => matches!(r.status().as_u16(), 429 | 500 | 502 | 503 | 504),
            Err(_) => true,
        };

        resp_res = Some(res);
        if !should_retry || attempt == RETRY_DELAYS_MS.len() {
            break;
        }
    }

    let resp = match resp_res.expect("at least one artwork fetch attempt") {
        Ok(r) => r,
        Err(e) => {
            tracing::debug!("[AudioProxy] /artwork fetch error (after retries): {e}");
            return (StatusCode::BAD_GATEWAY, "Artwork fetch failed").into_response();
        }
    };

    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return (StatusCode::NOT_FOUND, "Artwork not found").into_response();
    }
    if !resp.status().is_success() {
        tracing::debug!("[AudioProxy] /artwork upstream status {}", resp.status());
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
            tracing::debug!("[AudioProxy] /artwork body read error: {e}");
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

#[derive(Deserialize)]
struct YtmBrowserConnectPayload {
    cookies: String,
    sapisid: String,
}

async fn auth_status_handler(State(state): State<Arc<ProxyState>>) -> Response {
    let db = state.db.read().await.clone();
    if let Some(db) = db {
        let ytm_status = ytm::ytm_get_status(&db).ok();
        let sp_status = spotify::spotify_get_status(&db).ok();
        let sc_status = soundcloud::soundcloud_get_status(&db).ok();
        let ytm_connected = ytm_status.as_ref().map(|s| s.connected).unwrap_or(false);
        let spotify_connected = sp_status.as_ref().map(|s| s.connected).unwrap_or(false);
        let soundcloud_connected = sc_status.as_ref().map(|s| s.connected).unwrap_or(false);
        (
            StatusCode::OK,
            Json(json!({
                "ok": true,
                "ytm_connected": ytm_connected,
                "spotify_connected": spotify_connected,
                "soundcloud_connected": soundcloud_connected,
                "ytm": ytm_status,
                "spotify": sp_status,
                "soundcloud": sc_status,
            })),
        )
            .into_response()
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "ok": false, "error": "Backend not ready" })),
        )
            .into_response()
    }
}

async fn ytm_browser_connect_handler(
    State(state): State<Arc<ProxyState>>,
    Json(payload): Json<YtmBrowserConnectPayload>,
) -> Response {
    let app = state.app_handle.read().await.clone();
    let db = state.db.read().await.clone();
    let http = state.client().await;

    let Some(db) = db else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "ok": false, "error": "Backend not ready" })),
        )
            .into_response();
    };

    match ytm::ytm_save_browser_session(&db, &http, payload.cookies, payload.sapisid).await {
        Ok(status) => {
            if let Some(app_handle) = app {
                let _ = app_handle.emit(
                    "aether://auth-updated",
                    json!({ "provider": "ytm", "connected": true }),
                );
            }
            (
                StatusCode::OK,
                Json(json!({
                    "ok": true,
                    "account_name": status.account_name,
                    "handle": status.handle,
                })),
            )
                .into_response()
        }
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": e })),
        )
            .into_response(),
    }
}

async fn connect_page_handler(Query(params): Query<HashMap<String, String>>) -> Html<&'static str> {
    if params.get("provider").map(|s| s.as_str()) == Some("google") {
        return Html(
            r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Sign in with Google — Aether</title>
<style>
  body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#09090d; color:#f4f4f8; display:flex; align-items:center; justify-content:center; min-height:100vh; }
  .card { max-width:520px; padding:28px; border-radius:20px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); box-shadow:0 24px 64px rgba(0,0,0,0.6); }
  h1 { margin:0 0 8px; font-size:22px; }
  p { color:#b4b4c4; font-size:14px; line-height:1.55; }
  .btn { display:inline-block; margin:14px 0 10px; padding:11px 18px; border-radius:12px; background:#ffffff; color:#09090d; font-size:14px; font-weight:600; text-decoration:none; }
  ol { color:#d8d8e6; font-size:13px; line-height:1.7; padding-left:20px; }
  .pill { display:inline-block; margin-top:12px; padding:6px 12px; border-radius:999px; background:rgba(34,197,94,0.16); color:#4ade80; font-size:12px; font-weight:600; }
</style>
</head>
<body>
  <div class="card">
    <h1>Sign in with Google (YouTube Music)</h1>
    <p>Choose your Google account in your system browser, then click the <b>Aether Connect</b> extension icon to sync your YouTube Music session with one click.</p>
    <a class="btn" href="https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fmusic.youtube.com" target="_blank" rel="noopener noreferrer">Open Google Account Picker</a>
    <ol>
      <li>Select your Google account on YouTube Music.</li>
      <li>Click the <b>Aether Connect</b> extension in your browser toolbar.</li>
      <li>Return to Aether — your library will sync automatically.</li>
    </ol>
    <div class="pill">Aether Local Bridge Active</div>
  </div>
</body>
</html>"#,
        );
    }

    Html(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Aether Browser Connect</title>
<style>
  body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#09090d; color:#f4f4f8; display:flex; align-items:center; justify-content:center; min-height:100vh; }
  .card { max-width:520px; padding:28px; border-radius:20px; background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.12); box-shadow:0 24px 64px rgba(0,0,0,0.6); }
  h1 { margin:0 0 8px; font-size:22px; }
  p { color:#b4b4c4; font-size:14px; line-height:1.55; }
  ol { color:#d8d8e6; font-size:14px; line-height:1.7; padding-left:20px; }
  code { background:rgba(255,255,255,0.1); padding:2px 6px; border-radius:6px; font-size:12px; }
  .pill { display:inline-block; margin-top:12px; padding:6px 12px; border-radius:999px; background:rgba(34,197,94,0.16); color:#4ade80; font-size:12px; font-weight:600; }
</style>
</head>
<body>
  <div class="card">
    <h1>Aether Browser Connect</h1>
    <p>Import your existing Chrome Spotify &amp; YouTube Music sessions into Aether with one click — no re-login required.</p>
    <ol>
      <li>Open <code>chrome://extensions</code> in Chrome and enable <b>Developer mode</b>.</li>
      <li>Click <b>Load unpacked</b> and select Aether's <code>chrome-extension</code> folder.</li>
      <li>Click the <b>Aether Connect</b> extension icon in Chrome and connect Spotify &amp; YouTube Music.</li>
    </ol>
    <div class="pill">Aether Local Bridge Active on 127.0.0.1:43825</div>
  </div>
</body>
</html>"#,
    )
}

fn local_audio_mime(path: &std::path::Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    match ext.as_str() {
        "mp3" => Some("audio/mpeg"),
        "m4a" | "aac" => Some("audio/mp4"),
        "flac" => Some("audio/flac"),
        "ogg" => Some("audio/ogg"),
        "wav" => Some("audio/wav"),
        _ => None,
    }
}

async fn serve_file_with_range(
    path: &std::path::Path,
    mime: &str,
    headers: &HeaderMap,
) -> Response {
    use tokio::io::{AsyncReadExt, AsyncSeekExt};

    let mut file = match tokio::fs::File::open(path).await {
        Ok(f) => f,
        Err(_) => return (StatusCode::NOT_FOUND, "Local audio file not found").into_response(),
    };
    let file_len = match file.metadata().await {
        Ok(m) => m.len(),
        Err(_) => return (StatusCode::INTERNAL_SERVER_ERROR, "Failed to stat file").into_response(),
    };
    if file_len == 0 {
        return (StatusCode::NO_CONTENT, "").into_response();
    }

    let range_spec = headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().strip_prefix("bytes="));

    if let Some(spec) = range_spec {
        if let Some((s_str, e_str)) = spec.split_once('-') {
            let start = s_str.trim().parse::<u64>().unwrap_or(0);
            let end = if e_str.trim().is_empty() {
                file_len.saturating_sub(1)
            } else {
                e_str
                    .trim()
                    .parse::<u64>()
                    .unwrap_or(file_len.saturating_sub(1))
                    .min(file_len.saturating_sub(1))
            };
            if start >= file_len || start > end {
                return Response::builder()
                    .status(StatusCode::RANGE_NOT_SATISFIABLE)
                    .header(header::CONTENT_RANGE, format!("bytes */{file_len}"))
                    .body(Body::empty())
                    .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
            }
            let chunk_len = end - start + 1;
            if file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
                return (StatusCode::INTERNAL_SERVER_ERROR, "Seek failed").into_response();
            }
            let limited = file.take(chunk_len);
            let stream = tokio_util::io::ReaderStream::new(limited);
            return Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, chunk_len.to_string())
                .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{file_len}"))
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .header(
                    header::ACCESS_CONTROL_EXPOSE_HEADERS,
                    "Content-Length, Content-Range, Accept-Ranges",
                )
                .body(Body::from_stream(stream))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
    }

    let stream = tokio_util::io::ReaderStream::new(file);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, file_len.to_string())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(
            header::ACCESS_CONTROL_EXPOSE_HEADERS,
            "Content-Length, Content-Range, Accept-Ranges",
        )
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn local_stream_handler(
    Path(encoded_path): Path<String>,
    headers: HeaderMap,
) -> Response {
    let decoded = match urlencoding::decode(&encoded_path) {
        Ok(p) => p.into_owned(),
        Err(_) => return (StatusCode::BAD_REQUEST, "Invalid local file path").into_response(),
    };
    let path = PathBuf::from(&decoded);
    let Some(mime) = local_audio_mime(&path) else {
        return (StatusCode::FORBIDDEN, "Unsupported audio file extension").into_response();
    };
    serve_file_with_range(&path, mime, &headers).await
}

fn resolve_hls_segment_url(playlist_url: &str, segment_ref: &str) -> String {
    let trimmed = segment_ref.trim();
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    if let Some(idx) = playlist_url.rfind('/') {
        format!("{}{}", &playlist_url[..=idx], trimmed)
    } else {
        trimmed.to_string()
    }
}

async fn download_hls_to_cache_file(
    http: &Client,
    m3u8_url: &str,
    tmp_path: &std::path::Path,
    final_path: &std::path::Path,
) -> Result<(), String> {
    let m3u8_resp = http
        .get(m3u8_url)
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch SoundCloud HLS playlist: {e}"))?;
    if !m3u8_resp.status().is_success() {
        return Err(format!(
            "SoundCloud HLS playlist returned HTTP {}",
            m3u8_resp.status()
        ));
    }
    let m3u8_text = m3u8_resp
        .text()
        .await
        .map_err(|e| format!("Failed to read SoundCloud HLS playlist: {e}"))?;

    let mut segment_urls: Vec<String> = Vec::new();
    for line in m3u8_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("#EXT-X-MAP:") {
            if let Some(uri_start) = rest.find("URI=\"") {
                let after = &rest[uri_start + 5..];
                if let Some(uri_end) = after.find('"') {
                    let map_uri = &after[..uri_end];
                    segment_urls.push(resolve_hls_segment_url(m3u8_url, map_uri));
                }
            }
            continue;
        }
        if trimmed.starts_with('#') {
            continue;
        }
        segment_urls.push(resolve_hls_segment_url(m3u8_url, trimmed));
    }

    if segment_urls.is_empty() {
        return Err("SoundCloud HLS playlist contained no media segments".to_string());
    }

    let mut file = tokio::fs::File::create(tmp_path)
        .await
        .map_err(|e| format!("Failed to create HLS cache tmp file: {e}"))?;

    for seg_url in segment_urls {
        let seg_resp = http
            .get(&seg_url)
            .header("User-Agent", BROWSER_UA)
            .send()
            .await
            .map_err(|e| format!("SoundCloud HLS segment fetch failed: {e}"))?;
        if !seg_resp.status().is_success() {
            drop(file);
            let _ = tokio::fs::remove_file(tmp_path).await;
            return Err(format!(
                "SoundCloud HLS segment returned HTTP {}",
                seg_resp.status()
            ));
        }
        let bytes = seg_resp
            .bytes()
            .await
            .map_err(|e| format!("SoundCloud HLS segment read failed: {e}"))?;
        if let Err(e) = tokio::io::AsyncWriteExt::write_all(&mut file, &bytes).await {
            drop(file);
            let _ = tokio::fs::remove_file(tmp_path).await;
            return Err(format!("SoundCloud HLS cache write failed: {e}"));
        }
    }

    tokio::io::AsyncWriteExt::flush(&mut file)
        .await
        .map_err(|e| format!("SoundCloud HLS cache flush failed: {e}"))?;
    drop(file);
    tokio::fs::rename(tmp_path, final_path)
        .await
        .map_err(|e| format!("SoundCloud HLS cache rename failed: {e}"))?;
    Ok(())
}

async fn soundcloud_stream_handler(
    State(state): State<Arc<ProxyState>>,
    Path(track_id): Path<String>,
    headers: HeaderMap,
) -> Response {
    let clean_id = sanitize_video_id(&track_id);
    if clean_id.is_empty() {
        return (StatusCode::BAD_REQUEST, "Invalid SoundCloud track ID").into_response();
    }
    let cache_key = format!("sc_{clean_id}");

    // Fast path: serve from local LRU disk cache with Range / 206 support
    if let Some((cached_path, mime)) = state.find_cached_file(&cache_key) {
        let touch_path = cached_path.clone();
        tokio::spawn(async move {
            let _ = tokio::task::spawn_blocking(move || {
                if let Ok(f) = std::fs::OpenOptions::new().write(true).open(&touch_path) {
                    let _ = f.set_modified(SystemTime::now());
                }
            })
            .await;
        });
        return serve_file_with_range(&cached_path, mime, &headers).await;
    }

    let Some(db) = state.db.read().await.clone() else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Database not attached").into_response();
    };
    let http = state.client().await;
    let resolved = match soundcloud::resolve_stream_url(&db, &http, &clean_id).await {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("[AudioProxy] /stream/soundcloud/{} resolve failed: {}", clean_id, e);
            return (StatusCode::BAD_GATEWAY, e).into_response();
        }
    };

    // HLS-only fallback: assemble actual audio bytes into disk cache (never proxy raw .m3u8 text to WebView2 <audio>)
    if resolved.is_hls {
        let ext = cache_ext_for_mime(&resolved.mime_type);
        let tmp_path = state.disk_cache_dir.join(format!("{cache_key}.{ext}.tmp"));
        let final_path = state.disk_cache_dir.join(format!("{cache_key}.{ext}"));
        if let Err(e) = download_hls_to_cache_file(&http, &resolved.url, &tmp_path, &final_path).await {
            tracing::warn!("[AudioProxy] /stream/soundcloud/{} HLS assemble failed: {}", clean_id, e);
            return (StatusCode::BAD_GATEWAY, e).into_response();
        }
        let st_evict = Arc::clone(&state);
        tokio::spawn(async move {
            st_evict.evict_disk_cache().await;
        });
        return serve_file_with_range(&final_path, &resolved.mime_type, &headers).await;
    }

    // Progressive MP3/AAC path: proxy upstream with Range/206 + CORS and tee full requests to disk cache
    let range = headers.get(header::RANGE);
    let mut req = http
        .get(&resolved.url)
        .header("User-Agent", BROWSER_UA)
        .header("Accept", "*/*");
    if let Some(r) = range.and_then(|v| v.to_str().ok()) {
        req = req.header(reqwest::header::RANGE, r);
    }
    let upstream = match req.send().await {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("[AudioProxy] /stream/soundcloud/{} upstream error: {}", clean_id, e);
            return (StatusCode::BAD_GATEWAY, format!("SoundCloud upstream error: {e}")).into_response();
        }
    };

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
        .unwrap_or(&resolved.mime_type);
    builder = builder.header(header::CONTENT_TYPE, content_type);

    if let Some(cl) = upstream.headers().get(reqwest::header::CONTENT_LENGTH) {
        if let Ok(v) = cl.to_str() {
            if v.parse::<u64>().map(|n| n > 0).unwrap_or(false) {
                builder = builder.header(header::CONTENT_LENGTH, v);
            }
        }
    }
    if let Some(cr) = upstream.headers().get(reqwest::header::CONTENT_RANGE) {
        if let Ok(v) = cr.to_str() {
            if v.starts_with("bytes ") {
                builder = builder.header(header::CONTENT_RANGE, v);
            }
        }
    }

    let is_full_request = match range.and_then(|v| v.to_str().ok()) {
        None => true,
        Some(r) => r.trim().eq_ignore_ascii_case("bytes=0-"),
    };
    let should_tee = status.is_success() && is_full_request;

    let body = if should_tee {
        let ext = cache_ext_for_mime(content_type);
        let tmp_path = state.disk_cache_dir.join(format!("{cache_key}.{ext}.tmp"));
        let final_path = state.disk_cache_dir.join(format!("{cache_key}.{ext}"));
        let tmp_file = tokio::fs::File::create(&tmp_path).await.ok();
        let st_evict = Arc::clone(&state);
        let upstream_stream = upstream.bytes_stream();
        let tee_stream = futures_util::stream::unfold(
            (upstream_stream, tmp_file, tmp_path, final_path, st_evict, false),
            |(mut stream, mut file_opt, tmp_p, final_p, st, mut had_err)| async move {
                match stream.next().await {
                    Some(Ok(chunk)) => {
                        if let Some(ref mut f) = file_opt {
                            if tokio::io::AsyncWriteExt::write_all(f, &chunk).await.is_err() {
                                had_err = true;
                                file_opt = None;
                                let _ = tokio::fs::remove_file(&tmp_p).await;
                            }
                        }
                        Some((
                            Ok::<_, reqwest::Error>(chunk),
                            (stream, file_opt, tmp_p, final_p, st, had_err),
                        ))
                    }
                    Some(Err(e)) => {
                        if file_opt.take().is_some() {
                            let _ = tokio::fs::remove_file(&tmp_p).await;
                        }
                        Some((Err(e), (stream, None, tmp_p, final_p, st, true)))
                    }
                    None => {
                        if let Some(mut f) = file_opt.take() {
                            if !had_err && tokio::io::AsyncWriteExt::flush(&mut f).await.is_ok() {
                                drop(f);
                                if tokio::fs::rename(&tmp_p, &final_p).await.is_ok() {
                                    tokio::spawn(async move {
                                        st.evict_disk_cache().await;
                                    });
                                } else {
                                    let _ = tokio::fs::remove_file(&tmp_p).await;
                                }
                            } else {
                                drop(f);
                                let _ = tokio::fs::remove_file(&tmp_p).await;
                            }
                        }
                        None
                    }
                }
            },
        );
        Body::from_stream(tee_stream)
    } else {
        Body::from_stream(upstream.bytes_stream())
    };

    builder
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

pub const DEFAULT_PROXY_PORT: u16 = 43825;

pub async fn start_proxy_server(state: Arc<ProxyState>) -> Result<u16, String> {
    let app = Router::new()
        .route("/health", get(health_handler))
        .route("/connect", get(connect_page_handler))
        .route("/stream/local/{encoded_path}", get(local_stream_handler))
        .route("/stream/soundcloud/{track_id}", get(soundcloud_stream_handler))
        .route("/stream/{video_id}", get(stream_handler))
        .route("/artwork", get(artwork_handler))
        .route("/auth/status", get(auth_status_handler))
        .route("/auth/spotify-capture", post(spotify_capture_handler))
        .route("/auth/spotify-browser-connect", post(spotify_capture_handler))
        .route("/auth/ytm-browser-connect", post(ytm_browser_connect_handler))
        .layer(CorsLayer::permissive())
        .with_state(state);

    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", DEFAULT_PROXY_PORT)).await {
        Ok(l) => l,
        Err(_) => tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed to bind local audio proxy: {e}"))?,
    };

    let port = listener
        .local_addr()
        .map_err(|e| format!("Failed to read audio proxy local_addr: {e}"))?
        .port();

    tracing::info!(
        "[AudioProxy] Axum HTTP proxy listening on http://127.0.0.1:{}",
        port
    );

    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            tracing::error!("[AudioProxy] Server terminated with error: {e}");
        }
    });

    Ok(port)
}
