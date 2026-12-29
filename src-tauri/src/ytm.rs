use std::collections::HashSet;

use chrono::Utc;
use once_cell::sync::Lazy;
use regex::Regex;
use reqwest::Client;
use serde_json::{json, Value};

use crate::models::{HomeSection, Playlist, Track};

const YTM_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

static GOOGLE_THUMB_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"=(?:w\d+-h\d+|s\d+)[^&?]*$").expect("valid thumb regex"));

static LIST_PARAM_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"[?&]list=([A-Za-z0-9_-]+)").expect("valid list param regex"));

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

async fn ytm_post(http: &Client, endpoint: &str, body: Value) -> Result<Value, String> {
    let url = format!("https://music.youtube.com/youtubei/v1/{endpoint}?prettyPrint=false");
    let resp = http
        .post(&url)
        .header("User-Agent", YTM_USER_AGENT)
        .header("Origin", "https://music.youtube.com")
        .header("Referer", "https://music.youtube.com/")
        .header("Accept-Language", "en-US,en;q=0.9")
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

pub fn upscale_thumbnail(url: &str) -> String {
    if url.is_empty() {
        return String::new();
    }
    if url.contains("googleusercontent.com") || url.contains("ggpht.com") {
        if GOOGLE_THUMB_RE.is_match(url) {
            return GOOGLE_THUMB_RE
                .replace(url, "=w544-h544-l90-rj")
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

/// Splits a YouTube Music `runs` array by bullet separators (`•` / `·`) into logical segments.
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

    // Parse flexColumns[1] (artist • album • duration / plays / year)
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

    // Parse flexColumns[2] (either play count in search, or album in playlists/trending)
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

    // Parse fixedColumns[0] (duration on playlist / album / chart tracks)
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
        ytm_video_id: Some(video_id),
        spotify_id: None,
        is_explicit,
        play_count_text,
    })
}

fn extract_sections_from_browse(data: &Value) -> Vec<HomeSection> {
    let mut sections = Vec::new();
    let Some(contents) = data
        .pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .and_then(|v| v.as_array())
    else {
        return sections;
    };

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
                    items,
                });
            }
        } else if let Some(shelf) = sec.get("musicShelfRenderer") {
            let title = runs_text(shelf.get("title"));
            let mut items = Vec::new();
            let mut seen = HashSet::new();
            if let Some(arr) = shelf.get("contents").and_then(|v| v.as_array()) {
                for entry in arr {
                    if let Some(track) = entry
                        .get("musicResponsiveListItemRenderer")
                        .and_then(parse_responsive_item)
                    {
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
                    items,
                });
            }
        }
    }

    sections
}

pub async fn ytm_home(http: &Client) -> Result<Vec<HomeSection>, String> {
    tracing::info!("[YTM] Fetching home & explore shelves");
    let home_body = json!({
        "context": ytm_context(),
        "browseId": "FEmusic_home"
    });
    let explore_body = json!({
        "context": ytm_context(),
        "browseId": "FEmusic_explore"
    });

    let (home_res, explore_res) = tokio::join!(
        ytm_post(http, "browse", home_body),
        ytm_post(http, "browse", explore_body)
    );

    let mut sections = Vec::new();
    let mut seen_titles = HashSet::new();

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

    let total_tracks: usize = sections.iter().map(|s| s.items.len()).sum();
    tracing::info!(
        "[YTM] Home loaded {} sections ({} playable tracks)",
        sections.len(),
        total_tracks
    );
    Ok(sections)
}

pub async fn ytm_search(http: &Client, query: &str, filter: &str) -> Result<Vec<Track>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    tracing::info!("[YTM] Searching '{}' (filter={})", trimmed, filter);

    let mut body = json!({
        "context": ytm_context(),
        "query": trimmed
    });

    match filter.to_ascii_lowercase().as_str() {
        "songs" => {
            body["params"] = json!("EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D");
        }
        "videos" => {
            body["params"] = json!("EgWKAQIQAWoKEAkQBRAKEAMQBA%3D%3D");
        }
        _ => {}
    }

    let data = ytm_post(http, "search", body).await?;
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();

    let sections = data
        .pointer("/contents/tabbedSearchResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .and_then(|v| v.as_array());

    if let Some(secs) = sections {
        for sec in secs {
            // Top result card when filter == "all"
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

    tracing::info!("[YTM] Search '{}' returned {} tracks", trimmed, tracks.len());
    Ok(tracks)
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
        ytm_video_id: Some(video_id),
        spotify_id: None,
        is_explicit,
        play_count_text: None,
    })
}

pub async fn ytm_up_next(http: &Client, video_id: &str) -> Result<Vec<Track>, String> {
    tracing::info!("[YTM] Fetching Up Next radio queue for {}", video_id);
    let body = json!({
        "context": ytm_context(),
        "videoId": video_id,
        "playlistId": format!("RDAMVM{video_id}")
    });

    let data = ytm_post(http, "next", body).await?;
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

pub async fn ytm_lyrics(http: &Client, video_id: &str) -> Result<Option<String>, String> {
    tracing::info!("[YTM] Fetching lyrics tab for {}", video_id);
    let next_body = json!({
        "context": ytm_context(),
        "videoId": video_id
    });

    let next_data = ytm_post(http, "next", next_body).await?;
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
    let browse_data = ytm_post(http, "browse", browse_body).await?;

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

pub async fn ytm_playlist(http: &Client, playlist_id_or_url: &str) -> Result<Playlist, String> {
    let raw_id = extract_ytm_playlist_id(playlist_id_or_url);
    if raw_id.is_empty() {
        return Err("Empty YouTube Music playlist ID or URL".to_string());
    }

    let browse_id = if raw_id.starts_with("VL") || raw_id.starts_with("MPREb_") {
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

    let data = ytm_post(http, "browse", body).await?;

    // Header: supports both modern twoColumnBrowseResultsRenderer and legacy musicDetailHeaderRenderer
    let mut name = String::new();
    let mut description = String::new();
    let mut artwork_url = String::new();

    if let Some(hdr) = data.pointer("/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0/musicResponsiveHeaderRenderer") {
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
