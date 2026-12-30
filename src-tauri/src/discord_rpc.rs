use std::sync::mpsc::{self, Sender};
use std::time::{Duration, Instant};

use chrono::Utc;
use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};

use crate::models::Track;

const DISCORD_APP_ID: &str = "1322949594127994951";
const INITIAL_BACKOFF_SECS: u64 = 30;
const MAX_BACKOFF_SECS: u64 = 300;

enum RpcCommand {
    Update {
        track: Option<Track>,
        is_playing: bool,
        position_ms: i64,
    },
    Clear,
}

pub struct DiscordRpcManager {
    tx: Sender<RpcCommand>,
}

impl DiscordRpcManager {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<RpcCommand>();

        std::thread::Builder::new()
            .name("aether-discord-rpc".to_string())
            .spawn(move || {
                let mut client: Option<DiscordIpcClient> = None;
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
                                if let Err(e) = c.clear_activity() {
                                    tracing::debug!("[DiscordRPC] clear_activity failed: {e}");
                                    let _ = c.close();
                                    client = None;
                                    last_connect_fail = Some(Instant::now());
                                }
                            }
                        }
                        RpcCommand::Update {
                            track,
                            is_playing,
                            position_ms,
                        } => {
                            let Some(track) = track else {
                                if let Some(ref mut c) = client {
                                    let _ = c.clear_activity();
                                }
                                continue;
                            };

                            if client.is_none() {
                                if let Some(last) = last_connect_fail {
                                    if last.elapsed() < Duration::from_secs(backoff_secs) {
                                        continue;
                                    }
                                }
                                match DiscordIpcClient::new(DISCORD_APP_ID) {
                                    Ok(mut c) => match c.connect() {
                                        Ok(()) => {
                                            tracing::info!("[DiscordRPC] Connected to Discord IPC");
                                            client = Some(c);
                                            last_connect_fail = None;
                                        }
                                        Err(_) => {
                                            last_connect_fail = Some(Instant::now());
                                            backoff_secs = (backoff_secs.saturating_mul(2)).min(MAX_BACKOFF_SECS);
                                            continue;
                                        }
                                    },
                                    Err(_) => {
                                        last_connect_fail = Some(Instant::now());
                                        backoff_secs = (backoff_secs.saturating_mul(2)).min(MAX_BACKOFF_SECS);
                                        continue;
                                    }
                                }
                            }

                            let Some(ref mut c) = client else {
                                continue;
                            };

                            let details = truncate_discord(&track.title, 120);
                            let state_line = if is_playing {
                                truncate_discord(&format!("by {}", track.artist), 120)
                            } else {
                                truncate_discord(&format!("Paused • {}", track.artist), 120)
                            };

                            let large_text = if !track.album.is_empty() {
                                truncate_discord(&track.album, 120)
                            } else {
                                "Aether Music Player".to_string()
                            };

                            let mut assets = activity::Assets::new().large_text(&large_text);
                            let img_url = if track.artwork_url.starts_with("http")
                                && track.artwork_url.len() <= 250
                            {
                                track.artwork_url.clone()
                            } else {
                                String::new()
                            };
                            if !img_url.is_empty() {
                                assets = assets.large_image(&img_url);
                            }

                            let mut act = activity::Activity::new()
                                .details(&details)
                                .state(&state_line)
                                .assets(assets);

                            if is_playing && track.duration_ms > 0 {
                                let now_sec = Utc::now().timestamp();
                                let pos_sec = (position_ms.max(0) / 1000).min(track.duration_ms / 1000);
                                let dur_sec = track.duration_ms / 1000;
                                let start_ts = now_sec - pos_sec;
                                let end_ts = start_ts + dur_sec;
                                act = act.timestamps(
                                    activity::Timestamps::new().start(start_ts).end(end_ts),
                                );
                            }

                            if let Err(e) = c.set_activity(act) {
                                consecutive_failures = consecutive_failures.saturating_add(1);
                                if consecutive_failures == 1 {
                                    tracing::warn!(
                                        "[DiscordRPC] set_activity failed (Discord closed? backing off {}s): {e}",
                                        backoff_secs
                                    );
                                } else {
                                    tracing::debug!(
                                        "[DiscordRPC] set_activity transient error (attempt {}, backing off {}s): {e}",
                                        consecutive_failures,
                                        backoff_secs
                                    );
                                }
                                let _ = c.close();
                                client = None;
                                last_connect_fail = Some(Instant::now());
                                backoff_secs = (backoff_secs.saturating_mul(2)).min(MAX_BACKOFF_SECS);
                            } else {
                                consecutive_failures = 0;
                                backoff_secs = INITIAL_BACKOFF_SECS;
                            }
                        }
                    }
                }

                if let Some(mut c) = client {
                    let _ = c.close();
                }
            })
            .ok();

        Self { tx }
    }

    pub fn update(&self, track: Option<Track>, is_playing: bool, position_ms: i64, enabled: bool) {
        if !enabled {
            let _ = self.tx.send(RpcCommand::Clear);
            return;
        }
        let _ = self.tx.send(RpcCommand::Update {
            track,
            is_playing,
            position_ms,
        });
    }
}

fn truncate_discord(s: &str, max_chars: usize) -> String {
    let trimmed = s.trim();
    if trimmed.len() < 2 {
        return format!("{trimmed}  ");
    }
    let count = trimmed.chars().count();
    if count <= max_chars {
        trimmed.to_string()
    } else {
        let mut out: String = trimmed.chars().take(max_chars.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}
