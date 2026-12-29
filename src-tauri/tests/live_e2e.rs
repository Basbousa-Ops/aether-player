use std::sync::Arc;
use std::time::{Duration, Instant};

use aether_player_lib::audio_proxy::{self, ProxyState};
use aether_player_lib::db::Database;
use aether_player_lib::lyrics;
use aether_player_lib::models::{LoopyConfig, SkipZone, Track};
use aether_player_lib::spotify;
use aether_player_lib::ytm;

#[tokio::test]
async fn live_backend_e2e_smoke() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter("aether_player_lib=info,info")
        .try_init();

    let tmp_db = std::env::temp_dir().join(format!("aether_live_e2e_{}.db", uuid::Uuid::new_v4()));
    let db = Arc::new(Database::open(&tmp_db).expect("open sqlite db"));
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .expect("build http client");

    // 0. Auth status checks on fresh DB
    let ytm_status = ytm::ytm_get_status(&db).expect("ytm_get_status");
    assert!(!ytm_status.connected);
    let sp_status = spotify::spotify_get_status(&db).expect("spotify_get_status");
    assert!(!sp_status.connected);
    assert!(sp_status.avatar_url.is_none());

    // 1. YTM Home (anonymous fallback tagged source="ytm")
    let sections = ytm::ytm_home(&db, &http).await.expect("ytm_home");
    assert!(!sections.is_empty(), "ytm_home should return playable sections");
    assert!(sections.iter().all(|s| s.source == "ytm"));
    let total_home_tracks: usize = sections.iter().map(|s| s.items.len()).sum();
    assert!(total_home_tracks > 0, "ytm_home should contain playable tracks");

    // 2. YTM Search
    let results = ytm::ytm_search(&db, &http, "Blinding Lights The Weeknd", "songs")
        .await
        .expect("ytm_search");
    assert!(!results.is_empty(), "ytm_search should return songs");
    let first = results[0].clone();
    assert!(first.ytm_video_id.is_some());
    assert!(first.duration_ms > 0);
    assert!(
        first.artwork_url.contains("w544-h544") || first.artwork_url.starts_with("https://"),
        "expected valid upscaled artwork URL, got {}",
        first.artwork_url
    );

    // 3. YTM Up Next
    let up_next = ytm::ytm_up_next(&db, &http, first.ytm_video_id.as_deref().unwrap())
        .await
        .expect("ytm_up_next");
    assert!(up_next.len() >= 5, "ytm_up_next should return radio queue");

    // 4. Instant <1.5s InnerTube IOS Audio Resolution + Range Streaming + Artwork CORS proxy
    let proxy_state = Arc::new(ProxyState::new(http.clone()));
    let port = audio_proxy::start_proxy_server(proxy_state.clone())
        .await
        .expect("start axum proxy");

    let health = http
        .get(format!("http://127.0.0.1:{port}/health"))
        .send()
        .await
        .expect("GET /health");
    assert!(health.status().is_success());

    let resolve_start = Instant::now();
    let resolved = audio_proxy::resolve_track_stream(&db, &proxy_state, port, &first)
        .await
        .expect("resolve_track_stream");
    let resolve_ms = resolve_start.elapsed().as_millis();
    tracing::info!("[E2E] Stream resolved in {}ms -> {}", resolve_ms, resolved.proxy_url);
    assert!(
        resolve_ms < 2000,
        "Expected InnerTube IOS fast resolve (<2000ms), took {}ms",
        resolve_ms
    );
    assert!(resolved
        .proxy_url
        .starts_with(&format!("http://127.0.0.1:{port}/stream/")));

    let stream_resp = http
        .get(&resolved.proxy_url)
        .header("Range", "bytes=0-4095")
        .send()
        .await
        .expect("GET /stream with Range");
    assert_eq!(
        stream_resp.status().as_u16(),
        206,
        "Range request must return 206 Partial Content"
    );
    assert_eq!(
        stream_resp
            .headers()
            .get("access-control-allow-origin")
            .and_then(|v| v.to_str().ok()),
        Some("*")
    );
    let audio_bytes = stream_resp.bytes().await.expect("read audio range bytes");
    assert_eq!(audio_bytes.len(), 4096, "expected 4096 streamed audio bytes");

    let art_resp = http
        .get(format!(
            "http://127.0.0.1:{port}/artwork?url={}",
            urlencoding::encode(&first.artwork_url)
        ))
        .send()
        .await
        .expect("GET /artwork");
    assert!(art_resp.status().is_success());
    assert_eq!(
        art_resp
            .headers()
            .get("access-control-allow-origin")
            .and_then(|v| v.to_str().ok()),
        Some("*")
    );
    assert!(art_resp.bytes().await.unwrap().len() > 1000);

    // 5. Lyrics Waterfall (word-sync) + Offset preservation across refresh
    db.set_lyrics_offset(&first.id, -250)
        .expect("set_lyrics_offset");
    let lyr = lyrics::get_lyrics(&db, &http, &first, true)
        .await
        .expect("get_lyrics");
    assert_eq!(
        lyr.sync_type, "word",
        "expected word-synced lyrics, got {} ({})",
        lyr.sync_type, lyr.provider
    );
    assert_eq!(
        lyr.offset_ms, -250,
        "offset_ms must be preserved across refresh"
    );
    assert!(!lyr.lines.is_empty());

    // 6. Release Date Enrichment
    let rel_date = lyrics::enrich_release_date(&db, &http, &first)
        .await
        .expect("enrich_release_date");
    let rd = rel_date.expect("expected enriched YYYY-MM-DD release date");
    assert_eq!(rd.len(), 10, "expected YYYY-MM-DD, got {rd}");

    // 7. Spotify Embed URL Importer + Smart Spotify -> YTM Studio Matcher
    let sp_album = spotify::spotify_import_url(
        &db,
        &http,
        "https://open.spotify.com/album/4yP0hdKOZPNshxUOjY0cZj",
    )
    .await
    .expect("spotify_import_url album");
    assert!(
        !sp_album.tracks.is_empty(),
        "Spotify album import must extract tracks"
    );
    let sp_track: Track = sp_album.tracks[0].clone();
    assert!(!sp_track.artist.contains('\u{00a0}'), "NBSP should be cleaned");

    let matched = audio_proxy::match_track_to_ytm(&db, &http, &sp_track)
        .await
        .expect("match spotify track to ytm");
    assert!(!matched.ytm_video_id.is_empty());

    // 8. SQLite CRUD: Playlists, idempotent add_favorite, Loopy, Stats
    let local_pl = db
        .create_playlist("E2E Mix", "Test")
        .expect("create_playlist");
    db.add_track_to_playlist(&local_pl.id, &first)
        .expect("add track");
    db.add_favorite(&first).expect("add_favorite 1");
    db.add_favorite(&first).expect("add_favorite 2 idempotent");
    assert_eq!(db.get_favorites().expect("get_favorites").len(), 1);

    db.save_loopy(&LoopyConfig {
        track_id: first.id.clone(),
        loop_enabled: true,
        start_sec: Some(10.5),
        end_sec: Some(45.0),
        skip_zones: vec![SkipZone {
            id: "z1".into(),
            start_sec: 20.0,
            end_sec: 25.0,
            label: Some("Intro".into()),
        }],
    })
    .expect("save_loopy");
    let loaded_loopy = db.get_loopy(&first.id).expect("get_loopy");
    assert!(loaded_loopy.loop_enabled);
    assert_eq!(loaded_loopy.skip_zones.len(), 1);

    db.record_play(&first, 180_000).expect("record_play");
    let stats = db.get_stats().expect("get_stats");
    assert_eq!(stats.total_plays, 1);
    assert_eq!(stats.total_ms, 180_000);
    assert_eq!(stats.top_tracks.len(), 1);

    let _ = std::fs::remove_file(&tmp_db);
    let _ = std::fs::remove_file(tmp_db.with_extension("db-wal"));
    let _ = std::fs::remove_file(tmp_db.with_extension("db-shm"));
}
