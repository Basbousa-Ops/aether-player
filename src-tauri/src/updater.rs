use std::cmp::Ordering;
use std::sync::atomic::{AtomicBool, Ordering as AtomicOrdering};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;

use crate::AppState;

pub const GITHUB_REPO: &str = "Basbousa-Ops/aether-player";
pub const APP_RELEASE_TAG: &str = "v1-beta";
pub const DEFAULT_USER_AGENT: &str = concat!("Aether-Player/", env!("CARGO_PKG_VERSION"));
pub const RELEASES_HTML_URL: &str = "https://github.com/Basbousa-Ops/aether-player/releases";
const MIN_INSTALLER_BYTES: u64 = 1_048_576; // 1 MiB
const PROGRESS_THROTTLE_MS: u128 = 100;

static UPDATE_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

struct UpdateInProgressGuard;

impl Drop for UpdateInProgressGuard {
    fn drop(&mut self) {
        UPDATE_IN_PROGRESS.store(false, AtomicOrdering::SeqCst);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub available: bool,
    pub current_version: String,
    pub current_tag: String,
    pub latest_tag: String,
    pub release_name: String,
    pub notes: String,
    pub published_at: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: Option<u64>,
    pub html_url: String,
    pub is_prerelease: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProgress {
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub stage: String,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    published_at: Option<String>,
    html_url: String,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize, Clone)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(Debug, Clone, Eq, PartialEq)]
pub enum PreReleaseKind {
    Other(String, u64),
    Alpha(u64),
    Beta(u64),
    Rc(u64),
    Stable,
}

impl Ord for PreReleaseKind {
    fn cmp(&self, other: &Self) -> Ordering {
        fn rank(kind: &PreReleaseKind) -> u8 {
            match kind {
                PreReleaseKind::Other(_, _) => 0,
                PreReleaseKind::Alpha(_) => 1,
                PreReleaseKind::Beta(_) => 2,
                PreReleaseKind::Rc(_) => 3,
                PreReleaseKind::Stable => 4,
            }
        }
        let r_self = rank(self);
        let r_other = rank(other);
        if r_self != r_other {
            return r_self.cmp(&r_other);
        }
        match (self, other) {
            (PreReleaseKind::Other(a_s, a_n), PreReleaseKind::Other(b_s, b_n)) => {
                a_s.cmp(b_s).then_with(|| a_n.cmp(b_n))
            }
            (PreReleaseKind::Alpha(a), PreReleaseKind::Alpha(b))
            | (PreReleaseKind::Beta(a), PreReleaseKind::Beta(b))
            | (PreReleaseKind::Rc(a), PreReleaseKind::Rc(b)) => a.cmp(b),
            (PreReleaseKind::Stable, PreReleaseKind::Stable) => Ordering::Equal,
            _ => Ordering::Equal,
        }
    }
}

impl PartialOrd for PreReleaseKind {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

#[derive(Debug, Clone, Eq, PartialEq)]
pub struct ParsedVersion {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pub prerelease: PreReleaseKind,
}

impl Ord for ParsedVersion {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
            .then_with(|| self.prerelease.cmp(&other.prerelease))
    }
}

impl PartialOrd for ParsedVersion {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

fn parse_prerelease(raw: &str) -> Option<PreReleaseKind> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        return None;
    }

    // Split on '.' or '-' to extract label and optional numeric suffix (e.g. "beta", "beta.1", "beta.2", "rc.1")
    let parts: Vec<&str> = trimmed.split(['.', '-']).filter(|s| !s.is_empty()).collect();
    if parts.is_empty() {
        return None;
    }

    let first = parts[0];
    let explicit_num = parts.get(1).and_then(|s| s.parse::<u64>().ok());

    // Also support compact forms like "beta2" or "rc1"
    let (label, suffix_num) = if explicit_num.is_some() {
        (first, explicit_num)
    } else if let Some(idx) = first.find(|c: char| c.is_ascii_digit()) {
        let (lbl, num_str) = first.split_at(idx);
        (lbl, num_str.parse::<u64>().ok())
    } else {
        (first, None)
    };

    let num = suffix_num.unwrap_or(1);
    match label {
        "alpha" | "a" => Some(PreReleaseKind::Alpha(num)),
        "beta" | "b" => Some(PreReleaseKind::Beta(num)),
        "rc" => Some(PreReleaseKind::Rc(num)),
        other => Some(PreReleaseKind::Other(other.to_string(), num)),
    }
}

pub fn parse_version_or_tag(raw: &str) -> Option<ParsedVersion> {
    let s = raw.trim();
    let s = s.strip_prefix('v').or_else(|| s.strip_prefix('V')).unwrap_or(s);
    if s.is_empty() {
        return None;
    }

    // Strip build metadata if any (+...)
    let s = s.split('+').next().unwrap_or(s);

    let (core, pre) = match s.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (s, None),
    };

    let core_nums: Vec<u64> = core
        .split('.')
        .map(|part| part.trim().parse::<u64>().ok())
        .collect::<Option<Vec<u64>>>()?;

    if core_nums.is_empty() || core_nums.len() > 3 {
        return None;
    }

    let major = core_nums[0];
    let minor = *core_nums.get(1).unwrap_or(&0);
    let patch = *core_nums.get(2).unwrap_or(&0);

    let prerelease = match pre {
        Some(p) => parse_prerelease(p)?,
        None => PreReleaseKind::Stable,
    };

    Some(ParsedVersion {
        major,
        minor,
        patch,
        prerelease,
    })
}

pub fn is_newer_version(candidate_tag: &str, current_version: &str) -> bool {
    let Some(cand) = parse_version_or_tag(candidate_tag) else {
        return false;
    };
    let Some(curr) = parse_version_or_tag(current_version) else {
        return false;
    };
    cand > curr
}

pub fn is_allowed_download_url(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed.starts_with("https://github.com/Basbousa-Ops/aether-player/")
        || trimmed.starts_with("https://objects.githubusercontent.com/")
        || trimmed.starts_with("https://release-assets.githubusercontent.com/")
}

pub fn sanitize_installer_filename(raw: &str) -> String {
    let base = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim();

    let mut cleaned = String::with_capacity(base.len());
    for ch in base.chars() {
        if matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || ch.is_control() {
            cleaned.push('_');
        } else {
            cleaned.push(ch);
        }
    }

    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || !trimmed.to_ascii_lowercase().ends_with(".exe")
    {
        "Aether-Setup.exe".to_string()
    } else {
        trimmed.chars().take(128).collect()
    }
}

fn select_installer_asset(assets: &[GitHubAsset]) -> Option<&GitHubAsset> {
    #[cfg(target_os = "android")]
    {
        let apk_assets: Vec<&GitHubAsset> = assets
            .iter()
            .filter(|a| a.name.to_ascii_lowercase().ends_with(".apk"))
            .collect();

        if apk_assets.is_empty() {
            return None;
        }

        if let Some(arm64) = apk_assets
            .iter()
            .copied()
            .find(|a| a.name.to_ascii_lowercase().contains("aarch64"))
        {
            return Some(arm64);
        }

        if let Some(aether) = apk_assets
            .iter()
            .copied()
            .find(|a| a.name.to_ascii_lowercase().starts_with("aether"))
        {
            return Some(aether);
        }

        return apk_assets.into_iter().next();
    }

    #[cfg(not(target_os = "android"))]
    {
        let exe_assets: Vec<&GitHubAsset> = assets
            .iter()
            .filter(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
            .collect();

        if exe_assets.is_empty() {
            return None;
        }

        if let Some(setup) = exe_assets
            .iter()
            .copied()
            .find(|a| a.name.to_ascii_lowercase().contains("setup"))
        {
            return Some(setup);
        }

        if let Some(aether) = exe_assets
            .iter()
            .copied()
            .find(|a| a.name.to_ascii_lowercase().starts_with("aether"))
        {
            return Some(aether);
        }

        exe_assets.into_iter().next()
    }
}

fn pick_latest_release(releases: &[GitHubRelease]) -> Option<&GitHubRelease> {
    let mut best: Option<(&GitHubRelease, Option<ParsedVersion>)> = None;
    for rel in releases {
        let parsed = parse_version_or_tag(&rel.tag_name);
        match (&best, &parsed) {
            (None, _) => best = Some((rel, parsed)),
            (Some((_, None)), Some(_)) => best = Some((rel, parsed)),
            (Some((_, Some(best_v))), Some(cand_v)) if cand_v > best_v => {
                best = Some((rel, parsed));
            }
            _ => {}
        }
    }
    best.map(|(rel, _)| rel)
}

#[tauri::command]
pub async fn check_for_updates(
    app_state: State<'_, AppState>,
    include_prereleases: Option<bool>,
) -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let include_pre = include_prereleases.unwrap_or(true);
    let api_url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases?per_page=15");

    let http = app_state.http_client().await;
    let resp = http
        .get(&api_url)
        .header("User-Agent", DEFAULT_USER_AGENT)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Failed to check for updates: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!(
            "GitHub Releases API returned HTTP {}: {}",
            status,
            body.chars().take(200).collect::<String>()
        ));
    }

    let releases: Vec<GitHubRelease> = resp
        .json()
        .await
        .map_err(|e| format!("Failed to parse GitHub Releases response: {e}"))?;

    let eligible: Vec<GitHubRelease> = releases
        .into_iter()
        .filter(|r| !r.draft && (include_pre || !r.prerelease))
        .collect();

    let Some(latest) = pick_latest_release(&eligible) else {
        tracing::info!(
            "[Updater] No eligible releases found (current={} / {}, include_prereleases={})",
            APP_RELEASE_TAG,
            current_version,
            include_pre
        );
        return Ok(UpdateCheckResult {
            available: false,
            current_version,
            current_tag: APP_RELEASE_TAG.to_string(),
            latest_tag: APP_RELEASE_TAG.to_string(),
            release_name: String::new(),
            notes: String::new(),
            published_at: String::new(),
            download_url: None,
            asset_name: None,
            asset_size: None,
            html_url: RELEASES_HTML_URL.to_string(),
            is_prerelease: false,
        });
    };

    let available = is_newer_version(&latest.tag_name, &current_version);
    let asset = select_installer_asset(&latest.assets);

    tracing::info!(
        "[Updater] Checked releases: current={} ({}), latest={}, available={}, prerelease={}",
        APP_RELEASE_TAG,
        current_version,
        latest.tag_name,
        available,
        latest.prerelease
    );

    Ok(UpdateCheckResult {
        available,
        current_version,
        current_tag: APP_RELEASE_TAG.to_string(),
        latest_tag: latest.tag_name.clone(),
        release_name: latest
            .name
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&latest.tag_name)
            .to_string(),
        notes: latest.body.clone().unwrap_or_default(),
        published_at: latest.published_at.clone().unwrap_or_default(),
        download_url: asset.map(|a| a.browser_download_url.clone()),
        asset_name: asset.map(|a| a.name.clone()),
        asset_size: asset.map(|a| a.size),
        html_url: latest.html_url.clone(),
        is_prerelease: latest.prerelease,
    })
}

fn emit_progress(
    app: &AppHandle,
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: f64,
    stage: &str,
) {
    let payload = UpdateProgress {
        downloaded_bytes,
        total_bytes,
        percent,
        stage: stage.to_string(),
    };
    let _ = app.emit("aether://update-progress", payload);
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn download_and_install_update(
    _app: AppHandle,
    _app_state: State<'_, AppState>,
    _download_url: String,
    _asset_name: String,
) -> Result<(), String> {
    Err("Open the release page to download the Android APK.".to_string())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    app_state: State<'_, AppState>,
    download_url: String,
    asset_name: String,
) -> Result<(), String> {
    if UPDATE_IN_PROGRESS
        .compare_exchange(false, true, AtomicOrdering::SeqCst, AtomicOrdering::SeqCst)
        .is_err()
    {
        return Err("An update download is already in progress.".to_string());
    }
    let _guard = UpdateInProgressGuard;

    let clean_url = download_url.trim().to_string();
    if !is_allowed_download_url(&clean_url) {
        return Err(
            "Rejected untrusted update download URL (must be GitHub release asset).".to_string(),
        );
    }

    let safe_name = sanitize_installer_filename(&asset_name);
    let update_dir = std::env::temp_dir().join("AetherUpdate");
    tokio::fs::create_dir_all(&update_dir)
        .await
        .map_err(|e| format!("Failed to create update directory: {e}"))?;

    let dest_path = update_dir.join(&safe_name);
    let _ = tokio::fs::remove_file(&dest_path).await;

    tracing::info!(
        "[Updater] Downloading update from {} -> {}",
        clean_url,
        dest_path.display()
    );

    let http = app_state.http_client().await;
    let resp = http
        .get(&clean_url)
        .header("User-Agent", DEFAULT_USER_AGENT)
        .send()
        .await
        .map_err(|e| format!("Failed to download update: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Update download failed with HTTP {}",
            resp.status()
        ));
    }

    if resp.url().scheme() != "https" {
        return Err("Update download redirected to non-HTTPS URL.".to_string());
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    emit_progress(&app, 0, total_bytes, 0.0, "downloading");

    let mut file = tokio::fs::File::create(&dest_path)
        .await
        .map_err(|e| format!("Failed to create installer file: {e}"))?;

    let mut stream = resp.bytes_stream();
    let mut downloaded_bytes: u64 = 0;
    let mut last_emit = Instant::now();

    while let Some(chunk_res) = stream.next().await {
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                drop(file);
                let _ = tokio::fs::remove_file(&dest_path).await;
                return Err(format!("Error while downloading update stream: {e}"));
            }
        };

        if let Err(e) = file.write_all(&chunk).await {
            drop(file);
            let _ = tokio::fs::remove_file(&dest_path).await;
            return Err(format!("Failed to write installer chunk: {e}"));
        }

        downloaded_bytes = downloaded_bytes.saturating_add(chunk.len() as u64);

        if last_emit.elapsed().as_millis() >= PROGRESS_THROTTLE_MS {
            let pct = if total_bytes == 0 {
                0.0
            } else {
                ((downloaded_bytes as f64 / total_bytes as f64) * 100.0).min(100.0)
            };
            emit_progress(&app, downloaded_bytes, total_bytes, pct, "downloading");
            last_emit = Instant::now();
        }
    }

    if downloaded_bytes <= MIN_INSTALLER_BYTES {
        drop(file);
        let _ = tokio::fs::remove_file(&dest_path).await;
        return Err(format!(
            "Downloaded installer is too small ({downloaded_bytes} bytes); aborting."
        ));
    }

    if let Err(e) = file.flush().await {
        drop(file);
        let _ = tokio::fs::remove_file(&dest_path).await;
        return Err(format!("Failed to flush installer file: {e}"));
    }
    if let Err(e) = file.sync_all().await {
        drop(file);
        let _ = tokio::fs::remove_file(&dest_path).await;
        return Err(format!("Failed to sync installer file to disk: {e}"));
    }
    drop(file);

    let final_pct = if total_bytes == 0 {
        100.0
    } else {
        ((downloaded_bytes as f64 / total_bytes as f64) * 100.0).min(100.0)
    };
    emit_progress(&app, downloaded_bytes, total_bytes, final_pct, "downloading");
    emit_progress(&app, downloaded_bytes, total_bytes, 100.0, "launching");

    tracing::info!(
        "[Updater] Launching installer {} ({} bytes)",
        dest_path.display(),
        downloaded_bytes
    );

    std::process::Command::new(&dest_path)
        .spawn()
        .map_err(|e| format!("Failed to launch installer {}: {e}", dest_path.display()))?;

    tokio::time::sleep(Duration::from_millis(300)).await;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_semver_and_shorthand_tags_equivalently() {
        assert_eq!(
            parse_version_or_tag("v1-beta"),
            parse_version_or_tag("1.0.0-beta.1")
        );
        assert_eq!(
            parse_version_or_tag("v1-beta"),
            parse_version_or_tag("v1.0.0-beta.1")
        );
        assert_eq!(
            parse_version_or_tag("V1-BETA.2"),
            parse_version_or_tag("1.0.0-beta.2")
        );
        assert_eq!(
            parse_version_or_tag("v2.0.0"),
            parse_version_or_tag("2.0.0")
        );
    }

    #[test]
    fn version_comparison_handles_all_beta_and_stable_edges() {
        // Same version: v1-beta === 1.0.0-beta.1 -> not newer
        assert!(!is_newer_version("v1-beta", "1.0.0-beta.1"));
        assert!(!is_newer_version("v1.0.0-beta.1", "1.0.0-beta.1"));

        // Beta increments
        assert!(is_newer_version("v1-beta.2", "1.0.0-beta.1"));
        assert!(is_newer_version("v1-beta.2", "v1-beta"));
        assert!(is_newer_version("v1.0.0-beta.2", "1.0.0-beta.1"));
        assert!(is_newer_version("v1.0.0-beta.10", "1.0.0-beta.2"));

        // Prerelease progression: alpha < beta < rc < stable
        assert!(is_newer_version("v1-beta", "1.0.0-alpha.5"));
        assert!(is_newer_version("v1.0.0-rc.1", "v1-beta"));
        assert!(is_newer_version("v1.0.0-rc.1", "1.0.0-beta.1"));
        assert!(is_newer_version("v1.0.0", "v1-beta"));
        assert!(is_newer_version("v1.0.0", "1.0.0-beta.1"));
        assert!(is_newer_version("v1.0.0", "1.0.0-rc.3"));

        // Major / minor / patch bumps
        assert!(is_newer_version("v1.0.1", "1.0.0"));
        assert!(is_newer_version("v1.1.0", "1.0.0"));
        assert!(is_newer_version("v2.0.0", "v1.0.0"));
        assert!(is_newer_version("v2.0.0", "1.0.0-beta.1"));

        // Older versions never report as newer
        assert!(!is_newer_version("v1-alpha.9", "1.0.0-beta.1"));
        assert!(!is_newer_version("v0.9.9", "1.0.0-beta.1"));
        assert!(!is_newer_version("v1.0.0-beta.1", "1.0.0"));
        assert!(!is_newer_version("not-a-version", "1.0.0-beta.1"));
        assert!(!is_newer_version("", "1.0.0-beta.1"));
    }

    #[test]
    fn url_allowlist_accepts_only_trusted_github_release_hosts() {
        assert!(is_allowed_download_url(
            "https://github.com/Basbousa-Ops/aether-player/releases/download/v1-beta/Aether_1.0.0-beta.1_x64-setup.exe"
        ));
        assert!(is_allowed_download_url(
            "https://objects.githubusercontent.com/github-production-release-asset-2e65be/123/setup.exe"
        ));
        assert!(is_allowed_download_url(
            "https://release-assets.githubusercontent.com/github-production-release-asset/123/setup.exe"
        ));

        assert!(!is_allowed_download_url(
            "http://github.com/Basbousa-Ops/aether-player/releases/download/v1-beta/setup.exe"
        ));
        assert!(!is_allowed_download_url(
            "https://github.com/OtherUser/other-repo/releases/download/v1/setup.exe"
        ));
        assert!(!is_allowed_download_url(
            "https://evil.example.com/Aether-setup.exe"
        ));
        assert!(!is_allowed_download_url("file:///C:/Windows/System32/cmd.exe"));
    }

    #[test]
    fn sanitize_installer_filename_strips_traversal_and_enforces_exe() {
        assert_eq!(
            sanitize_installer_filename("Aether_1.0.0-beta.1_x64-setup.exe"),
            "Aether_1.0.0-beta.1_x64-setup.exe"
        );
        assert_eq!(
            sanitize_installer_filename(r"..\..\Windows\System32\evil.exe"),
            "evil.exe"
        );
        assert_eq!(
            sanitize_installer_filename("bad:name*?\"<>.exe"),
            "bad_name_____.exe"
        );
        assert_eq!(
            sanitize_installer_filename("not_an_installer.msi"),
            "Aether-Setup.exe"
        );
        assert_eq!(sanitize_installer_filename(".."), "Aether-Setup.exe");
        assert_eq!(sanitize_installer_filename(""), "Aether-Setup.exe");
    }

    #[test]
    fn select_installer_asset_prefers_setup_exe_then_aether_exe() {
        let assets = vec![
            GitHubAsset {
                name: "checksums.txt".to_string(),
                browser_download_url: "https://github.com/Basbousa-Ops/aether-player/releases/download/v1-beta/checksums.txt".to_string(),
                size: 128,
            },
            GitHubAsset {
                name: "Aether_1.0.0-beta.1_portable.exe".to_string(),
                browser_download_url: "https://github.com/Basbousa-Ops/aether-player/releases/download/v1-beta/portable.exe".to_string(),
                size: 50_000_000,
            },
            GitHubAsset {
                name: "Aether_1.0.0-beta.1_x64-setup.exe".to_string(),
                browser_download_url: "https://github.com/Basbousa-Ops/aether-player/releases/download/v1-beta/setup.exe".to_string(),
                size: 55_000_000,
            },
        ];
        let picked = select_installer_asset(&assets).expect("asset");
        assert_eq!(picked.name, "Aether_1.0.0-beta.1_x64-setup.exe");
    }

    #[test]
    fn pick_latest_release_orders_by_parsed_version() {
        let releases = vec![
            GitHubRelease {
                tag_name: "v1-beta".to_string(),
                name: Some("Aether v1-beta".to_string()),
                body: None,
                draft: false,
                prerelease: true,
                published_at: None,
                html_url: "https://example.com/v1-beta".to_string(),
                assets: vec![],
            },
            GitHubRelease {
                tag_name: "v1-beta.2".to_string(),
                name: Some("Aether v1-beta.2".to_string()),
                body: None,
                draft: false,
                prerelease: true,
                published_at: None,
                html_url: "https://example.com/v1-beta.2".to_string(),
                assets: vec![],
            },
        ];
        let latest = pick_latest_release(&releases).expect("latest");
        assert_eq!(latest.tag_name, "v1-beta.2");
    }
}
