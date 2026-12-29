# Aether

**Aether** is a lightweight, Liquid Glass multi-source desktop music player for **Spotify** and **YouTube Music**, built with **Tauri v2**, **Rust**, **React**, and **WebGL**.

Designed for speed, visual craft, and distraction-free listening on Windows, Aether combines a native Rust audio proxy and local SQLite library with fluid shader-backed visuals and synced lyrics.

---

## Features

- **Ad-Free Spotify & YouTube Music** — Browse YouTube Music feeds, search songs, import public Spotify playlist URLs without logging in, or connect Spotify OAuth PKCE to sync your library with smart audio matching and per-track audio source overrides.
- **Spicy-Style Word-by-Word Synced Lyrics** — Smooth syllable/word-level synced lyrics with full **Arabic RTL** support and per-track millisecond timing offset adjustments.
- **Loopy Loop A–B & Skip Zones** — Set precise A–B loop regions and skip zones (intros, skits, outros) saved automatically per track.
- **Floating Always-on-Top Lyric Miniplayer** — Detachable compact lyric window synchronized live with the main player.
- **Song Release Dates Everywhere** — Automatically enriched release dates surfaced across tracks, queues, playlists, and now-playing views.
- **8 Cinema Mode Styles & Dual Themes** — Switch between **Liquid Glass** and **Classic** UI themes, plus 8 immersive full-screen Cinema Mode styles: *Lyric Focus*, *Ambient*, *Stage*, *Disc*, *Magazine*, *Big Clock*, *Spotlight*, and *Orbit*.
- **10-Band Parametric Equalizer** — Real-time Web Audio API EQ sculpting with presets and fine per-band control.
- **Afterglow Local Listening Stats** — Privacy-first SQLite tracking of total plays, listening time, unique tracks/artists, top charts, and recent history.
- **Quick Search (`Ctrl+K`)** — Instant command-palette search across songs, playlists, and quick actions.
- **Discord Rich Presence** — Live now-playing status and playback timestamps in Discord.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Ctrl+K` | Open Quick Search |
| `←` / `→` | Seek backward / forward |
| `Ctrl+←` / `Ctrl+→` | Previous / Next track |
| `↑` / `↓` | Volume up / down |
| `M` | Mute / Unmute |
| `L` | Toggle Synced Lyrics view |
| `C` / `F` | Toggle Cinema Mode |
| `P` | Toggle Floating Lyric Miniplayer |
| `Esc` | Close Quick Search / Exit Cinema Mode |

---

## Tech Stack

- **Shell & Backend:** Tauri v2, Rust, Axum local streaming proxy, `rusqlite` (bundled SQLite), `yt-dlp` sidecar, `discord-rich-presence`
- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS v4, Zustand, Web Audio API, WebGL shaders
- **Packaging:** Windows NSIS installer (`x86_64-pc-windows-msvc`)

---

## Local Development

### Prerequisites

- **Windows 10/11 (x64)** with [Microsoft Edge WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)
- **Node.js 20+** and `npm`
- **Rust (stable)** with the MSVC toolchain (`x86_64-pc-windows-msvc`) and Visual Studio C++ Build Tools

### Setup

1. **Install frontend dependencies:**
   ```powershell
   npm ci
   ```

2. **Download the `yt-dlp` sidecar binary:**
   Tauri bundles `yt-dlp` from `src-tauri/binaries/yt-dlp-x86_64-pc-windows-msvc.exe` (gitignored so binaries stay out of Git history).
   ```powershell
   New-Item -ItemType Directory -Force -Path "src-tauri/binaries" | Out-Null
   Invoke-WebRequest `
     -Uri "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe" `
     -OutFile "src-tauri/binaries/yt-dlp-x86_64-pc-windows-msvc.exe"
   ```

3. **Run in development mode:**
   ```powershell
   npm run tauri dev
   ```

### Local Verification

```powershell
# Frontend TypeScript check + Vite production bundle
npm run build

# Rust backend compilation check
cargo check --manifest-path src-tauri/Cargo.toml
```

---

## Building & Releasing via GitHub Actions

Windows NSIS installers are built automatically in CI via [`.github/workflows/release.yml`](.github/workflows/release.yml) on `windows-latest`.

The workflow automatically:
1. Installs Node.js 20, Rust stable, and restores npm & Cargo caches.
2. Downloads the latest `yt-dlp.exe` into `src-tauri/binaries/yt-dlp-x86_64-pc-windows-msvc.exe`.
3. Runs `npm ci`, `npm run build` (`tsc && vite build`), and `cargo check`.
4. Builds the Windows NSIS installer with `npx tauri build --bundles nsis`.
5. Uploads the `.exe` installer as a GitHub Actions build artifact.

### Release Triggers

- **Push to `main`:** Runs full CI verification and uploads the Windows NSIS `.exe` installer as a downloadable workflow artifact.
- **Push a version tag (`v*`):** Runs the full build and automatically creates/updates a GitHub Release with the NSIS installer attached and auto-generated release notes:
  ```powershell
  git tag v1.0.0
  git push origin v1.0.0
  ```
- **Manual run (`workflow_dispatch`):** Trigger from the **Actions** tab:
  - Leave inputs empty to build and upload the `.exe` as an Actions artifact only.
  - Set `release_tag` (e.g. `v1.0.0`) **or** check `publish_release: true` to publish a GitHub Release directly.
