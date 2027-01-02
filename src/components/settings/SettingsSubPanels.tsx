import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Disc3,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderPlus,
  Gauge,
  HardDrive,
  Info,
  Keyboard,
  Link2,
  LogIn,
  LogOut,
  Mic2,
  Minus,
  Moon,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  Shield,
  Sliders,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { audioEngine } from '../../lib/audioEngine';
import { getThumbnailUrl } from '../../lib/format';
import {
  BEAT_PULSE_INTENSITIES,
  detectActiveGlassPreset,
  GLASS_PRESETS,
  OVERGLOW_THEMES,
} from '../../lib/themes';
import {
  APP_FONTS,
  DEFAULT_SHORTCUT_DEFS,
  formatShortcutCombo,
  keyboardEventToCombo,
  LYRIC_FONTS,
  MUSIC_VIBE_PRESETS,
} from '../../lib/vibes';
import { api, isTauriEnv } from '../../lib/tauri';
import { useWindowSleeping } from '../../lib/powerManager';
import { applyDocumentLanguage, useT } from '../../lib/i18n';
import { usePlayerStore } from '../../store/playerStore';
import type {
  AppResourceUsage,
  ArtworkQuality,
  CacheLimitMb,
  DiscordShowAs,
  FrameRateLimit,
  GlassPresetId,
  LyricsHighlightMode,
  LyricsTextSize,
  MemoryTrimResult,
  PerformanceProfile,
  Playlist,
  ProxyType,
  RepeatMode,
  SettingsTab,
  ShortcutActionId,
  StartupLaunchMode,
  StreamQuality,
  ZoomPresetId,
} from '../../types/aether';
import { EqualizerPanel } from '../EqualizerPanel';
import { FluidSelect } from '../ui/FluidSelect';
import { FluidSlider } from '../ui/FluidSlider';
import { SpringToggle } from '../ui/SpringToggle';

export interface SettingsTabMeta {
  id: SettingsTab;
  label: string;
  labelKey: string;
  squircleClass: string;
  icon: React.ReactNode;
}

export const OVERGLOW_SETTINGS_TABS: SettingsTabMeta[] = [
  {
    id: 'general',
    label: 'General',
    labelKey: 'settings.general',
    squircleClass: 'bg-slate-500 text-white',
    icon: <Settings className="h-3.5 w-3.5" />,
  },
  {
    id: 'playback',
    label: 'Playback',
    labelKey: 'settings.playback',
    squircleClass: 'bg-pink-500 text-white',
    icon: <Play className="h-3.5 w-3.5 fill-current" />,
  },
  {
    id: 'equalizer',
    label: 'Equalizer',
    labelKey: 'settings.equalizer',
    squircleClass: 'bg-orange-500 text-white',
    icon: <Sliders className="h-3.5 w-3.5" />,
  },
  {
    id: 'lyrics',
    label: 'Lyrics',
    labelKey: 'settings.lyrics',
    squircleClass: 'bg-amber-400 text-zinc-950',
    icon: <Mic2 className="h-3.5 w-3.5" />,
  },
  {
    id: 'appearance',
    label: 'Appearance',
    labelKey: 'settings.appearance',
    squircleClass: 'bg-emerald-500 text-white',
    icon: <Palette className="h-3.5 w-3.5" />,
  },
  {
    id: 'performance',
    label: 'Performance',
    labelKey: 'settings.performance',
    squircleClass: 'bg-cyan-500 text-zinc-950',
    icon: <Cpu className="h-3.5 w-3.5" />,
  },
  {
    id: 'downloads_storage',
    label: 'Downloads & Storage',
    labelKey: 'settings.downloadsStorage',
    squircleClass: 'bg-blue-500 text-white',
    icon: <HardDrive className="h-3.5 w-3.5" />,
  },
  {
    id: 'connections',
    label: 'Connections',
    labelKey: 'settings.connections',
    squircleClass: 'bg-indigo-500 text-white',
    icon: <Link2 className="h-3.5 w-3.5" />,
  },
  {
    id: 'keyboard',
    label: 'Keyboard',
    labelKey: 'settings.keyboard',
    squircleClass: 'bg-purple-500 text-white',
    icon: <Keyboard className="h-3.5 w-3.5" />,
  },
  {
    id: 'about',
    label: 'About',
    labelKey: 'settings.about',
    squircleClass: 'bg-zinc-500 text-white',
    icon: <Info className="h-3.5 w-3.5" />,
  },
];

const ToggleSwitch = SpringToggle;

const OverglowSlider: React.FC<{
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (next: number) => void;
  ariaLabel: string;
  className?: string;
  instant?: boolean;
}> = ({ min, max, step = 1, value, onChange, ariaLabel, className = 'flex-1' }) => (
  <FluidSlider
    min={min}
    max={max}
    step={step}
    value={value}
    onChange={onChange}
    ariaLabel={ariaLabel}
    className={className}
  />
);

const SettingRow: React.FC<{
  title: string;
  description?: string;
  children: React.ReactNode;
  borderTop?: boolean;
}> = ({ title, description, children, borderTop = true }) => (
  <div
    className={`flex flex-wrap items-center justify-between gap-4 ${
      borderTop ? 'pt-3.5 border-t border-white/[0.07]' : ''
    }`}
  >
    <div className="min-w-0 flex-1">
      <div className="text-sm font-semibold text-white">{title}</div>
      {description && <div className="text-xs text-white/55 mt-0.5">{description}</div>}
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

/* =========================================================
   1. GENERAL TAB PANELS & SHARED ACCOUNT HELPERS
   ========================================================= */

type AccountProvider = 'spotify' | 'ytm' | 'soundcloud';

function getProviderSyncStats(playlists: Playlist[], provider: AccountProvider) {
  const matching = playlists.filter((p) => p.source === provider);
  const playlistCount = matching.length;
  const trackCount = matching.reduce(
    (acc, p) => acc + (p.track_count || p.tracks.length || 0),
    0
  );
  return { playlistCount, trackCount };
}

function formatHandle(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function extractSoundcloudHandle(
  permalinkUrl: string | null | undefined,
  username?: string | null
): string | null {
  const raw = permalinkUrl?.trim();
  if (raw) {
    try {
      const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
      const slug = url.pathname.split('/').filter(Boolean)[0];
      if (slug) return `@${slug.replace(/^@+/, '')}`;
    } catch {
      const slug = raw
        .replace(/^https?:\/\/(www\.)?soundcloud\.com\//i, '')
        .split('/')[0];
      if (slug) return `@${slug.replace(/^@+/, '')}`;
    }
  }
  const cleanUser = username?.trim().replace(/^@+/, '');
  return cleanUser ? `@${cleanUser}` : null;
}

function formatRelativeSync(
  lastSyncedAt: number | null,
  translate: (key: string, vars?: Record<string, string | number>) => string
): string | null {
  if (!lastSyncedAt) return null;
  const diffMs = Math.max(0, Date.now() - lastSyncedAt);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return translate('titlebar.justNow');
  if (mins < 60) return translate('titlebar.minutesAgo', { count: mins });
  const hours = Math.floor(mins / 60);
  return translate('titlebar.hoursAgo', { count: hours });
}

function formatSpotifyPlan(
  product: string | null | undefined,
  translate: (key: string) => string
): string | null {
  const clean = product?.trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'premium') return translate('settings.planPremium');
  if (clean === 'free' || clean === 'open') return translate('settings.planFree');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

const AccountAvatar: React.FC<{
  avatarUrl?: string | null;
  alt: string;
  provider: AccountProvider;
  sizeClass?: string;
}> = ({ avatarUrl, alt, provider, sizeClass = 'h-11 w-11' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatarUrl]);

  if (avatarUrl && !failed) {
    return (
      <img
        src={avatarUrl}
        alt={alt}
        onError={() => setFailed(true)}
        className={`${sizeClass} shrink-0 rounded-full object-cover border border-white/15 shadow`}
      />
    );
  }

  const fallback =
    provider === 'spotify'
      ? {
          bg: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
          icon: <User className="h-5 w-5" />,
        }
      : provider === 'ytm'
        ? {
            bg: 'bg-rose-500/20 text-rose-300 border-rose-400/30',
            icon: <Play className="h-5 w-5 fill-current" />,
          }
        : {
            bg: 'bg-orange-500/20 text-orange-300 border-orange-400/30',
            icon: <Disc3 className="h-5 w-5" />,
          };

  return (
    <div
      className={`flex ${sizeClass} shrink-0 items-center justify-center rounded-full border ${fallback.bg}`}
    >
      {fallback.icon}
    </div>
  );
};

const GeneralAccountCard: React.FC = () => {
  const { t } = useT();
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const soundcloudStatus = usePlayerStore((s) => s.soundcloudStatus);
  const playlists = usePlayerStore((s) => s.playlists);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);
  const lastSyncedAt = usePlayerStore((s) => s.lastSyncedAt);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);

  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const disconnectSpotify = usePlayerStore((s) => s.disconnectSpotify);
  const loginYtm = usePlayerStore((s) => s.loginYtm);
  const disconnectYtm = usePlayerStore((s) => s.disconnectYtm);
  const loginSoundcloud = usePlayerStore((s) => s.loginSoundcloud);
  const disconnectSoundcloud = usePlayerStore((s) => s.disconnectSoundcloud);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);

  const spAvatar = getThumbnailUrl(spotifyStatus?.avatar_url, proxyPort, 'card');
  const ytmAvatar = getThumbnailUrl(ytmStatus?.avatar_url, proxyPort, 'card');
  const scAvatar = getThumbnailUrl(soundcloudStatus?.avatar_url, proxyPort, 'card');

  const spStats = useMemo(() => getProviderSyncStats(playlists, 'spotify'), [playlists]);
  const ytmStats = useMemo(() => getProviderSyncStats(playlists, 'ytm'), [playlists]);
  const scStats = useMemo(() => getProviderSyncStats(playlists, 'soundcloud'), [playlists]);

  const anyConnected = Boolean(
    spotifyStatus?.connected || ytmStatus?.connected || soundcloudStatus?.connected
  );
  const relSync = formatRelativeSync(lastSyncedAt, t);
  const autoSyncLabel = isSyncingAccounts
    ? t('titlebar.syncing')
    : relSync
      ? `${t('settings.autoSyncActive')} · ${t('settings.syncedTime', { time: relSync })}`
      : t('settings.autoSyncActive');

  const formatTier = (raw?: string | null): string | null => {
    const trimmed = raw?.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (lower === 'premium') return 'Premium';
    if (lower === 'free' || lower === 'open') return 'Free';
    if (lower === 'go+') return 'Go+';
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  };

  const spPlan = formatSpotifyPlan(spotifyStatus?.product, t);
  const ytmPlan = formatTier(ytmStatus?.product);
  const scPlan = formatTier(soundcloudStatus?.product);
  const ytmHandle = formatHandle(ytmStatus?.handle);
  const scHandle = extractSoundcloudHandle(
    soundcloudStatus?.permalink_url,
    soundcloudStatus?.username
  );

  const rows: {
    id: AccountProvider;
    serviceName: string;
    badgeClass: string;
    connected: boolean;
    displayName: string;
    avatarUrl?: string;
    planBadge?: string | null;
    handle?: string | null;
    stats: { playlistCount: number; trackCount: number };
    onSignIn: () => Promise<void>;
    onDisconnect: () => Promise<void>;
  }[] = [
    {
      id: 'spotify',
      serviceName: 'Spotify',
      badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25',
      connected: Boolean(spotifyStatus?.connected),
      displayName: spotifyStatus?.connected
        ? spotifyStatus.display_name || 'Spotify'
        : 'Spotify',
      avatarUrl: spAvatar,
      planBadge: spotifyStatus?.connected ? spPlan : null,
      stats: spStats,
      onSignIn: loginSpotify,
      onDisconnect: disconnectSpotify,
    },
    {
      id: 'ytm',
      serviceName: 'YouTube Music',
      badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-400/25',
      connected: Boolean(ytmStatus?.connected),
      displayName: ytmStatus?.connected
        ? ytmStatus.account_name || 'YouTube Music'
        : 'YouTube Music',
      avatarUrl: ytmAvatar,
      planBadge: ytmStatus?.connected ? ytmPlan : null,
      handle: ytmStatus?.connected ? ytmHandle : null,
      stats: ytmStats,
      onSignIn: loginYtm,
      onDisconnect: disconnectYtm,
    },
    {
      id: 'soundcloud',
      serviceName: 'SoundCloud',
      badgeClass: 'bg-orange-500/15 text-orange-300 border-orange-400/25',
      connected: Boolean(soundcloudStatus?.connected),
      displayName: soundcloudStatus?.connected
        ? soundcloudStatus.username || 'SoundCloud'
        : 'SoundCloud',
      avatarUrl: scAvatar,
      planBadge: soundcloudStatus?.connected ? scPlan : null,
      handle: soundcloudStatus?.connected ? scHandle : null,
      stats: scStats,
      onSignIn: loginSoundcloud,
      onDisconnect: disconnectSoundcloud,
    },
  ];

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-white">
            {t('settings.connectedAccounts')}
          </h3>
          <p className="text-xs text-white/55 mt-0.5">
            {t('settings.connectedAccountsDesc')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-white/75">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isSyncingAccounts
                  ? 'bg-amber-400 animate-pulse'
                  : anyConnected
                    ? 'bg-emerald-400'
                    : 'bg-white/35'
              }`}
            />
            <span>{autoSyncLabel}</span>
          </span>

          <button
            type="button"
            disabled={isSyncingAccounts || !anyConnected}
            onClick={() => void syncAllAccounts()}
            title={t('settings.syncNow')}
            aria-label={t('settings.syncNow')}
            className="glass-pill flex h-8 w-8 items-center justify-center rounded-full text-white/80 hover:text-white disabled:opacity-40"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isSyncingAccounts ? 'animate-spin' : ''}`}
            />
          </button>
        </div>
      </div>

      <div className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.08] bg-white/[0.025]">
        {rows.map((row) => (
          <div
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <AccountAvatar
                avatarUrl={row.avatarUrl}
                alt={row.displayName}
                provider={row.id}
                sizeClass="h-10 w-10"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-bold text-white">
                    {row.displayName}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${row.badgeClass}`}
                  >
                    {row.serviceName}
                  </span>
                  {row.connected ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      {t('settings.connected')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-white/50">
                      {t('settings.notConnected')}
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-white/55">
                  {row.connected ? (
                    <>
                      {row.planBadge && (
                        <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-white/80">
                          {row.planBadge}
                        </span>
                      )}
                      {row.handle && (
                        <span className="truncate font-medium text-white/75">
                          {row.handle}
                        </span>
                      )}
                      {(row.planBadge || row.handle) && (
                        <span className="text-white/30">·</span>
                      )}
                      <span>
                        {t('settings.playlistsCount', {
                          playlists: row.stats.playlistCount,
                        })}
                      </span>
                      <span className="text-white/30">·</span>
                      <span>
                        {t('settings.tracksCount', {
                          tracks: row.stats.trackCount,
                        })}
                      </span>
                    </>
                  ) : (
                    <span>{t('settings.notConnected')}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="shrink-0">
              {row.connected ? (
                <button
                  type="button"
                  onClick={() => void row.onDisconnect()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-rose-300 hover:text-rose-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t('settings.disconnect')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void row.onSignIn()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {t('settings.signIn')}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};

const GeneralLanguageAndStartupCard: React.FC = () => {
  const { t } = useT();
  const generalSettings = usePlayerStore((s) => s.generalSettings);
  const updateGeneralSettings = usePlayerStore((s) => s.updateGeneralSettings);
  const showToast = usePlayerStore((s) => s.showToast);

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <h3 className="text-xs font-bold uppercase tracking-wider text-white/45">
        {t('settings.section.generalLanguage')}
      </h3>

      <SettingRow
        title={t('settings.language')}
        description={t('settings.languageDesc')}
        borderTop={false}
      >
        <FluidSelect
          value={generalSettings.language}
          options={[
            { value: 'en', label: 'English' },
            { value: 'ar', label: 'العربية (Arabic)' },
            { value: 'es', label: 'Español (Spanish)' },
            { value: 'fr', label: 'Français (French)' },
          ]}
          onChange={(nextLang) => {
            updateGeneralSettings({ language: nextLang });
            applyDocumentLanguage(nextLang);
            showToast('Language preference saved', 'info');
          }}
          ariaLabel={t('settings.language')}
          align="right"
          className="min-w-[175px]"
        />
      </SettingRow>

      <div className="pt-3 border-t border-white/[0.07] space-y-3.5">
        <SettingRow
          title={t('settings.launchOnStartup')}
          description={t('settings.launchOnStartupDesc')}
          borderTop={false}
        >
          <FluidSelect<StartupLaunchMode>
            value={generalSettings.startupLaunch}
            options={[
              { value: 'off', label: t('player.off') },
              { value: 'on', label: t('player.on') },
              { value: 'minimized', label: 'Minimized' },
            ]}
            onChange={(mode) => {
              updateGeneralSettings({ startupLaunch: mode });
              showToast(`Startup launch: ${mode}`, 'info');
            }}
            ariaLabel={t('settings.launchOnStartup')}
            align="right"
            className="min-w-[150px]"
          />
        </SettingRow>

        <SettingRow
          title={t('settings.closeToTray')}
          description={t('settings.closeToTrayDesc')}
        >
          <ToggleSwitch
            checked={generalSettings.closeToTray}
            onChange={(v) => {
              updateGeneralSettings({ closeToTray: v });
              showToast(
                v ? 'Close button will minimize to tray' : 'Close button will exit window',
                'info'
              );
            }}
            ariaLabel={t('settings.closeToTray')}
          />
        </SettingRow>
      </div>
    </section>
  );
};

/* =========================================================
   2. PLAYBACK TAB PANELS
   ========================================================= */

const PlaybackControlsCard: React.FC = () => {
  const { t } = useT();
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const audioFx = usePlayerStore((s) => s.audioFx);
  const auto8dSpeed = usePlayerStore((s) => s.auto8dSpeed);
  const normalizeEnabled = usePlayerStore((s) => s.normalizeEnabled);
  const normalizeLevel = usePlayerStore((s) => s.normalizeLevel);
  const audioOutputDeviceId = usePlayerStore((s) => s.audioOutputDeviceId);
  const crossfadeSec = usePlayerStore((s) => s.crossfadeSec);
  const automixEnabled = usePlayerStore((s) => s.automixEnabled);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const autoAdvance = usePlayerStore((s) => s.autoAdvance);
  const fallAsleepGently = usePlayerStore((s) => s.fallAsleepGently);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);

  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const setAudioFx = usePlayerStore((s) => s.setAudioFx);
  const setAuto8dSpeed = usePlayerStore((s) => s.setAuto8dSpeed);
  const setNormalizeEnabled = usePlayerStore((s) => s.setNormalizeEnabled);
  const setNormalizeLevel = usePlayerStore((s) => s.setNormalizeLevel);
  const setAudioOutputDevice = usePlayerStore((s) => s.setAudioOutputDevice);
  const setCrossfadeSec = usePlayerStore((s) => s.setCrossfadeSec);
  const setAutomixEnabled = usePlayerStore((s) => s.setAutomixEnabled);
  const setRepeatMode = usePlayerStore((s) => s.setRepeatMode);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setAutoAdvance = usePlayerStore((s) => s.setAutoAdvance);
  const setFallAsleepGently = usePlayerStore((s) => s.setFallAsleepGently);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);
  const setSleepTimerEndOfTrack = usePlayerStore((s) => s.setSleepTimerEndOfTrack);

  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    const load = () => {
      void navigator.mediaDevices
        .enumerateDevices()
        .then((devs) => setOutputDevices(devs.filter((d) => d.kind === 'audiooutput')))
        .catch(() => {});
    };
    load();
    navigator.mediaDevices.addEventListener?.('devicechange', load);
    return () => {
      navigator.mediaDevices.removeEventListener?.('devicechange', load);
    };
  }, []);

  const effectiveVolume = muted ? 0 : volume;
  const volumePercent = Math.round(effectiveVolume * 100);

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <h3 className="text-xs font-bold uppercase tracking-wider text-white/45">
        {t('settings.section.playbackQuality')}
      </h3>

      {/* Volume */}
      <SettingRow
        title={t('player.volume')}
        description="Master playback gain level."
        borderTop={false}
      >
        <div className="flex items-center gap-2.5 w-52">
          <button
            type="button"
            onClick={toggleMute}
            className="rounded-full p-1.5 text-white/75 hover:bg-white/10 hover:text-white"
            aria-label={muted ? t('player.unmute') : t('player.mute')}
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4 text-rose-300" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
          <OverglowSlider
            min={0}
            max={1}
            step={0.01}
            value={effectiveVolume}
            onChange={(v) => setVolume(v)}
            ariaLabel={t('player.volume')}
            instant
          />
          <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums text-white/75">
            {volumePercent}%
          </span>
        </div>
      </SettingRow>

      {/* 8D Sound + Automatic 8D Speed */}
      <SettingRow
        title={t('player.eightDSound')}
        description="Spatial 360° stereo auto-panning around your headphones."
      >
        <ToggleSwitch
          checked={audioFx === '8d'}
          onChange={(v) => setAudioFx(v ? '8d' : 'none')}
          ariaLabel={t('player.eightDSound')}
        />
      </SettingRow>

      <SettingRow
        title="Automatic 8D speed"
        description="Adapt 8D spatial rotation speed dynamically with bass energy."
      >
        <ToggleSwitch
          checked={auto8dSpeed}
          onChange={setAuto8dSpeed}
          ariaLabel="Automatic 8D speed"
        />
      </SettingRow>

      {/* Normalize Volume + Volume Level */}
      <SettingRow
        title="Normalize volume"
        description="Keep perceived loudness consistent across quiet and loud songs."
      >
        <ToggleSwitch
          checked={normalizeEnabled}
          onChange={setNormalizeEnabled}
          ariaLabel="Normalize volume"
        />
      </SettingRow>

      <SettingRow
        title="Volume level"
        description="Target dynamic range compression when Normalize volume is active."
      >
        <div
          className={`flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold ${
            normalizeEnabled ? 'opacity-100' : 'opacity-50'
          }`}
        >
          {(['quiet', 'normal', 'loud'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setNormalizeLevel(lvl)}
              className={`rounded-full px-3 py-1 capitalize transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                normalizeLevel === lvl
                  ? 'bg-[var(--aether-accent)] text-[#0d0b14] shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>
      </SettingRow>

      {/* Audio Output */}
      <SettingRow
        title={t('player.audioOutput')}
        description="Route audio directly to headphones, speakers, or an external DAC."
      >
        <FluidSelect
          value={audioOutputDeviceId}
          options={[
            { value: 'default', label: t('player.defaultOutput') },
            ...outputDevices.map((d, idx) => ({
              value: d.deviceId,
              label: d.label || t('player.outputN', { n: idx + 1 }),
            })),
          ]}
          onChange={(deviceId) => void setAudioOutputDevice(deviceId)}
          ariaLabel={t('player.audioOutput')}
          align="right"
          className="max-w-[230px]"
        />
      </SettingRow>

      {/* Crossfade */}
      <SettingRow
        title="Crossfade"
        description="Smoothly fade between tracks during transitions."
      >
        <div className="flex items-center gap-3 w-48">
          <OverglowSlider
            min={0}
            max={12}
            step={1}
            value={crossfadeSec}
            onChange={(v) => setCrossfadeSec(Math.round(v))}
            ariaLabel="Crossfade duration"
          />
          <span className="w-10 text-right font-mono text-xs font-semibold text-white">
            {crossfadeSec === 0 ? 'Off' : `${crossfadeSec}s`}
          </span>
        </div>
      </SettingRow>

      {/* DJ Automix */}
      <SettingRow
        title={t('player.automix')}
        description="Smooth equal-power crossfade and gentle EQ transition curve between tracks."
      >
        <ToggleSwitch
          checked={automixEnabled}
          onChange={setAutomixEnabled}
          ariaLabel={t('player.automix')}
        />
      </SettingRow>

      {/* Repeat */}
      <SettingRow title={t('player.repeat')} description="Control queue and single-track looping.">
        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
          {(
            [
              { id: 'off', label: t('player.off') },
              { id: 'all', label: t('sidebar.all') },
              { id: 'one', label: 'One' },
            ] as { id: RepeatMode; label: string }[]
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setRepeatMode(m.id)}
              className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                repeatMode === m.id
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </SettingRow>

      {/* Shuffle */}
      <SettingRow title={t('player.shuffle')} description="Play upcoming tracks in random order.">
        <ToggleSwitch checked={shuffle} onChange={toggleShuffle} ariaLabel={t('player.shuffle')} />
      </SettingRow>

      {/* Auto-advance */}
      <SettingRow
        title="Auto-advance"
        description="Automatically move to the next track when the current song ends."
      >
        <ToggleSwitch
          checked={autoAdvance}
          onChange={setAutoAdvance}
          ariaLabel="Auto-advance"
        />
      </SettingRow>

      {/* Fall asleep gently + Sleep Timer */}
      <SettingRow
        title="Fall asleep gently"
        description="Fade audio out smoothly over the final seconds of the sleep timer."
      >
        <ToggleSwitch
          checked={fallAsleepGently}
          onChange={setFallAsleepGently}
          ariaLabel="Fall asleep gently"
        />
      </SettingRow>

      <SettingRow
        title={t('player.sleepTimer')}
        description={
          sleepTimerMode === 'end_of_track'
            ? 'Active: pauses at end of current track.'
            : sleepTimerMode === 'duration'
              ? 'Active: countdown running.'
              : 'Automatically pause playback after a set duration.'
        }
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSleepTimer(null)}
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
              sleepTimerMode === 'off'
                ? 'bg-white text-black'
                : 'glass-pill text-white/75 hover:text-white'
            }`}
          >
            {t('player.off')}
          </button>
          {[15, 30, 60].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setSleepTimer(m)}
              className="glass-pill rounded-full px-2.5 py-1 text-xs font-semibold text-white/80 hover:text-white"
            >
              {m === 60 ? '1h' : `${m}m`}
            </button>
          ))}
          <button
            type="button"
            onClick={setSleepTimerEndOfTrack}
            className={`rounded-full px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1 ${
              sleepTimerMode === 'end_of_track'
                ? 'bg-[var(--aether-accent)] text-[#0d0b14]'
                : 'glass-pill text-white/80 hover:text-white'
            }`}
          >
            <Moon className="h-3 w-3" />
            {t('player.endOfTrack')}
          </button>
        </div>
      </SettingRow>
    </section>
  );
};

const PlaybackVibesCard: React.FC = () => {
  const { t } = useT();
  const vibePreset = usePlayerStore((s) => s.vibePreset);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const preservesPitch = usePlayerStore((s) => s.preservesPitch);
  const applyMusicVibe = usePlayerStore((s) => s.applyMusicVibe);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const setPreservesPitch = usePlayerStore((s) => s.setPreservesPitch);
  const resetPlaybackSpeed = usePlayerStore((s) => s.resetPlaybackSpeed);

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Gauge className="h-4 w-4 text-pink-300" />
          <div>
            <h3 className="text-sm font-bold text-white">{t('player.speedAndVibes')}</h3>
            <p className="text-xs text-white/55">
              Coordinate speed, tape pitch shift, and DSP atmosphere in one click.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-0.5 font-mono text-xs font-bold text-white">
            {playbackRate.toFixed(2)}x
          </span>
          <button
            type="button"
            onClick={resetPlaybackSpeed}
            className="glass-pill flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold text-white/80 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            {t('player.reset')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {MUSIC_VIBE_PRESETS.map((preset) => {
          const active = vibePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyMusicVibe(preset.id)}
              className={`rounded-2xl border p-3 text-left transition-[transform,background-color,border-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                active
                  ? 'border-[var(--aether-accent)] bg-[var(--aether-accent)]/15 shadow'
                  : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-bold text-white truncate">
                  {preset.label}
                </span>
                <span className="font-mono text-[10px] font-semibold text-white/60">
                  {preset.rate.toFixed(2)}x
                </span>
              </div>
              <div className="mt-1 text-[10.5px] text-white/50 line-clamp-1">
                {preset.subtitle}
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.07]">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold text-white/80">{t('player.fineSpeed')}</span>
          <OverglowSlider
            min={0.5}
            max={2.0}
            step={0.01}
            value={playbackRate}
            onChange={(v) => setPlaybackRate(v)}
            ariaLabel={t('player.fineSpeed')}
          />
          <span className="w-11 text-right font-mono text-xs text-white/75">
            {playbackRate.toFixed(2)}x
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-white">{t('player.preservePitch')}</div>
            <div className="text-[11px] text-white/50">
              {preservesPitch ? t('player.preservePitchOn') : t('player.preservePitchOff')}
            </div>
          </div>
          <ToggleSwitch
            checked={preservesPitch}
            onChange={setPreservesPitch}
            ariaLabel={t('player.preservePitch')}
          />
        </div>
      </div>
    </section>
  );
};

/* =========================================================
   3. EQUALIZER TAB PANEL
   ========================================================= */

const EqualizerInlineCard: React.FC = () => (
  <section className="glass-panel rounded-3xl p-6">
    <EqualizerPanel />
  </section>
);

/* =========================================================
   4. LYRICS TAB PANELS
   ========================================================= */

const LyricsFontsCard: React.FC = () => {
  const lyricsSettings = usePlayerStore((s) => s.lyricsSettings);
  const updateLyricsSettings = usePlayerStore((s) => s.updateLyricsSettings);

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-white">Lyrics Font</h3>
        <p className="text-xs text-white/55 mt-0.5">
          Choose from 16 expressive typefaces for Spicy Lyrics and Cinema mode.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {LYRIC_FONTS.map((f) => {
          const active = lyricsSettings.fontFamily === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => updateLyricsSettings({ fontFamily: f.id })}
              className={`group relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3.5 text-center transition-[transform,background-color,border-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                active
                  ? 'border-[var(--aether-accent)] bg-[var(--aether-accent)]/15 shadow'
                  : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'
              }`}
            >
              {active && (
                <span className="absolute right-2 top-2 text-[var(--aether-accent)]">
                  <Check className="h-3.5 w-3.5" />
                </span>
              )}
              <span
                className="text-2xl font-bold leading-none text-white"
                style={{ fontFamily: f.cssFamily }}
              >
                Aa
              </span>
              <span className="text-[11px] font-medium text-white/75 truncate max-w-full">
                {f.label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

const LyricsStyleAndTimingCard: React.FC = () => {
  const { t } = useT();
  const lyricsSettings = usePlayerStore((s) => s.lyricsSettings);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const updateLyricsSettings = usePlayerStore((s) => s.updateLyricsSettings);
  const adjustLyricsOffset = usePlayerStore((s) => s.adjustLyricsOffset);
  const resetLyricsOffset = usePlayerStore((s) => s.resetLyricsOffset);

  const offsetMs = lyrics?.offset_ms ?? 0;

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <h3 className="text-xs font-bold uppercase tracking-wider text-white/45">
        {t('settings.section.lyricsDisplay')}
      </h3>

      <SettingRow
        title="Text size"
        description="Scale lyrics font size across the side panel and Cinema mode."
        borderTop={false}
      >
        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
          {(
            [
              { id: 'small', label: 'Small' },
              { id: 'normal', label: 'Normal' },
              { id: 'large', label: 'Large' },
            ] as { id: LyricsTextSize; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateLyricsSettings({ textSize: opt.id })}
              className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                lyricsSettings.textSize === opt.id
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </SettingRow>

      <SettingRow
        title="Highlight"
        description="Choose how active lyrics animate in sync with the vocal."
      >
        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
          {(
            [
              { id: 'word', label: 'By word' },
              { id: 'line', label: 'By line' },
              { id: 'fill', label: 'Fill' },
            ] as { id: LyricsHighlightMode; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateLyricsSettings({ highlightMode: opt.id })}
              className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                lyricsSettings.highlightMode === opt.id
                  ? 'bg-[var(--aether-accent)] text-[#0d0b14] shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </SettingRow>

      <SettingRow
        title="Furigana above kanji"
        description="Render ruby reading annotations above Japanese kanji when provided."
      >
        <ToggleSwitch
          checked={lyricsSettings.furigana}
          onChange={(v) => updateLyricsSettings({ furigana: v })}
          ariaLabel="Furigana above kanji"
        />
      </SettingRow>

      <SettingRow
        title="Japanese, Korean and Chinese in Latin letters"
        description="Display romanized pronunciation beneath CJK lyric lines."
      >
        <ToggleSwitch
          checked={lyricsSettings.romanizeCjk}
          onChange={(v) => updateLyricsSettings({ romanizeCjk: v })}
          ariaLabel="Japanese, Korean and Chinese in Latin letters"
        />
      </SettingRow>

      <SettingRow
        title="Auto AI Sync / Transcribe fallback"
        description="Automatically sync plain lyrics or transcribe audio with AI when synced lyrics are unavailable."
      >
        <ToggleSwitch
          checked={Boolean(lyricsSettings.autoAiSync)}
          onChange={(v) => updateLyricsSettings({ autoAiSync: v })}
          ariaLabel="Auto AI Sync / Transcribe fallback"
        />
      </SettingRow>

      <SettingRow
        title="Show Translation"
        description="Display AI line-by-line translations underneath lyrics."
      >
        <ToggleSwitch
          checked={Boolean(lyricsSettings.showTranslation)}
          onChange={(v) => updateLyricsSettings({ showTranslation: v })}
          ariaLabel="Show Translation"
        />
      </SettingRow>

      <SettingRow
        title="Show Romanization"
        description="Display phonetic Latin pronunciation underneath non-Latin lyrics (Arabic, Korean, Russian, etc.)."
      >
        <ToggleSwitch
          checked={Boolean(lyricsSettings.showRomanization)}
          onChange={(v) => updateLyricsSettings({ showRomanization: v })}
          ariaLabel="Show Romanization"
        />
      </SettingRow>

      <SettingRow
        title="Translation target language"
        description="Language used for live AI lyrics translation."
      >
        <FluidSelect
          value={lyricsSettings.translationLang || 'en'}
          options={[
            { value: 'en', label: 'English (en)' },
            { value: 'ar', label: 'Arabic (ar)' },
            { value: 'egyptian arabic', label: 'Egyptian Arabic (ar-EG)' },
            { value: 'es', label: 'Spanish (es)' },
            { value: 'fr', label: 'French (fr)' },
            { value: 'de', label: 'German (de)' },
            { value: 'ja', label: 'Japanese (ja)' },
            { value: 'ko', label: 'Korean (ko)' },
            { value: 'tr', label: 'Turkish (tr)' },
          ]}
          onChange={(translationLang) => updateLyricsSettings({ translationLang })}
          ariaLabel="Translation target language"
          align="right"
          className="min-w-[150px]"
        />
      </SettingRow>

      <SettingRow
        title="Timing adjustment"
        description={
          lyrics
            ? 'Nudge synced lyrics earlier or later for the current track.'
            : 'Play a track with lyrics to adjust per-track sync timing.'
        }
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!lyrics}
            onClick={() => void adjustLyricsOffset(-100)}
            className="glass-pill flex h-8 w-8 items-center justify-center rounded-full text-white/80 hover:text-white disabled:opacity-40"
            aria-label="Delay lyrics by 100ms"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[74px] rounded-xl border border-white/10 bg-black/30 px-2.5 py-1 text-center font-mono text-xs font-bold text-white">
            {offsetMs >= 0 ? `+${offsetMs} ms` : `${offsetMs} ms`}
          </span>
          <button
            type="button"
            disabled={!lyrics}
            onClick={() => void adjustLyricsOffset(100)}
            className="glass-pill flex h-8 w-8 items-center justify-center rounded-full text-white/80 hover:text-white disabled:opacity-40"
            aria-label="Advance lyrics by 100ms"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!lyrics || offsetMs === 0}
            onClick={() => void resetLyricsOffset()}
            className="glass-pill rounded-full px-2.5 py-1 text-xs font-semibold text-white/75 hover:text-white disabled:opacity-35"
          >
            Reset
          </button>
        </div>
      </SettingRow>
    </section>
  );
};

/* =========================================================
   5. APPEARANCE TAB PANELS
   ========================================================= */

const AppearanceThemesAndGlassCard: React.FC = () => {
  const { t } = useT();
  const glassPrefs = usePlayerStore((s) => s.glassPrefs);
  const appearanceSettings = usePlayerStore((s) => s.appearanceSettings);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const updateAppearanceSettings = usePlayerStore((s) => s.updateAppearanceSettings);
  const updateGlassPrefs = usePlayerStore((s) => s.updateGlassPrefs);
  const resetGlassPrefs = usePlayerStore((s) => s.resetGlassPrefs);
  const applyGlassPreset = usePlayerStore((s) => s.applyGlassPreset);
  const showToast = usePlayerStore((s) => s.showToast);

  const activeGlassPreset = detectActiveGlassPreset(glassPrefs);
  const allColorThemes = [...OVERGLOW_THEMES, ...(glassPrefs.customColorThemes ?? [])];
  const activeColorTheme =
    allColorThemes.find((t) => t.id === glassPrefs.themeId) ?? OVERGLOW_THEMES[0];
  const activeCustomWindowTheme = (glassPrefs.customThemes ?? []).find(
    (t) => t.id === glassPrefs.windowStyle
  );
  const activeWindowLabel =
    activeCustomWindowTheme?.name ??
    (glassPrefs.windowStyle === 'spotify'
      ? 'Spotify'
      : glassPrefs.windowStyle === 'obsidian-cyan'
        ? 'Obsidian Cyan'
        : 'Liquid Glass');

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-white">Themes &amp; Liquid Glass</h3>
          <p className="text-xs text-white/55">
            Active: <span className="font-semibold text-white/85">{activeWindowLabel}</span> ·{' '}
            <span className="font-semibold text-white/85">{activeColorTheme.name}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveView('themes')}
            className="accent-glow-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold text-white"
          >
            <Palette className="h-3.5 w-3.5" />
            {t('themes.title')}
          </button>
          <button
            type="button"
            onClick={() => {
              resetGlassPrefs();
              showToast('Reset glass optics to default', 'info');
            }}
            className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-white/75 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            {t('themes.reset')}
          </button>
        </div>
      </div>

      <SettingRow
        title="Library as covers only"
        description="Collapse the left library sidebar into compact cover tiles."
      >
        <ToggleSwitch
          checked={appearanceSettings.libraryCoversOnly}
          onChange={(v) => updateAppearanceSettings({ libraryCoversOnly: v })}
          ariaLabel="Library as covers only"
        />
      </SettingRow>

      <SettingRow
        title="Background of the window"
        description="Use blurred album art from the music or pure colors from the theme."
      >
        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
          {(
            [
              { id: 'music', label: 'From the music' },
              { id: 'theme', label: 'From the theme' },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => updateGlassPrefs({ backgroundMode: mode.id })}
              className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                glassPrefs.backgroundMode === mode.id
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </SettingRow>

      <SettingRow
        title="Glass"
        description="Switch between Clear, Default, and Tinted liquid glass presets."
      >
        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
          {GLASS_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyGlassPreset(preset.id as GlassPresetId)}
              className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                activeGlassPreset === preset.id
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </SettingRow>

      <div className="space-y-3 pt-2 border-t border-white/[0.07]">
        <div className="flex items-center justify-between gap-4">
          <span className="w-36 shrink-0 text-xs font-medium text-white/85">
            Transparency
          </span>
          <OverglowSlider
            min={20}
            max={95}
            step={1}
            value={glassPrefs.glassAlpha}
            onChange={(v) => updateGlassPrefs({ glassAlpha: Math.round(v) })}
            ariaLabel="Transparency"
          />
          <span className="w-12 text-right font-mono text-xs text-white/65">
            {glassPrefs.glassAlpha}%
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="w-36 shrink-0 text-xs font-medium text-white/85">Blur</span>
          <OverglowSlider
            min={0}
            max={40}
            step={1}
            value={glassPrefs.glassBlur}
            onChange={(v) => updateGlassPrefs({ glassBlur: Math.round(v) })}
            ariaLabel="Blur"
          />
          <span className="w-12 text-right font-mono text-xs text-white/65">
            {glassPrefs.glassBlur}px
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="w-36 shrink-0 text-xs font-medium text-white/85">
            Refraction
          </span>
          <OverglowSlider
            min={0}
            max={200}
            step={1}
            value={glassPrefs.refraction}
            onChange={(v) => updateGlassPrefs({ refraction: Math.round(v) })}
            ariaLabel="Refraction"
          />
          <span className="w-12 text-right font-mono text-xs text-white/65">
            {(glassPrefs.refraction / 100).toFixed(2)}x
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="w-36 shrink-0 text-xs font-medium text-white/85">
            Edge highlights
          </span>
          <OverglowSlider
            min={0}
            max={30}
            step={1}
            value={glassPrefs.edgeHighlight}
            onChange={(v) => updateGlassPrefs({ edgeHighlight: Math.round(v) })}
            ariaLabel="Edge highlights"
          />
          <span className="w-12 text-right font-mono text-xs text-white/65">
            {glassPrefs.edgeHighlight}%
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="w-36 shrink-0 text-xs font-medium text-white/85">
            Rounded corners
          </span>
          <OverglowSlider
            min={8}
            max={32}
            step={1}
            value={glassPrefs.cornerRadius}
            onChange={(v) => updateGlassPrefs({ cornerRadius: Math.round(v) })}
            ariaLabel="Rounded corners"
          />
          <span className="w-12 text-right font-mono text-xs text-white/65">
            {glassPrefs.cornerRadius}px
          </span>
        </div>
      </div>

      <SettingRow
        title={t('titlebar.beatPulse')}
        description="Pulse album artwork and visualizers in sync with the song's beat"
      >
        <ToggleSwitch
          checked={glassPrefs.beatPulseEnabled}
          onChange={(v) => updateGlassPrefs({ beatPulseEnabled: v })}
          ariaLabel={t('titlebar.beatPulse')}
        />
      </SettingRow>

      {glassPrefs.beatPulseEnabled && !glassPrefs.reduceMotion && (
        <SettingRow
          title="Pulse intensity"
          description="Control how strongly album artwork and visualizers react to the beat."
        >
          <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
            {BEAT_PULSE_INTENSITIES.map((b) => (
              <button
                key={b.id}
                type="button"
                title={b.sub}
                onClick={() => updateGlassPrefs({ beatPulseIntensity: b.id })}
                className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  glassPrefs.beatPulseIntensity === b.id
                    ? 'bg-white text-black shadow'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {b.name}
              </button>
            ))}
          </div>
        </SettingRow>
      )}
    </section>
  );
};

const AppearanceFontsCard: React.FC = () => {
  const appearanceSettings = usePlayerStore((s) => s.appearanceSettings);
  const updateAppearanceSettings = usePlayerStore((s) => s.updateAppearanceSettings);

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-white">App Font</h3>
        <p className="text-xs text-white/55 mt-0.5">
          Applies live across navigation, track lists, and modals.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {APP_FONTS.map((f) => {
          const active = appearanceSettings.appFont === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => updateAppearanceSettings({ appFont: f.id })}
              className={`relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-center transition-[transform,background-color,border-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                active
                  ? 'border-[var(--aether-accent)] bg-[var(--aether-accent)]/15 shadow'
                  : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'
              }`}
            >
              {active && (
                <span className="absolute right-2 top-2 text-[var(--aether-accent)]">
                  <Check className="h-3.5 w-3.5" />
                </span>
              )}
              <span
                className="text-2xl font-bold leading-none text-white"
                style={{ fontFamily: f.cssFamily }}
              >
                Aa
              </span>
              <span className="text-[11px] font-medium text-white/75 truncate max-w-full">
                {f.label}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

const ZOOM_PRESET_CARDS: {
  id: ZoomPresetId;
  label: string;
  percent: number;
  bars: number;
}[] = [
  { id: 'dense', label: 'Dense', percent: 90, bars: 4 },
  { id: 'default', label: 'Default', percent: 100, bars: 3 },
  { id: 'spacious', label: 'Spacious', percent: 115, bars: 2 },
];

const ZOOM_DOTS = [70, 80, 90, 100, 110, 120, 130];

const AppearanceZoomAndArtworkCard: React.FC = () => {
  const appearanceSettings = usePlayerStore((s) => s.appearanceSettings);
  const setZoomPercent = usePlayerStore((s) => s.setZoomPercent);
  const updateAppearanceSettings = usePlayerStore((s) => s.updateAppearanceSettings);

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Zoom level</h3>
            <p className="text-xs text-white/55">
              Adjust interface density or use Ctrl+= / Ctrl+- / Ctrl+0.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-0.5 font-mono text-xs font-bold text-white">
              {appearanceSettings.zoomPercent}%
            </span>
            <button
              type="button"
              onClick={() => setZoomPercent(100, 'default')}
              className="glass-pill rounded-full px-3 py-1 text-xs font-semibold text-white/75 hover:text-white"
            >
              Reset
            </button>
          </div>
        </div>

        {/* Visual Layout Preview Cards */}
        <div className="grid grid-cols-3 gap-3">
          {ZOOM_PRESET_CARDS.map((card) => {
            const active =
              appearanceSettings.zoomPreset === card.id ||
              appearanceSettings.zoomPercent === card.percent;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => setZoomPercent(card.percent, card.id)}
                className={`rounded-2xl border p-3 text-left transition-[transform,background-color,border-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  active
                    ? 'border-[var(--aether-accent)] bg-[var(--aether-accent)]/15 shadow'
                    : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07]'
                }`}
              >
                {/* Mini wireframe layout preview */}
                <div className="mb-2.5 flex h-12 flex-col justify-center gap-1 rounded-xl border border-white/10 bg-black/30 p-2">
                  {Array.from({ length: card.bars }).map((_, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <div className="h-2 w-2 rounded-sm bg-white/30 shrink-0" />
                      <div
                        className="h-1.5 rounded-full bg-white/25"
                        style={{ width: `${78 - i * 14}%` }}
                      />
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">{card.label}</span>
                  <span className="font-mono text-[11px] text-white/60">
                    {card.percent}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Discrete Zoom Dots (70% - 130%) */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 py-2.5">
          {ZOOM_DOTS.map((pct) => {
            const active = appearanceSettings.zoomPercent === pct;
            return (
              <button
                key={pct}
                type="button"
                onClick={() => setZoomPercent(pct)}
                className="group flex flex-col items-center gap-1 py-0.5"
                aria-label={`Set zoom to ${pct}%`}
              >
                <span
                  className={`h-3 w-3 rounded-full border transition-[transform,background-color,border-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                    active
                      ? 'scale-125 border-white bg-[var(--aether-accent)] shadow'
                      : 'border-white/30 bg-white/15 group-hover:bg-white/40'
                  }`}
                />
                <span
                  className={`font-mono text-[10px] ${
                    active ? 'font-bold text-white' : 'text-white/45 group-hover:text-white/80'
                  }`}
                >
                  {pct}%
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <SettingRow
        title="Blurred artwork"
        description="Render a soft blurred ambient cover wash behind the Liquid Glass shell."
      >
        <ToggleSwitch
          checked={appearanceSettings.blurredArtwork}
          onChange={(v) => updateAppearanceSettings({ blurredArtwork: v })}
          ariaLabel="Blurred artwork"
        />
      </SettingRow>

      <SettingRow
        title="Artwork quality"
        description="Choose resolution for album covers and hero artwork."
      >
        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
          {(
            [
              { id: 'low', label: 'Low' },
              { id: 'default', label: 'Default' },
              { id: 'highest', label: 'Highest' },
            ] as { id: ArtworkQuality; label: string }[]
          ).map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => updateAppearanceSettings({ artworkQuality: q.id })}
              className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                appearanceSettings.artworkQuality === q.id
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>
      </SettingRow>
    </section>
  );
};

/* =========================================================
   6. PERFORMANCE TAB PANEL
   ========================================================= */

const PerformancePanelCard: React.FC = () => {
  const { t } = useT();
  const performanceSettings = usePlayerStore((s) => s.performanceSettings);
  const glassPrefs = usePlayerStore((s) => s.glassPrefs);
  const updatePerformanceSettings = usePlayerStore((s) => s.updatePerformanceSettings);
  const updateGlassPrefs = usePlayerStore((s) => s.updateGlassPrefs);
  const showToast = usePlayerStore((s) => s.showToast);

  const sleeping = useWindowSleeping();
  const [usage, setUsage] = useState<AppResourceUsage | null>(null);
  const [trimming, setTrimming] = useState(false);
  const [lastTrim, setLastTrim] = useState<MemoryTrimResult | null>(null);

  useEffect(() => {
    if (!isTauriEnv() || sleeping) return;
    let cancelled = false;

    const fetchUsage = async () => {
      const res = await api.getAppResourceUsage();
      if (!cancelled && res) {
        setUsage(res);
      }
    };

    void fetchUsage();
    const id = window.setInterval(() => {
      void fetchUsage();
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [sleeping]);

  const handleTrimMemory = async () => {
    if (!isTauriEnv() || trimming) return;
    setTrimming(true);
    try {
      const result = await api.trimAppMemory();
      if (result) {
        setLastTrim(result);
        showToast(
          `Trimmed ${result.freed_mb.toFixed(1)} MB across ${result.process_count} processes`,
          'success'
        );
        const refreshed = await api.getAppResourceUsage();
        if (refreshed) setUsage(refreshed);
      }
    } finally {
      setTrimming(false);
    }
  };

  const activeProfile: PerformanceProfile = performanceSettings.profile ?? 'balanced';

  return (
    <div className="space-y-4">
      {/* Live Resource Monitor Card */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-400/25">
              <Activity className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-white">Live Resource Monitor</h3>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    usage?.deep_sleep_active || sleeping
                      ? 'border-indigo-400/35 bg-indigo-500/20 text-indigo-200'
                      : performanceSettings.deepSleepEnabled
                        ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/10 bg-white/[0.06] text-white/55'
                  }`}
                >
                  <Moon className="h-2.5 w-2.5" />
                  {usage?.deep_sleep_active || sleeping
                    ? `Deep Sleep: Active (${usage?.occlusion_reason || 'hidden'})`
                    : performanceSettings.deepSleepEnabled
                      ? `Deep Sleep: Armed (${usage?.occlusion_reason || 'visible'})`
                      : 'Deep Sleep: Off'}
                </span>
              </div>
              <p className="text-xs text-white/55 mt-0.5">
                Real-time Aether + WebView2 process tree memory &amp; CPU usage (sampled only while this tab is open).
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!isTauriEnv() || trimming}
            onClick={() => void handleTrimMemory()}
            className="accent-glow-btn inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${trimming ? 'animate-spin' : ''}`} />
            <span>{trimming ? 'Trimming…' : 'Trim Memory Now'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
              Total RAM
            </div>
            <div className="mt-1 font-mono text-lg font-extrabold text-white tabular-nums">
              {usage ? `${usage.total_ram_mb.toFixed(1)} MB` : '—'}
            </div>
            <div className="text-[10.5px] text-white/45">
              {usage ? `${usage.process_count} processes` : 'Desktop telemetry'}
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
              WebView / GPU
            </div>
            <div className="mt-1 font-mono text-lg font-extrabold text-cyan-300 tabular-nums">
              {usage ? `${usage.webview_ram_mb.toFixed(1)} MB` : '—'}
            </div>
            <div className="text-[10.5px] text-white/45">
              {usage ? `GPU proc: ${usage.gpu_ram_mb.toFixed(1)} MB` : 'Renderer & GPU'}
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
              Rust Core
            </div>
            <div className="mt-1 font-mono text-lg font-extrabold text-emerald-300 tabular-nums">
              {usage ? `${usage.rust_ram_mb.toFixed(1)} MB` : '—'}
            </div>
            <div className="text-[10.5px] text-white/45">Audio proxy &amp; Win32</div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/45">
              CPU Usage
            </div>
            <div className="mt-1 font-mono text-lg font-extrabold text-white tabular-nums">
              {usage ? `${usage.cpu_percent.toFixed(1)}%` : '—'}
            </div>
            <div className="text-[10.5px] text-white/45">Across process tree</div>
          </div>
        </div>

        {lastTrim && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
            <span>
              Last trim freed <strong className="font-mono">{lastTrim.freed_mb.toFixed(1)} MB</strong> ({lastTrim.before_mb.toFixed(1)} MB → {lastTrim.after_mb.toFixed(1)} MB across {lastTrim.process_count} processes)
            </span>
          </div>
        )}
      </section>

      {/* Performance Profile & Engine Controls */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/45">
          {t('settings.section.performanceHardware')}
        </h3>

        <SettingRow
          title="Performance profile"
          description={
            activeProfile === 'ultra_light'
              ? 'Ultra Light: 24 fps ambient cap, reduced glass blur radius, lowest CPU/GPU/VRAM.'
              : activeProfile === 'full_visuals'
                ? 'Full Visuals: 60/90 fps ambient scenes with full frosted glass optics.'
                : 'Balanced: 30 fps GPU WebGL scenes (auto-pauses when paused) with full frosted glass.'
          }
          borderTop={false}
        >
          <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
            {(
              [
                { id: 'ultra_light', label: 'Ultra Light' },
                { id: 'balanced', label: 'Balanced' },
                { id: 'full_visuals', label: 'Full Visuals' },
              ] as { id: PerformanceProfile; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updatePerformanceSettings({ profile: opt.id })}
                className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  activeProfile === opt.id
                    ? 'bg-white text-black shadow'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </SettingRow>

        <SettingRow
          title="Deep Sleep when hidden / minimized / behind windows"
          description="Shuts down visualizers, GPU blur surfaces, and UI loops when minimized, in tray, or completely covered by other windows — keeping only audio and Miniplayer running."
        >
          <ToggleSwitch
            checked={performanceSettings.deepSleepEnabled}
            onChange={(v) => updatePerformanceSettings({ deepSleepEnabled: v })}
            ariaLabel="Deep Sleep when hidden, minimized, or behind windows"
          />
        </SettingRow>

        <SettingRow
          title="GPU-Accelerated Ambient Scenes"
          description="Render background scenes with native WebGL fragment shaders without extra CSS blur passes."
        >
          <ToggleSwitch
            checked={performanceSettings.gpuAcceleratedScenes}
            onChange={(v) => updatePerformanceSettings({ gpuAcceleratedScenes: v })}
            ariaLabel="GPU-Accelerated Ambient Scenes"
          />
        </SettingRow>

        <SettingRow
          title="Frame rate limit"
          description="Cap animated background scenes and spectrum visualizer refresh rate."
        >
          <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
            {(
              [
                { id: '60', label: '60 fps' },
                { id: '90', label: '90 fps' },
                { id: 'adaptive', label: 'Adaptive' },
              ] as { id: FrameRateLimit; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updatePerformanceSettings({ frameRateLimit: opt.id })}
                className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  performanceSettings.frameRateLimit === opt.id
                    ? 'bg-white text-black shadow'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </SettingRow>

        <SettingRow
          title="Automatic performance"
          description="Auto-static idle pauses ambient background rendering after 1.5s when playback is paused."
        >
          <ToggleSwitch
            checked={performanceSettings.autoPerformance}
            onChange={(v) => updatePerformanceSettings({ autoPerformance: v })}
            ariaLabel="Automatic performance"
          />
        </SettingRow>

        <SettingRow
          title="Energy saver, 30 fps"
          description="Throttle ambient visuals to 30 fps to minimize GPU and battery drain."
        >
          <ToggleSwitch
            checked={performanceSettings.energySaver}
            onChange={(v) => updatePerformanceSettings({ energySaver: v })}
            ariaLabel="Energy saver, 30 fps"
          />
        </SettingRow>

        <SettingRow
          title="Reduce motion"
          description="Disable hero wave, halo breathing, and UI transition animations."
        >
          <ToggleSwitch
            checked={glassPrefs.reduceMotion}
            onChange={(v) => updateGlassPrefs({ reduceMotion: v })}
            ariaLabel="Reduce motion"
          />
        </SettingRow>
      </section>
    </div>
  );
};

/* =========================================================
   7. DOWNLOADS & STORAGE TAB PANELS
   ========================================================= */

const StorageQualityAndCacheCard: React.FC = () => {
  const { t } = useT();
  const storageSettings = usePlayerStore((s) => s.storageSettings);
  const updateStorageSettings = usePlayerStore((s) => s.updateStorageSettings);
  const clearAppCache = usePlayerStore((s) => s.clearAppCache);
  const audioCacheInfo = usePlayerStore((s) => s.audioCacheInfo);
  const refreshAudioCacheInfo = usePlayerStore((s) => s.refreshAudioCacheInfo);

  useEffect(() => {
    void refreshAudioCacheInfo();
  }, [refreshAudioCacheInfo]);

  const usedMb = audioCacheInfo ? audioCacheInfo.used_bytes / (1024 * 1024) : 0;
  const maxMb = audioCacheInfo
    ? Math.max(1, audioCacheInfo.max_bytes / (1024 * 1024))
    : storageSettings.cacheLimitMb;
  const fillPct = Math.min(100, Math.round((usedMb / maxMb) * 100));

  const cacheOptions: { value: CacheLimitMb; label: string }[] = [
    { value: 128, label: '128 MB' },
    { value: 256, label: '256 MB' },
    { value: 512, label: '512 MB' },
    { value: 1024, label: '1 GB' },
    { value: 2048, label: '2 GB' },
  ];

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <h3 className="text-xs font-bold uppercase tracking-wider text-white/45">
        {t('settings.section.storageCache')}
      </h3>

      <SettingRow
        title="Streaming / Download quality"
        description="Preferred audio bitrate tier when resolving streams."
        borderTop={false}
      >
        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
          {(
            [
              { id: 'low', label: 'Low' },
              { id: 'normal', label: 'Normal' },
              { id: 'high', label: 'High' },
              { id: 'highest', label: 'Highest' },
            ] as { id: StreamQuality; label: string }[]
          ).map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => updateStorageSettings({ quality: q.id })}
              className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                storageSettings.quality === q.id
                  ? 'bg-white text-black shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>
      </SettingRow>

      <SettingRow
        title={t('settings.audioCache')}
        description={
          audioCacheInfo?.cache_dir
            ? `Cached streams stored in ${audioCacheInfo.cache_dir}`
            : 'Tracks you play are cached locally on disk for instant replay and offline downloads.'
        }
      >
        <div className="flex flex-col items-end gap-1.5 min-w-[200px]">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <span className="font-mono">
              {usedMb.toFixed(1)} MB / {Math.round(maxMb)} MB
            </span>
            <span className="text-white/45">·</span>
            <span className="text-white/70">
              {audioCacheInfo?.file_count ?? 0}{' '}
              {(audioCacheInfo?.file_count ?? 0) === 1 ? 'file' : 'files'}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[var(--aether-accent)] transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]"
              style={{ width: `${fillPct}%` }}
            />
          </div>
        </div>
      </SettingRow>

      <SettingRow
        title="Cache limit after restart"
        description="Maximum offline audio & metadata cache budget retained across sessions."
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {cacheOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => updateStorageSettings({ cacheLimitMb: opt.value })}
              className={`rounded-full px-2.5 py-1 text-xs font-semibold transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                storageSettings.cacheLimitMb === opt.value
                  ? 'bg-[var(--aether-accent)] text-[#0d0b14] shadow'
                  : 'glass-pill text-white/75 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </SettingRow>

      <SettingRow
        title={t('settings.clearCache')}
        description="Purge cached artwork colors, search history, and browser storage caches."
      >
        <button
          type="button"
          onClick={() => void clearAppCache()}
          className="glass-pill flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {t('settings.clearCache')}
        </button>
      </SettingRow>
    </section>
  );
};

const StorageLocalFoldersCard: React.FC = () => {
  const localFolders = usePlayerStore((s) => s.localFolders);
  const localTracks = usePlayerStore((s) => s.localTracks);
  const localFilesLoading = usePlayerStore((s) => s.localFilesLoading);
  const addLocalFolder = usePlayerStore((s) => s.addLocalFolder);
  const removeLocalFolder = usePlayerStore((s) => s.removeLocalFolder);
  const refreshLocalFiles = usePlayerStore((s) => s.refreshLocalFiles);

  const [folderPathInput, setFolderPathInput] = useState('');

  const handleAddLocalFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = folderPathInput.trim();
    if (!trimmed) return;
    await addLocalFolder(trimmed);
    setFolderPathInput('');
  };

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white">Local Music Folders</h3>
          <p className="text-xs text-white/55">
            {localFolders.length}{' '}
            {localFolders.length === 1 ? 'folder' : 'folders'} configured ·{' '}
            {localTracks.length} {localTracks.length === 1 ? 'track' : 'tracks'} indexed
          </p>
        </div>
        <button
          type="button"
          disabled={localFilesLoading}
          onClick={() => void refreshLocalFiles()}
          className="glass-pill flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white/90 hover:text-white disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[var(--aether-secondary)] ${
              localFilesLoading ? 'animate-spin' : ''
            }`}
          />
          {localFilesLoading ? 'Scanning…' : 'Rescan Now'}
        </button>
      </div>

      <form
        onSubmit={(e) => void handleAddLocalFolder(e)}
        className="flex flex-col sm:flex-row gap-2.5"
      >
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
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-7 text-center text-xs text-white/50">
          No local folders added yet. Add a folder path above to scan MP3, FLAC, M4A,
          AAC, OGG, and WAV files.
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
                <span
                  className="truncate text-xs font-medium text-white/85"
                  title={folder}
                >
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
  );
};

/* =========================================================
   8. CONNECTIONS TAB PANELS
   ========================================================= */

const ConnectionsAccountsCard: React.FC = () => {
  const { t } = useT();
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const soundcloudStatus = usePlayerStore((s) => s.soundcloudStatus);
  const playlists = usePlayerStore((s) => s.playlists);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);

  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const disconnectSpotify = usePlayerStore((s) => s.disconnectSpotify);
  const loginYtm = usePlayerStore((s) => s.loginYtm);
  const disconnectYtm = usePlayerStore((s) => s.disconnectYtm);
  const syncYtmLibrary = usePlayerStore((s) => s.syncYtmLibrary);
  const loginSoundcloud = usePlayerStore((s) => s.loginSoundcloud);
  const connectSoundcloud = usePlayerStore((s) => s.connectSoundcloud);
  const disconnectSoundcloud = usePlayerStore((s) => s.disconnectSoundcloud);
  const syncSoundcloudLibrary = usePlayerStore((s) => s.syncSoundcloudLibrary);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);

  const [scTokenInput, setScTokenInput] = useState('');
  const [showScTokenForm, setShowScTokenForm] = useState(false);
  const [scConnecting, setScConnecting] = useState(false);
  const [ytmSyncing, setYtmSyncing] = useState(false);
  const [scSyncing, setScSyncing] = useState(false);

  const handleYtmSyncNow = async () => {
    setYtmSyncing(true);
    try {
      await syncYtmLibrary();
    } finally {
      setYtmSyncing(false);
    }
  };

  const handleSoundcloudConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = scTokenInput.trim();
    if (!trimmed) return;
    setScConnecting(true);
    try {
      const res = await connectSoundcloud(trimmed);
      if (res?.connected) {
        setScTokenInput('');
        setShowScTokenForm(false);
      }
    } finally {
      setScConnecting(false);
    }
  };

  const handleSoundcloudSyncNow = async () => {
    setScSyncing(true);
    try {
      await syncSoundcloudLibrary();
    } finally {
      setScSyncing(false);
    }
  };

  const spAvatar = getThumbnailUrl(spotifyStatus?.avatar_url, proxyPort, 'card');
  const ytmAvatar = getThumbnailUrl(ytmStatus?.avatar_url, proxyPort, 'card');
  const scAvatar = getThumbnailUrl(soundcloudStatus?.avatar_url, proxyPort, 'card');

  const spStats = useMemo(() => getProviderSyncStats(playlists, 'spotify'), [playlists]);
  const ytmStats = useMemo(() => getProviderSyncStats(playlists, 'ytm'), [playlists]);
  const scStats = useMemo(() => getProviderSyncStats(playlists, 'soundcloud'), [playlists]);

  const formatTier = (raw?: string | null): string | null => {
    const trimmed = raw?.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (lower === 'premium') return 'Premium';
    if (lower === 'free' || lower === 'open') return 'Free';
    if (lower === 'go+') return 'Go+';
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  };

  const spPlan = formatSpotifyPlan(spotifyStatus?.product, t);
  const ytmPlan = formatTier(ytmStatus?.product);
  const scPlan = formatTier(soundcloudStatus?.product);
  const ytmHandle = formatHandle(ytmStatus?.handle);
  const scHandle = extractSoundcloudHandle(
    soundcloudStatus?.permalink_url,
    soundcloudStatus?.username
  );

  return (
    <div className="space-y-4">
      {/* Spotify Account */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <AccountAvatar
              avatarUrl={spAvatar}
              alt={spotifyStatus?.display_name || 'Spotify'}
              provider="spotify"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-white">
                  {spotifyStatus?.connected
                    ? spotifyStatus.display_name || 'Spotify'
                    : 'Spotify'}
                </h3>
                <span className="inline-flex items-center rounded-full border border-emerald-400/25 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Spotify
                </span>
                {spotifyStatus?.connected ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    {t('settings.connected')}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-white/55">
                    {t('settings.notConnected')}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-white/55">
                {spotifyStatus?.connected ? (
                  <>
                    {spPlan && (
                      <>
                        <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10.5px] font-semibold text-white/85">
                          {spPlan}
                        </span>
                        <span className="text-white/30">·</span>
                      </>
                    )}
                    <span>
                      {t('settings.playlistsCount', {
                        playlists: spStats.playlistCount,
                      })}
                    </span>
                    <span className="text-white/30">·</span>
                    <span>
                      {t('settings.tracksCount', {
                        tracks: spStats.trackCount,
                      })}
                    </span>
                  </>
                ) : (
                  <span>
                    Sign in inside Aether to sync playlists, Liked Songs, and your Home feed.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {spotifyStatus?.connected ? (
              <>
                <button
                  type="button"
                  disabled={isSyncingAccounts}
                  onClick={() => void syncAllAccounts()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncingAccounts ? 'animate-spin' : ''}`}
                  />
                  {isSyncingAccounts ? t('titlebar.syncing') : t('settings.syncNow')}
                </button>
                <button
                  type="button"
                  onClick={() => void loginSpotify()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85 hover:text-white"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {t('settings.switchAccount')}
                </button>
                <button
                  type="button"
                  onClick={() => void disconnectSpotify()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-rose-300 hover:text-rose-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t('settings.disconnect')}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void loginSpotify()}
                className="flex items-center gap-2 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-black hover:bg-emerald-400 transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" />
                {t('settings.signInSpotify')}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* YouTube Music (Google) Account */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <AccountAvatar
              avatarUrl={ytmAvatar}
              alt={ytmStatus?.account_name || 'YouTube Music'}
              provider="ytm"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-white">
                  {ytmStatus?.connected
                    ? ytmStatus.account_name || 'YouTube Music'
                    : 'YouTube Music (Google)'}
                </h3>
                <span className="inline-flex items-center rounded-full border border-rose-400/25 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                  YouTube Music
                </span>
                {ytmStatus?.connected ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    {t('settings.connected')}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-white/55">
                    {t('settings.notConnected')}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-white/55">
                {ytmStatus?.connected ? (
                  <>
                    {ytmPlan && (
                      <>
                        <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10.5px] font-semibold text-white/85">
                          {ytmPlan}
                        </span>
                        <span className="text-white/30">·</span>
                      </>
                    )}
                    {ytmHandle && (
                      <>
                        <span className="font-medium text-white/80">{ytmHandle}</span>
                        <span className="text-white/30">·</span>
                      </>
                    )}
                    <span>
                      {t('settings.playlistsCount', {
                        playlists: ytmStats.playlistCount,
                      })}
                    </span>
                    <span className="text-white/30">·</span>
                    <span>
                      {t('settings.tracksCount', {
                        tracks: ytmStats.trackCount,
                      })}
                    </span>
                  </>
                ) : (
                  <span>
                    Sign in with Google to unlock reliable streaming &amp; sync your YouTube Music library.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ytmStatus?.connected ? (
              <>
                <button
                  type="button"
                  disabled={ytmSyncing || isSyncingAccounts}
                  onClick={() => void handleYtmSyncNow()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${ytmSyncing || isSyncingAccounts ? 'animate-spin' : ''}`}
                  />
                  {ytmSyncing ? t('titlebar.syncing') : t('settings.syncNow')}
                </button>
                <button
                  type="button"
                  onClick={() => void loginYtm()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85 hover:text-white"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {t('settings.switchAccount')}
                </button>
                <button
                  type="button"
                  onClick={() => void disconnectYtm()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-rose-300 hover:text-rose-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t('settings.disconnect')}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void loginYtm()}
                className="flex items-center gap-2 rounded-full bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400 transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" />
                {t('settings.signInGoogle')}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* SoundCloud Account */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <AccountAvatar
              avatarUrl={scAvatar}
              alt={soundcloudStatus?.username || 'SoundCloud'}
              provider="soundcloud"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-white">
                  {soundcloudStatus?.connected
                    ? soundcloudStatus.username || 'SoundCloud'
                    : 'SoundCloud'}
                </h3>
                <span className="inline-flex items-center rounded-full border border-orange-400/25 bg-orange-500/15 px-2 py-0.5 text-[10px] font-semibold text-orange-300">
                  SoundCloud
                </span>
                {soundcloudStatus?.connected ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    {t('settings.connected')}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-white/55">
                    {t('settings.notConnected')}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-white/55">
                {soundcloudStatus?.connected ? (
                  <>
                    {scPlan && (
                      <>
                        <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10.5px] font-semibold text-white/85">
                          {scPlan}
                        </span>
                        <span className="text-white/30">·</span>
                      </>
                    )}
                    {scHandle && (
                      <>
                        <span className="font-medium text-white/80">{scHandle}</span>
                        <span className="text-white/30">·</span>
                      </>
                    )}
                    <span>
                      {t('settings.playlistsCount', {
                        playlists: scStats.playlistCount,
                      })}
                    </span>
                    <span className="text-white/30">·</span>
                    <span>
                      {t('settings.tracksCount', {
                        tracks: scStats.trackCount,
                      })}
                    </span>
                  </>
                ) : (
                  <span>
                    Sign in inside Aether to sync your SoundCloud likes and playlists.
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {soundcloudStatus?.connected ? (
              <>
                <button
                  type="button"
                  disabled={scSyncing || isSyncingAccounts}
                  onClick={() => void handleSoundcloudSyncNow()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${scSyncing || isSyncingAccounts ? 'animate-spin' : ''}`}
                  />
                  {scSyncing ? t('titlebar.syncing') : t('settings.syncNow')}
                </button>
                <button
                  type="button"
                  onClick={() => void disconnectSoundcloud()}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-rose-300 hover:text-rose-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t('settings.disconnect')}
                </button>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loginSoundcloud()}
                  className="flex items-center gap-2 rounded-full bg-orange-500 px-4 py-2 text-xs font-bold text-black hover:bg-orange-400 transition-colors"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {t('settings.signInSoundcloud')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowScTokenForm((prev) => !prev)}
                  className="px-2 py-1 text-[11px] font-medium text-white/45 hover:text-white/80 transition-colors"
                >
                  {t('settings.useTokenInstead')}
                </button>
              </div>
            )}
          </div>
        </div>

        {!soundcloudStatus?.connected && showScTokenForm && (
          <form
            onSubmit={(e) => void handleSoundcloudConnect(e)}
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.07]"
          >
            <input
              type="password"
              value={scTokenInput}
              onChange={(e) => setScTokenInput(e.target.value)}
              placeholder={t('settings.pasteSoundcloudToken')}
              className="glass-input flex-1 min-w-[220px] rounded-full px-4 py-2 text-xs text-white placeholder:text-white/40"
            />
            <button
              type="submit"
              disabled={scConnecting || !scTokenInput.trim()}
              className="glass-pill flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-45"
            >
              {scConnecting ? '...' : t('settings.connect')}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowScTokenForm(false);
                setScTokenInput('');
              }}
              className="rounded-full px-3 py-2 text-xs font-medium text-white/55 hover:text-white"
            >
              {t('settings.cancel')}
            </button>
          </form>
        )}
      </section>
    </div>
  );
};

const ConnectionsDiscordAndProxyCard: React.FC = () => {
  const { t } = useT();
  const discordRpcEnabled = usePlayerStore((s) => s.discordRpcEnabled);
  const connectionsSettings = usePlayerStore((s) => s.connectionsSettings);
  const setDiscordRpcEnabled = usePlayerStore((s) => s.setDiscordRpcEnabled);
  const updateConnectionsSettings = usePlayerStore((s) => s.updateConnectionsSettings);
  const showToast = usePlayerStore((s) => s.showToast);
  const [proxyUrlDraft, setProxyUrlDraft] = useState(connectionsSettings.proxyUrl ?? '');

  const discordShowAs: DiscordShowAs =
    connectionsSettings.discordShowAs === 'artist' ||
    connectionsSettings.discordShowAs === 'song'
      ? connectionsSettings.discordShowAs
      : 'aether';

  useEffect(() => {
    setProxyUrlDraft(connectionsSettings.proxyUrl ?? '');
  }, [connectionsSettings.proxyUrl]);

  const handleApplyProxyUrl = () => {
    const trimmed = proxyUrlDraft.trim();
    updateConnectionsSettings({ proxyUrl: trimmed });
    void api.setProxyConfig(connectionsSettings.proxyType, trimmed);
    showToast(
      trimmed ? `Proxy URL saved (${connectionsSettings.proxyType.toUpperCase()})` : 'Proxy URL cleared',
      'success'
    );
  };

  return (
    <section className="glass-panel rounded-3xl p-6 space-y-4">
      <div className="flex items-center gap-2">
        <Activity className="h-4 w-4 text-indigo-400" />
        <h3 className="text-sm font-bold text-white">{t('settings.section.connectionsDiscordProxy')}</h3>
      </div>

      <SettingRow
        title={t('titlebar.discordRpc')}
        description="Display your currently playing track and timestamps on Discord."
        borderTop={false}
      >
        <ToggleSwitch
          checked={discordRpcEnabled}
          onChange={setDiscordRpcEnabled}
          ariaLabel={t('titlebar.discordRpc')}
        />
      </SettingRow>

      <SettingRow
        title="Show in Discord as"
        description="Choose whether Discord displays Listening to Aether, Artist, or Song."
      >
        <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
          {(
            [
              { id: 'aether', label: 'Aether' },
              { id: 'artist', label: 'Artist' },
              { id: 'song', label: 'Song' },
            ] as { id: DiscordShowAs; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateConnectionsSettings({ discordShowAs: opt.id })}
              className={`rounded-full px-3.5 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                discordShowAs === opt.id
                  ? 'bg-indigo-500 text-white shadow'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </SettingRow>

      <SettingRow
        title="Proxy type"
        description="Network routing mode for stream resolution and artwork requests."
      >
        <FluidSelect<ProxyType>
          value={connectionsSettings.proxyType}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'none', label: 'None' },
            { value: 'http', label: 'HTTP' },
            { value: 'socks5', label: 'SOCKS5' },
          ]}
          onChange={(proxyType) => {
            updateConnectionsSettings({ proxyType });
            void api.setProxyConfig(proxyType, proxyUrlDraft.trim());
            showToast(`Proxy type: ${proxyType.toUpperCase()}`, 'info');
          }}
          ariaLabel="Proxy type"
          align="right"
          className="min-w-[140px]"
        />
      </SettingRow>

      <SettingRow
        title={t('settings.proxyUrl')}
        description="Optional HTTP or SOCKS5 proxy address (e.g. http://127.0.0.1:7890 or socks5://127.0.0.1:1080)."
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={proxyUrlDraft}
            onChange={(e) => setProxyUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleApplyProxyUrl();
            }}
            placeholder="http://127.0.0.1:7890"
            aria-label={t('settings.proxyUrl')}
            className="glass-input w-56 rounded-xl px-3 py-1.5 font-mono text-xs text-white placeholder:text-white/35"
          />
          <button
            type="button"
            onClick={handleApplyProxyUrl}
            className="glass-pill rounded-xl px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
          >
            {t('themes.apply')}
          </button>
        </div>
      </SettingRow>
    </section>
  );
};

/* =========================================================
   9. KEYBOARD TAB PANEL (23 Click-to-Rebind Rows)
   ========================================================= */

const KeyboardShortcutsCard: React.FC<{ searchQuery?: string }> = ({
  searchQuery = '',
}) => {
  const { t } = useT();
  const keyboardSettings = usePlayerStore((s) => s.keyboardSettings);
  const updateKeyboardSettings = usePlayerStore((s) => s.updateKeyboardSettings);
  const setCapturingShortcut = usePlayerStore((s) => s.setCapturingShortcut);
  const updateKeyboardShortcut = usePlayerStore((s) => s.updateKeyboardShortcut);
  const resetKeyboardShortcuts = usePlayerStore((s) => s.resetKeyboardShortcuts);
  const showToast = usePlayerStore((s) => s.showToast);

  const [capturingId, setCapturingId] = useState<ShortcutActionId | null>(null);

  // Ensure global capturing flag is always cleaned up on cancel or unmount
  useEffect(() => {
    setCapturingShortcut(capturingId !== null);
    return () => {
      setCapturingShortcut(false);
    };
  }, [capturingId, setCapturingShortcut]);

  useEffect(() => {
    if (!capturingId) return;

    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setCapturingId(null);
        return;
      }

      if (e.key === 'Backspace') {
        updateKeyboardShortcut(capturingId, '');
        setCapturingId(null);
        showToast('Shortcut cleared', 'info');
        return;
      }

      const combo = keyboardEventToCombo(e);
      if (!combo) {
        // Ignore standalone modifier presses (Control/Shift/Alt/Meta)
        return;
      }

      updateKeyboardShortcut(capturingId, combo);
      setCapturingId(null);
      showToast(`Shortcut bound to ${formatShortcutCombo(combo)}`, 'success');
    };

    window.addEventListener('keydown', handleCaptureKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, { capture: true });
    };
  }, [capturingId, updateKeyboardShortcut, showToast]);

  const q = searchQuery.trim().toLowerCase();
  const visibleDefs = useMemo(() => {
    if (!q) return DEFAULT_SHORTCUT_DEFS;
    const filtered = DEFAULT_SHORTCUT_DEFS.filter(
      (d) =>
        d.label.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        (keyboardSettings.shortcuts[d.id] || '').toLowerCase().includes(q)
    );
    return filtered.length > 0 ? filtered : DEFAULT_SHORTCUT_DEFS;
  }, [q, keyboardSettings.shortcuts]);

  const categories = ['Playback', 'Navigation', 'Window & Tools'] as const;

  return (
    <div className="space-y-4">
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-white/45">
          System &amp; Media Key Integration
        </h3>

        <SettingRow
          title="Media keys"
          description="Allow hardware play/pause/next/previous keys via OS media session."
          borderTop={false}
        >
          <ToggleSwitch
            checked={keyboardSettings.mediaKeysEnabled}
            onChange={(v) => updateKeyboardSettings({ mediaKeysEnabled: v })}
            ariaLabel="Media keys"
          />
        </SettingRow>

        <SettingRow
          title={t('settings.globalHotkeys')}
          description="Control playback from any app using system-wide Win32 hotkeys."
        >
          <ToggleSwitch
            checked={keyboardSettings.globalShortcutsInOtherWindows}
            onChange={(v) => {
              updateKeyboardSettings({ globalShortcutsInOtherWindows: v });
              void api.setGlobalHotkeysEnabled(v);
              showToast(
                v ? 'Global OS hotkeys enabled' : 'Global OS hotkeys disabled',
                'info'
              );
            }}
            ariaLabel={t('settings.globalHotkeys')}
          />
        </SettingRow>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
          {[
            { label: 'Play / Pause', combo: 'Ctrl+Alt+Space' },
            { label: 'Next Track', combo: 'Ctrl+Alt+Right' },
            { label: 'Previous Track', combo: 'Ctrl+Alt+Left' },
          ].map((hk) => (
            <div
              key={hk.combo}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${keyboardSettings.globalShortcutsInOtherWindows
                ? 'border-white/10 bg-white/[0.04] text-white/90'
                : 'border-white/[0.06] bg-white/[0.02] text-white/45'
                }`}
            >
              <span className="font-medium">{hk.label}</span>
              <span className="rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[10.5px] font-bold">
                {hk.combo}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">
              {t('settings.section.keyboardShortcuts')} ({DEFAULT_SHORTCUT_DEFS.length})
            </h3>
            <p className="text-xs text-white/55">
              Click any shortcut to rebind · Backspace clears · Esc cancels
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setCapturingId(null);
              resetKeyboardShortcuts();
            }}
            className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset all shortcuts
          </button>
        </div>

        <div className="space-y-5">
          {categories.map((cat) => {
            const rows = visibleDefs.filter((d) => d.category === cat);
            if (rows.length === 0) return null;
            return (
              <div key={cat} className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-white/45 px-1">
                  {cat}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {rows.map((def) => {
                    const isCapturing = capturingId === def.id;
                    const currentCombo = keyboardSettings.shortcuts[def.id] ?? '';
                    return (
                      <div
                        key={def.id}
                        className={`flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 transition-[background-color,border-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                          isCapturing
                            ? 'border-[var(--aether-accent)] bg-[var(--aether-accent)]/15'
                            : 'border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.05]'
                        }`}
                      >
                        <span className="text-xs font-medium text-white/85 truncate">
                          {def.label}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCapturingId((prev) => (prev === def.id ? null : def.id))
                          }
                          className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                            isCapturing
                              ? 'bg-[var(--aether-accent)] text-[#0d0b14] animate-pulse'
                              : currentCombo
                                ? 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
                                : 'border border-dashed border-white/20 bg-transparent text-white/45 hover:text-white/75'
                          }`}
                        >
                          {isCapturing
                            ? 'Press keys…'
                            : formatShortcutCombo(currentCombo)}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

/* =========================================================
   10. ABOUT TAB PANEL
   ========================================================= */

const AboutPanelCard: React.FC = () => {
  const { t } = useT();
  const appInfo = usePlayerStore((s) => s.appInfo);
  const glassPrefs = usePlayerStore((s) => s.glassPrefs);
  const appearanceSettings = usePlayerStore((s) => s.appearanceSettings);
  const performanceSettings = usePlayerStore((s) => s.performanceSettings);
  const storageSettings = usePlayerStore((s) => s.storageSettings);
  const audioFx = usePlayerStore((s) => s.audioFx);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqMode = usePlayerStore((s) => s.eqMode);
  const showToast = usePlayerStore((s) => s.showToast);
  const updateInfo = usePlayerStore((s) => s.updateInfo);
  const updateChecking = usePlayerStore((s) => s.updateChecking);
  const updateDownloading = usePlayerStore((s) => s.updateDownloading);
  const updateProgress = usePlayerStore((s) => s.updateProgress);
  const includeBetaUpdates = usePlayerStore((s) => s.includeBetaUpdates);
  const checkForUpdates = usePlayerStore((s) => s.checkForUpdates);
  const installUpdate = usePlayerStore((s) => s.installUpdate);
  const setIncludeBetaUpdates = usePlayerStore((s) => s.setIncludeBetaUpdates);

  const [licenseOpen, setLicenseOpen] = useState(false);

  const telemetry = audioEngine.getAudioTelemetry();

  const handleCopyDebugInfo = async () => {
    const safeDiagnostics = {
      app: 'Aether Player',
      version: appInfo?.version || '1.0.0-beta.1',
      runtime: isTauriEnv()
        ? typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
          ? 'tauri-android'
          : 'tauri-desktop'
        : 'web-preview',
      proxyPort: appInfo?.proxy_port ?? null,
      ytDlpReady: appInfo?.yt_dlp_ready ?? null,
      themeId: glassPrefs.themeId,
      sceneId: glassPrefs.sceneId,
      zoomPercent: appearanceSettings.zoomPercent,
      appFont: appearanceSettings.appFont,
      frameRateLimit: performanceSettings.frameRateLimit,
      energySaver: performanceSettings.energySaver,
      reduceMotion: glassPrefs.reduceMotion,
      streamQuality: storageSettings.quality,
      cacheLimitMb: storageSettings.cacheLimitMb,
      audio: {
        sampleRate: telemetry.sampleRate,
        eqEnabled,
        eqMode,
        activeFx: audioFx,
        normalization: telemetry.normalization,
        playbackRate: telemetry.playbackRate,
        preservesPitch: telemetry.preservesPitch,
      },
      platform: typeof navigator !== 'undefined' ? navigator.platform : 'unknown',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    };

    try {
      await navigator.clipboard.writeText(JSON.stringify(safeDiagnostics, null, 2));
      showToast('Copied safe debug info to clipboard', 'success');
    } catch {
      showToast('Could not access clipboard', 'error');
    }
  };

  const versionStr = appInfo?.version || '1.0.0-beta.1';
  const displayVersionLabel = `v1-beta (${versionStr})`;
  const themeLabel =
    OVERGLOW_THEMES.find((th) => th.id === glassPrefs.themeId)?.name ||
    glassPrefs.themeId;

  const formattedPublishedAt = (() => {
    if (!updateInfo?.published_at) return null;
    const d = new Date(updateInfo.published_at);
    return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString();
  })();

  const downloadPercent = Math.max(
    0,
    Math.min(100, updateProgress?.percent ?? 0)
  );

  return (
    <div className="space-y-4">
      {/* Consumer-grade Hero Version Card */}
      <section className="glass-panel rounded-3xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[20px] bg-gradient-to-br from-[var(--aether-accent)] via-[var(--aether-secondary)] to-indigo-600 shadow-[0_10px_28px_-8px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.32)] border border-white/20">
              <Disc3 className="h-8 w-8 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-xl font-extrabold tracking-tight text-white">
                  {t('settings.section.aboutApp')}
                </h3>
                <span className="rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-white/85">
                  {displayVersionLabel}
                </span>
              </div>
              <p className="text-xs text-white/55 mt-1">
                Liquid glass desktop music player crafted for high-fidelity listening and expressive lyrics.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyDebugInfo()}
              className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85 hover:text-white"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy diagnostics
            </button>
            <button
              type="button"
              onClick={() => setLicenseOpen(true)}
              className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85 hover:text-white"
            >
              <FileText className="h-3.5 w-3.5" />
              License
            </button>
          </div>
        </div>

        {/* Subtle Consumer-Grade Specs List */}
        <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4">
          <div className="flex items-center justify-between gap-4 py-3 text-xs">
            <span className="text-white/50">Application</span>
            <span className="font-medium text-white/90">
              Aether Desktop {displayVersionLabel}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 py-3 text-xs">
            <span className="text-white/50">Audio Engine</span>
            <span className="font-medium text-white/90">
              Web Audio DSP · {(telemetry.sampleRate / 1000).toFixed(1)} kHz
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 py-3 text-xs">
            <span className="text-white/50">Appearance</span>
            <span className="font-medium text-white/90">
              {themeLabel} · {appearanceSettings.zoomPercent}% scale
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 py-3 text-xs">
            <span className="text-white/50">Platform</span>
            <span className="font-medium text-white/90">
              {isTauriEnv()
                ? typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
                  ? 'Android Mobile'
                  : 'Windows Desktop'
                : 'Web Preview'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-white/40">
          <span>Designed with Liquid Glass optics &amp; real-time synced lyrics.</span>
          <span>MIT Licensed</span>
        </div>
      </section>

      {/* Frosted-Glass Software Updates Card */}
      <section className="glass-panel rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h3 className="text-sm font-bold text-white">Software Updates</h3>
            {updateChecking ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200">
                <RefreshCw className="h-3 w-3 animate-spin" />
                Checking...
              </span>
            ) : updateInfo?.available ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--aether-accent)]/40 bg-[var(--aether-accent)]/20 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--aether-accent)]" />
                Update available: {updateInfo.latest_tag}
              </span>
            ) : updateInfo ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                Up to date
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-white/65">
                {displayVersionLabel}
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={updateChecking || updateDownloading}
            onClick={() => void checkForUpdates(false)}
            className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${updateChecking ? 'animate-spin' : ''}`} />
            Check for updates
          </button>
        </div>

        <SettingRow
          title="Include beta releases"
          description="Receive pre-release beta updates alongside stable releases."
        >
          <ToggleSwitch
            checked={includeBetaUpdates}
            onChange={setIncludeBetaUpdates}
            ariaLabel="Include beta releases"
          />
        </SettingRow>

        {updateInfo?.available && (
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-sm font-bold text-white truncate">
                  {updateInfo.release_name || updateInfo.latest_tag}
                </span>
                <span className="rounded-full border border-white/15 bg-white/[0.08] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-white/85">
                  {updateInfo.latest_tag}
                </span>
                {updateInfo.is_prerelease && (
                  <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                    Beta
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-white/50">
                {formattedPublishedAt && <span>{formattedPublishedAt}</span>}
                {updateInfo.asset_size && updateInfo.asset_size > 0 && (
                  <>
                    {formattedPublishedAt && <span>·</span>}
                    <span>{(updateInfo.asset_size / 1_048_576).toFixed(1)} MB</span>
                  </>
                )}
              </div>
            </div>

            {updateInfo.notes?.trim() && (
              <div className="aether-scroll max-h-40 overflow-y-auto rounded-xl border border-white/[0.07] bg-black/25 p-3 text-xs leading-relaxed text-white/75 whitespace-pre-wrap">
                {updateInfo.notes.trim()}
              </div>
            )}

            {(updateDownloading || updateProgress) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-white/75">
                  <span>
                    {updateProgress?.stage === 'launching'
                      ? 'Launching installer...'
                      : 'Downloading installer...'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {updateProgress && updateProgress.total_bytes > 0
                      ? `${(updateProgress.downloaded_bytes / 1_048_576).toFixed(1)} / ${(updateProgress.total_bytes / 1_048_576).toFixed(1)} MB · `
                      : ''}
                    {Math.round(downloadPercent)}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-[var(--aether-accent)] transition-[width] duration-150"
                    style={{ width: `${downloadPercent}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {updateInfo.download_url && (
                <button
                  type="button"
                  disabled={updateDownloading}
                  onClick={() => void installUpdate()}
                  className="flex items-center gap-2 rounded-full bg-[var(--aether-accent)] px-4 py-2 text-xs font-bold text-[#0d0b14] shadow transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  {updateDownloading
                    ? updateProgress?.stage === 'launching'
                      ? 'Launching...'
                      : 'Downloading...'
                    : 'Download & Install'}
                </button>
              )}
              {updateInfo.html_url && (
                <button
                  type="button"
                  onClick={() => void api.openExternalUrl(updateInfo.html_url)}
                  className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-white/85 hover:text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open on GitHub
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {licenseOpen && (
        <div
          onClick={() => setLicenseOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-modal w-full max-w-lg rounded-3xl p-6 space-y-4 animate-fade-up"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Shield className="h-5 w-5 text-[var(--aether-accent)]" />
                <h3 className="text-base font-bold text-white">
                  Aether Player — License &amp; Attributions
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLicenseOpen(false)}
                className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
                aria-label="Close License"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="aether-scroll max-h-72 overflow-y-auto rounded-2xl border border-white/10 bg-black/35 p-4 text-xs leading-relaxed text-white/75 space-y-3">
              <p className="font-semibold text-white">MIT License — Copyright (c) Aether Player</p>
              <p>
                Permission is hereby granted, free of charge, to any person obtaining a copy
                of this software and associated documentation files, to deal in the Software
                without restriction, including without limitation the rights to use, copy,
                modify, merge, publish, distribute, sublicense, and/or sell copies of the
                Software.
              </p>
              <p>
                THE SOFTWARE IS PROVIDED &ldquo;AS IS&rdquo;, WITHOUT WARRANTY OF ANY KIND,
                EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
                MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
              </p>
              <div className="pt-2 border-t border-white/10 text-[11px] text-white/55">
                Built with Tauri v2, React, Zustand, Tailwind CSS, Lucide Icons, and the
                Web Audio API. Overglow-inspired Liquid Glass design language.
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setLicenseOpen(false)}
                className="glass-pill rounded-full px-4 py-1.5 text-xs font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* =========================================================
   SEARCHABLE SECTION REGISTRY (CROSS-TAB LIVE FILTER)
   ========================================================= */

export interface SettingSectionDescriptor {
  id: string;
  tab: SettingsTab;
  title: string;
  titleKey?: string;
  keywords: string;
  render: (searchQuery: string) => React.ReactNode;
}

const ALL_VIBES_KEYWORDS = MUSIC_VIBE_PRESETS.map((v) => v.label).join(' ');
const ALL_LYRIC_FONT_KEYWORDS = LYRIC_FONTS.map((f) => f.label).join(' ');
const ALL_APP_FONT_KEYWORDS = APP_FONTS.map((f) => f.label).join(' ');
const ALL_SHORTCUT_KEYWORDS = DEFAULT_SHORTCUT_DEFS.map(
  (d) => `${d.label} ${d.defaultCombo} ${d.category}`
).join(' ');

export const SETTING_SECTION_DESCRIPTORS: SettingSectionDescriptor[] = [
  {
    id: 'general-account',
    tab: 'general',
    title: 'Connected Accounts',
    titleKey: 'settings.section.generalAccount',
    keywords:
      'account profile spotify youtube soundcloud auto-sync signed in connect disconnect الحسابات المتصلة سبوتيفاي يوتيوب ساوندكلاود مزامنة cuentas conectadas comptes connectés',
    render: () => <GeneralAccountCard />,
  },
  {
    id: 'general-language-startup',
    tab: 'general',
    title: 'Language & Startup',
    titleKey: 'settings.section.generalLanguage',
    keywords:
      'language english arabic spanish french startup windows launch minimized close button tray minimize اللغة العربية الإسبانية الفرنسية بدء التشغيل تصغير idioma inicio bandeja langue démarrage',
    render: () => <GeneralLanguageAndStartupCard />,
  },
  {
    id: 'playback-controls',
    tab: 'playback',
    title: 'Streaming & Playback',
    titleKey: 'settings.section.playbackQuality',
    keywords:
      'volume mute 8d sound automatic speed normalize quiet normal loud audio output device dac headphones crossfade repeat off all one shuffle auto-advance fall asleep gently sleep timer end of track التشغيل الصوت مؤقت النوم عشوائي تكرار reproducción volumen temporizador lecture sortie',
    render: () => <PlaybackControlsCard />,
  },
  {
    id: 'playback-vibes',
    tab: 'playback',
    title: 'Crossfade & ReplayGain',
    titleKey: 'settings.section.playbackTransitions',
    keywords: `speed rate pitch preserve tape vibes slowed nightcore crossfade replaygain السرعة الأجواء velocidad tono vitesse ambiance ${ALL_VIBES_KEYWORDS}`,
    render: () => <PlaybackVibesCard />,
  },
  {
    id: 'equalizer-inline',
    tab: 'equalizer',
    title: '10-Band Equalizer & Effects',
    titleKey: 'settings.section.equalizerBands',
    keywords:
      'equalizer eq 6-band 12-band basic pro preset custom undo reset response spectrum auto preamp effect underwater wave lofi telephone echo chorus reverb 8d معادل الصوت المؤثرات ecualizador efectos égaliseur effets',
    render: () => <EqualizerInlineCard />,
  },
  {
    id: 'lyrics-fonts',
    tab: 'lyrics',
    title: 'Lyrics Font Family (16 Fonts)',
    keywords: `lyrics font family كلمات الأغاني الخطوط letras fuentes paroles polices ${ALL_LYRIC_FONT_KEYWORDS}`,
    render: () => <LyricsFontsCard />,
  },
  {
    id: 'lyrics-options',
    tab: 'lyrics',
    title: 'Lyrics Display & Sync',
    titleKey: 'settings.section.lyricsDisplay',
    keywords:
      'lyrics text size small normal large highlight by word by line fill furigana kanji japanese korean chinese latin letters romanize timing adjustment offset ms translation كلمات الأغاني عرض الكلمات الترجمة letras sincronización paroles',
    render: () => <LyricsStyleAndTimingCard />,
  },
  {
    id: 'appearance-glass',
    tab: 'appearance',
    title: 'Overglow Glass & Motion',
    titleKey: 'settings.section.appearanceGlass',
    keywords:
      'themes library covers only glass clear default tinted transparency blur refraction edge highlights rounded corners beat pulse intensity المظهر السمات الزجاج نبض الإيقاع apariencia temas cristal apparence thèmes verre',
    render: () => <AppearanceThemesAndGlassCard />,
  },
  {
    id: 'appearance-fonts',
    tab: 'appearance',
    title: 'App Font (15 Fonts)',
    keywords: `app font typography الخطوط fuente police ${ALL_APP_FONT_KEYWORDS}`,
    render: () => <AppearanceFontsCard />,
  },
  {
    id: 'appearance-zoom-artwork',
    tab: 'appearance',
    title: 'Fonts & Artwork Quality',
    titleKey: 'settings.section.appearanceTypography',
    keywords:
      'zoom level dense default spacious 70 80 90 100 110 120 130 blurred artwork quality low highest التكبير جودة الأغلفة الخطوط zoom carátulas polices pochettes',
    render: () => <AppearanceZoomAndArtworkCard />,
  },
  {
    id: 'performance-panel',
    tab: 'performance',
    title: 'Hardware & Memory',
    titleKey: 'settings.section.performanceHardware',
    keywords:
      'performance frame rate limit 60 fps 90 fps adaptive automatic energy saver 30 fps reduce motion battery gpu الأداء الذاكرة الطاقة تقليل الحركة rendimiento energía performances matériel',
    render: () => <PerformancePanelCard />,
  },
  {
    id: 'storage-quality-cache',
    tab: 'downloads_storage',
    title: 'Downloads & Offline Cache',
    titleKey: 'settings.section.storageCache',
    keywords:
      'downloads storage streaming quality low normal high highest cache limit restart 128 256 512 1g 2g clear cache التنزيلات التخزين الذاكرة المؤقتة descargas caché stockage',
    render: () => <StorageQualityAndCacheCard />,
  },
  {
    id: 'storage-local-folders',
    tab: 'downloads_storage',
    title: 'Local Music Folders',
    keywords:
      'local music folders scan rescan mp3 flac wav aac ogg m4a folder add remove الملفات المحلية المجلدات carpetas locales dossiers locaux',
    render: () => <StorageLocalFoldersCard />,
  },
  {
    id: 'connections-accounts',
    tab: 'connections',
    title: 'Spotify, YouTube Music & SoundCloud',
    titleKey: 'settings.section.connectionsAccounts',
    keywords:
      'spotify youtube music soundcloud account login oauth disconnect sync الاتصالات سبوتيفاي يوتيوب ساوندكلاود حسابات conexiones cuentas servicios connexions comptes',
    render: () => <ConnectionsAccountsCard />,
  },
  {
    id: 'connections-discord-proxy',
    tab: 'connections',
    title: 'Discord Rich Presence & Proxy',
    titleKey: 'settings.section.connectionsDiscordProxy',
    keywords:
      'discord rich presence share listening activity show as aether artist song proxy type auto none http socks5 proxy url الوكيل ديسكورد proxy presencia présence',
    render: () => <ConnectionsDiscordAndProxyCard />,
  },
  {
    id: 'keyboard-shortcuts',
    tab: 'keyboard',
    title: 'Keyboard Shortcuts',
    titleKey: 'settings.section.keyboardShortcuts',
    keywords: `keyboard media keys global os hotkeys shortcuts other windows rebind لوحة المفاتيح الاختصارات teclado atajos clavier raccourcis ${ALL_SHORTCUT_KEYWORDS}`,
    render: (q) => <KeyboardShortcutsCard searchQuery={q} />,
  },
  {
    id: 'about-panel',
    tab: 'about',
    title: 'About Aether',
    titleKey: 'settings.section.aboutApp',
    keywords:
      'about version diagnostics copy debug info license mit software updates check release beta download install حول الإصدار الترخيص التحديثات acerca de licencia à propos licence',
    render: () => <AboutPanelCard />,
  },
];
