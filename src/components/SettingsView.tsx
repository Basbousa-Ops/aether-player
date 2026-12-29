import React, { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Headphones,
  Keyboard,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  PictureInPicture2,
  RefreshCw,
  Sliders,
  Sparkles,
  Sun,
  AlertCircle,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';

const SHORTCUTS = [
  { keys: 'Space', desc: 'Play / Pause' },
  { keys: 'Ctrl + K', desc: 'Spotlight Quick Search & Commands' },
  { keys: '← / →', desc: 'Seek backward / forward 5 seconds' },
  { keys: 'L', desc: 'Toggle Spicy Lyrics view' },
  { keys: 'C', desc: 'Launch Cinema Mode (8 visual styles)' },
  { keys: 'M', desc: 'Mute / Unmute audio' },
  { keys: 'Esc', desc: 'Close Cinema Mode, Modals, or Drawers' },
];

export const SettingsView: React.FC = () => {
  const appInfo = usePlayerStore((s) => s.appInfo);
  const interfaceTheme = usePlayerStore((s) => s.interfaceTheme);
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const discordRpcEnabled = usePlayerStore((s) => s.discordRpcEnabled);
  const crossfadeSec = usePlayerStore((s) => s.crossfadeSec);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqPreset = usePlayerStore((s) => s.eqPreset);

  const setInterfaceTheme = usePlayerStore((s) => s.setInterfaceTheme);
  const setDiscordRpcEnabled = usePlayerStore((s) => s.setDiscordRpcEnabled);
  const setCrossfadeSec = usePlayerStore((s) => s.setCrossfadeSec);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);
  const refreshSpotifyStatus = usePlayerStore((s) => s.refreshSpotifyStatus);
  const refreshLibrary = usePlayerStore((s) => s.refreshLibrary);
  const showToast = usePlayerStore((s) => s.showToast);

  const [clientId, setClientId] = useState(spotifyStatus?.client_id ?? '');
  const [savingClient, setSavingClient] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    if (spotifyStatus?.client_id) {
      setClientId(spotifyStatus.client_id);
    }
  }, [spotifyStatus?.client_id]);

  const handleSaveClientId = async () => {
    if (!isTauriEnv() || !clientId.trim()) return;
    setSavingClient(true);
    try {
      await api.spotifySaveClientId(clientId.trim());
      await refreshSpotifyStatus();
      showToast('Spotify Client ID saved', 'success');
    } catch (err) {
      showToast(
        `Failed to save Client ID: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setSavingClient(false);
    }
  };

  const handleConnectSpotify = async () => {
    if (!isTauriEnv()) return;
    setConnecting(true);
    try {
      if (clientId.trim() && clientId.trim() !== spotifyStatus?.client_id) {
        await api.spotifySaveClientId(clientId.trim());
      }
      const status = await api.spotifyStartOauth();
      await refreshSpotifyStatus();
      showToast(
        `Connected Spotify as ${status.display_name || 'User'}`,
        'success'
      );
    } catch (err) {
      showToast(
        `Spotify OAuth failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleSyncSpotify = async () => {
    if (!isTauriEnv()) return;
    setSyncing(true);
    try {
      const playlists = await api.spotifySyncLibrary();
      await refreshLibrary();
      showToast(`Synced ${playlists.length} Spotify playlists`, 'success');
    } catch (err) {
      showToast(
        `Sync failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnectSpotify = async () => {
    if (!isTauriEnv()) return;
    setDisconnecting(true);
    try {
      await api.spotifyDisconnect();
      await refreshSpotifyStatus();
      showToast('Disconnected Spotify account', 'info');
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white">
          Settings
        </h1>
        <p className="text-xs text-white/55 mt-0.5">
          Personalize Aether’s Overglow glass surfaces, audio DSP, Spotify sync, and integrations.
        </p>
      </div>

      {/* 1. Appearance: Liquid Glass vs Classic */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Sparkles className="h-4 w-4 text-[var(--aether-secondary)]" />
          <span>Interface Theme</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => setInterfaceTheme('liquid-glass')}
            className={`group rounded-2xl border p-4 text-left transition-all ${
              interfaceTheme === 'liquid-glass'
                ? 'border-[var(--aether-secondary)] bg-white/[0.11] shadow-[0_0_24px_-8px_var(--aether-accent)]'
                : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 font-bold text-sm text-white">
                <Sparkles className="h-4 w-4 text-[var(--aether-secondary)]" />
                Liquid Glass (Overglow)
              </div>
              {interfaceTheme === 'liquid-glass' && (
                <CheckCircle2 className="h-4 w-4 text-[var(--aether-secondary)]" />
              )}
            </div>
            <p className="text-xs text-white/55 leading-relaxed">
              Translucent obsidian frosted glass with live album-art fluid ambient bloom reacting to Web Audio FFT bass.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setInterfaceTheme('classic')}
            className={`group rounded-2xl border p-4 text-left transition-all ${
              interfaceTheme === 'classic'
                ? 'border-[var(--aether-secondary)] bg-white/[0.11]'
                : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 font-bold text-sm text-white">
                <Sun className="h-4 w-4 text-amber-300" />
                Classic Obsidian
              </div>
              {interfaceTheme === 'classic' && (
                <CheckCircle2 className="h-4 w-4 text-[var(--aether-secondary)]" />
              )}
            </div>
            <p className="text-xs text-white/55 leading-relaxed">
              Crisp high-contrast dark panels with subtle top ambient lighting for maximum readability and minimal GPU usage.
            </p>
          </button>
        </div>
      </section>

      {/* 2. Spotify PKCE & Zero-Login Import */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">Spotify Integration</h2>
            <p className="text-xs text-white/55 mt-0.5">
              Zero-Login URL Import works immediately on Home & Search without an API key! Add a Spotify PKCE Client ID below only if you want to sync private playlists via OAuth (<code className="text-white/75">show_dialog=false</code>).
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-bold ${
              spotifyStatus?.connected
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                : 'bg-white/10 text-white/55'
            }`}
          >
            {spotifyStatus?.connected
              ? `Connected: ${spotifyStatus.display_name || 'Account'}${
                  spotifyStatus.product ? ` (${spotifyStatus.product})` : ''
                }`
              : 'Not Connected'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            type="text"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder="Spotify App PKCE Client ID (optional)…"
            className="glass-input flex-1 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white placeholder:text-white/35"
          />
          <button
            type="button"
            disabled={savingClient || !clientId.trim()}
            onClick={() => void handleSaveClientId()}
            className="glass-pill rounded-xl px-4 py-2.5 text-xs font-semibold text-white/85 hover:text-white disabled:opacity-45"
          >
            {savingClient ? 'Saving…' : 'Save ID'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!spotifyStatus?.connected ? (
            <button
              type="button"
              disabled={connecting || !clientId.trim()}
              onClick={() => void handleConnectSpotify()}
              className="accent-glow-btn flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold text-white disabled:opacity-45"
            >
              {connecting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Waiting for Browser Auth…
                </>
              ) : (
                'Connect Spotify (PKCE)'
              )}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncSpotify()}
                className="accent-glow-btn flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Sync Spotify Library
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => void handleDisconnectSpotify()}
                className="glass-pill flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
              >
                <LogOut className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </>
          )}
        </div>
      </section>

      {/* 3. Audio DSP, Crossfade & Sleep Timer */}
      <section className="glass-panel rounded-3xl p-6 space-y-5">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Headphones className="h-4 w-4 text-[var(--aether-secondary)]" />
          <span>Audio DSP & Playback</span>
        </div>

        {/* Equalizer Launcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
          <div>
            <div className="text-sm font-semibold text-white">
              10-Band Parametric Equalizer
            </div>
            <div className="text-xs text-white/50">
              Current preset: <span className="text-white/80">{eqPreset}</span> ({eqEnabled ? 'Enabled' : 'Bypassed'})
            </div>
          </div>
          <button
            type="button"
            onClick={() => setEqOpen(true)}
            className="glass-pill flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white"
          >
            <Sliders className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
            Open Equalizer
          </button>
        </div>

        {/* Crossfade */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
          <div>
            <div className="text-sm font-semibold text-white">Crossfade</div>
            <div className="text-xs text-white/50">
              Smooth gain ramp between track transitions (0–12 seconds)
            </div>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={crossfadeSec}
              onChange={(e) => setCrossfadeSec(parseInt(e.target.value, 10))}
              className="glass-range w-36"
            />
            <span className="w-10 text-right font-mono text-xs font-bold text-[var(--aether-secondary)]">
              {crossfadeSec === 0 ? 'Off' : `${crossfadeSec}s`}
            </span>
          </div>
        </div>

        {/* Sleep Timer */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Moon className="h-4 w-4 text-indigo-300" />
            <div>
              <div className="text-sm font-semibold text-white">Sleep Timer</div>
              <div className="text-xs text-white/50">
                {sleepTimerEndsAt
                  ? `Active — pauses at ${new Date(sleepTimerEndsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'Automatically pause playback after a set duration'}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[null, 15, 30, 45, 60].map((m) => (
              <button
                key={String(m)}
                type="button"
                onClick={() => setSleepTimer(m)}
                className="glass-pill rounded-full px-3 py-1 text-xs font-semibold text-white/80 hover:text-white"
              >
                {m === null ? 'Off' : `${m}m`}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Desktop Integrations */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Monitor className="h-4 w-4 text-[var(--aether-secondary)]" />
          <span>Desktop Integrations</span>
        </div>

        <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
          <div>
            <div className="text-sm font-semibold text-white">
              Discord Rich Presence
            </div>
            <div className="text-xs text-white/50">
              Show your currently playing track, artist, and live timestamps on Discord
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDiscordRpcEnabled(!discordRpcEnabled)}
            aria-label="Toggle Discord Rich Presence"
            className={`relative h-6 w-11 rounded-full transition-colors ${
              discordRpcEnabled ? 'bg-[var(--aether-accent)]' : 'bg-white/15'
            }`}
          >
            <span
              className={`block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform ${
                discordRpcEnabled ? 'translate-x-5.5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold text-white">
              Floating Lyric Miniplayer (Always-on-Top PiP)
            </div>
            <div className="text-xs text-white/50">
              Launch a translucent floating window with synced lyrics & compact playback controls
            </div>
          </div>
          <button
            type="button"
            onClick={() => void toggleMiniplayer()}
            className="glass-pill flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white"
          >
            <PictureInPicture2 className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
            Toggle Miniplayer
          </button>
        </div>
      </section>

      {/* 5. Keyboard Shortcuts & System Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="glass-panel rounded-3xl p-6 space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Keyboard className="h-4 w-4 text-[var(--aether-secondary)]" />
            <span>Keyboard Shortcuts</span>
          </div>
          <div className="space-y-2">
            {SHORTCUTS.map((sc) => (
              <div
                key={sc.keys}
                className="flex items-center justify-between text-xs border-b border-white/[0.05] pb-2 last:border-0 last:pb-0"
              >
                <span className="text-white/65">{sc.desc}</span>
                <kbd className="rounded-lg border border-white/15 bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] font-semibold text-white/90">
                  {sc.keys}
                </kbd>
              </div>
            ))}
          </div>
        </section>

        <section className="glass-panel rounded-3xl p-6 space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Activity className="h-4 w-4 text-[var(--aether-secondary)]" />
            <span>System Diagnostics</span>
          </div>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-xl bg-white/[0.04] border border-white/[0.07] px-3.5 py-2.5">
              <span className="text-white/60">Aether Version</span>
              <span className="font-mono font-bold text-white">
                v{appInfo?.version || '1.0.0'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-white/[0.04] border border-white/[0.07] px-3.5 py-2.5">
              <span className="text-white/60">Local Stream & Artwork Proxy</span>
              <span className="font-mono font-bold text-[var(--aether-secondary)]">
                {appInfo?.proxy_port
                  ? `127.0.0.1:${appInfo.proxy_port}`
                  : 'Initializing…'}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-white/[0.04] border border-white/[0.07] px-3.5 py-2.5">
              <span className="text-white/60">yt-dlp Audio Engine</span>
              {appInfo?.yt_dlp_ready ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Ready
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Not detected
                </span>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
