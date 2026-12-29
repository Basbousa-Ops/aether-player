use std::collections::HashSet;

use once_cell::sync::Lazy;
use regex::Regex;
use reqwest::Client;
use serde::Deserialize;
use serde_json::Value;

use crate::db::Database;
use crate::models::{LyricLine, LyricWord, LyricsData, Track};
use crate::ytm;

const LRCLIB_UA: &str = "Aether/1.0.0 (https://github.com/aether-player)";
const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

static TITLE_PARENS_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\s*[\(\[](?:feat\.?|ft\.?|featuring|official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics?|audio|hd|hq|explicit|clean|remaster(?:ed)?[^\)\]]*|radio\s*edit|album\s*version|single\s*version|bonus\s*track|deluxe[^\)\]]*)[\)\]]")
        .expect("valid title parens regex")
});

static TITLE_DASH_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"(?i)\s*-\s*(?:remaster(?:ed)?.*|radio\s*edit.*|single\s*version.*|album\s*version.*|from\s+.*|official.*)$")
        .expect("valid title dash regex")
});

static LRC_TS_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]").expect("valid LRC regex"));

static YRC_LINE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"^\[(\d+),(\d+)\](.*)$").expect("valid YRC line regex"));

static YRC_WORD_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\((\d+),(\d+),\d+\)([^\(]*)").expect("valid YRC word regex"));

static NEXT_DATA_RE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"(?s)<script\s+id="__NEXT_DATA__"\s+type="application/json"[^>]*>(.*?)</script>"#)
        .expect("valid NEXT_DATA regex")
});

static ISO_DATE_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"^\d{4}-\d{2}-\d{2}$").expect("valid ISO date regex"));

const CREDIT_PREFIXES: &[&str] = &[
    "作词",
    "作曲",
    "编曲",
    "制作人",
    "混音",
    "母带",
    "录音",
    "监制",
    "出品",
    "和声",
    "吉他",
    "贝斯",
    "鼓",
    "钢琴",
    "弦乐",
    "策划",
    "统筹",
    "词 :",
    "曲 :",
    "词:",
    "曲:",
    "词：",
    "曲：",
    "lyricist",
    "composer",
    "producer",
    "arranger",
    "mixed by",
    "mastered by",
];

const VARIANT_KEYWORDS: &[&str] = &[
    "remix",
    "cover",
    "karaoke",
    "live",
    "slowed",
    "reverb",
    "sped up",
    "nightcore",
    "instrumental",
    "acoustic",
    "tribute",
    "piano version",
    "lullaby",
    "8-bit",
    "mashup",
];

// ─── Text Cleaning & Matching Helpers ─────────────────────────────────────────

pub fn clean_title(title: &str) -> String {
    let step1 = TITLE_PARENS_RE.replace_all(title, "");
    let step2 = TITLE_DASH_RE.replace(&step1, "");
    let cleaned = step2.trim();
    if cleaned.is_empty() {
        title.trim().to_string()
    } else {
        cleaned.to_string()
    }
}

pub fn primary_artist(artist: &str) -> String {
    let first = artist
        .split(&[',', ';'][..])
        .next()
        .unwrap_or(artist)
        .split(" & ")
        .next()
        .unwrap_or(artist)
        .split(" feat.")
        .next()
        .unwrap_or(artist)
        .split(" ft.")
        .next()
        .unwrap_or(artist)
        .trim();
    if first.is_empty() {
        artist.trim().to_string()
    } else {
        first.to_string()
    }
}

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

fn is_full_iso_date(s: &str) -> bool {
    ISO_DATE_RE.is_match(s.trim())
}

// ─── LRCLIB Models & Parsers ──────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrclibResponse {
    track_name: Option<String>,
    artist_name: Option<String>,
    duration: Option<f64>,
    #[serde(default)]
    instrumental: bool,
    plain_lyrics: Option<String>,
    synced_lyrics: Option<String>,
    #[serde(default)]
    has_word_sync: bool,
    lyricsfile: Option<String>,
}

#[derive(Debug, Deserialize)]
struct LrclibYamlFile {
    #[serde(default)]
    lines: Vec<LrclibYamlLine>,
}

#[derive(Debug, Deserialize)]
struct LrclibYamlLine {
    #[serde(default)]
    text: String,
    #[serde(default)]
    start_ms: i64,
    #[serde(default)]
    end_ms: i64,
    #[serde(default)]
    words: Vec<LrclibYamlWord>,
}

#[derive(Debug, Deserialize)]
struct LrclibYamlWord {
    #[serde(default)]
    text: String,
    #[serde(default)]
    start_ms: i64,
    #[serde(default)]
    end_ms: i64,
}

fn parse_lrclib_word_yaml(yaml_str: &str) -> Option<Vec<LyricLine>> {
    let parsed: LrclibYamlFile = serde_yaml::from_str(yaml_str).ok()?;
    let mut lines = Vec::new();

    for raw in parsed.lines {
        let trimmed_text = raw.text.trim().to_string();
        let mut words: Vec<LyricWord> = raw
            .words
            .into_iter()
            .filter(|w| !w.text.trim().is_empty())
            .map(|w| {
                let end_ms = if w.end_ms > w.start_ms {
                    w.end_ms
                } else {
                    w.start_ms + 250
                };
                LyricWord {
                    text: w.text,
                    start_ms: w.start_ms,
                    end_ms,
                }
            })
            .collect();

        if trimmed_text.is_empty() && words.is_empty() {
            continue;
        }

        if let Some(first_w) = words.first_mut() {
            first_w.text = first_w.text.trim_start().to_string();
        }

        let start_ms = if raw.start_ms > 0 {
            raw.start_ms
        } else {
            words.first().map(|w| w.start_ms).unwrap_or(0)
        };
        let end_ms = if raw.end_ms > start_ms {
            raw.end_ms
        } else {
            words
                .last()
                .map(|w| w.end_ms)
                .unwrap_or(start_ms + 2500)
        };

        let text = if !trimmed_text.is_empty() {
            trimmed_text
        } else {
            words
                .iter()
                .map(|w| w.text.as_str())
                .collect::<String>()
                .trim()
                .to_string()
        };

        lines.push(LyricLine {
            text,
            start_ms,
            end_ms,
            words,
        });
    }

    let word_lines_count = lines.iter().filter(|l| !l.words.is_empty()).count();
    if word_lines_count >= 3 {
        Some(lines)
    } else {
        None
    }
}

fn parse_lrc_lines(lrc: &str) -> Vec<LyricLine> {
    let mut entries: Vec<(i64, String)> = Vec::new();

    for raw_line in lrc.lines() {
        let mut timestamps = Vec::new();
        for caps in LRC_TS_RE.captures_iter(raw_line) {
            let mins: i64 = caps.get(1).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
            let secs: i64 = caps.get(2).and_then(|m| m.as_str().parse().ok()).unwrap_or(0);
            let frac_str = caps.get(3).map(|m| m.as_str()).unwrap_or("0");
            let ms: i64 = match frac_str.len() {
                1 => frac_str.parse::<i64>().unwrap_or(0) * 100,
                2 => frac_str.parse::<i64>().unwrap_or(0) * 10,
                3 => frac_str.parse::<i64>().unwrap_or(0),
                _ => 0,
            };
            timestamps.push(mins * 60_000 + secs * 1000 + ms);
        }

        if timestamps.is_empty() {
            continue;
        }

        let text = LRC_TS_RE.replace_all(raw_line, "").trim().to_string();
        if text.is_empty() {
            continue;
        }

        for ts in timestamps {
            entries.push((ts, text.clone()));
        }
    }

    entries.sort_by_key(|(ts, _)| *ts);

    let mut lines = Vec::with_capacity(entries.len());
    for i in 0..entries.len() {
        let (start_ms, ref text) = entries[i];
        let end_ms = if i + 1 < entries.len() {
            let next_start = entries[i + 1].0;
            if next_start > start_ms {
                next_start
            } else {
                start_ms + 4000
            }
        } else {
            start_ms + 4000
        };

        lines.push(LyricLine {
            text: text.clone(),
            start_ms,
            end_ms,
            words: Vec::new(),
        });
    }

    lines
}

async fn fetch_lrclib_get(
    http: &Client,
    title: &str,
    artist: &str,
    album: Option<&str>,
    duration_sec: Option<i64>,
) -> Option<LrclibResponse> {
    let mut url = format!(
        "https://lrclib.net/api/get?track_name={}&artist_name={}",
        urlencoding::encode(title),
        urlencoding::encode(artist)
    );
    if let Some(alb) = album {
        if !alb.trim().is_empty() {
            url.push_str(&format!("&album_name={}", urlencoding::encode(alb)));
        }
    }
    if let Some(dur) = duration_sec {
        if dur > 0 {
            url.push_str(&format!("&duration={dur}"));
        }
    }

    let resp = http
        .get(&url)
        .header("User-Agent", LRCLIB_UA)
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    resp.json::<LrclibResponse>().await.ok()
}

async fn fetch_lrclib_search(
    http: &Client,
    title: &str,
    artist: &str,
    duration_ms: i64,
) -> Option<LrclibResponse> {
    let url = format!(
        "https://lrclib.net/api/search?track_name={}&artist_name={}",
        urlencoding::encode(title),
        urlencoding::encode(artist)
    );

    let resp = http
        .get(&url)
        .header("User-Agent", LRCLIB_UA)
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let items: Vec<LrclibResponse> = resp.json().await.ok()?;
    let norm_title = normalize_text(title);
    let norm_artist = normalize_text(artist);
    let target_sec = duration_ms as f64 / 1000.0;

    items
        .into_iter()
        .map(|item| {
            let mut score = 0.0;
            if let Some(ref t) = item.track_name {
                score += token_jaccard(&norm_title, &normalize_text(t)) * 45.0;
            }
            if let Some(ref a) = item.artist_name {
                score += token_jaccard(&norm_artist, &normalize_text(a)) * 30.0;
            }
            if duration_ms > 0 {
                if let Some(d) = item.duration {
                    let diff = (d - target_sec).abs();
                    if diff <= 3.0 {
                        score += 20.0;
                    } else if diff <= 8.0 {
                        score += 10.0;
                    } else if diff > 25.0 {
                        score -= 25.0;
                    }
                }
            }
            if item.has_word_sync && item.lyricsfile.is_some() {
                score += 25.0;
            } else if item
                .synced_lyrics
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false)
            {
                score += 12.0;
            } else if item
                .plain_lyrics
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false)
            {
                score += 4.0;
            }
            (score, item)
        })
        .filter(|(s, _)| *s >= 30.0)
        .max_by(|(a, _), (b, _)| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal))
        .map(|(_, item)| item)
}

// ─── NetEase Cloud Music YRC Parser ───────────────────────────────────────────

fn is_credit_line(text: &str) -> bool {
    let lower = text.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return true;
    }
    for prefix in CREDIT_PREFIXES {
        if lower.contains(prefix) && (lower.contains(':') || lower.contains('：')) {
            return true;
        }
    }
    false
}

fn parse_netease_yrc(yrc: &str) -> Option<Vec<LyricLine>> {
    let mut lines = Vec::new();

    for raw in yrc.lines() {
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('{') {
            continue;
        }

        let Some(caps) = YRC_LINE_RE.captures(trimmed) else {
            continue;
        };

        let line_start: i64 = caps.get(1)?.as_str().parse().ok()?;
        let line_dur: i64 = caps.get(2)?.as_str().parse().ok()?;
        let rest = caps.get(3).map(|m| m.as_str()).unwrap_or("");

        let mut words = Vec::new();
        for wcap in YRC_WORD_RE.captures_iter(rest) {
            let w_start: i64 = wcap
                .get(1)
                .and_then(|m| m.as_str().parse().ok())
                .unwrap_or(line_start);
            let w_dur: i64 = wcap
                .get(2)
                .and_then(|m| m.as_str().parse().ok())
                .unwrap_or(200);
            let w_text = wcap.get(3).map(|m| m.as_str()).unwrap_or("");
            if w_text.is_empty() {
                continue;
            }
            words.push(LyricWord {
                text: w_text.to_string(),
                start_ms: w_start,
                end_ms: w_start + w_dur.max(50),
            });
        }

        if words.is_empty() {
            continue;
        }

        if let Some(first_w) = words.first_mut() {
            first_w.text = first_w.text.trim_start().to_string();
        }

        let full_text = words
            .iter()
            .map(|w| w.text.as_str())
            .collect::<String>()
            .trim()
            .to_string();

        if full_text.is_empty() || is_credit_line(&full_text) {
            continue;
        }

        lines.push(LyricLine {
            text: full_text,
            start_ms: line_start,
            end_ms: line_start + line_dur.max(200),
            words,
        });
    }

    if lines.len() > 4 {
        Some(lines)
    } else {
        None
    }
}

async fn fetch_netease_yrc(http: &Client, track: &Track) -> Option<Vec<LyricLine>> {
    let cleaned = clean_title(&track.title);
    let artist = primary_artist(&track.artist);
    let query = format!("{cleaned} {artist}");
    let body = format!("s={}&type=1&limit=5", urlencoding::encode(&query));

    let resp = http
        .post("https://music.163.com/api/search/get")
        .header("Referer", "https://music.163.com")
        .header("User-Agent", BROWSER_UA)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let search_json: Value = resp.json().await.ok()?;
    let songs = search_json.pointer("/result/songs")?.as_array()?;

    let norm_title = normalize_text(&cleaned);
    let norm_artist = normalize_text(&artist);

    let best_id = songs
        .iter()
        .filter_map(|song| {
            let id = song.get("id")?.as_i64()?;
            let name = song.get("name")?.as_str().unwrap_or("");
            let dur = song.get("duration").and_then(|d| d.as_i64()).unwrap_or(0);
            let artists_str = song
                .get("artists")
                .and_then(|a| a.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.get("name").and_then(|n| n.as_str()))
                        .collect::<Vec<_>>()
                        .join(" ")
                })
                .unwrap_or_default();

            let mut score = token_jaccard(&norm_title, &normalize_text(name)) * 55.0
                + token_jaccard(&norm_artist, &normalize_text(&artists_str)) * 30.0;

            if normalize_text(&artists_str).contains(&norm_artist) && !norm_artist.is_empty() {
                score += 12.0;
            }

            if track.duration_ms > 0 && dur > 0 {
                let diff_sec = (track.duration_ms - dur).abs() as f64 / 1000.0;
                if diff_sec <= 4.0 {
                    score += 20.0;
                } else if diff_sec <= 10.0 {
                    score += 10.0;
                } else if diff_sec > 25.0 {
                    score -= 30.0;
                }
            }

            if score >= 45.0 {
                Some((score, id))
            } else {
                None
            }
        })
        .max_by(|(a, _), (b, _)| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal))
        .map(|(_, id)| id)?;

    let lyric_url = format!(
        "https://music.163.com/api/song/lyric?id={best_id}&lv=1&yv=1&tv=1"
    );
    let lyr_resp = http
        .get(&lyric_url)
        .header("Referer", "https://music.163.com")
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
        .ok()?;

    if !lyr_resp.status().is_success() {
        return None;
    }

    let lyr_json: Value = lyr_resp.json().await.ok()?;
    let yrc_text = lyr_json.pointer("/yrc/lyric").and_then(|v| v.as_str())?;
    parse_netease_yrc(yrc_text)
}

// ─── Spotify Color-Lyrics API + Auto-Timed Fallback ──────────────────────────

async fn fetch_spotify_color_lyrics(
    db: &Database,
    http: &Client,
    spotify_id: &str,
    duration_ms: i64,
) -> Option<(Vec<LyricLine>, String)> {
    let sid = spotify_id.trim();
    if sid.is_empty() {
        return None;
    }
    let mut token = crate::spotify::ensure_fresh_spotify_token(db, http, false)
        .await
        .ok()?;
    let mut client_token = db
        .get_setting("spotify_client_token")
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty());

    let url = format!(
        "https://spclient.wg.spotify.com/color-lyrics/v2/track/{sid}?format=json&vocalRemoval=false&market=from_token"
    );

    let send_req = |tok: &str, ct: Option<&str>| {
        let mut req = http
            .get(&url)
            .bearer_auth(tok.trim())
            .header("app-platform", "WebPlayer")
            .header("User-Agent", BROWSER_UA)
            .header("Accept", "application/json");
        if let Some(c) = ct {
            req = req.header("client-token", c.trim());
        }
        req
    };

    let mut resp = send_req(&token, client_token.as_deref()).send().await.ok()?;
    if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
        tracing::warn!(
            "[Lyrics] Spotify color-lyrics for {} returned 401; refreshing token & retrying once",
            sid
        );
        if let Ok(fresh) = crate::spotify::ensure_fresh_spotify_token(db, http, true).await {
            token = fresh;
            client_token = db
                .get_setting("spotify_client_token")
                .ok()
                .flatten()
                .filter(|s| !s.trim().is_empty());
            resp = send_req(&token, client_token.as_deref()).send().await.ok()?;
        }
    }

    if !resp.status().is_success() {
        tracing::info!(
            "[Lyrics] Spotify color-lyrics for {} returned HTTP {}",
            sid,
            resp.status()
        );
        return None;
    }

    let data: Value = resp.json().await.ok()?;
    let sync_type = data
        .pointer("/lyrics/syncType")
        .and_then(|v| v.as_str())
        .unwrap_or("UNSYNCED");
    let raw_lines = data.pointer("/lyrics/lines")?.as_array()?;
    if raw_lines.is_empty() {
        return None;
    }

    let mut entries: Vec<(i64, String)> = Vec::new();
    for item in raw_lines {
        let words = item
            .get("words")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if words.is_empty() {
            continue;
        }
        let start_ms = item
            .get("startTimeMs")
            .and_then(|v| {
                v.as_i64()
                    .or_else(|| v.as_str().and_then(|s| s.parse::<i64>().ok()))
            })
            .unwrap_or(0);
        entries.push((start_ms, words));
    }

    if entries.is_empty() {
        return None;
    }

    let is_synced = sync_type.eq_ignore_ascii_case("LINE_SYNCED")
        && entries.iter().any(|(ts, _)| *ts > 0);

    let plain_text = entries
        .iter()
        .map(|(_, t)| t.as_str())
        .collect::<Vec<_>>()
        .join("\n");

    if is_synced {
        let mut lines = Vec::with_capacity(entries.len());
        for i in 0..entries.len() {
            let (start_ms, ref text) = entries[i];
            let end_ms = if i + 1 < entries.len() && entries[i + 1].0 > start_ms {
                entries[i + 1].0
            } else if duration_ms > start_ms {
                duration_ms
            } else {
                start_ms + 4000
            };
            lines.push(LyricLine {
                text: text.clone(),
                start_ms,
                end_ms,
                words: Vec::new(),
            });
        }
        Some((lines, plain_text))
    } else {
        let lines = auto_time_plain_lyrics(&plain_text, duration_ms);
        if lines.is_empty() {
            None
        } else {
            Some((lines, plain_text))
        }
    }
}

/// Distributes line timestamps proportionally across the track's duration (5% intro to 95% outro,
/// weighted by line character length) so plain lyrics still auto-scroll smoothly in sync.
fn auto_time_plain_lyrics(plain: &str, duration_ms: i64) -> Vec<LyricLine> {
    let raw_lines: Vec<String> = plain
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(ToString::to_string)
        .collect();
    if raw_lines.is_empty() {
        return Vec::new();
    }

    let effective_dur = if duration_ms > 10_000 {
        duration_ms as f64
    } else {
        (raw_lines.len() as f64 * 3500.0).max(60_000.0)
    };
    let intro_ms = effective_dur * 0.05;
    let span_ms = effective_dur * 0.90;

    let weights: Vec<f64> = raw_lines
        .iter()
        .map(|l| (l.chars().count().max(6)) as f64)
        .collect();
    let total_weight: f64 = weights.iter().sum::<f64>().max(1.0);

    let mut lines = Vec::with_capacity(raw_lines.len());
    let mut cursor = intro_ms;
    for (text, w) in raw_lines.into_iter().zip(weights.into_iter()) {
        let seg = span_ms * (w / total_weight);
        let start_ms = cursor.round() as i64;
        let end_ms = (cursor + seg).round() as i64;
        cursor += seg;
        lines.push(LyricLine {
            text,
            start_ms,
            end_ms: end_ms.max(start_ms + 800),
            words: Vec::new(),
        });
    }
    lines
}

// ─── Main Multi-Provider Lyrics Waterfall ─────────────────────────────────────

pub async fn get_lyrics(
    db: &Database,
    http: &Client,
    track: &Track,
    force_refresh: bool,
) -> Result<LyricsData, String> {
    if !force_refresh {
        if let Ok(Some(cached)) = db.get_lyrics(&track.id) {
            if cached.sync_type != "plain"
                && cached.sync_type != "none"
                && !cached.provider.ends_with("-auto-sync")
            {
                tracing::info!(
                    "[Lyrics] Cache hit for '{}' -> provider={} sync_type={} lines={}",
                    track.title,
                    cached.provider,
                    cached.sync_type,
                    cached.lines.len()
                );
                return Ok(cached);
            }
        }
    }

    let offset_ms = db.get_lyrics_offset(&track.id).unwrap_or(0);
    let cleaned = clean_title(&track.title);
    let artist = primary_artist(&track.artist);
    let dur_sec = if track.duration_ms > 0 {
        Some((track.duration_ms as f64 / 1000.0).round() as i64)
    } else {
        None
    };

    tracing::info!(
        "[Lyrics] Starting 3-tier synced waterfall for '{}' by '{}' (cleaned='{}', force={})",
        track.title,
        track.artist,
        cleaned,
        force_refresh
    );

    // Tier 1: Spotify Color-Lyrics API (official millisecond-synced lyrics when Spotify ID & token available)
    if let Some(ref sid) = track.spotify_id {
        if let Some((lines, plain_text)) =
            fetch_spotify_color_lyrics(db, http, sid, track.duration_ms).await
        {
            let data = LyricsData {
                track_id: track.id.clone(),
                provider: "spotify-color-lyrics".to_string(),
                sync_type: "line".to_string(),
                lines,
                plain_text,
                offset_ms,
            };
            let _ = db.save_lyrics(&data);
            tracing::info!(
                "[Lyrics] Hit Tier 1 (spotify-color-lyrics) for '{}' ({} lines)",
                track.title,
                data.lines.len()
            );
            return Ok(data);
        }
    }

    // Step 1: LRCLIB (/api/get exact, then cleaned /api/get, then /api/search)
    let mut lrclib_hit = fetch_lrclib_get(
        http,
        &track.title,
        &track.artist,
        if track.album.is_empty() {
            None
        } else {
            Some(&track.album)
        },
        dur_sec,
    )
    .await;

    let has_word_sync = |r: &Option<LrclibResponse>| {
        r.as_ref()
            .map(|x| x.has_word_sync && x.lyricsfile.is_some())
            .unwrap_or(false)
    };

    if !has_word_sync(&lrclib_hit) && (cleaned != track.title || artist != track.artist) {
        if let Some(alt) = fetch_lrclib_get(http, &cleaned, &artist, None, dur_sec).await {
            if alt.has_word_sync || lrclib_hit.is_none() {
                lrclib_hit = Some(alt);
            }
        }
    }

    if !has_word_sync(&lrclib_hit) {
        if let Some(searched) = fetch_lrclib_search(http, &cleaned, &artist, track.duration_ms).await
        {
            if (searched.has_word_sync && searched.lyricsfile.is_some()) || lrclib_hit.is_none() {
                lrclib_hit = Some(searched);
            }
        }
    }

    // Step 1a: LRCLIB word-synced YAML `lyricsfile`
    if let Some(ref lrc) = lrclib_hit {
        if lrc.has_word_sync {
            if let Some(ref yaml_str) = lrc.lyricsfile {
                if let Some(lines) = parse_lrclib_word_yaml(yaml_str) {
                    let plain_text = lrc.plain_lyrics.clone().unwrap_or_else(|| {
                        lines
                            .iter()
                            .map(|l| l.text.as_str())
                            .collect::<Vec<_>>()
                            .join("\n")
                    });
                    let data = LyricsData {
                        track_id: track.id.clone(),
                        provider: "lrclib-word".to_string(),
                        sync_type: "word".to_string(),
                        lines,
                        plain_text,
                        offset_ms,
                    };
                    let _ = db.save_lyrics(&data);
                    tracing::info!(
                        "[Lyrics] Hit Step 1 (lrclib-word) for '{}' ({} lines)",
                        track.title,
                        data.lines.len()
                    );
                    return Ok(data);
                }
            }
        }
    }

    // Step 2: NetEase Cloud Music YRC (word-synced!)
    if let Some(yrc_lines) = fetch_netease_yrc(http, track).await {
        let plain_text = yrc_lines
            .iter()
            .map(|l| l.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        let data = LyricsData {
            track_id: track.id.clone(),
            provider: "netease-yrc".to_string(),
            sync_type: "word".to_string(),
            lines: yrc_lines,
            plain_text,
            offset_ms,
        };
        let _ = db.save_lyrics(&data);
        tracing::info!(
            "[Lyrics] Hit Step 2 (netease-yrc) for '{}' ({} lines)",
            track.title,
            data.lines.len()
        );
        return Ok(data);
    }

    // Step 3: LRCLIB line-synced (.lrc)
    if let Some(ref lrc) = lrclib_hit {
        if let Some(ref synced) = lrc.synced_lyrics {
            let lines = parse_lrc_lines(synced);
            if !lines.is_empty() {
                let plain_text = lrc.plain_lyrics.clone().unwrap_or_else(|| {
                    lines
                        .iter()
                        .map(|l| l.text.as_str())
                        .collect::<Vec<_>>()
                        .join("\n")
                });
                let data = LyricsData {
                    track_id: track.id.clone(),
                    provider: "lrclib-line".to_string(),
                    sync_type: "line".to_string(),
                    lines,
                    plain_text,
                    offset_ms,
                };
                let _ = db.save_lyrics(&data);
                tracing::info!(
                    "[Lyrics] Hit Step 3 (lrclib-line) for '{}' ({} lines)",
                    track.title,
                    data.lines.len()
                );
                return Ok(data);
            }
        }
    }

    // Step 4: YouTube Music Lyrics (if ytm_video_id is known or matched)
    let ytm_vid = track.ytm_video_id.clone().or_else(|| {
        db.get_audio_match(&track.id)
            .ok()
            .flatten()
            .map(|m| m.ytm_video_id)
    });

    if let Some(vid) = ytm_vid {
        if let Ok(Some(ytm_text)) = ytm::ytm_lyrics(db, http, &vid).await {
            let lines = auto_time_plain_lyrics(&ytm_text, track.duration_ms);
            if !lines.is_empty() {
                let data = LyricsData {
                    track_id: track.id.clone(),
                    provider: "ytm-auto-sync".to_string(),
                    sync_type: "line".to_string(),
                    lines,
                    plain_text: ytm_text,
                    offset_ms,
                };
                let _ = db.save_lyrics(&data);
                tracing::info!(
                    "[Lyrics] Hit Tier 3 (ytm-auto-sync) for '{}' ({} lines)",
                    track.title,
                    data.lines.len()
                );
                return Ok(data);
            }
        }
    }

    // Step 5: LRCLIB plain -> Auto-Timed Synced Fallback / instrumental / none
    let data = if let Some(lrc) = lrclib_hit {
        if let Some(plain) = lrc.plain_lyrics.filter(|p| !p.trim().is_empty()) {
            let lines = auto_time_plain_lyrics(&plain, track.duration_ms);
            LyricsData {
                track_id: track.id.clone(),
                provider: "lrclib-auto-sync".to_string(),
                sync_type: "line".to_string(),
                lines,
                plain_text: plain,
                offset_ms,
            }
        } else if lrc.instrumental {
            LyricsData {
                track_id: track.id.clone(),
                provider: "lrclib".to_string(),
                sync_type: "instrumental".to_string(),
                lines: Vec::new(),
                plain_text: String::new(),
                offset_ms,
            }
        } else {
            LyricsData {
                track_id: track.id.clone(),
                provider: "none".to_string(),
                sync_type: "none".to_string(),
                lines: Vec::new(),
                plain_text: String::new(),
                offset_ms,
            }
        }
    } else {
        LyricsData {
            track_id: track.id.clone(),
            provider: "none".to_string(),
            sync_type: "none".to_string(),
            lines: Vec::new(),
            plain_text: String::new(),
            offset_ms,
        }
    };

    let _ = db.save_lyrics(&data);
    tracing::info!(
        "[Lyrics] Completed waterfall for '{}' -> provider={} sync_type={}",
        track.title,
        data.provider,
        data.sync_type
    );
    Ok(data)
}

// ─── Release Date Enricher (Spotify Embed + iTunes Search API) ────────────────

async fn fetch_spotify_embed_release_date(http: &Client, spotify_id: &str) -> Option<String> {
    let url = format!("https://open.spotify.com/embed/track/{spotify_id}");
    let html = http
        .get(&url)
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()?;

    let caps = NEXT_DATA_RE.captures(&html)?;
    let json_str = caps.get(1)?.as_str();
    let data: Value = serde_json::from_str(json_str).ok()?;
    let iso = data
        .pointer("/props/pageProps/state/data/entity/releaseDate/isoString")
        .and_then(|v| v.as_str())?;

    let date_prefix = iso.get(0..10)?;
    if is_full_iso_date(date_prefix) {
        Some(date_prefix.to_string())
    } else {
        None
    }
}

#[derive(Debug, Deserialize)]
struct ItunesSearchResp {
    #[serde(default)]
    results: Vec<ItunesSong>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ItunesSong {
    track_name: Option<String>,
    artist_name: Option<String>,
    release_date: Option<String>,
    track_time_millis: Option<i64>,
}

async fn fetch_itunes_release_date(http: &Client, track: &Track) -> Option<String> {
    let cleaned = clean_title(&track.title);
    let artist = primary_artist(&track.artist);
    let term = format!("{cleaned} {artist}");
    let url = format!(
        "https://itunes.apple.com/search?term={}&entity=song&limit=6",
        urlencoding::encode(&term)
    );

    let resp = http
        .get(&url)
        .header("User-Agent", BROWSER_UA)
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let parsed: ItunesSearchResp = resp.json().await.ok()?;
    let norm_title = normalize_text(&cleaned);
    let norm_artist = normalize_text(&artist);
    let orig_lower = track.title.to_ascii_lowercase();

    parsed
        .results
        .into_iter()
        .filter_map(|item| {
            let rel = item.release_date.as_deref()?.get(0..10)?;
            if !is_full_iso_date(rel) {
                return None;
            }
            let cand_title = item.track_name.as_deref().unwrap_or("");
            let cand_artist = item.artist_name.as_deref().unwrap_or("");
            let norm_ct = normalize_text(cand_title);
            let norm_ca = normalize_text(cand_artist);

            let mut score = token_jaccard(&norm_title, &norm_ct) * 50.0
                + token_jaccard(&norm_artist, &norm_ca) * 35.0;

            if norm_ct == norm_title {
                score += 18.0;
            }
            if !norm_artist.is_empty() && norm_ca.contains(&norm_artist) {
                score += 15.0;
            }

            if let (Some(cand_ms), true) = (item.track_time_millis, track.duration_ms > 0) {
                let diff_sec = (track.duration_ms - cand_ms).abs() as f64 / 1000.0;
                if diff_sec <= 4.0 {
                    score += 18.0;
                } else if diff_sec <= 10.0 {
                    score += 8.0;
                } else if diff_sec > 30.0 {
                    score -= 20.0;
                }
            }

            let cand_lower = cand_title.to_ascii_lowercase();
            for kw in VARIANT_KEYWORDS {
                if cand_lower.contains(kw) && !orig_lower.contains(kw) {
                    score -= 35.0;
                }
            }

            if score >= 45.0 {
                Some((score, rel.to_string()))
            } else {
                None
            }
        })
        .max_by(|(a, _), (b, _)| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal))
        .map(|(_, date)| date)
}

pub async fn enrich_release_date(
    db: &Database,
    http: &Client,
    track: &Track,
) -> Result<Option<String>, String> {
    // 1. Already has full YYYY-MM-DD
    if let Some(ref rd) = track.release_date {
        if is_full_iso_date(rd) {
            let _ = db.upsert_track(track);
            let _ = db.update_track_release_date(&track.id, rd);
            return Ok(Some(rd.clone()));
        }
    }

    // 2. Cached full YYYY-MM-DD in SQLite
    if let Ok(Some(db_track)) = db.get_track(&track.id) {
        if let Some(ref rd) = db_track.release_date {
            if is_full_iso_date(rd) {
                return Ok(Some(rd.clone()));
            }
        }
    }

    tracing::info!(
        "[Metadata] Enriching release date for '{}' by '{}'",
        track.title,
        track.artist
    );

    // 3. Spotify Embed if spotify_id is available
    if let Some(ref sid) = track.spotify_id {
        if !sid.is_empty() {
            if let Some(date) = fetch_spotify_embed_release_date(http, sid).await {
                let _ = db.upsert_track(track);
                let _ = db.update_track_release_date(&track.id, &date);
                tracing::info!(
                    "[Metadata] Enriched '{}' via Spotify Embed -> {}",
                    track.title,
                    date
                );
                return Ok(Some(date));
            }
        }
    }

    // 4. iTunes Search API
    if let Some(date) = fetch_itunes_release_date(http, track).await {
        let _ = db.upsert_track(track);
        let _ = db.update_track_release_date(&track.id, &date);
        tracing::info!(
            "[Metadata] Enriched '{}' via iTunes Search -> {}",
            track.title,
            date
        );
        return Ok(Some(date));
    }

    tracing::info!(
        "[Metadata] No exact release date found for '{}'; keeping {:?}",
        track.title,
        track.release_date
    );
    Ok(track.release_date.clone())
}
