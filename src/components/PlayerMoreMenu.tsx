import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  Clapperboard,
  Disc3,
  Download,
  FileText,
  Heart,
  Image as ImageIcon,
  Info,
  ListMusic,
  ListPlus,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Radio,
  Share2,
  Sliders,
  Sparkles,
  User,
} from 'lucide-react';
import { saveTrackPictureCard } from '../lib/format';
import { useT } from '../lib/i18n';
import { OVERGLOW_EASE } from '../lib/motion';
import { powerManager } from '../lib/powerManager';
import { api, isTauriEnv } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';
import { FluidPopover } from './ui/FluidPopover';

export interface PlayerMoreMenuProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  onClose: () => void;
}

type MoreSubmenuId = 'song' | 'audio' | 'sleep' | 'playlist';

interface MenuLayout {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  openUpwards: boolean;
  alignRight: boolean;
}

interface SubmenuLayout {
  top: number;
  height: number;
  flipRight: boolean;
}

const SLEEP_OPTIONS: { labelKey: string; minutes: number | null; endOfTrack?: boolean }[] = [
  { labelKey: 'player.sleep5m', minutes: 5 },
  { labelKey: 'player.sleep10m', minutes: 10 },
  { labelKey: 'player.sleep15m', minutes: 15 },
  { labelKey: 'player.sleep30m', minutes: 30 },
  { labelKey: 'player.sleep45m', minutes: 45 },
  { labelKey: 'player.sleep1h', minutes: 60 },
  { labelKey: 'player.endOfTrack', minutes: null, endOfTrack: true },
  { labelKey: 'player.turnOff', minutes: null },
];

export const PlayerMoreMenu: React.FC<PlayerMoreMenuProps> = ({
  open,
  anchorEl,
  onClose,
}) => {
  const { t, rtl } = useT();

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const audioFx = usePlayerStore((s) => s.audioFx);
  const audioOutputDeviceId = usePlayerStore((s) => s.audioOutputDeviceId);
  const miniplayerOpen = usePlayerStore((s) => s.miniplayerOpen);
  const isFullscreen = usePlayerStore((s) => s.isFullscreen);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const setSettingsTab = usePlayerStore((s) => s.setSettingsTab);
  const toggleRightPanelTab = usePlayerStore((s) => s.toggleRightPanelTab);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);
  const setSleepTimerEndOfTrack = usePlayerStore((s) => s.setSleepTimerEndOfTrack);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);
  const toggleFullscreen = usePlayerStore((s) => s.toggleFullscreen);
  const playNext = usePlayerStore((s) => s.playNext);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const addTrackToPlaylist = usePlayerStore((s) => s.addTrackToPlaylist);
  const setAudioFx = usePlayerStore((s) => s.setAudioFx);
  const setAudioOutputDevice = usePlayerStore((s) => s.setAudioOutputDevice);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);
  const downloadTrack = usePlayerStore((s) => s.downloadTrack);
  const startTrackRadio = usePlayerStore((s) => s.startTrackRadio);
  const setCreditsTrack = usePlayerStore((s) => s.setCreditsTrack);
  const showToast = usePlayerStore((s) => s.showToast);

  const systemReduceMotion = useReducedMotion();
  const prefReduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const reduceMotion = Boolean(systemReduceMotion || prefReduceMotion);

  const [menuPos, setMenuPos] = useState<MenuLayout | null>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<MoreSubmenuId | null>(null);
  const [submenuAnchorY, setSubmenuAnchorY] = useState<number>(0);
  const [submenuBox, setSubmenuBox] = useState<SubmenuLayout | null>(null);
  const [audioOutputs, setAudioOutputs] = useState<{ deviceId: string; label: string }[]>([]);
  const [sleepRemaining, setSleepRemaining] = useState('');
  const [savingPicture, setSavingPicture] = useState(false);

  const portalRootRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const submenuContentRef = useRef<HTMLDivElement | null>(null);
  const submenuCloseTimerRef = useRef<number | null>(null);
  const submenuOpenTimerRef = useRef<number | null>(null);

  const clearSubmenuCloseTimer = useCallback(() => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
    if (submenuOpenTimerRef.current !== null) {
      window.clearTimeout(submenuOpenTimerRef.current);
      submenuOpenTimerRef.current = null;
    }
  }, []);

  const scheduleSubmenuClose = useCallback(() => {
    clearSubmenuCloseTimer();
    submenuCloseTimerRef.current = window.setTimeout(() => {
      setActiveSubmenu(null);
      setSubmenuBox(null);
      submenuCloseTimerRef.current = null;
    }, 180);
  }, [clearSubmenuCloseTimer]);

  const loadAudioOutputs = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId || 'default',
          label:
            d.label ||
            (d.deviceId === 'default'
              ? t('player.defaultOutput')
              : t('player.outputN', { n: idx + 1 })),
        }));
      setAudioOutputs(outputs);
    } catch {
      setAudioOutputs([]);
    }
  }, [t]);

  const openSubmenuAtRow = useCallback(
    (id: MoreSubmenuId, rowEl: HTMLElement | null, immediate = false) => {
      clearSubmenuCloseTimer();
      const anchorY =
        rowEl && moreMenuRef.current
          ? rowEl.getBoundingClientRect().top - moreMenuRef.current.getBoundingClientRect().top
          : null;
      const commit = () => {
        if (anchorY !== null) setSubmenuAnchorY(anchorY);
        setActiveSubmenu(id);
        if (id === 'audio') {
          void loadAudioOutputs();
        }
      };
      if (immediate) {
        commit();
      } else {
        submenuOpenTimerRef.current = window.setTimeout(() => {
          submenuOpenTimerRef.current = null;
          commit();
        }, 100);
      }
    },
    [clearSubmenuCloseTimer, loadAudioOutputs]
  );

  useEffect(() => {
    return () => clearSubmenuCloseTimer();
  }, [clearSubmenuCloseTimer]);

  // Reset submenu state when menu closes, load audio devices when opening
  useEffect(() => {
    if (!open) {
      clearSubmenuCloseTimer();
      setActiveSubmenu(null);
      setSubmenuBox(null);
      return;
    }
    void loadAudioOutputs();
  }, [open, clearSubmenuCloseTimer, loadAudioOutputs]);

  // Compute and track viewport-clamped anchor position
  const updateMenuPosition = useCallback(() => {
    if (!anchorEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const width = Math.min(248, Math.max(180, vw - margin * 2));

    const preferredLeft = rtl ? rect.left : rect.right - width;
    const left = Math.max(margin, Math.min(vw - width - margin, preferredLeft));
    const alignRight = left + width / 2 > vw / 2;

    const spaceAbove = rect.top - 8 - margin;
    const spaceBelow = vh - (rect.bottom + 8) - margin;
    const openUpwards = spaceAbove >= 260 || spaceAbove > spaceBelow;

    if (openUpwards) {
      const bottom = Math.max(margin, vh - (rect.top - 8));
      const maxHeight = Math.min(460, Math.max(140, spaceAbove));
      setMenuPos({ left, width, bottom, maxHeight, openUpwards: true, alignRight });
    } else {
      const top = Math.max(margin, Math.min(vh - margin - 140, rect.bottom + 8));
      const maxHeight = Math.min(460, Math.max(140, spaceBelow));
      setMenuPos({ left, width, top, maxHeight, openUpwards: false, alignRight });
    }
  }, [anchorEl, rtl]);

  useLayoutEffect(() => {
    if (!open || !anchorEl) return;
    updateMenuPosition();
    const onViewportChange = () => updateMenuPosition();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, { capture: true });
    };
  }, [open, anchorEl, updateMenuPosition]);

  // Outside click + Escape handling
  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (portalRootRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, anchorEl, onClose]);

  // Measure active submenu content and compute viewport-clamped top + flip side + morph height
  useLayoutEffect(() => {
    if (!open || !activeSubmenu) {
      setSubmenuBox(null);
      return;
    }
    const contentEl = submenuContentRef.current;
    const menuEl = moreMenuRef.current;
    if (!contentEl || !menuEl) return;

    const recompute = () => {
      const menuRect = menuEl.getBoundingClientRect();
      const vh = window.innerHeight;
      const margin = 12;
      const maxH = Math.min(440, Math.max(120, vh - margin * 2));
      const rawH = Math.ceil(contentEl.scrollHeight + 14);
      const height = Math.min(rawH, maxH);

      const minTop = margin - menuRect.top;
      const maxTop = vh - margin - height - menuRect.top;
      const desiredTop = submenuAnchorY - 6;
      const top = Math.max(minTop, Math.min(maxTop, desiredTop));
      const flipRight = menuRect.left - 242 < margin;
      setSubmenuBox({ top, height, flipRight });
    };

    recompute();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(recompute);
    ro.observe(contentEl);
    return () => ro.disconnect();
  }, [open, activeSubmenu, submenuAnchorY, audioOutputs.length, playlists.length, menuPos]);

  useEffect(() => {
    if (!sleepTimerEndsAt) {
      setSleepRemaining('');
      return;
    }
    const update = () => {
      const remSec = Math.max(0, Math.ceil((sleepTimerEndsAt - Date.now()) / 1000));
      const m = Math.floor(remSec / 60);
      const s = remSec % 60;
      setSleepRemaining(`${m}:${String(s).padStart(2, '0')}`);
    };
    if (!open) return;
    update();
    let id: number | null = !powerManager.isSleeping()
      ? window.setInterval(update, 1000)
      : null;
    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (id !== null) {
          window.clearInterval(id);
          id = null;
        }
      } else {
        update();
        if (id === null) {
          id = window.setInterval(update, 1000);
        }
      }
    });
    return () => {
      if (id !== null) window.clearInterval(id);
      unsubPower();
    };
  }, [sleepTimerEndsAt, open]);

  const handleGoToArtist = async (artistRaw?: string | null) => {
    const primary = (artistRaw || currentTrack?.artist || '').split(',')[0].trim();
    if (!primary) return;
    if (isTauriEnv()) {
      try {
        const res = await api.spotifySearchAll(primary, 'artists');
        const uri =
          res.artists?.[0]?.uri ||
          (res.top_result?.kind === 'artist' ? res.top_result.uri : null);
        if (uri) {
          await openSpotifyArtist(uri);
          return;
        }
      } catch {
        // fallback to search view
      }
    }
    navigateToSearch(primary);
  };

  const handleCopyShareLink = async () => {
    if (!currentTrack) return;
    let text = `${currentTrack.artist} - ${currentTrack.title}`;
    if (currentTrack.spotify_id) {
      text = `https://open.spotify.com/track/${currentTrack.spotify_id}`;
    } else if (currentTrack.ytm_video_id) {
      text = `https://music.youtube.com/watch?v=${currentTrack.ytm_video_id}`;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast(t('player.copiedLink'), 'success');
    } catch {
      showToast(t('player.copyFailed'), 'error');
    }
  };

  const handleSaveAsPicture = async () => {
    if (!currentTrack || savingPicture) return;
    setSavingPicture(true);
    try {
      await saveTrackPictureCard(currentTrack, proxyPort, accentColor);
      showToast(t('player.savedTrackCard'), 'success');
    } catch (err) {
      showToast(
        `${t('player.saveTrackCardFailed')}: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setSavingPicture(false);
    }
  };

  if (typeof document === 'undefined') return null;

  const isFav = currentTrack ? favorites.some((f) => f.id === currentTrack.id) : false;
  const userPlaylists = playlists.filter((p) => p.source === 'local' || p.source === 'spotify');
  const flipSubmenuRight =
    submenuBox?.flipRight ??
    (menuPos ? menuPos.left - 242 < 12 : false);
  const menuOrigin = menuPos
    ? `${menuPos.openUpwards ? 'bottom' : 'top'} ${menuPos.alignRight ? 'right' : 'left'}`
    : 'bottom right';

  return createPortal(
    <div
      ref={portalRootRef}
      dir={rtl ? 'rtl' : 'ltr'}
      className={`fixed z-[80] ${open ? 'pointer-events-auto' : 'pointer-events-none'}`}
      style={
        menuPos
          ? {
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              ...(menuPos.openUpwards
                ? { bottom: `${menuPos.bottom}px` }
                : { top: `${menuPos.top}px` }),
            }
          : { display: 'none' }
      }
    >
      <FluidPopover
        open={open && Boolean(menuPos)}
        origin={menuOrigin}
        offset={{ y: menuPos?.openUpwards ? 8 : -8 }}
        onMouseLeave={scheduleSubmenuClose}
        className="relative w-full"
      >
        {/* Primary frosted-glass Overglow context menu */}
        <div
          ref={moreMenuRef}
          className="glass-menu overflow-hidden rounded-[16px] text-xs text-white"
        >
          <div
            style={{ maxHeight: menuPos ? `${menuPos.maxHeight}px` : undefined }}
            className="aether-scroll overflow-y-auto p-1.5"
          >
          {/* Song options > */}
          <button
            type="button"
            onMouseEnter={(e) => openSubmenuAtRow('song', e.currentTarget)}
            onClick={(e) => openSubmenuAtRow('song', e.currentTarget, true)}
            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start transition-colors ${
              activeSubmenu === 'song'
                ? 'bg-white/[0.14] text-white'
                : 'text-white/85 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 font-medium">
              <Disc3 className="h-3.5 w-3.5 shrink-0 text-white/65" />
              <span>{t('player.song')}</span>
            </span>
            <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-white/45 ${rtl ? 'rotate-180' : ''}`} />
          </button>

          {/* Add to playlist > */}
          <button
            type="button"
            disabled={!currentTrack}
            onMouseEnter={(e) => {
              if (currentTrack) openSubmenuAtRow('playlist', e.currentTarget);
            }}
            onClick={(e) => {
              if (currentTrack) openSubmenuAtRow('playlist', e.currentTarget, true);
            }}
            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start transition-colors disabled:opacity-35 ${
              activeSubmenu === 'playlist'
                ? 'bg-white/[0.14] text-white'
                : 'text-white/85 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 font-medium">
              <Plus className="h-3.5 w-3.5 shrink-0 text-white/65" />
              <span>{t('player.addToPlaylist')}</span>
            </span>
            <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-white/45 ${rtl ? 'rotate-180' : ''}`} />
          </button>

          {/* Sleep timer > */}
          <button
            type="button"
            onMouseEnter={(e) => openSubmenuAtRow('sleep', e.currentTarget)}
            onClick={(e) => openSubmenuAtRow('sleep', e.currentTarget, true)}
            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start transition-colors ${
              activeSubmenu === 'sleep'
                ? 'bg-white/[0.14] text-white'
                : 'text-white/85 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 font-medium">
              <Moon
                className={`h-3.5 w-3.5 shrink-0 ${
                  sleepTimerMode !== 'off' ? 'text-indigo-300' : 'text-white/65'
                }`}
              />
              <span>{t('player.sleepTimer')}</span>
            </span>
            <span className="flex items-center gap-1">
              {(sleepRemaining || sleepTimerMode === 'end_of_track') && (
                <span className="font-mono text-[10px] font-semibold text-indigo-200">
                  {sleepTimerMode === 'end_of_track' ? t('player.sleepEndBadge') : sleepRemaining}
                </span>
              )}
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-white/45 ${rtl ? 'rotate-180' : ''}`} />
            </span>
          </button>

          {/* Audio output > */}
          <button
            type="button"
            onMouseEnter={(e) => openSubmenuAtRow('audio', e.currentTarget)}
            onClick={(e) => openSubmenuAtRow('audio', e.currentTarget, true)}
            className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start transition-colors ${
              activeSubmenu === 'audio'
                ? 'bg-white/[0.14] text-white'
                : 'text-white/85 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2.5 font-medium">
              <Radio className="h-3.5 w-3.5 shrink-0 text-white/65" />
              <span>{t('player.audioOutput')}</span>
            </span>
            <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-white/45 ${rtl ? 'rotate-180' : ''}`} />
          </button>

          <div className="my-1 h-px bg-white/10" />

          <button
            type="button"
            onMouseEnter={scheduleSubmenuClose}
            onClick={() => {
              toggleRightPanelTab('details');
              onClose();
            }}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start text-white/85 hover:bg-white/[0.12] hover:text-white"
          >
            <span className="flex items-center gap-2.5 font-medium">
              <Info className="h-3.5 w-3.5 shrink-0 text-white/65" />
              <span>{t('player.songDetails')}</span>
            </span>
          </button>

          <button
            type="button"
            onMouseEnter={scheduleSubmenuClose}
            onClick={() => {
              setActiveView('settings');
              setSettingsTab('equalizer');
              onClose();
            }}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start text-white/85 hover:bg-white/[0.12] hover:text-white"
          >
            <span className="flex items-center gap-2.5 font-medium">
              <Sliders className="h-3.5 w-3.5 shrink-0 text-white/65" />
              <span>{t('player.equalizer')}</span>
            </span>
          </button>

          {/* 8D sound quick toggle */}
          <button
            type="button"
            onMouseEnter={scheduleSubmenuClose}
            onClick={() => {
              setAudioFx(audioFx === '8d' ? 'none' : '8d');
              onClose();
            }}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start text-white/85 hover:bg-white/[0.12] hover:text-white"
          >
            <span className="flex items-center gap-2.5 font-medium">
              <Sparkles
                className={`h-3.5 w-3.5 shrink-0 ${
                  audioFx === '8d' ? 'text-[var(--aether-accent)]' : 'text-white/65'
                }`}
              />
              <span>{t('player.eightDSound')}</span>
            </span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                audioFx === '8d'
                  ? 'bg-[var(--aether-accent)]/25 text-[var(--aether-accent)]'
                  : 'bg-white/10 text-white/45'
              }`}
            >
              {audioFx === '8d' ? t('player.on') : t('player.off')}
            </span>
          </button>

          <div className="my-1 h-px bg-white/10" />

          <button
            type="button"
            disabled={!currentTrack}
            onMouseEnter={scheduleSubmenuClose}
            onClick={() => {
              if (currentTrack) setCinemaOpen(true);
              onClose();
            }}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
          >
            <span className="flex items-center gap-2.5 font-medium">
              <Clapperboard className="h-3.5 w-3.5 shrink-0 text-white/65" />
              <span>{t('player.cinemaMode')}</span>
            </span>
            <span className="font-mono text-[10px] text-white/40">C</span>
          </button>

          <button
            type="button"
            onMouseEnter={scheduleSubmenuClose}
            onClick={() => {
              void toggleMiniplayer();
              onClose();
            }}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start text-white/85 hover:bg-white/[0.12] hover:text-white"
          >
            <span className="flex items-center gap-2.5 font-medium">
              <PictureInPicture2
                className={`h-3.5 w-3.5 shrink-0 ${
                  miniplayerOpen ? 'text-[var(--aether-accent)]' : 'text-white/65'
                }`}
              />
              <span>{t('player.miniPlayer')}</span>
            </span>
            <span className="font-mono text-[10px] text-white/40">Ctrl+Shift+M</span>
          </button>

          <button
            type="button"
            onMouseEnter={scheduleSubmenuClose}
            onClick={() => {
              void toggleFullscreen();
              onClose();
            }}
            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-start text-white/85 hover:bg-white/[0.12] hover:text-white"
          >
            <span className="flex items-center gap-2.5 font-medium">
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5 shrink-0 text-[var(--aether-accent)]" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5 shrink-0 text-white/65" />
              )}
              <span>
                {isFullscreen ? t('player.exitFullScreen') : t('player.fullScreen')}
              </span>
            </span>
            <span className="font-mono text-[10px] text-white/40">F11</span>
          </button>
          </div>
        </div>

        {/* Nested frosted-glass submenu container (emerges left, or flips right near left edge) */}
        <FluidPopover
          open={Boolean(activeSubmenu)}
          variant="submenu"
          origin={flipSubmenuRight ? 'left center' : 'right center'}
          onMouseEnter={clearSubmenuCloseTimer}
          onMouseLeave={scheduleSubmenuClose}
          style={{
            top: submenuBox ? `${submenuBox.top}px` : `${Math.max(0, submenuAnchorY - 6)}px`,
            ...(flipSubmenuRight
              ? { left: 'calc(100% + 10px)' }
              : { right: 'calc(100% + 10px)' }),
          }}
          className="glass-menu absolute z-[81] w-[232px] max-h-[min(440px,calc(100vh-24px))] overflow-hidden rounded-[16px] text-xs text-white transition-[top] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
        >
          <div className="aether-scroll max-h-[min(426px,calc(100vh-38px))] overflow-y-auto p-1.5">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                ref={submenuContentRef}
                key={activeSubmenu ?? 'none'}
                initial={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: flipSubmenuRight ? -4 : 4 }
                }
                animate={reduceMotion ? { opacity: 1 } : { opacity: 1, x: 0 }}
                exit={
                  reduceMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: flipSubmenuRight ? 4 : -4 }
                }
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { delay: 0.05, duration: 0.15, ease: OVERGLOW_EASE }
                }
                className="space-y-0.5"
              >
                {activeSubmenu === 'song' && (
                  <>
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                      {t('player.songOptions')}
                    </div>
                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        void togglePlay();
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      {isPlaying ? (
                        <Pause className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      ) : (
                        <Play className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      )}
                      <span>{isPlaying ? t('player.pause') : t('player.play')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        if (currentTrack) playNext(currentTrack);
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <ListPlus className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.playNext')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        if (currentTrack) void toggleFavorite(currentTrack);
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <Heart
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isFav ? 'fill-rose-400 text-rose-400' : 'text-white/65'
                        }`}
                      />
                      <span>{isFav ? t('player.unlike') : t('player.like')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        if (currentTrack) addToQueue(currentTrack);
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <ListMusic className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.addToQueue')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        if (currentTrack) setSwapSourceTrack(currentTrack);
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.swapAudioSource')}</span>
                    </button>

                    <div className="my-1 h-px bg-white/10" />

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        if (currentTrack) void startTrackRadio(currentTrack);
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <Radio className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.trackRadio')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        if (currentTrack) setCreditsTrack(currentTrack);
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.trackCredits')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        if (currentTrack) void downloadTrack(currentTrack);
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <Download className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.downloadTrack')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        void handleGoToArtist(currentTrack?.artist);
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <User className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.goToArtist')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onClick={() => {
                        void handleCopyShareLink();
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <Share2 className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.copyShareLink')}</span>
                    </button>

                    <button
                      type="button"
                      disabled={!currentTrack || savingPicture}
                      onClick={() => {
                        void handleSaveAsPicture();
                        onClose();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <ImageIcon className="h-3.5 w-3.5 shrink-0 text-white/65" />
                      <span>{t('player.saveTrackCard')}</span>
                    </button>
                  </>
                )}

                {activeSubmenu === 'playlist' && (
                  <>
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                      {t('player.addToPlaylist')}
                    </div>
                    {!currentTrack || userPlaylists.length === 0 ? (
                      <div className="px-2.5 py-2 text-[11px] text-white/45">
                        {t('player.noPlaylistsYet')}
                      </div>
                    ) : (
                      userPlaylists.map((pl) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => {
                            void addTrackToPlaylist(pl.id, currentTrack);
                            onClose();
                          }}
                          className="block w-full truncate rounded-xl px-2.5 py-1.5 text-start text-[11.5px] text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          {pl.name}
                        </button>
                      ))
                    )}
                  </>
                )}

                {activeSubmenu === 'sleep' && (
                  <>
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                      {t('player.sleepTimer')}
                    </div>
                    {SLEEP_OPTIONS.map((opt) => {
                      const isActiveOpt =
                        (opt.endOfTrack && sleepTimerMode === 'end_of_track') ||
                        (!opt.endOfTrack && opt.minutes === null && sleepTimerMode === 'off');
                      return (
                        <button
                          key={opt.labelKey}
                          type="button"
                          onClick={() => {
                            if (opt.endOfTrack) {
                              setSleepTimerEndOfTrack();
                            } else {
                              setSleepTimer(opt.minutes);
                            }
                            onClose();
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-start text-[11.5px] text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <span>{t(opt.labelKey)}</span>
                          {isActiveOpt && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--aether-accent)]" />
                          )}
                        </button>
                      );
                    })}
                  </>
                )}

                {activeSubmenu === 'audio' && (
                  <>
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                      {t('player.outputDevice')}
                    </div>
                    {(audioOutputs.length > 0
                      ? audioOutputs
                      : [{ deviceId: 'default', label: t('player.defaultOutput') }]
                    ).map((dev) => {
                      const selected = audioOutputDeviceId === dev.deviceId;
                      return (
                        <button
                          key={dev.deviceId}
                          type="button"
                          onClick={() => {
                            void setAudioOutputDevice(dev.deviceId);
                            onClose();
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <span className="truncate">{dev.label}</span>
                          {selected && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--aether-accent)]" />
                          )}
                        </button>
                      );
                    })}
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </FluidPopover>
      </FluidPopover>
    </div>,
    document.body
  );
};
