import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Chrome,
  Headphones,
  Keyboard,
  Loader2,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  PictureInPicture2,
  RefreshCw,
  Sliders,
  Sparkles,
  Sun,
  User,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import { getThumbnailUrl } from '../lib/format';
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
  const proxyPort = appInfo?.proxy_port;
  const interfaceTheme = usePlayerStore((s) => s.interfaceTheme);
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);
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
  const openBrowserConnectModal = usePlayerStore((s) => s.openBrowserConnectModal);
  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const disconnectSpotify = usePlayerStore((s) => s.disconnectSpotify);
  const loginYtm = usePlayerStore((s) => s.loginYtm);
  const disconnectYtm = usePlayerStore((s) => s.disconnectYtm);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);
  const refreshSpotifyStatus = usePlayerStore((s) => s.refreshSpotifyStatus);
  const refreshLibrary = usePlayerStore((s) => s.refreshLibrary);
  const showToast = usePlayerStore((s) => s.showToast);

  const [clientId, setClientId] = useState(spotifyStatus?.client_id ?? '');
  const [savingClient, setSavingClient] = useState(false);
  const [connectingPkce, setConnectingPkce] = useState(false);
  const [syncingSp, setSyncingSp] = useState(false);
  const [syncingYtm, setSyncingYtm] = useState(false);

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
      showToast('Spotify Developer Client ID saved', 'success');
    } catch (err) {
      showToast(
        `Failed to save Client ID: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setSavingClient(false);
    }
  };

  const handleConnectPkce = async () => {
    if (!isTauriEnv()) return;
    setConnectingPkce(true);
    try {
      if (clientId.trim() && clientId.trim() !== spotifyStatus?.client_id) {
        await api.spotifySaveClientId(clientId.trim());
      }
      const status = await api.spotifyStartOauth();
      await refreshSpotifyStatus();
      showToast(`Connected Spotify as ${status.display_name || 'User'}`, 'success');
    } catch (err) {
      showToast(
        `Spotify PKCE OAuth failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setConnectingPkce(false);
    }
  };

  const handleSyncSpotifyOnly = async () => {
    if (!isTauriEnv()) return;
    setSyncingSp(true);
    try {
      const playlists = await api.spotifySyncLibrary();
      await refreshLibrary();
      showToast(`Synced ${playlists.length} Spotify playlists & Liked Songs`, 'success');
    } catch (err) {
      showToast(
        `Spotify sync failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setSyncingSp(false);
    }
  };

  const handleSyncYtmOnly = async () => {
    if (!isTauriEnv()) return;
    setSyncingYtm(true);
    try {
      const playlists = await api.ytmSyncLibrary();
      await refreshLibrary();
      showToast(`Synced ${playlists.length} YouTube Music playlists & Liked Songs`, 'success');
    } catch (err) {
      showToast(
        `YouTube Music sync failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setSyncingYtm(false);
    }
  };

  const spAvatar = getThumbnailUrl(spotifyStatus?.avatar_url, proxyPort, 'card');
  const ytmAvatar = getThumbnailUrl(ytmStatus?.avatar_url, proxyPort, 'card');
  const anyConnected = Boolean(spotifyStatus?.connected || ytmStatus?.connected);

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white">
          Settings
        </h1>
        <p className="text-xs text-white/55 mt-0.5">
          Manage your connected Google & Spotify accounts, Liquid Glass surfaces, audio DSP, and integrations.
        </p>
      </div>

      {/* 1. CONNECTED ACCOUNTS (Primary Top Card) */}
      <section className="glass-panel rounded-3xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">Connected Accounts</h2>
            <p className="text-xs text-white/55 mt-0.5">
              Connect via Google Chrome to reuse your existing Google (YouTube Music) & Spotify logins, or sign in directly inside Aether.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openBrowserConnectModal}
              className="accent-glow-btn flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white"
            >
              <Chrome className="h-3.5 w-3.5" />
              <span>Connect via Chrome</span>
            </button>
            {anyConnected && (
              <button
                type="button"
                disabled={isSyncingAccounts}
                onClick={() => void syncAllAccounts()}
                className="glass-pill flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[var(--aether-secondary)] ${isSyncingAccounts ? 'animate-spin' : ''}`}
                />
                <span>{isSyncingAccounts ? 'Syncing All…' : 'Sync All Accounts'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* YouTube Music (Google) Card */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 flex flex-col justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border border-rose-400/35 bg-rose-500/15 flex items-center justify-center">
                {ytmAvatar ? (
                  <img
                    src={ytmAvatar}
                    alt={ytmStatus?.account_name || 'Google'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <User className="h-5 w-5 text-rose-300" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white">
                    YouTube Music
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      ytmStatus?.connected
                        ? 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
                        : 'bg-white/10 text-white/50'
                    }`}
                  >
                    {ytmStatus?.connected ? 'Connected' : 'Signed out'}
                  </span>
                </div>
                <div className="truncate text-xs text-white/60 mt-0.5">
                  {ytmStatus?.connected
                    ? `${ytmStatus.account_name || 'Google Account'}${
                        ytmStatus.handle ? ` · ${ytmStatus.handle}` : ''
                      }`
                    : 'Sign in with Google for personalized mixes & library'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {ytmStatus?.connected ? (
                <>
                  <button
                    type="button"
                    disabled={syncingYtm}
                    onClick={() => void handleSyncYtmOnly()}
                    className="glass-pill flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white/90 hover:text-white disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-rose-300 ${syncingYtm ? 'animate-spin' : ''}`}
                    />
                    Sync Library
                  </button>
                  <button
                    type="button"
                    onClick={() => void disconnectYtm()}
                    className="glass-pill flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </>
              ) : (
                <div className="flex w-full items-center gap-2">
                  <button
                    type="button"
                    onClick={openBrowserConnectModal}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-400/45 bg-rose-500/25 py-2.5 text-xs font-bold text-rose-100 hover:bg-rose-500/40 hover:text-white transition-all"
                  >
                    <Chrome className="h-3.5 w-3.5" />
                    Connect via Chrome
                  </button>
                  <button
                    type="button"
                    onClick={() => void loginYtm()}
                    className="glass-pill flex items-center justify-center gap-1 rounded-xl px-3 py-2.5 text-xs font-semibold text-white/80 hover:text-white"
                    title="In-app Google login window"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    In-App
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Spotify Card */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 flex flex-col justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border border-emerald-400/35 bg-emerald-500/15 flex items-center justify-center">
                {spAvatar ? (
                  <img
                    src={spAvatar}
                    alt={spotifyStatus?.display_name || 'Spotify'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <User className="h-5 w-5 text-emerald-300" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white">Spotify</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      spotifyStatus?.connected
                        ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                        : 'bg-white/10 text-white/50'
                    }`}
                  >
                    {spotifyStatus?.connected ? 'Connected' : 'Signed out'}
                  </span>
                </div>
                <div className="truncate text-xs text-white/60 mt-0.5">
                  {spotifyStatus?.connected
                    ? `${spotifyStatus.display_name || 'Spotify User'}${
                        spotifyStatus.product ? ` · ${spotifyStatus.product}` : ''
                      }`
                    : 'Sign in with Spotify for Recently Played, Liked & Playlists'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {spotifyStatus?.connected ? (
                <>
                  <button
                    type="button"
                    disabled={syncingSp}
                    onClick={() => void handleSyncSpotifyOnly()}
                    className="glass-pill flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white/90 hover:text-white disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-emerald-300 ${syncingSp ? 'animate-spin' : ''}`}
                    />
                    Sync Library
                  </button>
                  <button
                    type="button"
                    onClick={() => void disconnectSpotify()}
                    className="glass-pill flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </>
              ) : (
                <div className="flex w-full items-center gap-2">
                  <button
                    type="button"
                    onClick={openBrowserConnectModal}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/25 py-2.5 text-xs font-bold text-emerald-100 hover:bg-emerald-500/40 hover:text-white transition-all"
                  >
                    <Chrome className="h-3.5 w-3.5" />
                    Connect via Chrome
                  </button>
                  <button
                    type="button"
                    onClick={() => void loginSpotify()}
                    className="glass-pill flex items-center justify-center gap-1 rounded-xl px-3 py-2.5 text-xs font-semibold text-white/80 hover:text-white"
                    title="In-app Spotify login window"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    In-App
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Collapsed Advanced Developer OAuth Section */}
        <details className="group rounded-2xl border border-white/[0.08] bg-black/20 px-4 py-3">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold text-white/60 hover:text-white">
            <span>Advanced: Custom Developer OAuth (Optional)</span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 space-y-3 border-t border-white/[0.07] pt-3">
            <p className="text-[11px] text-white/50">
              Normal Spotify sign-in above requires no developer setup. Only configure a custom Spotify PKCE Client ID here if you prefer using your own Spotify Developer app (<code className="text-white/75">show_dialog=false</code>).
            </p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="Spotify Developer PKCE Client ID…"
                className="glass-input flex-1 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-white/35"
              />
              <button
                type="button"
                disabled={savingClient || !clientId.trim()}
                onClick={() => void handleSaveClientId()}
                className="glass-pill rounded-xl px-3.5 py-2 text-xs font-semibold text-white/85 disabled:opacity-45"
              >
                {savingClient ? 'Saving…' : 'Save ID'}
              </button>
              <button
                type="button"
                disabled={connectingPkce || !clientId.trim()}
                onClick={() => void handleConnectPkce()}
                className="accent-glow-btn flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-45"
              >
                {connectingPkce ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  'PKCE OAuth'
                )}
              </button>
            </div>
          </div>
        </details>
      </section>

      {/* 2. Appearance: Liquid Glass vs Classic */}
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
              Translucent obsidian glass surfaces tinted dynamically by the active album artwork — pure GPU-composited at 0% idle CPU.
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
              Crisp high-contrast dark surfaces with subtle ambient top lighting for maximum readability.
            </p>
          </button>
        </div>
      </section>

      {/* 3. Audio DSP, Crossfade & Sleep Timer */}
      <section className="glass-panel rounded-3xl p-6 space-y-5">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Headphones className="h-4 w-4 text-[var(--aether-secondary)]" />
          <span>Audio DSP & Playback</span>
        </div>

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
