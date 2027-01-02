use std::io::{Read, Write};
use std::sync::mpsc::{self, Sender};
use std::time::{Duration, Instant};

use chrono::Utc;
use serde_json::{json, Value};
use uuid::Uuid;

use crate::models::Track;

pub const DISCORD_APP_ID: &str = "1588818624771268741";
pub const FALLBACK_ICON_URL: &str =
    "https://raw.githubusercontent.com/Basbousa-Ops/aether-player/main/src-tauri/icons/128x128.png";
pub const GET_AETHER_URL: &str = "https://github.com/Basbousa-Ops/aether-player";

const INITIAL_BACKOFF_SECS: u64 = 5;
const MAX_BACKOFF_SECS: u64 = 60;
const MAX_FRAME_LEN: usize = 1_048_576;

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;
const OP_PING: u32 = 3;
const OP_PONG: u32 = 4;

enum RpcCommand {
    Update {
        track: Option<Track>,
        is_playing: bool,
        position_ms: i64,
        show_as: String,
    },
    Clear,
}

trait IpcTransport: Read + Write + Send {}
impl<T: Read + Write + Send> IpcTransport for T {}

struct NativeDiscordIpc {
    stream: Box<dyn IpcTransport>,
}

impl NativeDiscordIpc {
    fn connect(client_id: &str) -> Result<Self, String> {
        let stream = open_discord_ipc_stream()?;
        let mut ipc = Self { stream };
        ipc.handshake(client_id)?;
        Ok(ipc)
    }

    fn handshake(&mut self, client_id: &str) -> Result<(), String> {
        let payload = json!({
            "v": 1,
            "client_id": client_id,
        });
        write_frame(&mut *self.stream, OP_HANDSHAKE, &payload)?;

        loop {
            let (op, body) = read_frame(&mut *self.stream)?;
            match op {
                OP_PING => {
                    let _ = write_frame(&mut *self.stream, OP_PONG, &body);
                    continue;
                }
                OP_CLOSE => {
                    return Err(format!("Discord IPC closed during handshake: {body}"));
                }
                OP_FRAME => {
                    check_discord_error_payload(&body)?;
                    return Ok(());
                }
                other => {
                    return Err(format!(
                        "Unexpected Discord IPC opcode during handshake: {other}"
                    ));
                }
            }
        }
    }

    fn send_command(&mut self, payload: &Value) -> Result<(), String> {
        write_frame(&mut *self.stream, OP_FRAME, payload)?;

        loop {
            let (op, body) = read_frame(&mut *self.stream)?;
            match op {
                OP_PING => {
                    let _ = write_frame(&mut *self.stream, OP_PONG, &body);
                    continue;
                }
                OP_CLOSE => {
                    return Err(format!("Discord IPC closed connection: {body}"));
                }
                OP_FRAME => {
                    check_discord_error_payload(&body)?;
                    return Ok(());
                }
                OP_PONG => continue,
                other => {
                    return Err(format!("Unexpected Discord IPC response opcode: {other}"));
                }
            }
        }
    }

    fn set_activity(
        &mut self,
        track: &Track,
        is_playing: bool,
        position_ms: i64,
        show_as: &str,
    ) -> Result<(), String> {
        let now_ms = Utc::now().timestamp_millis();
        let payload = build_set_activity_payload(
            std::process::id(),
            track,
            is_playing,
            position_ms,
            show_as,
            now_ms,
            &Uuid::new_v4().to_string(),
        );
        self.send_command(&payload)
    }

    fn clear_activity(&mut self) -> Result<(), String> {
        let payload = build_clear_activity_payload(
            std::process::id(),
            &Uuid::new_v4().to_string(),
        );
        self.send_command(&payload)
    }
}

#[cfg(target_os = "windows")]
fn open_discord_ipc_stream() -> Result<Box<dyn IpcTransport>, String> {
    use std::fs::OpenOptions;

    let mut last_err = String::new();
    for idx in 0..10 {
        let pipe_path = format!(r"\\.\pipe\discord-ipc-{idx}");
        match OpenOptions::new().read(true).write(true).open(&pipe_path) {
            Ok(file) => return Ok(Box::new(file)),
            Err(e) => {
                last_err = format!("{pipe_path}: {e}");
            }
        }
    }
    Err(format!(
        "No Discord IPC named pipe available (last error: {last_err})"
    ))
}

#[cfg(unix)]
fn open_discord_ipc_stream() -> Result<Box<dyn IpcTransport>, String> {
    use std::os::unix::net::UnixStream;
    use std::path::PathBuf;

    let mut candidate_dirs: Vec<PathBuf> = Vec::new();
    for var in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
        if let Ok(val) = std::env::var(var) {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                candidate_dirs.push(PathBuf::from(trimmed));
            }
        }
    }
    candidate_dirs.push(PathBuf::from("/tmp"));

    let mut last_err = String::new();
    for dir in candidate_dirs {
        for idx in 0..10 {
            let sock_path = dir.join(format!("discord-ipc-{idx}"));
            match UnixStream::connect(&sock_path) {
                Ok(stream) => return Ok(Box::new(stream)),
                Err(e) => {
                    last_err = format!("{}: {e}", sock_path.display());
                }
            }
        }
    }
    Err(format!(
        "No Discord IPC unix socket available (last error: {last_err})"
    ))
}

#[cfg(not(any(target_os = "windows", unix)))]
fn open_discord_ipc_stream() -> Result<Box<dyn IpcTransport>, String> {
    Err("Discord IPC transport is not supported on this platform".to_string())
}

fn encode_frame(op: u32, payload: &Value) -> Result<Vec<u8>, String> {
    let body = serde_json::to_vec(payload)
        .map_err(|e| format!("Failed to serialize Discord IPC JSON: {e}"))?;
    if body.is_empty() || body.len() > MAX_FRAME_LEN {
        return Err(format!(
            "Discord IPC outgoing frame length out of bounds: {}",
            body.len()
        ));
    }
    let mut frame = Vec::with_capacity(8 + body.len());
    frame.extend_from_slice(&op.to_le_bytes());
    frame.extend_from_slice(&(body.len() as u32).to_le_bytes());
    frame.extend_from_slice(&body);
    Ok(frame)
}

fn write_frame<W: Write + ?Sized>(writer: &mut W, op: u32, payload: &Value) -> Result<(), String> {
    let frame = encode_frame(op, payload)?;
    writer
        .write_all(&frame)
        .map_err(|e| format!("Discord IPC write failed: {e}"))?;
    writer
        .flush()
        .map_err(|e| format!("Discord IPC flush failed: {e}"))?;
    Ok(())
}

fn read_frame<R: Read + ?Sized>(reader: &mut R) -> Result<(u32, Value), String> {
    let mut header = [0u8; 8];
    reader
        .read_exact(&mut header)
        .map_err(|e| format!("Discord IPC read header failed: {e}"))?;

    let op = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;

    if len == 0 || len > MAX_FRAME_LEN {
        return Err(format!(
            "Discord IPC frame length invalid or exceeds 1 MiB: {len}"
        ));
    }

    let mut buf = vec![0u8; len];
    reader
        .read_exact(&mut buf)
        .map_err(|e| format!("Discord IPC read body failed: {e}"))?;

    let body: Value = serde_json::from_slice(&buf)
        .map_err(|e| format!("Discord IPC invalid JSON payload: {e}"))?;

    Ok((op, body))
}

fn check_discord_error_payload(body: &Value) -> Result<(), String> {
    let evt = body.get("evt").and_then(|v| v.as_str());
    let has_error_evt = evt == Some("ERROR");
    let code = body
        .get("code")
        .and_then(|v| v.as_i64())
        .or_else(|| body.get("data").and_then(|d| d.get("code")).and_then(|v| v.as_i64()));

    if has_error_evt || matches!(code, Some(c) if c != 0) {
        let msg = body
            .get("message")
            .and_then(|v| v.as_str())
            .or_else(|| {
                body.get("data")
                    .and_then(|d| d.get("message"))
                    .and_then(|v| v.as_str())
            })
            .unwrap_or("Unknown Discord IPC error");
        return Err(format!(
            "Discord IPC error (code={:?}): {}",
            code, msg
        ));
    }
    Ok(())
}

pub fn map_status_display_type(show_as: &str) -> u8 {
    match show_as.trim().to_ascii_lowercase().as_str() {
        "artist" => 1,
        "song" | "track" => 2,
        _ => 0,
    }
}

pub fn clamp_discord_text(s: &str, max_chars: usize) -> String {
    let max_len = max_chars.max(2);
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return "Aether".to_string();
    }
    let count = trimmed.chars().count();
    if count == 1 {
        return format!("{trimmed} ");
    }
    if count <= max_len {
        trimmed.to_string()
    } else {
        let mut out: String = trimmed.chars().take(max_len - 1).collect();
        out.push('…');
        out
    }
}

pub fn resolve_large_image(artwork_url: &str) -> String {
    let trimmed = artwork_url.trim();
    if trimmed.starts_with("https://") && trimmed.len() <= 256 {
        trimmed.to_string()
    } else {
        FALLBACK_ICON_URL.to_string()
    }
}

pub fn build_set_activity_payload(
    pid: u32,
    track: &Track,
    is_playing: bool,
    position_ms: i64,
    show_as: &str,
    now_ms: i64,
    nonce: &str,
) -> Value {
    let status_display_type = map_status_display_type(show_as);
    let details = clamp_discord_text(&track.title, 128);
    let state = if is_playing {
        clamp_discord_text(&track.artist, 128)
    } else {
        let artist_clean = track.artist.trim();
        let paused_raw = if artist_clean.is_empty() {
            "Paused • Aether".to_string()
        } else {
            format!("Paused • {artist_clean}")
        };
        clamp_discord_text(&paused_raw, 128)
    };
    let large_text = if track.album.trim().is_empty() {
        "Aether".to_string()
    } else {
        clamp_discord_text(&track.album, 128)
    };
    let large_image = resolve_large_image(&track.artwork_url);

    let mut activity = json!({
        "type": 2,
        "status_display_type": status_display_type,
        "details": details,
        "state": state,
        "assets": {
            "large_image": large_image,
            "large_text": large_text,
            "small_image": FALLBACK_ICON_URL,
            "small_text": "Aether",
        },
        "buttons": [
            {
                "label": "Get Aether",
                "url": GET_AETHER_URL,
            }
        ],
    });

    if is_playing && track.duration_ms > 0 {
        let pos_ms = position_ms.clamp(0, track.duration_ms);
        let start_ms = now_ms - pos_ms;
        let end_ms = start_ms + track.duration_ms;
        if let Some(obj) = activity.as_object_mut() {
            obj.insert(
                "timestamps".to_string(),
                json!({
                    "start": start_ms,
                    "end": end_ms,
                }),
            );
        }
    }

    json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": activity,
        },
        "nonce": nonce,
    })
}

pub fn build_clear_activity_payload(pid: u32, nonce: &str) -> Value {
    json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": Value::Null,
        },
        "nonce": nonce,
    })
}

#[cfg(not(target_os = "android"))]
pub struct DiscordRpcManager {
    tx: Sender<RpcCommand>,
}

#[cfg(not(target_os = "android"))]
impl DiscordRpcManager {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<RpcCommand>();

        std::thread::Builder::new()
            .name("aether-discord-rpc".to_string())
            .spawn(move || {
                let mut client: Option<NativeDiscordIpc> = None;
                let mut last_connect_fail: Option<Instant> = None;
                let mut backoff_secs: u64 = INITIAL_BACKOFF_SECS;
                let mut consecutive_failures: u32 = 0;

                while let Ok(cmd) = rx.recv() {
                    // Drain any queued older updates so we only apply the freshest state
                    let mut latest = cmd;
                    while let Ok(newer) = rx.try_recv() {
                        latest = newer;
                    }

                    match latest {
                        RpcCommand::Clear => {
                            if let Some(ref mut c) = client {
                                match c.clear_activity() {
                                    Ok(()) => {
                                        tracing::info!("[DiscordRPC] Cleared Discord activity");
                                    }
                                    Err(e) => {
                                        tracing::debug!(
                                            "[DiscordRPC] clear_activity failed: {e}"
                                        );
                                        client = None;
                                        last_connect_fail = Some(Instant::now());
                                    }
                                }
                            }
                        }
                        RpcCommand::Update {
                            track,
                            is_playing,
                            position_ms,
                            show_as,
                        } => {
                            let Some(track) = track else {
                                if let Some(ref mut c) = client {
                                    match c.clear_activity() {
                                        Ok(()) => {
                                            tracing::info!(
                                                "[DiscordRPC] Cleared Discord activity (no track)"
                                            );
                                        }
                                        Err(e) => {
                                            tracing::debug!(
                                                "[DiscordRPC] clear_activity failed: {e}"
                                            );
                                            client = None;
                                            last_connect_fail = Some(Instant::now());
                                        }
                                    }
                                }
                                continue;
                            };

                            if client.is_none() {
                                if let Some(last) = last_connect_fail {
                                    if last.elapsed() < Duration::from_secs(backoff_secs) {
                                        continue;
                                    }
                                }
                                match NativeDiscordIpc::connect(DISCORD_APP_ID) {
                                    Ok(c) => {
                                        tracing::info!(
                                            "[DiscordRPC] Connected to Discord IPC (app_id={})",
                                            DISCORD_APP_ID
                                        );
                                        client = Some(c);
                                        last_connect_fail = None;
                                        consecutive_failures = 0;
                                        backoff_secs = INITIAL_BACKOFF_SECS;
                                    }
                                    Err(e) => {
                                        consecutive_failures =
                                            consecutive_failures.saturating_add(1);
                                        if consecutive_failures == 1 {
                                            tracing::warn!(
                                                "[DiscordRPC] Connect failed (backing off {}s): {e}",
                                                backoff_secs
                                            );
                                        } else {
                                            tracing::debug!(
                                                "[DiscordRPC] Connect retry {} failed (backing off {}s): {e}",
                                                consecutive_failures,
                                                backoff_secs
                                            );
                                        }
                                        last_connect_fail = Some(Instant::now());
                                        backoff_secs = (backoff_secs.saturating_mul(2))
                                            .min(MAX_BACKOFF_SECS);
                                        continue;
                                    }
                                }
                            }

                            let Some(ref mut c) = client else {
                                continue;
                            };

                            match c.set_activity(&track, is_playing, position_ms, &show_as) {
                                Ok(()) => {
                                    consecutive_failures = 0;
                                    backoff_secs = INITIAL_BACKOFF_SECS;
                                    tracing::info!(
                                        "[DiscordRPC] SET_ACTIVITY ok: '{}' by '{}' (playing={}, show_as={}, display_type={})",
                                        track.title,
                                        track.artist,
                                        is_playing,
                                        show_as,
                                        map_status_display_type(&show_as)
                                    );
                                }
                                Err(e) => {
                                    consecutive_failures = consecutive_failures.saturating_add(1);
                                    if consecutive_failures == 1 {
                                        tracing::warn!(
                                            "[DiscordRPC] SET_ACTIVITY failed (Discord closed? backing off {}s): {e}",
                                            backoff_secs
                                        );
                                    } else {
                                        tracing::debug!(
                                            "[DiscordRPC] SET_ACTIVITY transient error (attempt {}, backing off {}s): {e}",
                                            consecutive_failures,
                                            backoff_secs
                                        );
                                    }
                                    client = None;
                                    last_connect_fail = Some(Instant::now());
                                    backoff_secs =
                                        (backoff_secs.saturating_mul(2)).min(MAX_BACKOFF_SECS);
                                }
                            }
                        }
                    }
                }
            })
            .ok();

        Self { tx }
    }

    pub fn update(
        &self,
        track: Option<Track>,
        is_playing: bool,
        position_ms: i64,
        enabled: bool,
        show_as: &str,
    ) {
        if !enabled {
            let _ = self.tx.send(RpcCommand::Clear);
            return;
        }
        let _ = self.tx.send(RpcCommand::Update {
            track,
            is_playing,
            position_ms,
            show_as: show_as.to_string(),
        });
    }
}

#[cfg(target_os = "android")]
pub struct DiscordRpcManager;

#[cfg(target_os = "android")]
impl DiscordRpcManager {
    pub fn new() -> Self {
        Self
    }

    pub fn update(
        &self,
        _track: Option<Track>,
        _is_playing: bool,
        _position_ms: i64,
        _enabled: bool,
        _show_as: &str,
    ) {
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn sample_track() -> Track {
        Track {
            id: "spotify:track:123".to_string(),
            source: "spotify".to_string(),
            title: "Midnight City".to_string(),
            artist: "M83".to_string(),
            album: "Hurry Up, We're Dreaming".to_string(),
            album_id: None,
            duration_ms: 243_000,
            artwork_url: "https://i.scdn.co/image/abc123".to_string(),
            release_date: None,
            added_at: None,
            ytm_video_id: None,
            spotify_id: Some("123".to_string()),
            is_explicit: false,
            play_count_text: None,
        }
    }

    #[test]
    fn clamp_discord_text_handles_empty_single_and_unicode() {
        assert_eq!(clamp_discord_text("", 128), "Aether");
        assert_eq!(clamp_discord_text("   ", 128), "Aether");

        let single_ascii = clamp_discord_text("X", 128);
        assert_eq!(single_ascii.chars().count(), 2);
        assert_eq!(single_ascii, "X ");

        let single_unicode = clamp_discord_text("♪", 128);
        assert_eq!(single_unicode.chars().count(), 2);
        assert_eq!(single_unicode, "♪ ");

        // Multi-byte UTF-8 characters (> 128 scalars) must truncate safely by char count
        let long_unicode = "あ".repeat(140);
        let clamped = clamp_discord_text(&long_unicode, 128);
        assert_eq!(clamped.chars().count(), 128);
        assert!(clamped.ends_with('…'));
        assert_eq!(clamped.chars().take(127).filter(|&c| c == 'あ').count(), 127);

        let exact = "a".repeat(128);
        assert_eq!(clamp_discord_text(&exact, 128), exact);
    }

    #[test]
    fn map_status_display_type_maps_known_and_legacy_values() {
        assert_eq!(map_status_display_type("aether"), 0);
        assert_eq!(map_status_display_type("Aether"), 0);
        assert_eq!(map_status_display_type("artist"), 1);
        assert_eq!(map_status_display_type("ARTIST"), 1);
        assert_eq!(map_status_display_type("song"), 2);
        assert_eq!(map_status_display_type("track"), 2);
        assert_eq!(map_status_display_type("spotify"), 0);
        assert_eq!(map_status_display_type(""), 0);
    }

    #[test]
    fn resolve_large_image_enforces_https_and_length_limit() {
        assert_eq!(
            resolve_large_image("https://i.scdn.co/image/abc"),
            "https://i.scdn.co/image/abc"
        );
        assert_eq!(
            resolve_large_image("http://insecure.example.com/art.jpg"),
            FALLBACK_ICON_URL
        );
        assert_eq!(resolve_large_image(""), FALLBACK_ICON_URL);
        let too_long = format!("https://example.com/{}", "a".repeat(250));
        assert!(too_long.len() > 256);
        assert_eq!(resolve_large_image(&too_long), FALLBACK_ICON_URL);
    }

    #[test]
    fn frame_encode_and_decode_round_trip_and_bounds() {
        let payload = json!({ "v": 1, "client_id": DISCORD_APP_ID });
        let bytes = encode_frame(OP_HANDSHAKE, &payload).expect("encode_frame");
        let mut cursor = Cursor::new(bytes);
        let (op, decoded) = read_frame(&mut cursor).expect("read_frame");
        assert_eq!(op, OP_HANDSHAKE);
        assert_eq!(decoded, payload);

        // Zero-length frame must be rejected
        let zero_header = [1u8, 0, 0, 0, 0, 0, 0, 0];
        let mut zero_cursor = Cursor::new(zero_header.to_vec());
        assert!(read_frame(&mut zero_cursor).is_err());

        // Oversized (> 1 MiB) frame must be rejected before allocation
        let mut big_header = Vec::new();
        big_header.extend_from_slice(&OP_FRAME.to_le_bytes());
        big_header.extend_from_slice(&((MAX_FRAME_LEN as u32) + 1).to_le_bytes());
        let mut big_cursor = Cursor::new(big_header);
        assert!(read_frame(&mut big_cursor).is_err());
    }

    #[test]
    fn set_activity_payload_builds_listening_type_2_and_timestamps() {
        let track = sample_track();
        let playing = build_set_activity_payload(
            4242,
            &track,
            true,
            30_000,
            "song",
            1_700_000_000_000,
            "nonce-1",
        );

        assert_eq!(playing["cmd"], "SET_ACTIVITY");
        assert_eq!(playing["args"]["pid"], 4242);
        assert_eq!(playing["nonce"], "nonce-1");

        let act = &playing["args"]["activity"];
        assert_eq!(act["type"], 2);
        assert_eq!(act["status_display_type"], 2);
        assert_eq!(act["details"], "Midnight City");
        assert_eq!(act["state"], "M83");
        assert_eq!(act["timestamps"]["start"], 1_699_999_970_000i64);
        assert_eq!(act["timestamps"]["end"], 1_700_000_213_000i64);
        assert_eq!(act["assets"]["large_image"], "https://i.scdn.co/image/abc123");
        assert_eq!(act["assets"]["large_text"], "Hurry Up, We're Dreaming");
        assert_eq!(act["assets"]["small_image"], FALLBACK_ICON_URL);
        assert_eq!(act["assets"]["small_text"], "Aether");
        assert_eq!(act["buttons"][0]["label"], "Get Aether");
        assert_eq!(act["buttons"][0]["url"], GET_AETHER_URL);

        let paused = build_set_activity_payload(
            4242,
            &track,
            false,
            30_000,
            "artist",
            1_700_000_000_000,
            "nonce-2",
        );
        let paused_act = &paused["args"]["activity"];
        assert_eq!(paused_act["type"], 2);
        assert_eq!(paused_act["status_display_type"], 1);
        assert_eq!(paused_act["state"], "Paused • M83");
        assert!(paused_act.get("timestamps").is_none());

        let cleared = build_clear_activity_payload(4242, "nonce-3");
        assert_eq!(cleared["cmd"], "SET_ACTIVITY");
        assert_eq!(cleared["args"]["pid"], 4242);
        assert!(cleared["args"]["activity"].is_null());
    }
}
