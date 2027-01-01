use std::path::Path;
use std::sync::Mutex;

use base64::Engine as _;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockedArtist {
    pub artist_key: String,
    pub artist_name: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomEqPreset {
    pub name: String,
    pub gains: Vec<f64>,
    pub updated_at: String,
}

use crate::beat_analyzer::TrackBeatMap;
use crate::models::{
    ListeningStats, LoopyConfig, LyricLine, LyricsData, LyricsTranslationResult, Playlist,
    SkipZone, TopItem, Track,
};

#[derive(Debug, Clone)]
pub struct AudioMatchRecord {
    pub track_id: String,
    pub ytm_video_id: String,
    pub matched_title: Option<String>,
    pub matched_artist: Option<String>,
    pub duration_ms: i64,
    pub is_override: bool,
}

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create db directory: {e}"))?;
        }

        let conn = Connection::open(path)
            .map_err(|e| format!("Failed to open SQLite database at {}: {e}", path.display()))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;
            PRAGMA busy_timeout = 5000;
            ",
        )
        .map_err(|e| format!("Failed to configure SQLite pragmas: {e}"))?;

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        tracing::info!("SQLite database initialized at {}", path.display());
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS tracks (
                id TEXT PRIMARY KEY,
                source TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                album TEXT NOT NULL DEFAULT '',
                album_id TEXT,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                artwork_url TEXT NOT NULL DEFAULT '',
                release_date TEXT,
                ytm_video_id TEXT,
                spotify_id TEXT,
                is_explicit INTEGER NOT NULL DEFAULT 0,
                play_count_text TEXT,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlists (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT 'local',
                source_url TEXT,
                artwork_url TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS playlist_tracks (
                playlist_id TEXT NOT NULL,
                track_id TEXT NOT NULL,
                position INTEGER NOT NULL DEFAULT 0,
                added_at TEXT NOT NULL,
                PRIMARY KEY (playlist_id, track_id),
                FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
                FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_playlist_tracks_pos
                ON playlist_tracks(playlist_id, position);

            CREATE TABLE IF NOT EXISTS favorites (
                track_id TEXT PRIMARY KEY,
                added_at TEXT NOT NULL,
                FOREIGN KEY (track_id) REFERENCES tracks(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS audio_matches (
                track_id TEXT PRIMARY KEY,
                ytm_video_id TEXT NOT NULL,
                matched_title TEXT,
                matched_artist TEXT,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                is_override INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS lyrics_cache (
                track_id TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                sync_type TEXT NOT NULL,
                lines_json TEXT NOT NULL,
                plain_text TEXT NOT NULL,
                offset_ms INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS loopy_configs (
                track_id TEXT PRIMARY KEY,
                loop_enabled INTEGER NOT NULL DEFAULT 0,
                start_sec REAL,
                end_sec REAL,
                skip_zones_json TEXT NOT NULL DEFAULT '[]',
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS play_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                track_id TEXT NOT NULL,
                listened_ms INTEGER NOT NULL DEFAULT 0,
                played_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_play_history_track
                ON play_history(track_id);
            CREATE INDEX IF NOT EXISTS idx_play_history_played_at
                ON play_history(played_at DESC);

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS blocked_artists (
                artist_key TEXT PRIMARY KEY,
                artist_name TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS custom_eq_presets (
                name TEXT PRIMARY KEY,
                gains_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS local_folders (
                path TEXT PRIMARY KEY,
                added_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS search_history (
                query TEXT PRIMARY KEY,
                searched_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS lyrics_translations (
                track_id TEXT NOT NULL,
                target_lang TEXT NOT NULL,
                mode TEXT NOT NULL,
                translations_json TEXT NOT NULL DEFAULT '[]',
                romanizations_json TEXT NOT NULL DEFAULT '[]',
                updated_at TEXT NOT NULL,
                PRIMARY KEY (track_id, target_lang, mode)
            );

            CREATE TABLE IF NOT EXISTS track_beat_maps (
                track_id TEXT PRIMARY KEY,
                step_ms INTEGER NOT NULL,
                envelope_b64 TEXT NOT NULL,
                beats_json TEXT NOT NULL,
                analysis_json TEXT NOT NULL DEFAULT '{}',
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS art_palettes (
                image_url TEXT PRIMARY KEY,
                colors_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            ",
        )
        .map_err(|e| format!("Failed to initialize database schema: {e}"))?;

        // Safe idempotent migration: add is_custom flag to lyrics_cache
        let _ = conn.execute(
            "ALTER TABLE lyrics_cache ADD COLUMN is_custom INTEGER NOT NULL DEFAULT 0",
            [],
        );

        // Safe idempotent migration: add analysis_json to track_beat_maps
        let _ = conn.execute(
            "ALTER TABLE track_beat_maps ADD COLUMN analysis_json TEXT NOT NULL DEFAULT '{}'",
            [],
        );

        // One-time v2.0.0 migration: clear stale non-override audio_matches cache
        let cleared: Option<String> = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'v2_match_cache_cleared'",
                [],
                |row| row.get(0),
            )
            .optional()
            .unwrap_or(None);
        if cleared.as_deref() != Some("1") {
            let deleted = conn
                .execute("DELETE FROM audio_matches WHERE is_override = 0", [])
                .unwrap_or(0);
            let _ = conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES ('v2_match_cache_cleared', '1')",
                [],
            );
            tracing::info!(
                "[DB] v2.0.0 migration cleared {} stale audio_matches rows",
                deleted
            );
        }

        // One-time v2.2.0 migration: clear non-override audio_matches rows so stale wrong matches are wiped
        let v2_2_cleared: Option<String> = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'v2_2_isrc_cache_cleared'",
                [],
                |row| row.get(0),
            )
            .optional()
            .unwrap_or(None);
        if v2_2_cleared.as_deref() != Some("1") {
            let deleted = conn
                .execute("DELETE FROM audio_matches WHERE is_override = 0", [])
                .unwrap_or(0);
            let _ = conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES ('v2_2_isrc_cache_cleared', '1')",
                [],
            );
            tracing::info!(
                "[DB] v2.2.0 migration (v2_2_isrc_cache_cleared) cleared {} stale audio_matches rows",
                deleted
            );
        }

        Ok(())
    }

    fn upsert_track_conn(conn: &Connection, track: &Track) -> Result<(), String> {
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "
            INSERT INTO tracks (
                id, source, title, artist, album, album_id, duration_ms,
                artwork_url, release_date, ytm_video_id, spotify_id,
                is_explicit, play_count_text, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
            ON CONFLICT(id) DO UPDATE SET
                title = CASE WHEN excluded.title != '' THEN excluded.title ELSE tracks.title END,
                artist = CASE WHEN excluded.artist != '' THEN excluded.artist ELSE tracks.artist END,
                album = CASE WHEN excluded.album != '' THEN excluded.album ELSE tracks.album END,
                album_id = COALESCE(excluded.album_id, tracks.album_id),
                duration_ms = CASE WHEN excluded.duration_ms > 0 THEN excluded.duration_ms ELSE tracks.duration_ms END,
                artwork_url = CASE WHEN excluded.artwork_url != '' THEN excluded.artwork_url ELSE tracks.artwork_url END,
                release_date = CASE
                    WHEN excluded.release_date IS NOT NULL AND length(excluded.release_date) >= 10 THEN excluded.release_date
                    WHEN tracks.release_date IS NOT NULL AND length(tracks.release_date) >= 10 THEN tracks.release_date
                    ELSE COALESCE(excluded.release_date, tracks.release_date)
                END,
                ytm_video_id = COALESCE(excluded.ytm_video_id, tracks.ytm_video_id),
                spotify_id = COALESCE(excluded.spotify_id, tracks.spotify_id),
                is_explicit = CASE WHEN excluded.is_explicit != 0 THEN excluded.is_explicit ELSE tracks.is_explicit END,
                play_count_text = COALESCE(excluded.play_count_text, tracks.play_count_text),
                updated_at = excluded.updated_at
            ",
            params![
                track.id,
                track.source,
                track.title,
                track.artist,
                track.album,
                track.album_id,
                track.duration_ms,
                track.artwork_url,
                track.release_date,
                track.ytm_video_id,
                track.spotify_id,
                if track.is_explicit { 1i64 } else { 0i64 },
                track.play_count_text,
                now,
            ],
        )
        .map_err(|e| format!("Failed to upsert track {}: {e}", track.id))?;
        Ok(())
    }

    fn row_to_track(row: &rusqlite::Row<'_>) -> rusqlite::Result<Track> {
        Ok(Track {
            id: row.get(0)?,
            source: row.get(1)?,
            title: row.get(2)?,
            artist: row.get(3)?,
            album: row.get(4)?,
            album_id: row.get(5)?,
            duration_ms: row.get(6)?,
            artwork_url: row.get(7)?,
            release_date: row.get(8)?,
            added_at: None,
            ytm_video_id: row.get(9)?,
            spotify_id: row.get(10)?,
            is_explicit: row.get::<_, i64>(11)? != 0,
            play_count_text: row.get(12)?,
        })
    }

    pub fn upsert_track(&self, track: &Track) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        Self::upsert_track_conn(&conn, track)
    }

    pub fn get_track(&self, track_id: &str) -> Result<Option<Track>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.query_row(
            "
            SELECT id, source, title, artist, album, album_id, duration_ms,
                   artwork_url, release_date, ytm_video_id, spotify_id,
                   is_explicit, play_count_text
            FROM tracks
            WHERE id = ?1
            ",
            params![track_id],
            Self::row_to_track,
        )
        .optional()
        .map_err(|e| format!("Failed to query track {track_id}: {e}"))
    }

    pub fn update_track_release_date(
        &self,
        track_id: &str,
        release_date: &str,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE tracks SET release_date = ?1, updated_at = ?2 WHERE id = ?3",
            params![release_date, now, track_id],
        )
        .map_err(|e| format!("Failed to update release_date for {track_id}: {e}"))?;
        Ok(())
    }

    // ─── Playlists ────────────────────────────────────────────────────────────

    fn load_playlist_tracks(conn: &Connection, playlist_id: &str) -> Result<Vec<Track>, String> {
        let mut stmt = conn
            .prepare(
                "
                SELECT t.id, t.source, t.title, t.artist, t.album, t.album_id, t.duration_ms,
                       t.artwork_url, t.release_date, t.ytm_video_id, t.spotify_id,
                       t.is_explicit, t.play_count_text, pt.added_at
                FROM playlist_tracks pt
                INNER JOIN tracks t ON t.id = pt.track_id
                WHERE pt.playlist_id = ?1
                ORDER BY pt.position ASC, pt.added_at ASC
                ",
            )
            .map_err(|e| format!("Failed to prepare playlist_tracks query: {e}"))?;

        let rows = stmt
            .query_map(params![playlist_id], |row| {
                let mut tr = Self::row_to_track(row)?;
                tr.added_at = row.get::<_, Option<String>>(13).ok().flatten();
                Ok(tr)
            })
            .map_err(|e| format!("Failed to query playlist_tracks: {e}"))?;

        let mut tracks = Vec::new();
        for r in rows {
            tracks.push(r.map_err(|e| format!("Row decode error: {e}"))?);
        }
        Ok(tracks)
    }

    pub fn get_playlists(&self) -> Result<Vec<Playlist>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let mut stmt = conn
            .prepare(
                "
                SELECT id, name, description, source, source_url, artwork_url, created_at
                FROM playlists
                ORDER BY created_at DESC
                ",
            )
            .map_err(|e| format!("Failed to prepare playlists query: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                ))
            })
            .map_err(|e| format!("Failed to query playlists: {e}"))?;

        let mut raw_playlists = Vec::new();
        for r in rows {
            raw_playlists.push(r.map_err(|e| format!("Playlist row error: {e}"))?);
        }
        drop(stmt);

        let mut playlists = Vec::with_capacity(raw_playlists.len());
        for (id, name, description, source, source_url, artwork_url, created_at) in raw_playlists {
            let tracks = Self::load_playlist_tracks(&conn, &id)?;
            let effective_art = if !artwork_url.is_empty() {
                artwork_url
            } else {
                tracks
                    .first()
                    .map(|t| t.artwork_url.clone())
                    .unwrap_or_default()
            };
            let track_count = tracks.len();
            playlists.push(Playlist {
                id,
                name,
                description,
                source,
                source_url,
                artwork_url: effective_art,
                track_count,
                tracks,
                created_at,
            });
        }
        Ok(playlists)
    }

    pub fn create_playlist(&self, name: &str, description: &str) -> Result<Playlist, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let id = format!("local:{}", Uuid::new_v4());
        let created_at = Utc::now().to_rfc3339();
        conn.execute(
            "
            INSERT INTO playlists (id, name, description, source, source_url, artwork_url, created_at)
            VALUES (?1, ?2, ?3, 'local', NULL, '', ?4)
            ",
            params![id, name.trim(), description.trim(), created_at],
        )
        .map_err(|e| format!("Failed to create playlist: {e}"))?;

        Ok(Playlist {
            id,
            name: name.trim().to_string(),
            description: description.trim().to_string(),
            source: "local".to_string(),
            source_url: None,
            artwork_url: String::new(),
            track_count: 0,
            tracks: Vec::new(),
            created_at,
        })
    }

    pub fn upsert_playlist_with_tracks(&self, playlist: &Playlist) -> Result<Playlist, String> {
        let mut conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to start transaction: {e}"))?;

        let created_at = if playlist.created_at.is_empty() {
            Utc::now().to_rfc3339()
        } else {
            playlist.created_at.clone()
        };

        tx.execute(
            "
            INSERT INTO playlists (id, name, description, source, source_url, artwork_url, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                source = excluded.source,
                source_url = COALESCE(excluded.source_url, playlists.source_url),
                artwork_url = CASE
                    WHEN excluded.artwork_url != '' THEN excluded.artwork_url
                    ELSE playlists.artwork_url
                END
            ",
            params![
                playlist.id,
                playlist.name,
                playlist.description,
                playlist.source,
                playlist.source_url,
                playlist.artwork_url,
                created_at,
            ],
        )
        .map_err(|e| format!("Failed to upsert playlist {}: {e}", playlist.id))?;

        tx.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1",
            params![playlist.id],
        )
        .map_err(|e| format!("Failed to clear old playlist tracks: {e}"))?;

        let now = Utc::now().to_rfc3339();
        for (idx, track) in playlist.tracks.iter().enumerate() {
            Self::upsert_track_conn(&tx, track)?;
            let added_at_val = track
                .added_at
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(&now);
            tx.execute(
                "
                INSERT OR REPLACE INTO playlist_tracks (playlist_id, track_id, position, added_at)
                VALUES (?1, ?2, ?3, ?4)
                ",
                params![playlist.id, track.id, idx as i64, added_at_val],
            )
            .map_err(|e| format!("Failed to link track {} to playlist: {e}", track.id))?;
        }

        tx.commit()
            .map_err(|e| format!("Failed to commit playlist transaction: {e}"))?;

        let tracks = Self::load_playlist_tracks(&conn, &playlist.id)?;
        let track_count = tracks.len();
        Ok(Playlist {
            id: playlist.id.clone(),
            name: playlist.name.clone(),
            description: playlist.description.clone(),
            source: playlist.source.clone(),
            source_url: playlist.source_url.clone(),
            artwork_url: playlist.artwork_url.clone(),
            track_count,
            tracks,
            created_at,
        })
    }

    pub fn delete_playlist(&self, playlist_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute("DELETE FROM playlists WHERE id = ?1", params![playlist_id])
            .map_err(|e| format!("Failed to delete playlist {playlist_id}: {e}"))?;
        Ok(())
    }

    pub fn add_track_to_playlist(&self, playlist_id: &str, track: &Track) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        Self::upsert_track_conn(&conn, track)?;

        let next_pos: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_tracks WHERE playlist_id = ?1",
                params![playlist_id],
                |row| row.get(0),
            )
            .unwrap_or(0);

        let now = Utc::now().to_rfc3339();
        conn.execute(
            "
            INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position, added_at)
            VALUES (?1, ?2, ?3, ?4)
            ",
            params![playlist_id, track.id, next_pos, now],
        )
        .map_err(|e| format!("Failed to add track to playlist: {e}"))?;

        if !track.artwork_url.is_empty() {
            let _ = conn.execute(
                "UPDATE playlists SET artwork_url = ?1 WHERE id = ?2 AND artwork_url = ''",
                params![track.artwork_url, playlist_id],
            );
        }
        Ok(())
    }

    pub fn remove_track_from_playlist(
        &self,
        playlist_id: &str,
        track_id: &str,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "DELETE FROM playlist_tracks WHERE playlist_id = ?1 AND track_id = ?2",
            params![playlist_id, track_id],
        )
        .map_err(|e| format!("Failed to remove track from playlist: {e}"))?;
        Ok(())
    }

    // ─── Favorites ────────────────────────────────────────────────────────────

    pub fn get_favorites(&self) -> Result<Vec<Track>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let mut stmt = conn
            .prepare(
                "
                SELECT t.id, t.source, t.title, t.artist, t.album, t.album_id, t.duration_ms,
                       t.artwork_url, t.release_date, t.ytm_video_id, t.spotify_id,
                       t.is_explicit, t.play_count_text
                FROM favorites f
                INNER JOIN tracks t ON t.id = f.track_id
                ORDER BY f.added_at DESC
                ",
            )
            .map_err(|e| format!("Failed to prepare favorites query: {e}"))?;

        let rows = stmt
            .query_map([], Self::row_to_track)
            .map_err(|e| format!("Failed to query favorites: {e}"))?;

        let mut tracks = Vec::new();
        for r in rows {
            tracks.push(r.map_err(|e| format!("Favorite row error: {e}"))?);
        }
        Ok(tracks)
    }

    pub fn add_favorite(&self, track: &Track) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        Self::upsert_track_conn(&conn, track)?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT OR IGNORE INTO favorites (track_id, added_at) VALUES (?1, ?2)",
            params![track.id, now],
        )
        .map_err(|e| format!("Failed to add favorite: {e}"))?;
        Ok(())
    }

    pub fn add_favorites_batch(&self, tracks: &[Track]) -> Result<(), String> {
        if tracks.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to start favorites transaction: {e}"))?;
        let now = Utc::now().to_rfc3339();
        for track in tracks {
            Self::upsert_track_conn(&tx, track)?;
            tx.execute(
                "INSERT OR IGNORE INTO favorites (track_id, added_at) VALUES (?1, ?2)",
                params![track.id, now],
            )
            .map_err(|e| format!("Failed to add favorite {}: {e}", track.id))?;
        }
        tx.commit()
            .map_err(|e| format!("Failed to commit favorites transaction: {e}"))?;
        Ok(())
    }

    pub fn toggle_favorite(&self, track: &Track) -> Result<bool, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let exists: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM favorites WHERE track_id = ?1)",
                params![track.id],
                |row| row.get::<_, i64>(0),
            )
            .map_err(|e| format!("Failed to check favorite: {e}"))?
            != 0;

        if exists {
            conn.execute("DELETE FROM favorites WHERE track_id = ?1", params![track.id])
                .map_err(|e| format!("Failed to remove favorite: {e}"))?;
            Ok(false)
        } else {
            Self::upsert_track_conn(&conn, track)?;
            let now = Utc::now().to_rfc3339();
            conn.execute(
                "INSERT OR REPLACE INTO favorites (track_id, added_at) VALUES (?1, ?2)",
                params![track.id, now],
            )
            .map_err(|e| format!("Failed to add favorite: {e}"))?;
            Ok(true)
        }
    }

    // ─── Audio Matches ────────────────────────────────────────────────────────

    pub fn get_audio_match(&self, track_id: &str) -> Result<Option<AudioMatchRecord>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.query_row(
            "
            SELECT track_id, ytm_video_id, matched_title, matched_artist, duration_ms, is_override
            FROM audio_matches
            WHERE track_id = ?1
            ",
            params![track_id],
            |row| {
                Ok(AudioMatchRecord {
                    track_id: row.get(0)?,
                    ytm_video_id: row.get(1)?,
                    matched_title: row.get(2)?,
                    matched_artist: row.get(3)?,
                    duration_ms: row.get(4)?,
                    is_override: row.get::<_, i64>(5)? != 0,
                })
            },
        )
        .optional()
        .map_err(|e| format!("Failed to query audio_match: {e}"))
    }

    pub fn save_audio_match(&self, rec: &AudioMatchRecord) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "
            INSERT INTO audio_matches (
                track_id, ytm_video_id, matched_title, matched_artist, duration_ms, is_override, updated_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(track_id) DO UPDATE SET
                ytm_video_id = excluded.ytm_video_id,
                matched_title = COALESCE(excluded.matched_title, audio_matches.matched_title),
                matched_artist = COALESCE(excluded.matched_artist, audio_matches.matched_artist),
                duration_ms = CASE WHEN excluded.duration_ms > 0 THEN excluded.duration_ms ELSE audio_matches.duration_ms END,
                is_override = excluded.is_override,
                updated_at = excluded.updated_at
            ",
            params![
                rec.track_id,
                rec.ytm_video_id,
                rec.matched_title,
                rec.matched_artist,
                rec.duration_ms,
                if rec.is_override { 1i64 } else { 0i64 },
                now,
            ],
        )
        .map_err(|e| format!("Failed to save audio_match: {e}"))?;
        Ok(())
    }

    // ─── Lyrics Cache ─────────────────────────────────────────────────────────

    pub fn get_lyrics_with_custom(
        &self,
        track_id: &str,
    ) -> Result<Option<(LyricsData, bool)>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let row = conn
            .query_row(
                "
                SELECT provider, sync_type, lines_json, plain_text, offset_ms, COALESCE(is_custom, 0)
                FROM lyrics_cache
                WHERE track_id = ?1
                ",
                params![track_id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, i64>(4)?,
                        row.get::<_, i64>(5)? != 0,
                    ))
                },
            )
            .optional()
            .map_err(|e| format!("Failed to query lyrics_cache: {e}"))?;

        if let Some((provider, sync_type, lines_json, plain_text, offset_ms, is_custom)) = row {
            if provider == "__offset_only__" {
                return Ok(None);
            }
            let lines: Vec<LyricLine> = serde_json::from_str(&lines_json).unwrap_or_default();
            Ok(Some((
                LyricsData {
                    track_id: track_id.to_string(),
                    provider,
                    sync_type,
                    lines,
                    plain_text,
                    offset_ms,
                    is_custom,
                },
                is_custom,
            )))
        } else {
            Ok(None)
        }
    }

    pub fn get_lyrics(&self, track_id: &str) -> Result<Option<LyricsData>, String> {
        Ok(self.get_lyrics_with_custom(track_id)?.map(|(data, _)| data))
    }

    pub fn get_lyrics_offset(&self, track_id: &str) -> Result<i64, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let offset = conn
            .query_row(
                "SELECT offset_ms FROM lyrics_cache WHERE track_id = ?1",
                params![track_id],
                |row| row.get::<_, i64>(0),
            )
            .optional()
            .map_err(|e| format!("Failed to query lyrics offset: {e}"))?;
        Ok(offset.unwrap_or(0))
    }

    pub fn save_lyrics_with_custom(&self, data: &LyricsData, is_custom: bool) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let lines_json =
            serde_json::to_string(&data.lines).map_err(|e| format!("Serialize lyrics err: {e}"))?;
        let now = Utc::now().to_rfc3339();
        let custom_flag: i64 = if is_custom { 1 } else { 0 };
        conn.execute(
            "
            INSERT INTO lyrics_cache (track_id, provider, sync_type, lines_json, plain_text, offset_ms, is_custom, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(track_id) DO UPDATE SET
                provider = excluded.provider,
                sync_type = excluded.sync_type,
                lines_json = excluded.lines_json,
                plain_text = excluded.plain_text,
                offset_ms = lyrics_cache.offset_ms,
                is_custom = excluded.is_custom,
                updated_at = excluded.updated_at
            ",
            params![
                data.track_id,
                data.provider,
                data.sync_type,
                lines_json,
                data.plain_text,
                data.offset_ms,
                custom_flag,
                now,
            ],
        )
        .map_err(|e| format!("Failed to save lyrics_cache: {e}"))?;
        Ok(())
    }

    pub fn save_lyrics(&self, data: &LyricsData) -> Result<(), String> {
        self.save_lyrics_with_custom(data, false)
    }

    pub fn get_lyrics_translation(
        &self,
        track_id: &str,
        target_lang: &str,
        mode: &str,
    ) -> Result<Option<LyricsTranslationResult>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let row = conn
            .query_row(
                "
                SELECT translations_json, romanizations_json
                FROM lyrics_translations
                WHERE track_id = ?1 AND target_lang = ?2 AND mode = ?3
                ",
                params![track_id, target_lang, mode],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(|e| format!("Failed to query lyrics_translations: {e}"))?;

        if let Some((translations_json, romanizations_json)) = row {
            let translations: Vec<Option<String>> =
                serde_json::from_str(&translations_json).unwrap_or_default();
            let romanizations: Vec<Option<String>> =
                serde_json::from_str(&romanizations_json).unwrap_or_default();
            Ok(Some(LyricsTranslationResult {
                track_id: track_id.to_string(),
                target_lang: target_lang.to_string(),
                mode: mode.to_string(),
                translations,
                romanizations,
                cached: true,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn save_lyrics_translation(&self, res: &LyricsTranslationResult) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let translations_json = serde_json::to_string(&res.translations)
            .map_err(|e| format!("Serialize translations err: {e}"))?;
        let romanizations_json = serde_json::to_string(&res.romanizations)
            .map_err(|e| format!("Serialize romanizations err: {e}"))?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "
            INSERT INTO lyrics_translations (track_id, target_lang, mode, translations_json, romanizations_json, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            ON CONFLICT(track_id, target_lang, mode) DO UPDATE SET
                translations_json = excluded.translations_json,
                romanizations_json = excluded.romanizations_json,
                updated_at = excluded.updated_at
            ",
            params![
                res.track_id,
                res.target_lang,
                res.mode,
                translations_json,
                romanizations_json,
                now,
            ],
        )
        .map_err(|e| format!("Failed to save lyrics_translations: {e}"))?;
        Ok(())
    }

    pub fn delete_lyrics_translations(&self, track_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "DELETE FROM lyrics_translations WHERE track_id = ?1",
            params![track_id],
        )
        .map_err(|e| format!("Failed to delete lyrics_translations: {e}"))?;
        Ok(())
    }

    pub fn set_lyrics_offset(&self, track_id: &str, offset_ms: i64) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "
            INSERT INTO lyrics_cache (track_id, provider, sync_type, lines_json, plain_text, offset_ms, updated_at)
            VALUES (?1, '__offset_only__', 'none', '[]', '', ?2, ?3)
            ON CONFLICT(track_id) DO UPDATE SET
                offset_ms = excluded.offset_ms,
                updated_at = excluded.updated_at
            ",
            params![track_id, offset_ms, now],
        )
        .map_err(|e| format!("Failed to save lyrics offset: {e}"))?;
        Ok(())
    }

    // ─── Loopy Loop Configs ───────────────────────────────────────────────────

    pub fn get_loopy(&self, track_id: &str) -> Result<LoopyConfig, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let row = conn
            .query_row(
                "
                SELECT loop_enabled, start_sec, end_sec, skip_zones_json
                FROM loopy_configs
                WHERE track_id = ?1
                ",
                params![track_id],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)? != 0,
                        row.get::<_, Option<f64>>(1)?,
                        row.get::<_, Option<f64>>(2)?,
                        row.get::<_, String>(3)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| format!("Failed to query loopy_configs: {e}"))?;

        if let Some((loop_enabled, start_sec, end_sec, skip_zones_json)) = row {
            let skip_zones: Vec<SkipZone> =
                serde_json::from_str(&skip_zones_json).unwrap_or_default();
            Ok(LoopyConfig {
                track_id: track_id.to_string(),
                loop_enabled,
                start_sec,
                end_sec,
                skip_zones,
            })
        } else {
            Ok(LoopyConfig {
                track_id: track_id.to_string(),
                loop_enabled: false,
                start_sec: None,
                end_sec: None,
                skip_zones: Vec::new(),
            })
        }
    }

    pub fn save_loopy(&self, config: &LoopyConfig) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let skip_zones_json = serde_json::to_string(&config.skip_zones)
            .map_err(|e| format!("Serialize skip_zones err: {e}"))?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "
            INSERT INTO loopy_configs (track_id, loop_enabled, start_sec, end_sec, skip_zones_json, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            ON CONFLICT(track_id) DO UPDATE SET
                loop_enabled = excluded.loop_enabled,
                start_sec = excluded.start_sec,
                end_sec = excluded.end_sec,
                skip_zones_json = excluded.skip_zones_json,
                updated_at = excluded.updated_at
            ",
            params![
                config.track_id,
                if config.loop_enabled { 1i64 } else { 0i64 },
                config.start_sec,
                config.end_sec,
                skip_zones_json,
                now,
            ],
        )
        .map_err(|e| format!("Failed to save loopy config: {e}"))?;
        Ok(())
    }

    // ─── Play History & Stats ─────────────────────────────────────────────────

    pub fn record_play(&self, track: &Track, listened_ms: i64) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        Self::upsert_track_conn(&conn, track)?;
        let now = Utc::now().to_rfc3339();
        let safe_ms = listened_ms.max(0);
        conn.execute(
            "INSERT INTO play_history (track_id, listened_ms, played_at) VALUES (?1, ?2, ?3)",
            params![track.id, safe_ms, now],
        )
        .map_err(|e| format!("Failed to record play: {e}"))?;
        Ok(())
    }

    pub fn get_stats(&self) -> Result<ListeningStats, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;

        let (total_plays, total_ms, unique_tracks): (i64, i64, i64) = conn
            .query_row(
                "
                SELECT COUNT(*), COALESCE(SUM(listened_ms), 0), COUNT(DISTINCT track_id)
                FROM play_history
                ",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .map_err(|e| format!("Failed to aggregate play_history: {e}"))?;

        let unique_artists: i64 = conn
            .query_row(
                "
                SELECT COUNT(DISTINCT t.artist)
                FROM play_history ph
                INNER JOIN tracks t ON t.id = ph.track_id
                WHERE t.artist != ''
                ",
                [],
                |row| row.get(0),
            )
            .unwrap_or(0);

        // Top Tracks (up to 15)
        let mut top_tracks_stmt = conn
            .prepare(
                "
                SELECT t.title, t.artist, t.artwork_url, COUNT(ph.id) AS plays,
                       COALESCE(SUM(ph.listened_ms), 0) AS total_ms, t.id
                FROM play_history ph
                INNER JOIN tracks t ON t.id = ph.track_id
                GROUP BY t.id
                ORDER BY plays DESC, total_ms DESC
                LIMIT 15
                ",
            )
            .map_err(|e| format!("Failed to prepare top_tracks query: {e}"))?;

        let top_tracks: Vec<TopItem> = top_tracks_stmt
            .query_map([], |row| {
                Ok(TopItem {
                    name: row.get(0)?,
                    subtitle: row.get(1)?,
                    artwork_url: row.get(2)?,
                    play_count: row.get(3)?,
                    total_ms: row.get(4)?,
                    track_id: Some(row.get(5)?),
                })
            })
            .map_err(|e| format!("Failed to query top_tracks: {e}"))?
            .filter_map(|r| r.ok())
            .collect();

        // Top Artists (up to 15)
        let mut top_artists_stmt = conn
            .prepare(
                "
                SELECT t.artist,
                       COUNT(DISTINCT t.id) || ' tracks',
                       MAX(t.artwork_url),
                       COUNT(ph.id) AS plays,
                       COALESCE(SUM(ph.listened_ms), 0) AS total_ms
                FROM play_history ph
                INNER JOIN tracks t ON t.id = ph.track_id
                WHERE t.artist != ''
                GROUP BY t.artist
                ORDER BY plays DESC, total_ms DESC
                LIMIT 15
                ",
            )
            .map_err(|e| format!("Failed to prepare top_artists query: {e}"))?;

        let top_artists: Vec<TopItem> = top_artists_stmt
            .query_map([], |row| {
                Ok(TopItem {
                    name: row.get(0)?,
                    subtitle: row.get(1)?,
                    artwork_url: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    play_count: row.get(3)?,
                    total_ms: row.get(4)?,
                    track_id: None,
                })
            })
            .map_err(|e| format!("Failed to query top_artists: {e}"))?
            .filter_map(|r| r.ok())
            .collect();

        // Recent plays (deduplicated most-recent 25 tracks)
        let mut recent_stmt = conn
            .prepare(
                "
                SELECT t.id, t.source, t.title, t.artist, t.album, t.album_id, t.duration_ms,
                       t.artwork_url, t.release_date, t.ytm_video_id, t.spotify_id,
                       t.is_explicit, t.play_count_text
                FROM tracks t
                INNER JOIN (
                    SELECT track_id, MAX(id) AS last_play_id
                    FROM play_history
                    GROUP BY track_id
                ) latest ON latest.track_id = t.id
                ORDER BY latest.last_play_id DESC
                LIMIT 25
                ",
            )
            .map_err(|e| format!("Failed to prepare recent_plays query: {e}"))?;

        let recent_plays: Vec<Track> = recent_stmt
            .query_map([], Self::row_to_track)
            .map_err(|e| format!("Failed to query recent_plays: {e}"))?
            .filter_map(|r| r.ok())
            .collect();

        Ok(ListeningStats {
            total_plays,
            total_ms,
            unique_tracks,
            unique_artists,
            top_tracks,
            top_artists,
            recent_plays,
        })
    }

    // ─── Settings ─────────────────────────────────────────────────────────────

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| format!("Failed to get setting {key}: {e}"))
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|e| format!("Failed to set setting {key}: {e}"))?;
        Ok(())
    }

    pub fn delete_setting(&self, key: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute("DELETE FROM settings WHERE key = ?1", params![key])
            .map_err(|e| format!("Failed to delete setting {key}: {e}"))?;
        Ok(())
    }

    pub fn invalidate_expiry_if_token_matches(
        &self,
        token_key: &str,
        expiry_key: &str,
        expected_token: Option<&str>,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let should_invalidate = match expected_token.map(str::trim).filter(|s| !s.is_empty()) {
            Some(expected) => {
                let current: Option<String> = conn
                    .query_row(
                        "SELECT value FROM settings WHERE key = ?1",
                        params![token_key],
                        |row| row.get::<_, String>(0),
                    )
                    .optional()
                    .map_err(|e| format!("Failed to check setting {token_key}: {e}"))?;
                current.as_deref().map(str::trim) == Some(expected)
            }
            None => true,
        };

        if should_invalidate {
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?1, '0') ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![expiry_key],
            )
            .map_err(|e| format!("Failed to invalidate setting {expiry_key}: {e}"))?;
        }
        Ok(())
    }

    // ─── Blocked Artists ──────────────────────────────────────────────────────

    pub fn get_blocked_artists(&self) -> Result<Vec<BlockedArtist>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let mut stmt = conn
            .prepare(
                "SELECT artist_key, artist_name, created_at FROM blocked_artists ORDER BY created_at DESC",
            )
            .map_err(|e| format!("Failed to prepare blocked_artists query: {e}"))?;
        let rows = stmt
            .query_map([], |row| {
                Ok(BlockedArtist {
                    artist_key: row.get(0)?,
                    artist_name: row.get(1)?,
                    created_at: row.get(2)?,
                })
            })
            .map_err(|e| format!("Failed to query blocked_artists: {e}"))?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn block_artist(&self, artist_name: &str) -> Result<(), String> {
        let trimmed = artist_name.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let key = trimmed.to_lowercase();
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT OR REPLACE INTO blocked_artists (artist_key, artist_name, created_at) VALUES (?1, ?2, ?3)",
            params![key, trimmed, now],
        )
        .map_err(|e| format!("Failed to block artist {trimmed}: {e}"))?;
        Ok(())
    }

    pub fn unblock_artist(&self, artist_key: &str) -> Result<(), String> {
        let key = artist_key.trim().to_lowercase();
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "DELETE FROM blocked_artists WHERE artist_key = ?1",
            params![key],
        )
        .map_err(|e| format!("Failed to unblock artist {artist_key}: {e}"))?;
        Ok(())
    }

    // ─── Custom EQ Presets ────────────────────────────────────────────────────

    pub fn get_custom_eq_presets(&self) -> Result<Vec<CustomEqPreset>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let mut stmt = conn
            .prepare(
                "SELECT name, gains_json, updated_at FROM custom_eq_presets ORDER BY updated_at DESC",
            )
            .map_err(|e| format!("Failed to prepare custom_eq_presets query: {e}"))?;
        let rows = stmt
            .query_map([], |row| {
                let name: String = row.get(0)?;
                let gains_json: String = row.get(1)?;
                let updated_at: String = row.get(2)?;
                let gains: Vec<f64> = serde_json::from_str(&gains_json).unwrap_or_default();
                Ok(CustomEqPreset {
                    name,
                    gains,
                    updated_at,
                })
            })
            .map_err(|e| format!("Failed to query custom_eq_presets: {e}"))?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn save_custom_eq_preset(&self, name: &str, gains: &[f64]) -> Result<(), String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("Preset name cannot be empty".to_string());
        }
        let gains_json = serde_json::to_string(gains)
            .map_err(|e| format!("Failed to serialize EQ gains: {e}"))?;
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT INTO custom_eq_presets (name, gains_json, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(name) DO UPDATE SET gains_json = excluded.gains_json, updated_at = excluded.updated_at",
            params![trimmed, gains_json, now],
        )
        .map_err(|e| format!("Failed to save custom EQ preset {trimmed}: {e}"))?;
        Ok(())
    }

    pub fn delete_custom_eq_preset(&self, name: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "DELETE FROM custom_eq_presets WHERE name = ?1",
            params![name.trim()],
        )
        .map_err(|e| format!("Failed to delete custom EQ preset {name}: {e}"))?;
        Ok(())
    }

    // ─── Local Folders ────────────────────────────────────────────────────────

    pub fn get_local_folders(&self) -> Result<Vec<String>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let mut stmt = conn
            .prepare("SELECT path FROM local_folders ORDER BY added_at DESC")
            .map_err(|e| format!("Failed to prepare local_folders query: {e}"))?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| format!("Failed to query local_folders: {e}"))?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn add_local_folder(&self, path: &str) -> Result<(), String> {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err("Folder path cannot be empty".to_string());
        }
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT OR REPLACE INTO local_folders (path, added_at) VALUES (?1, ?2)",
            params![trimmed, now],
        )
        .map_err(|e| format!("Failed to add local folder {trimmed}: {e}"))?;
        Ok(())
    }

    pub fn remove_local_folder(&self, path: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "DELETE FROM local_folders WHERE path = ?1",
            params![path.trim()],
        )
        .map_err(|e| format!("Failed to remove local folder {path}: {e}"))?;
        Ok(())
    }

    // ─── Search History ───────────────────────────────────────────────────────

    pub fn get_search_history(&self) -> Result<Vec<String>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let mut stmt = conn
            .prepare("SELECT query FROM search_history ORDER BY searched_at DESC LIMIT 15")
            .map_err(|e| format!("Failed to prepare search_history query: {e}"))?;
        let rows = stmt
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|e| format!("Failed to query search_history: {e}"))?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    pub fn add_search_history(&self, query: &str) -> Result<(), String> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(());
        }
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT INTO search_history (query, searched_at) VALUES (?1, ?2) ON CONFLICT(query) DO UPDATE SET searched_at = excluded.searched_at",
            params![trimmed, now],
        )
        .map_err(|e| format!("Failed to add search history: {e}"))?;
        Ok(())
    }

    pub fn clear_search_history(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute("DELETE FROM search_history", [])
            .map_err(|e| format!("Failed to clear search_history: {e}"))?;
        Ok(())
    }

    // ─── Track Beat Maps ──────────────────────────────────────────────────────

    pub fn get_track_beat_map(&self, track_id: &str) -> Result<Option<TrackBeatMap>, String> {
        #[derive(Deserialize)]
        struct BeatsPayload {
            beats_ms: Vec<u32>,
            beat_strengths: Vec<u8>,
        }
        #[derive(Default, Deserialize)]
        struct AnalysisPayload {
            #[serde(default)]
            waveform: Vec<u8>,
            #[serde(default)]
            lufs: f32,
            #[serde(default)]
            gain_db: f32,
            #[serde(default)]
            bpm: f32,
            #[serde(default)]
            key_name: String,
            #[serde(default)]
            camelot: String,
            #[serde(default)]
            intro_end_ms: u32,
            #[serde(default)]
            outro_start_ms: u32,
        }

        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let row = conn
            .query_row(
                "SELECT step_ms, envelope_b64, beats_json, COALESCE(analysis_json, '{}'), updated_at FROM track_beat_maps WHERE track_id = ?1",
                params![track_id],
                |row| {
                    Ok((
                        row.get::<_, u32>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, i64>(4)?,
                    ))
                },
            )
            .optional()
            .map_err(|e| format!("Failed to query track_beat_maps for {track_id}: {e}"))?;

        let Some((step_ms, envelope_b64, beats_json, analysis_json, updated_at)) = row else {
            return Ok(None);
        };

        let envelope = base64::engine::general_purpose::STANDARD
            .decode(envelope_b64.as_bytes())
            .map_err(|e| format!("Failed to decode beat map envelope for {track_id}: {e}"))?;
        let payload: BeatsPayload = serde_json::from_str(&beats_json)
            .map_err(|e| format!("Failed to parse beat map beats_json for {track_id}: {e}"))?;
        let analysis: AnalysisPayload = serde_json::from_str(&analysis_json).unwrap_or_default();

        Ok(Some(TrackBeatMap {
            track_id: track_id.to_string(),
            step_ms,
            envelope,
            beats_ms: payload.beats_ms,
            beat_strengths: payload.beat_strengths,
            waveform: analysis.waveform,
            lufs: analysis.lufs,
            gain_db: analysis.gain_db,
            bpm: analysis.bpm,
            key_name: analysis.key_name,
            camelot: analysis.camelot,
            intro_end_ms: analysis.intro_end_ms,
            outro_start_ms: analysis.outro_start_ms,
            updated_at,
        }))
    }

    pub fn save_track_beat_map(&self, map: &TrackBeatMap) -> Result<(), String> {
        #[derive(Serialize)]
        struct BeatsPayload<'a> {
            beats_ms: &'a [u32],
            beat_strengths: &'a [u8],
        }
        #[derive(Serialize)]
        struct AnalysisPayload<'a> {
            waveform: &'a [u8],
            lufs: f32,
            gain_db: f32,
            bpm: f32,
            key_name: &'a str,
            camelot: &'a str,
            intro_end_ms: u32,
            outro_start_ms: u32,
        }

        let envelope_b64 = base64::engine::general_purpose::STANDARD.encode(&map.envelope);
        let beats_json = serde_json::to_string(&BeatsPayload {
            beats_ms: &map.beats_ms,
            beat_strengths: &map.beat_strengths,
        })
        .map_err(|e| format!("Failed to serialize beats_json: {e}"))?;
        let analysis_json = serde_json::to_string(&AnalysisPayload {
            waveform: &map.waveform,
            lufs: map.lufs,
            gain_db: map.gain_db,
            bpm: map.bpm,
            key_name: &map.key_name,
            camelot: &map.camelot,
            intro_end_ms: map.intro_end_ms,
            outro_start_ms: map.outro_start_ms,
        })
        .map_err(|e| format!("Failed to serialize analysis_json: {e}"))?;
        let updated_at = if map.updated_at > 0 {
            map.updated_at
        } else {
            Utc::now().timestamp()
        };

        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT OR REPLACE INTO track_beat_maps (track_id, step_ms, envelope_b64, beats_json, analysis_json, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![map.track_id, map.step_ms, envelope_b64, beats_json, analysis_json, updated_at],
        )
        .map_err(|e| format!("Failed to save track_beat_map for {}: {e}", map.track_id))?;
        Ok(())
    }

    // ─── Art Palettes ─────────────────────────────────────────────────────────

    pub fn get_art_palette(&self, image_url: &str) -> Result<Option<Vec<String>>, String> {
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        let row: Option<String> = conn
            .query_row(
                "SELECT colors_json FROM art_palettes WHERE image_url = ?1",
                params![image_url],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to query art_palettes: {e}"))?;
        match row {
            Some(json) => {
                let colors: Vec<String> = serde_json::from_str(&json)
                    .map_err(|e| format!("Failed to parse art_palettes colors_json: {e}"))?;
                Ok(Some(colors))
            }
            None => Ok(None),
        }
    }

    pub fn save_art_palette(&self, image_url: &str, colors: &[String]) -> Result<(), String> {
        let colors_json = serde_json::to_string(colors)
            .map_err(|e| format!("Failed to serialize art_palettes colors_json: {e}"))?;
        let updated_at = Utc::now().timestamp();
        let conn = self.conn.lock().map_err(|e| format!("DB lock poisoned: {e}"))?;
        conn.execute(
            "INSERT OR REPLACE INTO art_palettes (image_url, colors_json, updated_at) VALUES (?1, ?2, ?3)",
            params![image_url, colors_json, updated_at],
        )
        .map_err(|e| format!("Failed to save art_palette: {e}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn track_beat_map_round_trip() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        let db = Database {
            conn: Mutex::new(conn),
        };
        db.init_schema().expect("init_schema");

        assert!(db.get_track_beat_map("track:1").unwrap().is_none());

        let original = TrackBeatMap {
            track_id: "track:1".to_string(),
            step_ms: 20,
            envelope: vec![0, 42, 128, 255, 64],
            beats_ms: vec![40, 420, 800],
            beat_strengths: vec![200, 245, 190],
            waveform: vec![10, 50, 200, 255],
            lufs: -11.5,
            gain_db: -2.5,
            bpm: 160.0,
            key_name: "C Minor".to_string(),
            camelot: "5A".to_string(),
            intro_end_ms: 500,
            outro_start_ms: 185000,
            updated_at: 1700000000,
        };
        db.save_track_beat_map(&original).expect("save_track_beat_map");

        let loaded = db
            .get_track_beat_map("track:1")
            .expect("get_track_beat_map")
            .expect("expected cached beat map");
        assert_eq!(loaded.track_id, original.track_id);
        assert_eq!(loaded.step_ms, original.step_ms);
        assert_eq!(loaded.envelope, original.envelope);
        assert_eq!(loaded.beats_ms, original.beats_ms);
        assert_eq!(loaded.beat_strengths, original.beat_strengths);
        assert_eq!(loaded.waveform, original.waveform);
        assert!((loaded.lufs - original.lufs).abs() < 1e-4);
        assert!((loaded.gain_db - original.gain_db).abs() < 1e-4);
        assert!((loaded.bpm - original.bpm).abs() < 1e-4);
        assert_eq!(loaded.key_name, original.key_name);
        assert_eq!(loaded.camelot, original.camelot);
        assert_eq!(loaded.intro_end_ms, original.intro_end_ms);
        assert_eq!(loaded.outro_start_ms, original.outro_start_ms);
        assert_eq!(loaded.updated_at, original.updated_at);
    }

    #[test]
    fn art_palette_round_trip() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        let db = Database {
            conn: Mutex::new(conn),
        };
        db.init_schema().expect("init_schema");

        let url = "https://example.com/cover.jpg";
        assert!(db.get_art_palette(url).unwrap().is_none());

        let colors = vec!["#e6283c".to_string(), "#28d25a".to_string(), "#326ef0".to_string()];
        db.save_art_palette(url, &colors).expect("save_art_palette");

        let loaded = db.get_art_palette(url).expect("get_art_palette").expect("cached palette");
        assert_eq!(loaded, colors);
    }
}
