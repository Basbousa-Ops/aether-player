import React, { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Cpu,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Keyboard,
  Link2,
  LogIn,
  LogOut,
  Mic2,
  Palette,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  Settings,
  Sliders,
  Trash2,
  User,
  Volume2,
} from 'lucide-react';
import {
  audioEngine,
  type AudioFxMode,
  type NormalizationMode,
} from '../lib/audioEngine';
import { getThumbnailUrl } from '../lib/format';
import { OVERGLOW_THEMES } from '../lib/themes';
import { usePlayerStore } from '../store/playerStore';

type SettingsTab =
  | 'general'
  | 'playback'
  | 'equalizer'
  | 'local_files'
  | 'lyrics'
  | 'appearance'
  | 'performance'
  | 'connections';

const TABS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: 'general', label: 'General', icon: <Settings className="h-4 w-4" /> },
  { id: 'playback', label: 'Playback', icon: <Volume2 className="h-4 w-4" /> },
  { id: 'equalizer', label: 'Equalizer', icon: <Sliders className="h-4 w-4" /> },
  { id: 'local_files', label: 'Local Files', icon: <HardDrive className="h-4 w-4" /> },
  { id: 'lyrics', label: 'Lyrics', icon: <Mic2 className="h-4 w-4" /> },
  { id: 'appearance', label: 'Appearance', icon: <Palette className="h-4 w-4" /> },
  { id: 'performance', label: 'Performance', icon: <Cpu className="h-4 w-4" /> },
  { id: 'connections', label: 'Connections', icon: <Link2 className="h-4 w-4" /> },
];

const DSP_FX_OPTIONS: { id: AudioFxMode; label: string }[] = [
  { id: 'none', label: 'Off' },
  { id: '8d', label: '8D Sound' },
  { id: 'underwater', label: 'Underwater' },
  { id: 'underwater_wave', label: 'Underwater Wave' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'telephone', label: 'Telephone' },
  { id: 'echo', label: 'Echo' },
  { id: 'chorus', label: 'Chorus' },
  { id: 'reverb', label: 'Reverb' },
];

const SHORTCUTS = [
  { keys: 'Space', desc: 'Play / Pause' },
  { keys: 'Ctrl + K', desc: 'Spotlight Quick Search & Commands' },
  { keys: '← / →', desc: 'Seek backward / forward 5 seconds' },
  { keys: 'L', desc: 'Toggle Spicy Lyrics view' },
  { keys: 'C', desc: 'Launch Cinema Mode' },
  { keys: 'M', desc: 'Mute / Unmute audio' },
  { keys: 'Esc', desc: 'Close Modals or Drawers' },
];

export const SettingsView: React.FC = () => {
  const appInfo = usePlayerStore((s) => s.appInfo);
  const proxyPort = appInfo?.proxy_port;
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);
  const discordRpcEnabled = usePlayerStore((s) => s.discordRpcEnabled);
  const crossfadeSec = usePlayerStore((s) => s.crossfadeSec);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqPreset = usePlayerStore((s) => s.eqPreset);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const preservesPitch = usePlayerStore((s) => s.preservesPitch);
  const glassPrefs = usePlayerStore((s) => s.glassPrefs);
  const audioFx = usePlayerStore((s) => s.audioFx);
  const auto8dSpeed = usePlayerStore((s) => s.auto8dSpeed);
  const localFolders = usePlayerStore((s) => s.localFolders);
  const localTracks = usePlayerStore((s) => s.localTracks);

  const updateGlassPrefs = usePlayerStore((s) => s.updateGlassPrefs);
  const resetGlassPrefs = usePlayerStore((s) => s.resetGlassPrefs);
  const setAudioFx = usePlayerStore((s) => s.setAudioFx);
  const setAuto8dSpeed = usePlayerStore((s) => s.setAuto8dSpeed);
  const addLocalFolder = usePlayerStore((s) => s.addLocalFolder);
  const removeLocalFolder = usePlayerStore((s) => s.removeLocalFolder);
  const refreshLocalFiles = usePlayerStore((s) => s.refreshLocalFiles);
  const setDiscordRpcEnabled = usePlayerStore((s) => s.setDiscordRpcEnabled);
  const setCrossfadeSec = usePlayerStore((s) => s.setCrossfadeSec);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);
  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const disconnectSpotify = usePlayerStore((s) => s.disconnectSpotify);
  const loginYtm = usePlayerStore((s) => s.loginYtm);
  const disconnectYtm = usePlayerStore((s) => s.disconnectYtm);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);
  const showToast = usePlayerStore((s) => s.showToast);

  const [tab, setTab] = useState<SettingsTab>('connections');
  const [folderPathInput, setFolderPathInput] = useState('');
  const [rescanningLocal, setRescanningLocal] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean>(
    () => localStorage.getItem('aether_reduce_motion') === '1'
  );
  const [energySaver, setEnergySaver] = useState<boolean>(
    () => localStorage.getItem('aether_energy_saver') === '1'
  );
  const [lyricsScale, setLyricsScale] = useState<number>(() =>
    Number(localStorage.getItem('aether_lyrics_scale') || 100)
  );
  const [normMode, setNormMode] = useState<NormalizationMode>(() => audioEngine.getNormalization());
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<string>('default');

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices
      .enumerateDevices()
      .then((devs) => setOutputDevices(devs.filter((d) => d.kind === 'audiooutput')))
      .catch(() => {});
  }, []);

  const handleAddLocalFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = folderPathInput.trim();
    if (!trimmed) return;
    await addLocalFolder(trimmed);
    setFolderPathInput('');
  };

  const handleRescanLocal = async () => {
    setRescanningLocal(true);
    try {
      await refreshLocalFiles();
    } finally {
      setRescanningLocal(false);
    }
  };

  const spAvatar = getThumbnailUrl(spotifyStatus?.avatar_url, proxyPort, 'card');

  return (
    <div className="flex h-full gap-4 overflow-hidden px-1 pb-4">
      {/* Left Overglow Settings Tabs Rail */}
      <div className="glass-panel flex w-52 shrink-0 flex-col rounded-2xl p-2.5 space-y-1">
        <div className="px-2.5 py-2 text-base font-bold text-white">Settings</div>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-colors ${
              tab === t.id
                ? 'bg-white/[0.14] text-white'
                : 'text-white/65 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <span className={tab === t.id ? 'text-white' : 'text-white/55'}>{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Right Settings Content Area */}
      <div className="aether-scroll flex-1 overflow-y-auto space-y-5 pr-2">
        {tab === 'connections' && (
          <div className="space-y-4">
            {/* YouTube Account Card */}
            <section className="glass-panel rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400 border border-rose-400/25">
                    <Play className="h-5 w-5 fill-current" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white">YouTube / Google Account</h2>
                    <p className="text-xs text-white/55">
                      Sign in with Google to unlock VPN playback & prevent YouTube HTTP 403 blocks.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {ytmStatus?.connected ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-3 py-1 text-xs font-semibold text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {ytmStatus.account_name || 'Connected'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void disconnectYtm()}
                        className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-rose-300 hover:text-rose-200"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Disconnect
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void loginYtm()}
                      className="flex items-center gap-2 rounded-full bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400 transition-colors"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      Sign in with YouTube
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Spotify Account Card */}
            <section className="glass-panel rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {spAvatar ? (
                    <img src={spAvatar} alt="" className="h-11 w-11 rounded-full object-cover" />
                  ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-400/25">
                      <User className="h-5 w-5" />
                    </div>
                  )}
                  <div>
                    <h2 className="text-base font-bold text-white">Spotify Account</h2>
                    <p className="text-xs text-white/55">
                      {spotifyStatus?.connected
                        ? `Signed in as ${spotifyStatus.display_name || 'Spotify User'} — 2-way library & home sync active.`
                        : 'Sign in directly inside Aether to sync your playlists, Liked Songs, and Home feed.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {spotifyStatus?.connected ? (
                    <>
                      <button
                        type="button"
                        disabled={isSyncingAccounts}
                        onClick={() => void syncAllAccounts()}
                        className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isSyncingAccounts ? 'animate-spin' : ''}`} />
                        {isSyncingAccounts ? 'Syncing...' : 'Sync Now'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void disconnectSpotify()}
                        className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-rose-300"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Disconnect
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void loginSpotify()}
                      className="flex items-center gap-2 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-black hover:bg-emerald-400 transition-colors"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      Sign in with Spotify
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Discord Rich Presence */}
            <section className="glass-panel rounded-3xl p-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Activity className="h-5 w-5 text-indigo-400" />
                <div>
                  <h3 className="text-sm font-bold text-white">Discord Rich Presence</h3>
                  <p className="text-xs text-white/55">Show your currently playing track on your Discord profile.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void setDiscordRpcEnabled(!discordRpcEnabled)}
                className={`h-6 w-11 rounded-full transition-colors p-0.5 ${
                  discordRpcEnabled ? 'bg-emerald-500' : 'bg-white/15'
                }`}
              >
                <div
                  className={`h-5 w-5 rounded-full bg-white transition-transform ${
                    discordRpcEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </section>
          </div>
        )}

        {tab === 'appearance' && (
          <div className="space-y-5">
            {/* Live Glass Optics Sliders (Unified with Themes Studio) */}
            <section className="glass-panel rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-white">Liquid Glass Optics</h2>
                  <p className="text-xs text-white/50">Synced live with Themes Studio</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    resetGlassPrefs();
                    showToast('Reset appearance to defaults', 'info');
                  }}
                  className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-white/75 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs text-white/80 w-36">Backdrop Blur</span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={glassPrefs.glassBlur}
                    onChange={(e) => updateGlassPrefs({ glassBlur: Number(e.target.value) })}
                    className="flex-1 accent-[var(--aether-accent)]"
                  />
                  <span className="text-xs text-white/60 w-12 text-right">{glassPrefs.glassBlur}px</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs text-white/80 w-36">Glass Tint / Opacity</span>
                  <input
                    type="range"
                    min={20}
                    max={95}
                    value={glassPrefs.glassAlpha}
                    onChange={(e) => updateGlassPrefs({ glassAlpha: Number(e.target.value) })}
                    className="flex-1 accent-[var(--aether-accent)]"
                  />
                  <span className="text-xs text-white/60 w-12 text-right">{glassPrefs.glassAlpha}%</span>
                </div>
              </div>
            </section>

            {/* Overglow Color Palettes (Unified with Themes Studio) */}
            <section className="space-y-3">
              <h2 className="text-base font-bold text-white px-1">Color Palettes</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {OVERGLOW_THEMES.map((t) => {
                  const selected = glassPrefs.themeId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        updateGlassPrefs({ themeId: t.id });
                        showToast(`Applied ${t.name} theme`, 'success');
                      }}
                      className={`relative rounded-2xl p-4 text-left border transition-all ${
                        selected
                          ? 'border-[var(--aether-accent)] bg-white/[0.09]'
                          : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-1.5">
                          <span className="h-4 w-4 rounded-full" style={{ backgroundColor: t.accent }} />
                          <span className="h-4 w-4 rounded-full" style={{ backgroundColor: t.secondary }} />
                          <span className="h-4 w-4 rounded-full border border-white/20" style={{ backgroundColor: t.bg }} />
                        </div>
                        {selected && <Check className="h-4 w-4 text-[var(--aether-accent)]" />}
                      </div>
                      <div className="text-sm font-bold text-white">{t.name}</div>
                      <div className="text-[11px] text-white/55 mt-0.5">{t.sub}</div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {tab === 'playback' && (
          <section className="glass-panel rounded-3xl p-6 space-y-5">
            <h2 className="text-base font-bold text-white">Playback & Audio</h2>

            {/* Audio Output Device Selector */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">Audio Output Device</div>
                <div className="text-xs text-white/55">Route playback to headphones, speakers, or DAC.</div>
              </div>
              <select
                value={selectedDevice}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedDevice(id);
                  void audioEngine
                    .setOutputDevice(id)
                    .then(() => showToast('Switched audio output device', 'success'))
                    .catch(() => {});
                }}
                className="glass-input rounded-xl px-3 py-1.5 text-xs text-white max-w-[240px]"
              >
                <option value="default" className="bg-[#181622]">System Default</option>
                {outputDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId} className="bg-[#181622]">
                    {d.label || `Output (${d.deviceId.slice(0, 6)})`}
                  </option>
                ))}
              </select>
            </div>

            {/* Volume Normalization */}
            <div className="flex items-center justify-between gap-4 pt-2 border-t border-white/[0.07]">
              <div>
                <div className="text-sm font-semibold text-white">Normalize Volume</div>
                <div className="text-xs text-white/55">Consistent loudness across quiet and loud tracks.</div>
              </div>
              <div className="flex items-center gap-1.5">
                {(['off', 'quiet', 'normal', 'loud'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setNormMode(m);
                      audioEngine.setNormalization(m);
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-semibold capitalize transition-colors ${
                      normMode === m
                        ? 'bg-[var(--aether-accent)] text-[#14111b]'
                        : 'glass-pill text-white/80 hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 pt-2 border-t border-white/[0.07]">
              <div>
                <div className="text-sm font-semibold text-white">Crossfade Duration</div>
                <div className="text-xs text-white/55">Smoothly blend between tracks.</div>
              </div>
              <div className="flex items-center gap-3 w-56">
                <input
                  type="range"
                  min={0}
                  max={12}
                  value={crossfadeSec}
                  onChange={(e) => void setCrossfadeSec(Number(e.target.value))}
                  className="flex-1 accent-[var(--aether-accent)]"
                />
                <span className="text-xs font-semibold text-white w-8 text-right">{crossfadeSec}s</span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 pt-2 border-t border-white/[0.07]">
              <div>
                <div className="text-sm font-semibold text-white">Sleep Timer</div>
                <div className="text-xs text-white/55">
                  {sleepTimerEndsAt ? 'Sleep timer active' : 'Pause playback automatically after a set time.'}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {[0, 15, 30, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSleepTimer(m === 0 ? null : m)}
                    className="glass-pill rounded-full px-3 py-1 text-xs font-semibold text-white/85 hover:text-white"
                  >
                    {m === 0 ? 'Off' : `${m}m`}
                  </button>
                ))}
              </div>
            </div>

            {/* Full 8 DSP Audio Effects */}
            <div className="space-y-3 pt-2 border-t border-white/[0.07]">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-white">Audio Effects (Live DSP)</div>
                  <div className="text-xs text-white/55">
                    Real-time Web Audio FX — 8D Sound, Underwater, Underwater Wave, Lo-Fi, Telephone, Echo, Chorus, and Reverb.
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {DSP_FX_OPTIONS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setAudioFx(id);
                      showToast(id === 'none' ? 'Audio FX bypassed' : `Audio FX: ${label}`, 'info');
                    }}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                      audioFx === id
                        ? 'bg-[var(--aether-accent)] text-[#14111b]'
                        : 'glass-pill text-white/80 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between pt-1">
                <div>
                  <div className="text-xs font-semibold text-white/90">Auto 8D Speed</div>
                  <div className="text-[11px] text-white/50">
                    Dynamically modulate 8D spatial rotation speed with bass energy.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAuto8dSpeed(!auto8dSpeed)}
                  className={`h-6 w-11 rounded-full transition-colors p-0.5 ${
                    auto8dSpeed ? 'bg-emerald-500' : 'bg-white/15'
                  }`}
                >
                  <div
                    className={`h-5 w-5 rounded-full bg-white transition-transform ${
                      auto8dSpeed ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-white/[0.07]">
              <div>
                <div className="text-sm font-semibold text-white">Current Speed & Pitch</div>
                <div className="text-xs text-white/55">
                  {playbackRate.toFixed(2)}x • {preservesPitch ? 'Pitch preserved' : 'Vinyl pitch shift'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void toggleMiniplayer()}
                className="glass-pill flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold text-white"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
                Floating Miniplayer
              </button>
            </div>
          </section>
        )}

        {tab === 'equalizer' && (
          <div className="space-y-4">
            <section className="glass-panel rounded-3xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-white">10-Band Equalizer & Limiter</h2>
                  <p className="text-xs text-white/55">
                    Status: {eqEnabled ? `Enabled (${eqPreset})` : 'Bypassed'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEqOpen(true)}
                  className="rounded-full bg-[var(--aether-accent)] px-4 py-2 text-xs font-bold text-[#14111b]"
                >
                  Open Full 10-Band EQ
                </button>
              </div>
            </section>

            {/* Overglow Audio Effects (DSP) */}
            <section className="glass-panel rounded-3xl p-6 space-y-4">
              <div>
                <h2 className="text-base font-bold text-white">Audio Effects (Live DSP)</h2>
                <p className="text-xs text-white/55">
                  Real-time Web Audio effects — 8D Auto-Pan, Underwater, Lo-Fi, Telephone, Echo, and Reverb.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {DSP_FX_OPTIONS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setAudioFx(id);
                      showToast(id === 'none' ? 'Audio FX bypassed' : `Audio FX: ${label}`, 'info');
                    }}
                    className={`rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                      audioFx === id
                        ? 'bg-[var(--aether-accent)] text-[#14111b]'
                        : 'glass-pill text-white/80 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'local_files' && (
          <section className="glass-panel rounded-3xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">Local Music Folders</h2>
                <p className="text-xs text-white/55">
                  {localFolders.length} {localFolders.length === 1 ? 'folder' : 'folders'} configured · {localTracks.length} {localTracks.length === 1 ? 'track' : 'tracks'} indexed
                </p>
              </div>
              <button
                type="button"
                disabled={rescanningLocal}
                onClick={() => void handleRescanLocal()}
                className="glass-pill flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white/90 hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[var(--aether-secondary)] ${rescanningLocal ? 'animate-spin' : ''}`} />
                {rescanningLocal ? 'Scanning…' : 'Rescan Now'}
              </button>
            </div>

            <form onSubmit={(e) => void handleAddLocalFolder(e)} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <FolderOpen className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
                <input
                  type="text"
                  value={folderPathInput}
                  onChange={(e) => setFolderPathInput(e.target.value)}
                  placeholder="Enter folder path (e.g. C:\Users\You\Music)…"
                  className="glass-input w-full rounded-xl py-2.5 pl-10 pr-3 text-xs text-white placeholder:text-white/40"
                />
              </div>
              <button
                type="submit"
                disabled={!folderPathInput.trim()}
                className="accent-glow-btn flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white disabled:opacity-45 shrink-0"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Add Folder
              </button>
            </form>

            {localFolders.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-8 text-center text-xs text-white/50">
                No local folders added yet. Add a folder path above to scan MP3, FLAC, M4A, AAC, OGG, and WAV files.
              </div>
            ) : (
              <div className="space-y-2">
                {localFolders.map((folder) => (
                  <div
                    key={folder}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.04] px-4 py-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FolderOpen className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span className="truncate text-xs font-medium text-white/85" title={folder}>
                        {folder}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void removeLocalFolder(folder)}
                      className="glass-pill flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'lyrics' && (
          <section className="glass-panel rounded-3xl p-6 space-y-4">
            <h2 className="text-base font-bold text-white">Spicy Lyrics</h2>
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs text-white/80">Lyrics Font Scale</span>
              <input
                type="range"
                min={80}
                max={140}
                value={lyricsScale}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setLyricsScale(v);
                  localStorage.setItem('aether_lyrics_scale', String(v));
                }}
                className="w-56 accent-[var(--aether-accent)]"
              />
              <span className="text-xs text-white/60 w-10 text-right">{lyricsScale}%</span>
            </div>
          </section>
        )}

        {tab === 'performance' && (
          <section className="glass-panel rounded-3xl p-6 space-y-4">
            <h2 className="text-base font-bold text-white">Performance & Battery</h2>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-white">Reduce Motion</div>
                <div className="text-xs text-white/55">Disable background wave & transition animations.</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !reduceMotion;
                  setReduceMotion(next);
                  localStorage.setItem('aether_reduce_motion', next ? '1' : '0');
                }}
                className={`h-6 w-11 rounded-full transition-colors p-0.5 ${
                  reduceMotion ? 'bg-emerald-500' : 'bg-white/15'
                }`}
              >
                <div className={`h-5 w-5 rounded-full bg-white transition-transform ${reduceMotion ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-white/[0.07]">
              <div>
                <div className="text-sm font-semibold text-white">Energy Saver</div>
                <div className="text-xs text-white/55">Lower backdrop blur for minimal GPU usage.</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !energySaver;
                  setEnergySaver(next);
                  localStorage.setItem('aether_energy_saver', next ? '1' : '0');
                  updateGlassPrefs({ glassBlur: next ? 8 : 24 });
                }}
                className={`h-6 w-11 rounded-full transition-colors p-0.5 ${
                  energySaver ? 'bg-emerald-500' : 'bg-white/15'
                }`}
              >
                <div className={`h-5 w-5 rounded-full bg-white transition-transform ${energySaver ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
          </section>
        )}

        {tab === 'general' && (
          <section className="glass-panel rounded-3xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Keyboard className="h-4 w-4 text-[var(--aether-accent)]" />
              <h2 className="text-base font-bold text-white">Keyboard Shortcuts</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SHORTCUTS.map((s) => (
                <div
                  key={s.keys}
                  className="flex items-center justify-between rounded-xl bg-white/[0.04] border border-white/[0.06] px-3.5 py-2.5"
                >
                  <span className="text-xs text-white/75">{s.desc}</span>
                  <kbd className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white">
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
