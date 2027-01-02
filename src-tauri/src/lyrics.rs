use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Duration;

use aes_gcm::aead::Aead;
use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
use base64::Engine as _;
use once_cell::sync::Lazy;
use regex::Regex;
use reqwest::Client;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::audio_proxy::ProxyState;
use crate::db::Database;
use crate::models::{
    LyricLine, LyricWord, LyricsCandidate, LyricsData, LyricsTranslationResult, Track,
};
use crate::ytm;

const LRCLIB_UA: &str = "Aether/1.0.0 (https://github.com/aether-player)";
const AETHER_AI_UA: &str = "Aether/2.3.0 (Windows NT 10.0; Win64; x64)";
const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const DEFAULT_AI_BASE_URL: &str = "https://ai.elhadary.cfd/v1";
const MAX_AI_AUDIO_BYTES: usize = 25 * 1024 * 1024;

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

static LRC_WORD_TS_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>").expect("valid LRC word regex"));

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
            is_background: false,
            agent: None,
            translation: None,
            romanization: None,
        });
    }

    let word_lines_count = lines.iter().filter(|l| !l.words.is_empty()).count();
    if word_lines_count >= 3 {
        Some(lines)
    } else {
        None
    }
}

fn parse_ts_ms(mins_s: &str, secs_s: &str, frac_s: &str) -> i64 {
    let mins: i64 = mins_s.parse().unwrap_or(0);
    let secs: i64 = secs_s.parse().unwrap_or(0);
    let ms: i64 = match frac_s.len() {
        1 => frac_s.parse::<i64>().unwrap_or(0) * 100,
        2 => frac_s.parse::<i64>().unwrap_or(0) * 10,
        3 => frac_s.parse::<i64>().unwrap_or(0),
        _ => 0,
    };
    mins * 60_000 + secs * 1000 + ms
}

fn parse_lrc_prefix(raw: &str) -> (String, bool, Option<String>) {
    let trimmed = raw.trim();
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("bg:") {
        return (trimmed[3..].trim().to_string(), true, None);
    }
    if lower.starts_with("v1:") {
        return (trimmed[3..].trim().to_string(), false, Some("v1".to_string()));
    }
    if lower.starts_with("v2:") {
        return (trimmed[3..].trim().to_string(), false, Some("v2".to_string()));
    }
    if lower.starts_with("v1000:") {
        return (
            trimmed[6..].trim().to_string(),
            false,
            Some("v1000".to_string()),
        );
    }
    (trimmed.to_string(), false, None)
}

fn parse_inline_word_tags(raw: &str, line_end_ms: i64) -> (String, Vec<LyricWord>) {
    let matches: Vec<(usize, usize, i64)> = LRC_WORD_TS_RE
        .captures_iter(raw)
        .filter_map(|caps| {
            let full = caps.get(0)?;
            let mins = caps.get(1)?.as_str();
            let secs = caps.get(2)?.as_str();
            let frac = caps.get(3).map(|m| m.as_str()).unwrap_or("0");
            Some((full.start(), full.end(), parse_ts_ms(mins, secs, frac)))
        })
        .collect();

    if matches.is_empty() {
        return (raw.trim().to_string(), Vec::new());
    }

    let mut words = Vec::with_capacity(matches.len());
    for i in 0..matches.len() {
        let (_, end_idx, start_ms) = matches[i];
        let next_start_idx = if i + 1 < matches.len() {
            matches[i + 1].0
        } else {
            raw.len()
        };
        let word_text = raw[end_idx..next_start_idx].to_string();
        if word_text.trim().is_empty() {
            continue;
        }
        let char_count = word_text.trim().chars().count() as i64;
        let realistic_word_dur = (char_count * 120).clamp(350, 1200);
        let end_ms = if i + 1 < matches.len() && matches[i + 1].2 > start_ms {
            matches[i + 1].2
        } else if line_end_ms > start_ms {
            line_end_ms.min(start_ms + realistic_word_dur)
        } else {
            start_ms + realistic_word_dur
        };
        words.push(LyricWord {
            text: word_text,
            start_ms,
            end_ms,
        });
    }

    if let Some(first) = words.first_mut() {
        first.text = first.text.trim_start().to_string();
    }
    let clean_text = LRC_WORD_TS_RE.replace_all(raw, "").trim().to_string();
    (clean_text, words)
}

pub fn parse_lrc_lines(lrc: &str) -> Vec<LyricLine> {
    let mut entries: Vec<(i64, String, bool, Option<String>)> = Vec::new();

    for raw_line in lrc.lines() {
        let mut timestamps = Vec::new();
        for caps in LRC_TS_RE.captures_iter(raw_line) {
            let mins = caps.get(1).map(|m| m.as_str()).unwrap_or("0");
            let secs = caps.get(2).map(|m| m.as_str()).unwrap_or("0");
            let frac = caps.get(3).map(|m| m.as_str()).unwrap_or("0");
            timestamps.push(parse_ts_ms(mins, secs, frac));
        }

        if timestamps.is_empty() {
            continue;
        }

        let stripped = LRC_TS_RE.replace_all(raw_line, "");
        let (text, is_background, agent) = parse_lrc_prefix(&stripped);
        if text.is_empty() {
            continue;
        }

        for ts in timestamps {
            entries.push((ts, text.clone(), is_background, agent.clone()));
        }
    }

    entries.sort_by_key(|(ts, _, _, _)| *ts);

    let mut lines = Vec::with_capacity(entries.len());
    for i in 0..entries.len() {
        let (start_ms, ref raw_text, is_background, ref agent) = entries[i];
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

        let (text, words) = parse_inline_word_tags(raw_text, end_ms);
        if text.is_empty() {
            continue;
        }

        let effective_end_ms = if let Some(last_word) = words.last() {
            last_word.end_ms.max(start_ms + 300)
        } else {
            let word_count = text.split_whitespace().count() as i64;
            let char_count = text.chars().count() as i64;
            let est_vocal_ms = (word_count * 360).max(char_count * 75).clamp(700, 5200);
            let available_ms = if i + 1 < entries.len() && entries[i + 1].0 > start_ms + 380 {
                entries[i + 1].0 - start_ms - 80
            } else {
                est_vocal_ms
            };
            start_ms + available_ms.min(est_vocal_ms)
        };

        lines.push(LyricLine {
            text,
            start_ms,
            end_ms: effective_end_ms,
            words,
            is_background,
            agent: agent.clone(),
            translation: None,
            romanization: None,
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
            is_background: false,
            agent: None,
            translation: None,
            romanization: None,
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
        if let Ok(fresh) = crate::spotify::ensure_fresh_spotify_token_after_401(db, http, &token).await {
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
                is_background: false,
                agent: None,
                translation: None,
                romanization: None,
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
            is_background: false,
            agent: None,
            translation: None,
            romanization: None,
        });
    }
    lines
}

// ─── Local .lrc Sidecar & Pure-Rust ID3v2 SYLT/USLT Reader ───────────────────

fn id3_decode_text(encoding: u8, bytes: &[u8]) -> String {
    match encoding {
        0 => bytes.iter().map(|&b| b as char).collect(),
        1 => {
            if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
                let units: Vec<u16> = bytes[2..]
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .collect();
                String::from_utf16_lossy(&units)
            } else if bytes.len() >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF {
                let units: Vec<u16> = bytes[2..]
                    .chunks_exact(2)
                    .map(|c| u16::from_be_bytes([c[0], c[1]]))
                    .collect();
                String::from_utf16_lossy(&units)
            } else {
                let units: Vec<u16> = bytes
                    .chunks_exact(2)
                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                    .collect();
                String::from_utf16_lossy(&units)
            }
        }
        2 => {
            let units: Vec<u16> = bytes
                .chunks_exact(2)
                .map(|c| u16::from_be_bytes([c[0], c[1]]))
                .collect();
            String::from_utf16_lossy(&units)
        }
        _ => String::from_utf8_lossy(bytes).to_string(),
    }
}

fn id3_find_null_terminated(encoding: u8, data: &[u8]) -> Option<(&[u8], usize)> {
    if encoding == 1 || encoding == 2 {
        let mut i = 0usize;
        while i + 1 < data.len() {
            if data[i] == 0 && data[i + 1] == 0 {
                return Some((&data[..i], i + 2));
            }
            i += 2;
        }
        None
    } else {
        let pos = data.iter().position(|&b| b == 0)?;
        Some((&data[..pos], pos + 1))
    }
}

fn parse_id3_lyrics_from_file(path: &Path) -> (Option<Vec<LyricLine>>, Option<String>) {
    let ext_ok = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("mp3"))
        .unwrap_or(false);
    if !ext_ok {
        return (None, None);
    }
    let Ok(file_bytes) = std::fs::read(path) else {
        return (None, None);
    };
    if file_bytes.len() < 10 || &file_bytes[0..3] != b"ID3" {
        return (None, None);
    }
    let version = file_bytes[3];
    if version != 3 && version != 4 {
        return (None, None);
    }
    let flags = file_bytes[5];
    let tag_size = (((file_bytes[6] as usize) & 0x7F) << 21)
        | (((file_bytes[7] as usize) & 0x7F) << 14)
        | (((file_bytes[8] as usize) & 0x7F) << 7)
        | ((file_bytes[9] as usize) & 0x7F);
    let tag_end = (10 + tag_size).min(file_bytes.len());
    let mut pos = 10usize;

    // Skip extended header if present
    if (flags & 0x40) != 0 && pos + 4 <= tag_end {
        let ext_size = if version == 4 {
            (((file_bytes[pos] as usize) & 0x7F) << 21)
                | (((file_bytes[pos + 1] as usize) & 0x7F) << 14)
                | (((file_bytes[pos + 2] as usize) & 0x7F) << 7)
                | ((file_bytes[pos + 3] as usize) & 0x7F)
        } else {
            u32::from_be_bytes([
                file_bytes[pos],
                file_bytes[pos + 1],
                file_bytes[pos + 2],
                file_bytes[pos + 3],
            ]) as usize
                + 4
        };
        pos = pos.saturating_add(ext_size);
    }

    let mut sylt_lines: Option<Vec<LyricLine>> = None;
    let mut uslt_text: Option<String> = None;

    while pos + 10 <= tag_end {
        let frame_id = &file_bytes[pos..pos + 4];
        if frame_id == [0, 0, 0, 0] {
            break;
        }
        let frame_size = if version == 4 {
            (((file_bytes[pos + 4] as usize) & 0x7F) << 21)
                | (((file_bytes[pos + 5] as usize) & 0x7F) << 14)
                | (((file_bytes[pos + 6] as usize) & 0x7F) << 7)
                | ((file_bytes[pos + 7] as usize) & 0x7F)
        } else {
            u32::from_be_bytes([
                file_bytes[pos + 4],
                file_bytes[pos + 5],
                file_bytes[pos + 6],
                file_bytes[pos + 7],
            ]) as usize
        };
        if frame_size == 0 || pos + 10 + frame_size > tag_end {
            break;
        }
        let payload = &file_bytes[pos + 10..pos + 10 + frame_size];
        pos += 10 + frame_size;

        if frame_id == b"SYLT" && sylt_lines.is_none() && payload.len() > 6 {
            let encoding = payload[0];
            let time_format = payload[4]; // 2 = milliseconds
            if time_format == 2 {
                let rest = &payload[6..];
                if let Some((_, desc_end)) = id3_find_null_terminated(encoding, rest) {
                    let mut cursor = &rest[desc_end..];
                    let mut entries: Vec<(i64, String)> = Vec::new();
                    while let Some((text_bytes, after_null)) = id3_find_null_terminated(encoding, cursor) {
                        if after_null + 4 > cursor.len() {
                            break;
                        }
                        let ts = u32::from_be_bytes([
                            cursor[after_null],
                            cursor[after_null + 1],
                            cursor[after_null + 2],
                            cursor[after_null + 3],
                        ]) as i64;
                        let text = id3_decode_text(encoding, text_bytes).trim().to_string();
                        if !text.is_empty() {
                            entries.push((ts, text));
                        }
                        cursor = &cursor[after_null + 4..];
                    }
                    if !entries.is_empty() {
                        entries.sort_by_key(|(ts, _)| *ts);
                        let mut lines = Vec::with_capacity(entries.len());
                        for i in 0..entries.len() {
                            let (start_ms, ref text) = entries[i];
                            let end_ms = if i + 1 < entries.len() && entries[i + 1].0 > start_ms {
                                entries[i + 1].0
                            } else {
                                start_ms + 4000
                            };
                            lines.push(LyricLine {
                                text: text.clone(),
                                start_ms,
                                end_ms,
                                words: Vec::new(),
                                is_background: false,
                                agent: None,
                                translation: None,
                                romanization: None,
                            });
                        }
                        sylt_lines = Some(lines);
                    }
                }
            }
        } else if frame_id == b"USLT" && uslt_text.is_none() && payload.len() > 4 {
            let encoding = payload[0];
            let rest = &payload[4..];
            if let Some((_, desc_end)) = id3_find_null_terminated(encoding, rest) {
                let text = id3_decode_text(encoding, &rest[desc_end..]).trim().to_string();
                if !text.is_empty() {
                    uslt_text = Some(text);
                }
            }
        }
    }

    (sylt_lines, uslt_text)
}

fn local_track_path(track: &Track) -> Option<PathBuf> {
    if track.source == "local" || track.id.starts_with("local:") {
        let raw = track.id.strip_prefix("local:").unwrap_or(&track.id).trim();
        if !raw.is_empty() {
            let p = PathBuf::from(raw);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn read_local_synced_lyrics(track: &Track) -> Option<(String, String, Vec<LyricLine>, String)> {
    let audio_path = local_track_path(track)?;

    // 1. Sidecar .lrc file in same folder with same stem
    let lrc_path = audio_path.with_extension("lrc");
    if lrc_path.is_file() {
        if let Ok(bytes) = std::fs::read(&lrc_path) {
            let content = String::from_utf8_lossy(&bytes).to_string();
            let lines = parse_lrc_lines(&content);
            if !lines.is_empty() {
                let sync_type = if lines.iter().any(|l| !l.words.is_empty()) {
                    "word"
                } else {
                    "line"
                };
                let plain = lines
                    .iter()
                    .map(|l| l.text.as_str())
                    .collect::<Vec<_>>()
                    .join("\n");
                return Some((
                    "local-lrc".to_string(),
                    sync_type.to_string(),
                    lines,
                    plain,
                ));
            }
        }
    }

    // 2. Embedded ID3v2 SYLT
    let (sylt, _) = parse_id3_lyrics_from_file(&audio_path);
    if let Some(lines) = sylt {
        if !lines.is_empty() {
            let plain = lines
                .iter()
                .map(|l| l.text.as_str())
                .collect::<Vec<_>>()
                .join("\n");
            return Some((
                "local-id3".to_string(),
                "line".to_string(),
                lines,
                plain,
            ));
        }
    }

    None
}

fn read_local_plain_lyrics(track: &Track) -> Option<String> {
    let audio_path = local_track_path(track)?;
    let (_, uslt) = parse_id3_lyrics_from_file(&audio_path);
    uslt
}

// ─── LyricsPlus (Apple Music / Musixmatch Word-Synced) ────────────────────────

async fn fetch_lyricsplus(
    http: &Client,
    track: &Track,
) -> Option<(String, String, Vec<LyricLine>, String)> {
    let cleaned = clean_title(&track.title);
    let artist = primary_artist(&track.artist);
    let mut url = format!(
        "https://lyricsplus.prjktla.workers.dev/v2/lyrics/get?title={}&artist={}",
        urlencoding::encode(&cleaned),
        urlencoding::encode(&artist)
    );
    if !track.album.trim().is_empty() {
        url.push_str(&format!("&album={}", urlencoding::encode(&track.album)));
    }
    if track.duration_ms > 0 {
        let dur_sec = (track.duration_ms as f64 / 1000.0).round() as i64;
        url.push_str(&format!("&duration={dur_sec}"));
    }

    let resp = http
        .get(&url)
        .header("User-Agent", BROWSER_UA)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .ok()?;

    if !resp.status().is_success() {
        return None;
    }

    let data: Value = resp.json().await.ok()?;
    let raw_lines = data.get("lyrics").and_then(|v| v.as_array())?;
    if raw_lines.is_empty() {
        return None;
    }

    let mut lines = Vec::with_capacity(raw_lines.len());
    for item in raw_lines {
        let text = item
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        let start_ms = item.get("time").and_then(|v| v.as_i64()).unwrap_or(0);
        let dur_ms = item.get("duration").and_then(|v| v.as_i64()).unwrap_or(0);
        let is_background = item
            .get("isBackground")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let agent = item
            .pointer("/element/singer")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());

        let mut words = Vec::new();
        if let Some(syllabus) = item.get("syllabus").and_then(|v| v.as_array()) {
            for w in syllabus {
                let w_text = w.get("text").and_then(|v| v.as_str()).unwrap_or("");
                if w_text.is_empty() {
                    continue;
                }
                let w_start = w.get("time").and_then(|v| v.as_i64()).unwrap_or(start_ms);
                let w_dur = w.get("duration").and_then(|v| v.as_i64()).unwrap_or(200);
                words.push(LyricWord {
                    text: w_text.to_string(),
                    start_ms: w_start,
                    end_ms: w_start + w_dur.max(50),
                });
            }
        }

        let resolved_text = if !text.is_empty() {
            text
        } else {
            words
                .iter()
                .map(|w| w.text.as_str())
                .collect::<String>()
                .trim()
                .to_string()
        };
        if resolved_text.is_empty() {
            continue;
        }

        let end_ms = if dur_ms > 0 {
            start_ms + dur_ms
        } else {
            words
                .last()
                .map(|w| w.end_ms)
                .unwrap_or(start_ms + 3000)
        };

        lines.push(LyricLine {
            text: resolved_text,
            start_ms,
            end_ms: end_ms.max(start_ms + 200),
            words,
            is_background,
            agent,
            translation: None,
            romanization: None,
        });
    }

    if lines.len() < 3 {
        return None;
    }

    let word_count = lines.iter().filter(|l| !l.words.is_empty()).count();
    let (provider, sync_type) = if word_count >= 3 {
        ("lyricsplus-word".to_string(), "word".to_string())
    } else {
        ("lyricsplus-line".to_string(), "line".to_string())
    };
    let plain_text = lines
        .iter()
        .map(|l| l.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");

    Some((provider, sync_type, lines, plain_text))
}

// ─── Kugou Synced Lyrics ──────────────────────────────────────────────────────

async fn fetch_kugou_synced(
    http: &Client,
    track: &Track,
) -> Option<(Vec<LyricLine>, String, String, String, Option<i64>)> {
    let cleaned = clean_title(&track.title);
    let artist = primary_artist(&track.artist);
    let keyword = format!("{cleaned} {artist}");
    let mut search_url = format!(
        "https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword={}",
        urlencoding::encode(&keyword)
    );
    if track.duration_ms > 0 {
        search_url.push_str(&format!("&duration={}", track.duration_ms));
    }

    let resp = http
        .get(&search_url)
        .header("User-Agent", BROWSER_UA)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }

    let json: Value = resp.json().await.ok()?;
    let candidates = json.get("candidates").and_then(|v| v.as_array())?;

    let norm_title = normalize_text(&cleaned);
    let norm_artist = normalize_text(&artist);

    let best = candidates
        .iter()
        .filter_map(|c| {
            let id = c.get("id")?.as_str()?.to_string();
            let accesskey = c.get("accesskey")?.as_str()?.to_string();
            let song = c.get("song").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let singer = c.get("singer").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dur = c.get("duration").and_then(|v| v.as_i64());

            if track.duration_ms > 0 {
                if let Some(d) = dur {
                    if (track.duration_ms - d).abs() > 12_000 {
                        return None;
                    }
                }
            }

            let mut score = token_jaccard(&norm_title, &normalize_text(&song)) * 55.0
                + token_jaccard(&norm_artist, &normalize_text(&singer)) * 35.0;
            if !norm_artist.is_empty() && normalize_text(&singer).contains(&norm_artist) {
                score += 12.0;
            }
            if score >= 45.0 {
                Some((score, id, accesskey, song, singer, dur))
            } else {
                None
            }
        })
        .max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal))?;

    let (_, id, accesskey, song, singer, dur) = best;
    let dl_url = format!(
        "https://lyrics.kugou.com/download?ver=1&client=pc&id={}&accesskey={}&fmt=lrc&charset=utf8",
        urlencoding::encode(&id),
        urlencoding::encode(&accesskey)
    );
    let dl_resp = http
        .get(&dl_url)
        .header("User-Agent", BROWSER_UA)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .ok()?;
    if !dl_resp.status().is_success() {
        return None;
    }
    let dl_json: Value = dl_resp.json().await.ok()?;
    let b64 = dl_json.get("content").and_then(|v| v.as_str())?;
    let decoded = base64::engine::general_purpose::STANDARD.decode(b64.trim()).ok()?;
    let lrc_text = String::from_utf8(decoded).ok()?;
    let lines = parse_lrc_lines(&lrc_text);
    if lines.len() < 3 {
        return None;
    }
    let plain = lines
        .iter()
        .map(|l| l.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    Some((lines, plain, song, singer, dur))
}

// ─── Main Multi-Provider Lyrics Waterfall ─────────────────────────────────────

pub async fn get_lyrics(
    db: &Database,
    http: &Client,
    track: &Track,
    force_refresh: bool,
) -> Result<LyricsData, String> {
    // 1. SQLite cache hit (is_custom == 1 or real synced lyrics when !force_refresh)
    if !force_refresh {
        if let Ok(Some((cached, is_custom))) = db.get_lyrics_with_custom(&track.id) {
            if is_custom
                || (cached.sync_type != "plain"
                    && cached.sync_type != "none"
                    && !cached.provider.ends_with("-auto-sync"))
            {
                tracing::info!(
                    "[Lyrics] Cache hit for '{}' -> provider={} sync_type={} is_custom={} lines={}",
                    track.title,
                    cached.provider,
                    cached.sync_type,
                    is_custom,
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
        "[Lyrics] Starting multi-provider waterfall for '{}' by '{}' (cleaned='{}', force={})",
        track.title,
        track.artist,
        cleaned,
        force_refresh
    );

    // 2. Local .lrc sidecar / ID3 SYLT (highest priority for local files)
    if track.source == "local" || track.id.starts_with("local:") {
        if let Some((provider, sync_type, lines, plain_text)) = read_local_synced_lyrics(track) {
            let data = LyricsData {
                track_id: track.id.clone(),
                provider,
                sync_type,
                lines,
                plain_text,
                offset_ms,
                is_custom: false,
            };
            let _ = db.save_lyrics(&data);
            tracing::info!(
                "[Lyrics] Hit local synced ({}) for '{}' ({} lines)",
                data.provider,
                track.title,
                data.lines.len()
            );
            return Ok(data);
        }
    }

    // 3. Spotify Color-Lyrics API (when spotify_id present)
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
                is_custom: false,
            };
            let _ = db.save_lyrics(&data);
            tracing::info!(
                "[Lyrics] Hit spotify-color-lyrics for '{}' ({} lines)",
                track.title,
                data.lines.len()
            );
            return Ok(data);
        }
    }

    // 4. LRCLIB (/api/get exact, then cleaned /api/get, then /api/search)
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

    // 4a. LRCLIB word-synced YAML `lyricsfile`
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
                        is_custom: false,
                    };
                    let _ = db.save_lyrics(&data);
                    tracing::info!(
                        "[Lyrics] Hit lrclib-word for '{}' ({} lines)",
                        track.title,
                        data.lines.len()
                    );
                    return Ok(data);
                }
            }
        }
    }

    // 5. LyricsPlus (Apple Music / Musixmatch word/line synced)
    if let Some((provider, sync_type, lines, plain_text)) = fetch_lyricsplus(http, track).await {
        let data = LyricsData {
            track_id: track.id.clone(),
            provider,
            sync_type,
            lines,
            plain_text,
            offset_ms,
            is_custom: false,
        };
        let _ = db.save_lyrics(&data);
        tracing::info!(
            "[Lyrics] Hit {} for '{}' ({} lines)",
            data.provider,
            track.title,
            data.lines.len()
        );
        return Ok(data);
    }

    // 6. NetEase Cloud Music YRC (word-synced!)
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
            is_custom: false,
        };
        let _ = db.save_lyrics(&data);
        tracing::info!(
            "[Lyrics] Hit netease-yrc for '{}' ({} lines)",
            track.title,
            data.lines.len()
        );
        return Ok(data);
    }

    // 7. LRCLIB line-synced (.lrc)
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
                    is_custom: false,
                };
                let _ = db.save_lyrics(&data);
                tracing::info!(
                    "[Lyrics] Hit lrclib-line for '{}' ({} lines)",
                    track.title,
                    data.lines.len()
                );
                return Ok(data);
            }
        }
    }

    // 8. Kugou synced (.lrc)
    if let Some((lines, plain_text, _, _, _)) = fetch_kugou_synced(http, track).await {
        let data = LyricsData {
            track_id: track.id.clone(),
            provider: "kugou-line".to_string(),
            sync_type: "line".to_string(),
            lines,
            plain_text,
            offset_ms,
            is_custom: false,
        };
        let _ = db.save_lyrics(&data);
        tracing::info!(
            "[Lyrics] Hit kugou-line for '{}' ({} lines)",
            track.title,
            data.lines.len()
        );
        return Ok(data);
    }

    // 9a. Local ID3 USLT plain fallback
    if track.source == "local" || track.id.starts_with("local:") {
        if let Some(plain_text) = read_local_plain_lyrics(track) {
            let data = LyricsData {
                track_id: track.id.clone(),
                provider: "local-id3".to_string(),
                sync_type: "plain".to_string(),
                lines: Vec::new(),
                plain_text,
                offset_ms,
                is_custom: false,
            };
            let _ = db.save_lyrics(&data);
            return Ok(data);
        }
    }

    // 9b. YouTube Music Lyrics (if ytm_video_id is known or matched)
    let ytm_vid = track.ytm_video_id.clone().or_else(|| {
        db.get_audio_match(&track.id)
            .ok()
            .flatten()
            .map(|m| m.ytm_video_id)
    });

    if let Some(vid) = ytm_vid {
        if let Ok(Some(ytm_text)) = ytm::ytm_lyrics(db, http, &vid).await {
            if !ytm_text.trim().is_empty() {
                let data = LyricsData {
                    track_id: track.id.clone(),
                    provider: "ytm-plain".to_string(),
                    sync_type: "plain".to_string(),
                    lines: Vec::new(),
                    plain_text: ytm_text,
                    offset_ms,
                    is_custom: false,
                };
                let _ = db.save_lyrics(&data);
                tracing::info!("[Lyrics] Hit ytm-plain for '{}'", track.title);
                return Ok(data);
            }
        }
    }

    // 9c. LRCLIB plain / instrumental / none
    let data = if let Some(lrc) = lrclib_hit {
        if let Some(plain) = lrc.plain_lyrics.filter(|p| !p.trim().is_empty()) {
            LyricsData {
                track_id: track.id.clone(),
                provider: "lrclib-plain".to_string(),
                sync_type: "plain".to_string(),
                lines: Vec::new(),
                plain_text: plain,
                offset_ms,
                is_custom: false,
            }
        } else if lrc.instrumental {
            LyricsData {
                track_id: track.id.clone(),
                provider: "lrclib".to_string(),
                sync_type: "instrumental".to_string(),
                lines: Vec::new(),
                plain_text: String::new(),
                offset_ms,
                is_custom: false,
            }
        } else {
            LyricsData {
                track_id: track.id.clone(),
                provider: "none".to_string(),
                sync_type: "none".to_string(),
                lines: Vec::new(),
                plain_text: String::new(),
                offset_ms,
                is_custom: false,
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
            is_custom: false,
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

// ─── Runtime AI API Key Resolution (AES-256-GCM + Fallbacks) ──────────────────

fn decrypt_local_gcm_key(encrypted: &str, antigravity_dir: &Path) -> Result<String, String> {
    let b64_payload = encrypted
        .strip_prefix("local-gcm:")
        .ok_or_else(|| "Missing local-gcm: prefix".to_string())?;
    let raw = base64::engine::general_purpose::STANDARD
        .decode(b64_payload.trim())
        .map_err(|e| format!("Failed to decode local-gcm base64: {e}"))?;
    if raw.len() < 28 {
        return Err("Truncated local-gcm ciphertext".to_string());
    }
    let key_path = antigravity_dir.join(".model-credentials-key");
    let key_bytes = std::fs::read(&key_path)
        .map_err(|e| format!("Failed to read {}: {e}", key_path.display()))?;
    if key_bytes.len() != 32 {
        return Err("Invalid .model-credentials-key length (expected 32 bytes)".to_string());
    }

    let cipher = Aes256Gcm::new_from_slice(&key_bytes)
        .map_err(|e| format!("Failed to init AES-256-GCM cipher: {e}"))?;
    let nonce = Nonce::from_slice(&raw[0..12]);
    // custom_models.json layout: iv[0..12] || auth_tag[12..28] || ciphertext[28..]
    // aes-gcm crate expects: ciphertext || auth_tag
    let mut ct_and_tag = Vec::with_capacity(raw.len() - 12);
    ct_and_tag.extend_from_slice(&raw[28..]);
    ct_and_tag.extend_from_slice(&raw[12..28]);

    let plain = cipher
        .decrypt(nonce, ct_and_tag.as_slice())
        .map_err(|e| format!("AES-256-GCM decryption failed: {e}"))?;
    String::from_utf8(plain).map_err(|e| format!("Decrypted key is not valid UTF-8: {e}"))?
        .trim()
        .to_string()
        .pipe_non_empty()
}

trait PipeNonEmpty {
    fn pipe_non_empty(self) -> Result<String, String>;
}

impl PipeNonEmpty for String {
    fn pipe_non_empty(self) -> Result<String, String> {
        if self.is_empty() {
            Err("Decrypted API key is empty".to_string())
        } else {
            Ok(self)
        }
    }
}

pub fn resolve_ai_api_key(db: &Database) -> Result<(String, String), String> {
    let base_url = db
        .get_setting("ai_base_url")
        .ok()
        .flatten()
        .map(|s| {
            s.trim()
                .trim_end_matches('/')
                .trim_end_matches("/chat/completions")
                .trim_end_matches('/')
                .to_string()
        })
        .filter(|s| !s.is_empty())
        .or_else(|| {
            std::env::var("AETHER_AI_BASE_URL")
                .ok()
                .map(|s| {
                    s.trim()
                        .trim_end_matches('/')
                        .trim_end_matches("/chat/completions")
                        .trim_end_matches('/')
                        .to_string()
                })
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_else(|| DEFAULT_AI_BASE_URL.to_string());

    let host_needle = base_url
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .split('/')
        .next()
        .unwrap_or("ai.elhadary.cfd")
        .to_ascii_lowercase();

    // Primary: %USERPROFILE%\.gemini\antigravity\custom_models.json
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let ag_dir = PathBuf::from(home).join(".gemini").join("antigravity");
        let cfg_path = ag_dir.join("custom_models.json");
        if let Ok(raw_json) = std::fs::read_to_string(&cfg_path) {
            if let Ok(parsed) = serde_json::from_str::<Value>(&raw_json) {
                let models_arr = parsed
                    .get("models")
                    .and_then(|v| v.as_array())
                    .or_else(|| parsed.as_array());
                if let Some(models) = models_arr {
                    for entry in models {
                        let api_url = entry
                            .get("apiUrl")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_ascii_lowercase();
                        if !api_url.contains(&host_needle) && !api_url.contains("ai.elhadary.cfd") {
                            continue;
                        }
                        if let Some(raw_key) = entry.get("apiKey").and_then(|v| v.as_str()) {
                            let trimmed = raw_key.trim();
                            if trimmed.starts_with("local-gcm:") {
                                match decrypt_local_gcm_key(trimmed, &ag_dir) {
                                    Ok(key) => return Ok((base_url, key)),
                                    Err(e) => {
                                        tracing::warn!("[LyricsAI] Failed to decrypt custom_models.json key: {e}");
                                    }
                                }
                            } else if !trimmed.is_empty()
                                && trimmed != "none"
                                && !trimmed.starts_with("enc:")
                            {
                                return Ok((base_url, trimmed.to_string()));
                            }
                        }
                    }
                }
            }
        }
    }

    // Fallback 1: SQLite settings `ai_api_key`
    if let Ok(Some(saved)) = db.get_setting("ai_api_key") {
        let trimmed = saved.trim();
        if !trimmed.is_empty() {
            return Ok((base_url, trimmed.to_string()));
        }
    }

    // Fallback 2: Environment variables
    for env_key in ["AETHER_AI_API_KEY", "OPENAI_API_KEY"] {
        if let Ok(val) = std::env::var(env_key) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Ok((base_url, trimmed.to_string()));
            }
        }
    }

    Err("AI API key not configured (checked custom_models.json, Settings, and env).".to_string())
}

// ─── AI Transcription & Auto-Sync (gemini-helium / gemini-3.8-flash) ──────────

fn strip_code_fences(raw: &str) -> String {
    let trimmed = raw.trim();
    if !trimmed.starts_with("```") {
        return trimmed.to_string();
    }
    let mut lines: Vec<&str> = trimmed.lines().collect();
    if !lines.is_empty() && lines[0].trim_start().starts_with("```") {
        lines.remove(0);
    }
    if !lines.is_empty() && lines[lines.len() - 1].trim() == "```" {
        lines.pop();
    }
    lines.join("\n").trim().to_string()
}

fn audio_format_from_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp3") => "mp3",
        Some("webm") => "webm",
        Some("ogg") | Some("opus") => "ogg",
        Some("wav") => "wav",
        Some("flac") => "flac",
        _ => "m4a",
    }
}

fn audio_mime_from_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp3") => "audio/mpeg",
        Some("webm") => "audio/webm",
        Some("ogg") | Some("opus") => "audio/ogg",
        Some("wav") => "audio/wav",
        Some("flac") => "audio/flac",
        _ => "audio/mp4",
    }
}

#[derive(Debug, Deserialize)]
struct TranscribeVerboseResponse {
    #[serde(default)]
    words: Vec<TranscribeWord>,
}

#[derive(Debug, Deserialize)]
struct TranscribeWord {
    #[serde(default)]
    word: String,
    #[serde(default)]
    start: f64,
    #[serde(default)]
    end: f64,
}

struct NormalizedWord {
    text: String,
    start_ms: i64,
    end_ms: i64,
}

fn flush_word_line(buf: &mut Vec<NormalizedWord>, out: &mut Vec<LyricLine>) {
    if buf.is_empty() {
        return;
    }
    let start_ms = buf.first().map(|w| w.start_ms).unwrap_or(0);
    let end_ms = buf.last().map(|w| w.end_ms).unwrap_or(start_ms + 50);
    let text = buf
        .iter()
        .map(|w| w.text.as_str())
        .collect::<Vec<_>>()
        .join(" ");
    let last_idx = buf.len() - 1;
    let words: Vec<LyricWord> = buf
        .drain(..)
        .enumerate()
        .map(|(i, w)| LyricWord {
            text: if i < last_idx {
                format!("{} ", w.text)
            } else {
                w.text
            },
            start_ms: w.start_ms,
            end_ms: w.end_ms,
        })
        .collect();
    out.push(LyricLine {
        text,
        start_ms,
        end_ms,
        words,
        is_background: false,
        agent: None,
        translation: None,
        romanization: None,
    });
}

fn group_transcribed_words_into_lines(words: Vec<TranscribeWord>) -> Vec<LyricLine> {
    let mut out = Vec::new();
    let mut current: Vec<NormalizedWord> = Vec::new();

    for raw in words {
        let trimmed = raw.word.trim();
        if trimmed.is_empty() {
            continue;
        }
        let start_ms = (raw.start.max(0.0) * 1000.0).round() as i64;
        let end_ms = ((raw.end.max(0.0) * 1000.0).round() as i64).max(start_ms + 50);

        if let Some(prev) = current.last() {
            let pause_ms = start_ms - prev.end_ms;
            let prev_has_clause_punct = prev.text.ends_with(',')
                || prev.text.ends_with('，')
                || prev.text.ends_with(';')
                || prev.text.ends_with('；');
            if pause_ms > 600 || current.len() >= 10 || (current.len() >= 5 && prev_has_clause_punct)
            {
                flush_word_line(&mut current, &mut out);
            }
        }

        let ends_sentence = trimmed.ends_with('.')
            || trimmed.ends_with('!')
            || trimmed.ends_with('?')
            || trimmed.ends_with('。')
            || trimmed.ends_with('！')
            || trimmed.ends_with('？');

        current.push(NormalizedWord {
            text: trimmed.to_string(),
            start_ms,
            end_ms,
        });

        if ends_sentence {
            flush_word_line(&mut current, &mut out);
        }
    }

    flush_word_line(&mut current, &mut out);
    out
}

#[derive(Debug, Deserialize)]
struct HybridCleanupResponse {
    lines: Vec<String>,
}

fn remap_line_words(line: &LyricLine, corrected_text: &str) -> LyricLine {
    let trimmed = corrected_text.trim();
    if trimmed.is_empty() {
        return line.clone();
    }
    let new_tokens: Vec<&str> = trimmed.split_whitespace().collect();
    if new_tokens.is_empty() {
        return line.clone();
    }

    let last_idx = new_tokens.len() - 1;
    let new_words: Vec<LyricWord> = if new_tokens.len() == line.words.len() {
        new_tokens
            .iter()
            .enumerate()
            .map(|(i, tok)| {
                let orig = &line.words[i];
                LyricWord {
                    text: if i < last_idx {
                        format!("{tok} ")
                    } else {
                        (*tok).to_string()
                    },
                    start_ms: orig.start_ms,
                    end_ms: orig.end_ms,
                }
            })
            .collect()
    } else {
        let span_start = line
            .words
            .first()
            .map(|w| w.start_ms)
            .unwrap_or(line.start_ms);
        let raw_span_end = line
            .words
            .last()
            .map(|w| w.end_ms)
            .unwrap_or(line.end_ms);
        let min_span = (new_tokens.len() as i64) * 50;
        let span_end = raw_span_end.max(span_start + min_span);
        let total_dur = (span_end - span_start) as f64;

        let weights: Vec<usize> = new_tokens
            .iter()
            .map(|tok| tok.chars().count().max(1))
            .collect();
        let total_weight: f64 = weights.iter().sum::<usize>().max(1) as f64;

        let mut cursor_weight = 0usize;
        let mut out = Vec::with_capacity(new_tokens.len());
        let mut prev_end = span_start;

        for (i, tok) in new_tokens.iter().enumerate() {
            let w_start = if i == 0 { span_start } else { prev_end };
            cursor_weight += weights[i];
            let w_end = if i == last_idx {
                span_end.max(w_start + 30)
            } else {
                let frac = (cursor_weight as f64) / total_weight;
                let est = span_start + (total_dur * frac).round() as i64;
                est.max(w_start + 30).min(span_end)
            };
            prev_end = w_end;
            out.push(LyricWord {
                text: if i < last_idx {
                    format!("{tok} ")
                } else {
                    (*tok).to_string()
                },
                start_ms: w_start,
                end_ms: w_end,
            });
        }
        out
    };

    let start_ms = new_words
        .first()
        .map(|w| w.start_ms)
        .unwrap_or(line.start_ms);
    let end_ms = new_words
        .last()
        .map(|w| w.end_ms)
        .unwrap_or(line.end_ms)
        .max(start_ms + 50);

    LyricLine {
        text: new_tokens.join(" "),
        start_ms,
        end_ms,
        words: new_words,
        is_background: line.is_background,
        agent: line.agent.clone(),
        translation: line.translation.clone(),
        romanization: line.romanization.clone(),
    }
}

async fn cleanup_transcribed_lines_with_helium(
    http: &Client,
    base_url: &str,
    api_key: &str,
    track: &Track,
    lines: &[LyricLine],
    existing_plain_lyrics: Option<&str>,
) -> Result<Vec<LyricLine>, String> {
    if lines.is_empty() {
        return Err("No lines to clean up".to_string());
    }

    let numbered_lines: Vec<String> = lines
        .iter()
        .enumerate()
        .map(|(i, l)| format!("{}: ({} words) {}", i, l.words.len(), l.text))
        .collect();

    let ref_section = match existing_plain_lyrics
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(plain) => {
            let truncated: String = plain.chars().take(12_000).collect();
            format!("\n\nReference plain lyrics (use these to fix misheard words where they match):\n{truncated}")
        }
        None => String::new(),
    };

    let prompt = format!(
        "You are a music lyrics editor cleaning up a speech-to-text transcription of a song.\n\
         Track: \"{}\" by \"{}\"\n\
         Rules:\n\
         1. Fix misheard, garbled, or phonetically mangled lyrics caused by singing, heavy bass, ad-libs, slang, or Arabic/English code-switching.\n\
         2. Preserve the EXACT number of lines ({}) and keep each line aligned to the same sung phrase and approximate word count so word-level timestamps stay accurate.\n\
         3. Keep the original language(s) of each line (do not translate). Do not merge, split, add, or drop lines.\n\
         4. Return ONLY strict JSON with the exact schema: {{\"lines\": [\"corrected line 0\", \"corrected line 1\", ...]}} where `lines` has EXACTLY {} strings.{}\n\n\
         Transcribed lines:\n{}",
        track.title,
        track.artist,
        lines.len(),
        lines.len(),
        ref_section,
        numbered_lines.join("\n")
    );

    let endpoint = format!("{base_url}/chat/completions");
    let body = json!({
        "model": "gemini-helium",
        "temperature": 0.15,
        "response_format": { "type": "json_object" },
        "messages": [{
            "role": "user",
            "content": prompt
        }]
    });

    tracing::info!(
        "[LyricsAI] Running gemini-helium cleanup pass for '{}' ({} lines)",
        track.title,
        lines.len()
    );

    let resp = http
        .post(&endpoint)
        .bearer_auth(api_key)
        .header("User-Agent", AETHER_AI_UA)
        .header("Content-Type", "application/json")
        .timeout(Duration::from_secs(60))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("gemini-helium cleanup request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "gemini-helium cleanup returned HTTP {}: {}",
            status,
            err_body.chars().take(240).collect::<String>()
        ));
    }

    let resp_json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse gemini-helium cleanup HTTP JSON: {e}"))?;

    let content = resp_json
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "gemini-helium cleanup returned empty content".to_string())?;

    let cleaned_json = strip_code_fences(content);
    let parsed: HybridCleanupResponse = serde_json::from_str(&cleaned_json)
        .map_err(|e| format!("gemini-helium cleanup JSON parse error: {e}"))?;

    if parsed.lines.len() != lines.len() {
        return Err(format!(
            "gemini-helium cleanup line count mismatch: expected {}, got {}",
            lines.len(),
            parsed.lines.len()
        ));
    }

    let merged: Vec<LyricLine> = lines
        .iter()
        .zip(parsed.lines.iter())
        .map(|(orig, corrected)| remap_line_words(orig, corrected))
        .collect();

    Ok(merged)
}

pub async fn transcribe_or_sync_lyrics(
    db: &Database,
    http: &Client,
    proxy_state: &ProxyState,
    track: &Track,
    existing_plain_lyrics: Option<String>,
) -> Result<LyricsData, String> {
    let (base_url, api_key) = resolve_ai_api_key(db)?;

    let audio_path: PathBuf = if track.source == "local" || track.id.starts_with("local:") {
        local_track_path(track)
            .ok_or_else(|| "Local audio file not found on disk".to_string())?
    } else if track.source == "soundcloud"
        || track.id.starts_with("soundcloud:")
        || track.id.starts_with("sc:")
    {
        let numeric_id: String = track
            .id
            .strip_prefix("soundcloud:")
            .or_else(|| track.id.strip_prefix("sc:"))
            .unwrap_or(&track.id)
            .chars()
            .filter(|c| c.is_ascii_digit())
            .collect();
        if numeric_id.is_empty() {
            return Err(format!("Invalid SoundCloud track ID: {}", track.id));
        }
        let cache_key = format!("sc_{numeric_id}");
        if let Some((cached_path, _)) = proxy_state.find_cached_file(&cache_key) {
            cached_path
        } else {
            proxy_state.warm_soundcloud_disk_cache(&numeric_id).await?
        }
    } else {
        let ytm_vid = track
            .ytm_video_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .or_else(|| {
                db.get_audio_match(&track.id)
                    .ok()
                    .flatten()
                    .map(|m| m.ytm_video_id)
                    .filter(|s| !s.trim().is_empty())
            })
            .ok_or_else(|| {
                "Play the track first to cache audio before AI syncing".to_string()
            })?;

        if let Some((cached_path, _)) = proxy_state.find_cached_file(&ytm_vid) {
            cached_path
        } else {
            proxy_state.warm_disk_cache(&ytm_vid).await?
        }
    };

    let audio_bytes = tokio::fs::read(&audio_path)
        .await
        .map_err(|e| format!("Failed to read audio file for AI sync: {e}"))?;
    if audio_bytes.is_empty() {
        return Err("Cached audio file is empty".to_string());
    }
    if audio_bytes.len() > MAX_AI_AUDIO_BYTES {
        return Err(format!(
            "Audio file is too large for AI sync ({:.1} MB > 25 MB limit)",
            audio_bytes.len() as f64 / (1024.0 * 1024.0)
        ));
    }

    // Primary path: gemini-transcribe-1 via /audio/transcriptions (true word-level timestamps)
    let transcribe_endpoint = format!("{base_url}/audio/transcriptions");
    let mime_str = audio_mime_from_path(&audio_path);
    let file_name = audio_path
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("audio.m4a")
        .to_string();

    match reqwest::multipart::Part::bytes(audio_bytes.clone())
        .file_name(file_name)
        .mime_str(mime_str)
    {
        Ok(file_part) => {
            let form = reqwest::multipart::Form::new()
                .part("file", file_part)
                .text("model", "gemini-transcribe-1")
                .text("response_format", "verbose_json")
                .text("timestamp_granularities[]", "word")
                .text("timestamp_granularities[]", "segment")
                .text("word_timestamps", "true");

            tracing::info!(
                "[LyricsAI] Calling {} (model=gemini-transcribe-1) for '{}' ({:.2} MB, mime={})",
                transcribe_endpoint,
                track.title,
                audio_bytes.len() as f64 / (1024.0 * 1024.0),
                mime_str
            );

            match http
                .post(&transcribe_endpoint)
                .bearer_auth(&api_key)
                .header("User-Agent", AETHER_AI_UA)
                .timeout(Duration::from_secs(120))
                .multipart(form)
                .send()
                .await
            {
                Ok(resp) if resp.status().is_success() => {
                    match resp.json::<TranscribeVerboseResponse>().await {
                        Ok(parsed) => {
                            let raw_lines = group_transcribed_words_into_lines(parsed.words);
                            if !raw_lines.is_empty() && raw_lines.iter().any(|l| !l.words.is_empty()) {
                                let (lines, provider) = match cleanup_transcribed_lines_with_helium(
                                    http,
                                    &base_url,
                                    &api_key,
                                    track,
                                    &raw_lines,
                                    existing_plain_lyrics.as_deref(),
                                )
                                .await
                                {
                                    Ok(cleaned) => (cleaned, "ai-hybrid".to_string()),
                                    Err(e) => {
                                        tracing::warn!(
                                            "[LyricsAI] gemini-helium cleanup pass failed for '{}': {e}; keeping raw gemini-transcribe-1 output",
                                            track.title
                                        );
                                        (raw_lines, "gemini-transcribe-1".to_string())
                                    }
                                };

                                let plain_text = lines
                                    .iter()
                                    .map(|l| l.text.as_str())
                                    .collect::<Vec<_>>()
                                    .join("\n");
                                let offset_ms = db.get_lyrics_offset(&track.id).unwrap_or(0);
                                let word_count: usize = lines.iter().map(|l| l.words.len()).sum();
                                let data = LyricsData {
                                    track_id: track.id.clone(),
                                    provider,
                                    sync_type: "word".to_string(),
                                    lines,
                                    plain_text,
                                    offset_ms,
                                    is_custom: true,
                                };
                                db.save_lyrics_with_custom(&data, true)?;
                                let _ = db.delete_lyrics_translations(&track.id);
                                tracing::info!(
                                    "[LyricsAI] Saved {} word-synced lyrics for '{}' ({} lines, {} words)",
                                    data.provider,
                                    track.title,
                                    data.lines.len(),
                                    word_count
                                );
                                return Ok(data);
                            } else {
                                tracing::warn!(
                                    "[LyricsAI] gemini-transcribe-1 returned no word timestamps for '{}'; falling back to chat/completions",
                                    track.title
                                );
                            }
                        }
                        Err(e) => {
                            tracing::warn!(
                                "[LyricsAI] Failed to parse gemini-transcribe-1 response: {e}; falling back to chat/completions"
                            );
                        }
                    }
                }
                Ok(resp) => {
                    let status = resp.status();
                    let err_body = resp.text().await.unwrap_or_default();
                    tracing::warn!(
                        "[LyricsAI] gemini-transcribe-1 returned HTTP {}: {}; falling back to chat/completions",
                        status,
                        err_body.chars().take(240).collect::<String>()
                    );
                }
                Err(e) => {
                    tracing::warn!(
                        "[LyricsAI] gemini-transcribe-1 request failed: {e}; falling back to chat/completions"
                    );
                }
            }
        }
        Err(e) => {
            tracing::warn!(
                "[LyricsAI] Failed to build multipart audio payload ({mime_str}): {e}; falling back to chat/completions"
            );
        }
    }

    // Automatic fallback: gemini-helium / gemini-3.8-flash via /chat/completions
    let format_str = audio_format_from_path(&audio_path);
    let b64_audio = base64::engine::general_purpose::STANDARD.encode(&audio_bytes);

    let existing_clean = existing_plain_lyrics
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let (prompt, provider_name) = if let Some(plain) = existing_clean {
        (
            format!(
                "Align these exact lyrics to the audio timestamps. Return ONLY valid LRC format `[mm:ss.xx] line` with one timestamped line per lyric line. Do not add commentary or markdown fences.\n\nLyrics:\n{plain}"
            ),
            "ai-sync",
        )
    } else {
        (
            "Transcribe the sung lyrics in this audio in their original language with accurate timestamps. Return ONLY valid LRC format `[mm:ss.xx] line`. Do not add commentary or markdown fences."
                .to_string(),
            "ai-transcribe",
        )
    };

    let endpoint = format!("{base_url}/chat/completions");
    let models_to_try = ["gemini-helium", "gemini-3.8-flash"];
    let mut last_err = String::new();
    let mut parsed_lines: Vec<LyricLine> = Vec::new();

    for model_id in models_to_try {
        let body = json!({
            "model": model_id,
            "temperature": 0.1,
            "messages": [{
                "role": "user",
                "content": [
                    {
                        "type": "input_audio",
                        "input_audio": {
                            "data": b64_audio,
                            "format": format_str
                        }
                    },
                    {
                        "type": "text",
                        "text": prompt
                    }
                ]
            }]
        });

        tracing::info!(
            "[LyricsAI] Calling {} (model={}, {}) for '{}' ({:.2} MB, format={})",
            endpoint,
            model_id,
            provider_name,
            track.title,
            audio_bytes.len() as f64 / (1024.0 * 1024.0),
            format_str
        );

        let resp = match http
            .post(&endpoint)
            .bearer_auth(&api_key)
            .header("User-Agent", AETHER_AI_UA)
            .header("Content-Type", "application/json")
            .timeout(Duration::from_secs(120))
            .json(&body)
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("AI transcription request failed ({model_id}): {e}");
                tracing::warn!("[LyricsAI] {last_err}");
                continue;
            }
        };

        if !resp.status().is_success() {
            let status = resp.status();
            let err_body = resp.text().await.unwrap_or_default();
            last_err = format!(
                "AI transcription API ({model_id}) returned HTTP {}: {}",
                status,
                err_body.chars().take(240).collect::<String>()
            );
            tracing::warn!("[LyricsAI] {last_err}");
            continue;
        }

        let resp_json: Value = match resp.json().await {
            Ok(j) => j,
            Err(e) => {
                last_err = format!("Failed to parse AI transcription response ({model_id}): {e}");
                tracing::warn!("[LyricsAI] {last_err}");
                continue;
            }
        };

        let Some(content) = resp_json
            .pointer("/choices/0/message/content")
            .and_then(|v| v.as_str())
        else {
            last_err = format!("AI transcription ({model_id}) returned empty content");
            tracing::warn!("[LyricsAI] {last_err}");
            continue;
        };

        let cleaned_lrc = strip_code_fences(content);
        let lines = parse_lrc_lines(&cleaned_lrc);
        if lines.is_empty() {
            let preview: String = cleaned_lrc.chars().take(120).collect();
            last_err = format!(
                "AI ({model_id}) did not return valid timestamped LRC lines (preview: {preview})"
            );
            tracing::warn!("[LyricsAI] {last_err}");
            continue;
        }

        parsed_lines = lines;
        break;
    }

    if parsed_lines.is_empty() {
        return Err(if last_err.is_empty() {
            "AI did not return valid timestamped LRC lines".to_string()
        } else {
            last_err
        });
    }
    let lines = parsed_lines;

    let plain_text = lines
        .iter()
        .map(|l| l.text.as_str())
        .collect::<Vec<_>>()
        .join("\n");
    let offset_ms = db.get_lyrics_offset(&track.id).unwrap_or(0);
    let sync_type = if lines.iter().any(|l| !l.words.is_empty()) {
        "word".to_string()
    } else {
        "line".to_string()
    };

    let data = LyricsData {
        track_id: track.id.clone(),
        provider: provider_name.to_string(),
        sync_type,
        lines,
        plain_text,
        offset_ms,
        is_custom: true,
    };

    db.save_lyrics_with_custom(&data, true)?;
    let _ = db.delete_lyrics_translations(&track.id);
    tracing::info!(
        "[LyricsAI] Saved {} for '{}' ({} lines)",
        data.provider,
        track.title,
        data.lines.len()
    );
    Ok(data)
}

// ─── Live Translation & Romanization (gemini-helium) ──────────────────────────

pub async fn translate_lyrics(
    db: &Database,
    http: &Client,
    track_id: &str,
    lines: Vec<String>,
    target_lang: &str,
    mode: &str,
) -> Result<LyricsTranslationResult, String> {
    let norm_mode = match mode.trim().to_ascii_lowercase().as_str() {
        "translate" => "translate",
        "romanize" => "romanize",
        "both" => "both",
        other => return Err(format!("Unsupported translation mode: {other}")),
    };
    let norm_lang = target_lang.trim().to_ascii_lowercase();
    if norm_lang.is_empty() {
        return Err("Target language cannot be empty".to_string());
    }

    if let Ok(Some(cached)) = db.get_lyrics_translation(track_id, &norm_lang, norm_mode) {
        if cached.translations.len() == lines.len() || cached.romanizations.len() == lines.len() {
            return Ok(cached);
        }
    }

    if lines.is_empty() {
        return Ok(LyricsTranslationResult {
            track_id: track_id.to_string(),
            target_lang: norm_lang,
            mode: norm_mode.to_string(),
            translations: Vec::new(),
            romanizations: Vec::new(),
            cached: false,
        });
    }

    let (base_url, api_key) = resolve_ai_api_key(db)?;
    let numbered: Vec<String> = lines
        .iter()
        .enumerate()
        .map(|(i, l)| format!("{}: {}", i, l))
        .collect();

    let instruction = match norm_mode {
        "translate" => format!(
            "Translate each numbered lyric line into language code '{norm_lang}'. Return ONLY strict JSON: {{\"translations\": [...], \"romanizations\": []}} where `translations` has EXACTLY {} elements (use null for empty/instrumental lines).",
            lines.len()
        ),
        "romanize" => format!(
            "Provide phonetic Latin-script romanization for each numbered lyric line (for Arabic, Korean, Russian, Japanese, Chinese, etc.; use null if already Latin or empty). Return ONLY strict JSON: {{\"translations\": [], \"romanizations\": [...]}} where `romanizations` has EXACTLY {} elements.",
            lines.len()
        ),
        _ => format!(
            "For each numbered lyric line, provide BOTH a translation into language code '{norm_lang}' AND a phonetic Latin-script romanization (use null for romanization if already Latin, and null for empty/instrumental lines). Return ONLY strict JSON: {{\"translations\": [...], \"romanizations\": [...]}} where BOTH arrays have EXACTLY {} elements.",
            lines.len()
        ),
    };

    let body = json!({
        "model": "gemini-helium",
        "temperature": 0.2,
        "response_format": { "type": "json_object" },
        "messages": [{
            "role": "user",
            "content": format!("{instruction}\n\nLines:\n{}", numbered.join("\n"))
        }]
    });

    let endpoint = format!("{base_url}/chat/completions");
    tracing::info!(
        "[LyricsAI] Translating {} lines for track_id={} (lang={}, mode={})",
        lines.len(),
        track_id,
        norm_lang,
        norm_mode
    );

    let resp = http
        .post(&endpoint)
        .bearer_auth(&api_key)
        .header("User-Agent", AETHER_AI_UA)
        .header("Content-Type", "application/json")
        .timeout(Duration::from_secs(60))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("AI translation request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "AI translation API returned HTTP {}: {}",
            status,
            err_body.chars().take(240).collect::<String>()
        ));
    }

    let resp_json: Value = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse AI translation response: {e}"))?;
    let content = resp_json
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "AI translation returned empty content".to_string())?;

    let cleaned_json = strip_code_fences(content);
    let parsed: Value = serde_json::from_str(&cleaned_json)
        .map_err(|e| format!("AI translation JSON parse error: {e}"))?;

    let extract_vec = |field: &str, expect_len: usize| -> Vec<Option<String>> {
        let mut out: Vec<Option<String>> = parsed
            .get(field)
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .map(|item| {
                        item.as_str()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(ToString::to_string)
                    })
                    .collect()
            })
            .unwrap_or_default();
        if !out.is_empty() {
            out.resize(expect_len, None);
        }
        out
    };

    let translations = if norm_mode == "translate" || norm_mode == "both" {
        extract_vec("translations", lines.len())
    } else {
        Vec::new()
    };
    let romanizations = if norm_mode == "romanize" || norm_mode == "both" {
        extract_vec("romanizations", lines.len())
    } else {
        Vec::new()
    };

    let result = LyricsTranslationResult {
        track_id: track_id.to_string(),
        target_lang: norm_lang,
        mode: norm_mode.to_string(),
        translations,
        romanizations,
        cached: false,
    };

    db.save_lyrics_translation(&result)?;
    Ok(result)
}

// ─── Interactive Lyrics Candidate Search & Custom Lyrics Save ─────────────────

fn build_preview(lines: &[LyricLine], plain_text: &str) -> String {
    if !lines.is_empty() {
        lines
            .iter()
            .map(|l| l.text.trim())
            .filter(|t| !t.is_empty())
            .take(3)
            .collect::<Vec<_>>()
            .join(" / ")
    } else {
        plain_text
            .lines()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .take(3)
            .collect::<Vec<_>>()
            .join(" / ")
    }
}

pub async fn search_lyrics_candidates(
    db: &Database,
    http: &Client,
    track: &Track,
) -> Result<Vec<LyricsCandidate>, String> {
    let mut candidates = Vec::new();
    let cleaned = clean_title(&track.title);
    let artist = primary_artist(&track.artist);
    let diff_opt = |cand_dur_ms: Option<i64>| -> Option<i64> {
        if track.duration_ms > 0 {
            cand_dur_ms.map(|d| d - track.duration_ms)
        } else {
            None
        }
    };

    // 1. Local sidecar / ID3
    if track.source == "local" || track.id.starts_with("local:") {
        if let Some((provider, sync_type, lines, plain_text)) = read_local_synced_lyrics(track) {
            let preview = build_preview(&lines, &plain_text);
            candidates.push(LyricsCandidate {
                id: format!("{provider}:0"),
                provider,
                sync_type,
                title: track.title.clone(),
                artist: track.artist.clone(),
                duration_ms: if track.duration_ms > 0 { Some(track.duration_ms) } else { None },
                duration_diff_ms: Some(0),
                preview,
                lines,
                plain_text,
            });
        } else if let Some(plain_text) = read_local_plain_lyrics(track) {
            let preview = build_preview(&[], &plain_text);
            candidates.push(LyricsCandidate {
                id: "local-id3:0".to_string(),
                provider: "local-id3".to_string(),
                sync_type: "plain".to_string(),
                title: track.title.clone(),
                artist: track.artist.clone(),
                duration_ms: if track.duration_ms > 0 { Some(track.duration_ms) } else { None },
                duration_diff_ms: Some(0),
                preview,
                lines: Vec::new(),
                plain_text,
            });
        }
    }

    // 2. Spotify Color-Lyrics
    if let Some(ref sid) = track.spotify_id {
        if let Some((lines, plain_text)) =
            fetch_spotify_color_lyrics(db, http, sid, track.duration_ms).await
        {
            let preview = build_preview(&lines, &plain_text);
            candidates.push(LyricsCandidate {
                id: format!("spotify-color-lyrics:{sid}"),
                provider: "spotify-color-lyrics".to_string(),
                sync_type: "line".to_string(),
                title: track.title.clone(),
                artist: track.artist.clone(),
                duration_ms: if track.duration_ms > 0 { Some(track.duration_ms) } else { None },
                duration_diff_ms: Some(0),
                preview,
                lines,
                plain_text,
            });
        }
    }

    // 3. LyricsPlus
    if let Some((provider, sync_type, lines, plain_text)) = fetch_lyricsplus(http, track).await {
        let preview = build_preview(&lines, &plain_text);
        candidates.push(LyricsCandidate {
            id: "lyricsplus:0".to_string(),
            provider,
            sync_type,
            title: track.title.clone(),
            artist: track.artist.clone(),
            duration_ms: if track.duration_ms > 0 { Some(track.duration_ms) } else { None },
            duration_diff_ms: Some(0),
            preview,
            lines,
            plain_text,
        });
    }

    // 4. LRCLIB search (up to 5 matches)
    let lrclib_url = format!(
        "https://lrclib.net/api/search?track_name={}&artist_name={}",
        urlencoding::encode(&cleaned),
        urlencoding::encode(&artist)
    );
    if let Ok(resp) = http
        .get(&lrclib_url)
        .header("User-Agent", LRCLIB_UA)
        .timeout(Duration::from_secs(10))
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(items) = resp.json::<Vec<LrclibResponse>>().await {
                for (idx, item) in items.into_iter().take(5).enumerate() {
                    let cand_title = item.track_name.unwrap_or_else(|| track.title.clone());
                    let cand_artist = item.artist_name.unwrap_or_else(|| track.artist.clone());
                    let cand_dur_ms = item.duration.map(|d| (d * 1000.0).round() as i64);

                    if item.has_word_sync {
                        if let Some(ref yaml_str) = item.lyricsfile {
                            if let Some(lines) = parse_lrclib_word_yaml(yaml_str) {
                                let plain_text = item.plain_lyrics.clone().unwrap_or_else(|| {
                                    lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join("\n")
                                });
                                let preview = build_preview(&lines, &plain_text);
                                candidates.push(LyricsCandidate {
                                    id: format!("lrclib-word:{idx}"),
                                    provider: "lrclib-word".to_string(),
                                    sync_type: "word".to_string(),
                                    title: cand_title,
                                    artist: cand_artist,
                                    duration_ms: cand_dur_ms,
                                    duration_diff_ms: diff_opt(cand_dur_ms),
                                    preview,
                                    lines,
                                    plain_text,
                                });
                                continue;
                            }
                        }
                    }

                    if let Some(ref synced) = item.synced_lyrics {
                        let lines = parse_lrc_lines(synced);
                        if !lines.is_empty() {
                            let plain_text = item.plain_lyrics.clone().unwrap_or_else(|| {
                                lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>().join("\n")
                            });
                            let preview = build_preview(&lines, &plain_text);
                            candidates.push(LyricsCandidate {
                                id: format!("lrclib-line:{idx}"),
                                provider: "lrclib-line".to_string(),
                                sync_type: "line".to_string(),
                                title: cand_title,
                                artist: cand_artist,
                                duration_ms: cand_dur_ms,
                                duration_diff_ms: diff_opt(cand_dur_ms),
                                preview,
                                lines,
                                plain_text,
                            });
                            continue;
                        }
                    }

                    if let Some(plain_text) = item.plain_lyrics.filter(|p| !p.trim().is_empty()) {
                        let preview = build_preview(&[], &plain_text);
                        candidates.push(LyricsCandidate {
                            id: format!("lrclib-plain:{idx}"),
                            provider: "lrclib-plain".to_string(),
                            sync_type: "plain".to_string(),
                            title: cand_title,
                            artist: cand_artist,
                            duration_ms: cand_dur_ms,
                            duration_diff_ms: diff_opt(cand_dur_ms),
                            preview,
                            lines: Vec::new(),
                            plain_text,
                        });
                    }
                }
            }
        }
    }

    // 5. NetEase YRC
    if let Some(yrc_lines) = fetch_netease_yrc(http, track).await {
        let plain_text = yrc_lines
            .iter()
            .map(|l| l.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        let preview = build_preview(&yrc_lines, &plain_text);
        candidates.push(LyricsCandidate {
            id: "netease-yrc:0".to_string(),
            provider: "netease-yrc".to_string(),
            sync_type: "word".to_string(),
            title: track.title.clone(),
            artist: track.artist.clone(),
            duration_ms: if track.duration_ms > 0 { Some(track.duration_ms) } else { None },
            duration_diff_ms: Some(0),
            preview,
            lines: yrc_lines,
            plain_text,
        });
    }

    // 6. Kugou synced
    if let Some((lines, plain_text, song, singer, dur)) = fetch_kugou_synced(http, track).await {
        let preview = build_preview(&lines, &plain_text);
        candidates.push(LyricsCandidate {
            id: "kugou:0".to_string(),
            provider: "kugou".to_string(),
            sync_type: "line".to_string(),
            title: if song.is_empty() { track.title.clone() } else { song },
            artist: if singer.is_empty() { track.artist.clone() } else { singer },
            duration_ms: dur,
            duration_diff_ms: diff_opt(dur),
            preview,
            lines,
            plain_text,
        });
    }

    // 7. YTM plain
    let ytm_vid = track.ytm_video_id.clone().or_else(|| {
        db.get_audio_match(&track.id)
            .ok()
            .flatten()
            .map(|m| m.ytm_video_id)
    });
    if let Some(vid) = ytm_vid {
        if let Ok(Some(ytm_text)) = ytm::ytm_lyrics(db, http, &vid).await {
            if !ytm_text.trim().is_empty() {
                let preview = build_preview(&[], &ytm_text);
                candidates.push(LyricsCandidate {
                    id: format!("ytm-plain:{vid}"),
                    provider: "ytm-plain".to_string(),
                    sync_type: "plain".to_string(),
                    title: track.title.clone(),
                    artist: track.artist.clone(),
                    duration_ms: if track.duration_ms > 0 { Some(track.duration_ms) } else { None },
                    duration_diff_ms: Some(0),
                    preview,
                    lines: Vec::new(),
                    plain_text: ytm_text,
                });
            }
        }
    }

    Ok(candidates)
}

pub fn save_custom_lyrics(
    db: &Database,
    track_id: String,
    provider: String,
    sync_type: String,
    lines: Vec<LyricLine>,
    plain_text: String,
    raw_lrc: Option<String>,
) -> Result<LyricsData, String> {
    let offset_ms = db.get_lyrics_offset(&track_id).unwrap_or(0);

    let (final_provider, final_sync_type, final_lines, final_plain) = if let Some(raw) =
        raw_lrc.as_deref().map(str::trim).filter(|s| !s.is_empty())
    {
        let parsed = parse_lrc_lines(raw);
        if !parsed.is_empty() {
            let st = if parsed.iter().any(|l| !l.words.is_empty()) {
                "word".to_string()
            } else {
                "line".to_string()
            };
            let pt = parsed
                .iter()
                .map(|l| l.text.as_str())
                .collect::<Vec<_>>()
                .join("\n");
            let prov = if provider.trim().is_empty() {
                "custom-lrc".to_string()
            } else {
                provider
            };
            (prov, st, parsed, pt)
        } else {
            let prov = if provider.trim().is_empty() {
                "custom-plain".to_string()
            } else {
                provider
            };
            (prov, "plain".to_string(), Vec::new(), raw.to_string())
        }
    } else {
        let prov = if provider.trim().is_empty() {
            "custom".to_string()
        } else {
            provider
        };
        let pt = if plain_text.trim().is_empty() && !lines.is_empty() {
            lines
                .iter()
                .map(|l| l.text.as_str())
                .collect::<Vec<_>>()
                .join("\n")
        } else {
            plain_text
        };
        (prov, sync_type, lines, pt)
    };

    let data = LyricsData {
        track_id: track_id.clone(),
        provider: final_provider,
        sync_type: final_sync_type,
        lines: final_lines,
        plain_text: final_plain,
        offset_ms,
        is_custom: true,
    };

    db.save_lyrics_with_custom(&data, true)?;
    let _ = db.delete_lyrics_translations(&track_id);
    tracing::info!(
        "[Lyrics] Saved custom lyrics for track_id={} (provider={}, sync_type={}, lines={})",
        track_id,
        data.provider,
        data.sync_type,
        data.lines.len()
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
