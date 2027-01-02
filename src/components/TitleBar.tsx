import React, { useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Home,
  Minimize2,
  Minus,
  Music,
  Palette,
  PanelLeft,
  PanelRight,
  Play,
  RefreshCw,
  Search,
  Settings,
  Square,
  User,
  X,
} from 'lucide-react';
import { getThumbnailUrl } from '../lib/format';
import { useT } from '../lib/i18n';
import { isTauriEnv } from '../lib/tauri';
import type { BeatPulseIntensity } from '../lib/themes';
import { usePlayerStore } from '../store/playerStore';
import type { UiLanguage } from '../types/aether';
import { FluidPopover } from './ui/FluidPopover';
import { SpringToggle } from './ui/SpringToggle';

interface TitleBarProps {
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  rightOpen?: boolean;
  onToggleRightPanel?: () => void;
}

function formatSyncAge(
  lastSyncedAt: number | null,
  t: (key: string, vars?: Record<string, string | number>) => string
): string {
  if (!lastSyncedAt) return t('titlebar.notSyncedYet');
  const diffMin = Math.max(0, Math.floor((Date.now() - lastSyncedAt) / 60_000));
  if (diffMin < 1) return t('titlebar.justNow');
  if (diffMin < 60) return t('titlebar.minutesAgo', { count: diffMin });
  const diffHours = Math.floor(diffMin / 60);
  return t('titlebar.hoursAgo', { count: diffHours });
}

const AccountAvatar: React.FC<{
  url?: string | null;
  proxyPort?: number | null;
  fallback: React.ReactNode;
  badgeClass: string;
}> = ({ url, proxyPort, fallback, badgeClass }) => {
  const [failed, setFailed] = useState(false);
  const src = getThumbnailUrl(url, proxyPort, 'card');

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        onError={() => setFailed(true)}
        decoding="async"
        className="h-8 w-8 shrink-0 rounded-full object-cover border border-white/15"
      />
    );
  }

  return (
    <div
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${badgeClass}`}
    >
      {fallback}
    </div>
  );
};

export const TitleBar: React.FC<TitleBarProps> = ({
  sidebarOpen = true,
  onToggleSidebar,
  rightOpen = false,
  onToggleRightPanel,
}) => {
  const { t, lang, rtl } = useT();
  const activeView = usePlayerStore((s) => s.activeView);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const canGoBack = usePlayerStore((s) => s.canGoBack);
  const canGoForward = usePlayerStore((s) => s.canGoForward);
  const goBack = usePlayerStore((s) => s.goBack);
  const goForward = usePlayerStore((s) => s.goForward);
  const setQuickSearchOpen = usePlayerStore((s) => s.setQuickSearchOpen);
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const soundcloudStatus = usePlayerStore((s) => s.soundcloudStatus);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);
  const lastSyncedAt = usePlayerStore((s) => s.lastSyncedAt);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);
  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const loginYtm = usePlayerStore((s) => s.loginYtm);
  const loginSoundcloud = usePlayerStore((s) => s.loginSoundcloud);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const beatPulseEnabled = usePlayerStore((s) => s.glassPrefs.beatPulseEnabled);
  const beatPulseIntensity = usePlayerStore((s) => s.glassPrefs.beatPulseIntensity);
  const updateGlassPrefs = usePlayerStore((s) => s.updateGlassPrefs);
  const updateGeneralSettings = usePlayerStore((s) => s.updateGeneralSettings);
  const discordRpcEnabled = usePlayerStore((s) => s.discordRpcEnabled);
  const setDiscordRpcEnabled = usePlayerStore((s) => s.setDiscordRpcEnabled);
  const closeToTray = usePlayerStore((s) => s.generalSettings.closeToTray);
  const updateAvailable = usePlayerStore((s) => Boolean(s.updateInfo?.available));

  const [maximized, setMaximized] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [triggerAvatarFailed, setTriggerAvatarFailed] = useState(false);
  const accountWrapRef = useRef<HTMLDivElement | null>(null);

  const primaryAvatarRaw =
    spotifyStatus?.avatar_url ||
    ytmStatus?.avatar_url ||
    soundcloudStatus?.avatar_url ||
    null;
  const triggerAvatarSrc = getThumbnailUrl(primaryAvatarRaw, proxyPort, 'card');
  const connectedCount =
    (spotifyStatus?.connected ? 1 : 0) +
    (ytmStatus?.connected ? 1 : 0) +
    (soundcloudStatus?.connected ? 1 : 0);

  useEffect(() => {
    setTriggerAvatarFailed(false);
  }, [triggerAvatarSrc]);

  useEffect(() => {
    if (!accountOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (
        accountWrapRef.current &&
        e.target instanceof Node &&
        !accountWrapRef.current.contains(e.target)
      ) {
        setAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlisten: (() => void) | undefined;
    const win = getCurrentWindow();
    void win.isMaximized().then(setMaximized).catch(() => {});
    void win
      .onResized(() => {
        void win.isMaximized().then(setMaximized).catch(() => {});
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  const handleMinimize = () => {
    if (!isTauriEnv()) return;
    void getCurrentWindow().minimize().catch(() => {});
  };

  const handleToggleMaximize = async () => {
    if (!isTauriEnv()) return;
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      setMaximized(await win.isMaximized());
    } catch {
      // ignore
    }
  };

  const handleClose = () => {
    if (!isTauriEnv()) return;
    const win = getCurrentWindow();
    if (closeToTray) {
      void win.hide().catch(() => {
        void win.close().catch(() => {});
      });
    } else {
      void win.close().catch(() => {});
    }
  };

  const ytmHandleFormatted = ytmStatus?.handle
    ? ytmStatus.handle.startsWith('@')
      ? ytmStatus.handle
      : `@${ytmStatus.handle}`
    : null;
  const scHandleSlug = soundcloudStatus?.permalink_url
    ? soundcloudStatus.permalink_url.replace(/\/+$/, '').split('/').pop() || ''
    : '';
  const scHandleFormatted = scHandleSlug ? `@${scHandleSlug}` : null;

  const formatTier = (raw?: string | null): string | null => {
    const trimmed = raw?.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (lower === 'premium') return 'Premium';
    if (lower === 'free' || lower === 'open') return 'Free';
    if (lower === 'go+') return 'Go+';
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  };

  const spTier = formatTier(spotifyStatus?.product);
  const ytmTier = formatTier(ytmStatus?.product);
  const scTier = formatTier(soundcloudStatus?.product);

  const accountRows = [
    {
      id: 'spotify' as const,
      serviceLabel: 'Spotify',
      connected: Boolean(spotifyStatus?.connected),
      avatarUrl: spotifyStatus?.avatar_url,
      displayName: spotifyStatus?.display_name || 'Spotify',
      tier: spotifyStatus?.connected ? spTier : null,
      detail: spotifyStatus?.connected
        ? t('titlebar.connected')
        : t('titlebar.notConnected'),
      badgeClass: 'border-emerald-400/35 bg-emerald-500/20 text-emerald-300',
      fallbackIcon: <Disc3 className="h-4 w-4" />,
      onSignIn: () => {
        setAccountOpen(false);
        void loginSpotify();
      },
    },
    {
      id: 'ytm' as const,
      serviceLabel: 'YouTube Music',
      connected: Boolean(ytmStatus?.connected),
      avatarUrl: ytmStatus?.avatar_url,
      displayName: ytmStatus?.account_name || 'YouTube Music',
      tier: ytmStatus?.connected ? ytmTier : null,
      detail: ytmStatus?.connected
        ? ytmHandleFormatted || t('titlebar.connected')
        : t('titlebar.notConnected'),
      badgeClass: 'border-rose-400/35 bg-rose-500/20 text-rose-300',
      fallbackIcon: <Play className="h-3.5 w-3.5 fill-current" />,
      onSignIn: () => {
        setAccountOpen(false);
        void loginYtm();
      },
    },
    {
      id: 'soundcloud' as const,
      serviceLabel: 'SoundCloud',
      connected: Boolean(soundcloudStatus?.connected),
      avatarUrl: soundcloudStatus?.avatar_url,
      displayName: soundcloudStatus?.username || 'SoundCloud',
      tier: soundcloudStatus?.connected ? scTier : null,
      detail: soundcloudStatus?.connected
        ? scHandleFormatted || t('titlebar.connected')
        : t('titlebar.notConnected'),
      badgeClass: 'border-orange-400/35 bg-orange-500/20 text-orange-300',
      fallbackIcon: <Music className="h-3.5 w-3.5" />,
      onSignIn: () => {
        setAccountOpen(false);
        void loginSoundcloud();
      },
    },
  ];

  const beatPulseChoices: {
    id: 'off' | BeatPulseIntensity;
    label: string;
    active: boolean;
    onClick: () => void;
  }[] = [
    {
      id: 'off',
      label: t('titlebar.off'),
      active: !beatPulseEnabled,
      onClick: () => updateGlassPrefs({ beatPulseEnabled: false }),
    },
    {
      id: 'subtle',
      label: t('titlebar.subtle'),
      active: beatPulseEnabled && beatPulseIntensity === 'subtle',
      onClick: () => updateGlassPrefs({ beatPulseEnabled: true, beatPulseIntensity: 'subtle' }),
    },
    {
      id: 'balanced',
      label: t('titlebar.balanced'),
      active: beatPulseEnabled && beatPulseIntensity === 'balanced',
      onClick: () => updateGlassPrefs({ beatPulseEnabled: true, beatPulseIntensity: 'balanced' }),
    },
    {
      id: 'intense',
      label: t('titlebar.intense'),
      active: beatPulseEnabled && beatPulseIntensity === 'intense',
      onClick: () => updateGlassPrefs({ beatPulseEnabled: true, beatPulseIntensity: 'intense' }),
    },
  ];

  const languageChoices: { code: UiLanguage; label: string }[] = [
    { code: 'en', label: 'EN' },
    { code: 'ar', label: 'عربي' },
    { code: 'es', label: 'ES' },
    { code: 'fr', label: 'FR' },
  ];

  return (
    <header
      data-tauri-drag-region
      className="relative z-30 flex min-h-10 py-0.5 min-w-0 shrink-0 items-center justify-between gap-2 overflow-visible select-none"
    >
      {/* Invisible full-width top-edge drag strip so dragging works from anywhere along the very top */}
      <div
        data-tauri-drag-region
        className="fixed top-0 left-0 right-0 z-50 h-2.5"
      />
      {/* Left: Individual Overglow Floating Glass Pills */}
      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-2 overflow-visible">
        <button
          type="button"
          onClick={() => (onToggleSidebar ? onToggleSidebar() : setActiveView('library'))}
          title={sidebarOpen ? t('titlebar.hideSidebar') : t('titlebar.showSidebar')}
          className={`glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
            sidebarOpen
              ? 'bg-white/[0.14] text-white/95 border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
              : 'text-white/55 hover:text-white'
          }`}
        >
          <PanelLeft className="h-[18px] w-[18px]" />
        </button>

        <div className="glass-pill flex h-9 shrink-0 items-center rounded-full px-1">
          <button
            type="button"
            disabled={!canGoBack}
            onClick={goBack}
            title={`${t('titlebar.back')} (Alt+Left)`}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              canGoBack
                ? 'text-white/75 hover:bg-white/[0.12] hover:text-white active:scale-[0.97]'
                : 'text-white/25 cursor-not-allowed'
            }`}
          >
            <ChevronLeft className="h-[18px] w-[18px]" />
          </button>
          <div className="h-3.5 w-px bg-white/10" />
          <button
            type="button"
            disabled={!canGoForward}
            onClick={goForward}
            title={`${t('titlebar.forward')} (Alt+Right)`}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              canGoForward
                ? 'text-white/75 hover:bg-white/[0.12] hover:text-white active:scale-[0.97]'
                : 'text-white/25 cursor-not-allowed'
            }`}
          >
            <ChevronRight className="h-[18px] w-[18px]" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setActiveView('home')}
          title={t('titlebar.home')}
          className={`glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
            activeView === 'home'
              ? 'bg-white/[0.16] text-white border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
              : 'text-white/75 hover:text-white'
          }`}
        >
          <Home className="h-[18px] w-[18px]" />
        </button>

        {/* Responsive Floating Search Pill */}
        <button
          type="button"
          onClick={() => setQuickSearchOpen(true)}
          className="glass-pill group flex h-9 flex-1 min-w-[140px] max-w-[440px] items-center gap-2.5 rounded-full px-4 text-start text-[13px] text-white/55 hover:text-white/90 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
        >
          <Search className="h-4 w-4 shrink-0 text-white/50 group-hover:text-white/85 transition-colors duration-200" />
          <span className="truncate">
            {t('titlebar.searchPlaceholder')}
          </span>
        </button>

        {/* Invisible Draggable Spacer */}
        <div
          data-tauri-drag-region
          className="h-9 min-w-8 flex-1"
        />
      </div>

      {/* Right: RightPanel Toggle + Profile Pill + Floating Window Controls Capsule */}
      <div className="flex shrink-0 items-center gap-2 overflow-visible">

        {onToggleRightPanel && (
          <button
            type="button"
            onClick={onToggleRightPanel}
            title={rightOpen ? t('titlebar.closeRightPanel') : t('titlebar.openRightPanel')}
            className={`glass-pill flex h-9 w-9 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              rightOpen
                ? 'bg-white/[0.16] text-white border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                : 'text-white/75 hover:text-white'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        )}

        <div ref={accountWrapRef} className="relative">
          <button
            type="button"
            onClick={() => setAccountOpen((v) => !v)}
            aria-expanded={accountOpen}
            aria-haspopup="menu"
            title={t('titlebar.accounts')}
            className={`glass-pill relative flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              accountOpen ? 'bg-white/[0.16] border-white/25' : ''
            }`}
          >
            {triggerAvatarSrc && !triggerAvatarFailed ? (
              <img
                src={triggerAvatarSrc}
                alt=""
                onError={() => setTriggerAvatarFailed(true)}
                decoding="async"
                className="h-7 w-7 rounded-full object-cover"
              />
            ) : (
              <User className="h-4 w-4" />
            )}
            {connectedCount >= 1 && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0c0a14] shadow-[0_0_8px_rgba(52,211,153,0.9)]"
              />
            )}
            {updateAvailable && (
              <span
                aria-label="Update available"
                title="Update available"
                className="absolute top-0.5 right-0.5 h-2.5 w-2.5 rounded-full bg-[var(--aether-accent)] ring-2 ring-[#0c0a14] shadow-[0_0_8px_var(--aether-accent)]"
              />
            )}
          </button>

          <FluidPopover
            open={accountOpen}
            origin={rtl ? 'top left' : 'top right'}
            offset={{ y: 8 }}
            role="menu"
            ariaLabel={t('titlebar.accounts')}
            className="glass-menu absolute end-0 top-11 z-50 w-76 max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl text-xs text-white"
          >
            <div className="aether-scroll max-h-[min(520px,calc(100vh-88px))] overflow-y-auto p-3">
            <div className="space-y-2.5">
              {/* 1. Accounts Section */}
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                  {t('titlebar.accounts')}
                </div>
                <div className="space-y-1">
                  {accountRows.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-center gap-2.5 rounded-xl bg-white/[0.04] border border-white/[0.07] px-2.5 py-2"
                    >
                      <AccountAvatar
                        url={row.avatarUrl}
                        proxyPort={proxyPort}
                        fallback={row.fallbackIcon}
                        badgeClass={row.badgeClass}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[12px] font-semibold text-white">
                            {row.displayName}
                          </span>
                          <span className="shrink-0 rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[9px] font-semibold text-white/65">
                            {row.serviceLabel}
                          </span>
                          {row.tier && (
                            <span className="shrink-0 rounded-md bg-white/[0.1] px-1.5 py-0.5 text-[9px] font-semibold text-white/85">
                              {row.tier}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[10.5px] text-white/55">
                          {row.detail}
                        </div>
                      </div>
                      {row.connected ? (
                        <span
                          title={t('titlebar.connected')}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-300"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={row.onSignIn}
                          className="shrink-0 rounded-full bg-white/[0.12] hover:bg-white/[0.2] border border-white/15 px-2.5 py-1 text-[10.5px] font-semibold text-white transition-colors active:scale-[0.97]"
                        >
                          {t('titlebar.signIn')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* 2. Auto-sync Strip */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.035] border border-white/[0.07] px-2.5 py-1.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/90">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span>{t('titlebar.autoSyncOn')}</span>
                  </div>
                  <div className="truncate text-[10px] text-white/50">
                    {isSyncingAccounts
                      ? t('titlebar.syncing')
                      : formatSyncAge(lastSyncedAt, t)}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSyncingAccounts}
                  onClick={() => void syncAllAccounts()}
                  className="glass-pill inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold text-white/90 hover:text-white disabled:opacity-50 active:scale-[0.97]"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${isSyncingAccounts ? 'animate-spin' : ''}`}
                  />
                  <span>{t('titlebar.sync')}</span>
                </button>
              </div>

              {/* 3. Quick Settings Section */}
              <div className="space-y-2 border-t border-white/[0.08] pt-2">
                <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                  {t('titlebar.quickSettings')}
                </div>

                {/* Beat Pulse */}
                <div className="space-y-1 px-0.5">
                  <div className="text-[11px] font-medium text-white/75">
                    {t('titlebar.beatPulse')}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {beatPulseChoices.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        onClick={choice.onClick}
                        className={`rounded-lg px-1.5 py-1 text-[10.5px] font-semibold transition-colors active:scale-[0.97] ${
                          choice.active
                            ? 'overglow-btn-active shadow-sm'
                            : 'bg-white/[0.06] text-white/70 hover:bg-white/[0.12] hover:text-white'
                        }`}
                      >
                        {choice.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Language */}
                <div className="space-y-1 px-0.5">
                  <div className="text-[11px] font-medium text-white/75">
                    {t('titlebar.language')}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {languageChoices.map((item) => {
                      const active = lang === item.code;
                      return (
                        <button
                          key={item.code}
                          type="button"
                          onClick={() => updateGeneralSettings({ language: item.code })}
                          className={`rounded-lg px-1.5 py-1 text-[10.5px] font-semibold transition-colors active:scale-[0.97] ${
                            active
                              ? 'overglow-btn-active shadow-sm'
                              : 'bg-white/[0.06] text-white/70 hover:bg-white/[0.12] hover:text-white'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Discord Rich Presence */}
                <div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] border border-white/[0.06] px-2.5 py-1.5">
                  <span className="truncate text-[11px] font-medium text-white/85">
                    {t('titlebar.discordRpc')}
                  </span>
                  <SpringToggle
                    checked={discordRpcEnabled}
                    onChange={setDiscordRpcEnabled}
                    ariaLabel={t('titlebar.discordRpc')}
                  />
                </div>
              </div>

              {/* 4. Footer Shortcuts */}
              <div className="grid grid-cols-2 gap-1.5 border-t border-white/[0.08] pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('themes');
                    setAccountOpen(false);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.13] border border-white/[0.08] py-1.5 text-[11px] font-semibold text-white/90 transition-colors active:scale-[0.97]"
                >
                  <Palette className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                  <span>{t('titlebar.themes')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveView('settings');
                    setAccountOpen(false);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.13] border border-white/[0.08] py-1.5 text-[11px] font-semibold text-white/90 transition-colors active:scale-[0.97]"
                >
                  <Settings className="h-3.5 w-3.5 text-white/75" />
                  <span>{t('titlebar.settings')}</span>
                  {updateAvailable && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-[var(--aether-accent)] shadow-[0_0_6px_var(--aether-accent)]"
                    />
                  )}
                </button>
              </div>
            </div>
            </div>
          </FluidPopover>
        </div>

        <div className="glass-pill flex h-8 items-center rounded-full px-1">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimize"
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/[0.12] hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleMaximize()}
            aria-label={maximized ? 'Restore' : 'Maximize'}
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/[0.12] hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            {maximized ? (
              <Minimize2 className="h-3 w-3" />
            ) : (
              <Square className="h-2.5 w-2.5" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-rose-500/80 hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
