import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Calendar,
  Check,
  ChevronRight,
  Clapperboard,
  Disc3,
  Download,
  FileText,
  Gauge,
  Heart,
  Image as ImageIcon,
  Info,
  ListMusic,
  ListPlus,
  Loader2,
  Maximize2,
  Mic2,
  Minimize2,
  Moon,
  MoreHorizontal,
  Music,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  RotateCcw,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  User,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import {
  formatReleaseDate,
  getThumbnailUrl,
  saveTrackPictureCard,
} from '../lib/format';
import { MUSIC_VIBE_PRESETS } from '../lib/vibes';
import { usePlayerStore } from '../store/playerStore';
import { LoopySeekbar } from './LoopySeekbar';

const SLEEP_OPTIONS: { label: string; minutes: number | null; endOfTrack?: boolean }[] = [
  { label: '5 minutes', minutes: 5 },
  { label: '10 minutes', minutes: 10 },
  { label: '15 minutes', minutes: 15 },
  { label: '30 minutes', minutes: 30 },
  { label: '45 minutes', minutes: 45 },
  { label: '1 hour', minutes: 60 },
  { label: 'End of track', minutes: null, endOfTrack: true },
  { label: 'Turn off', minutes: null },
];

function splitArtistSegments(
  raw: string
): Array<{ text: string; isArtist: boolean }> {
  if (!raw) return [];
  const regex = /(\s*,\s*|\s+&\s+|\s+(?:feat\.|ft\.)\s+)/gi;
  const parts: Array<{ text: string; isArtist: boolean }> = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const artistPart = raw.slice(lastIdx, match.index).trim();
    if (artistPart) parts.push({ text: artistPart, isArtist: true });
    parts.push({ text: match[0], isArtist: false });
    lastIdx = match.index + match[0].length;
  }
  const tail = raw.slice(lastIdx).trim();
  if (tail) parts.push({ text: tail, isArtist: true });
  return parts.length > 0 ? parts : [{ text: raw.trim(), isArtist: true }];
}

export const PlayerBar: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLoadingStream = usePlayerStore((s) => s.isLoadingStream);
  const streamError = usePlayerStore((s) => s.streamError);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const preservesPitch = usePlayerStore((s) => s.preservesPitch);
  const vibePreset = usePlayerStore((s) => s.vibePreset);
  const audioFx = usePlayerStore((s) => s.audioFx);
  const audioOutputDeviceId = usePlayerStore((s) => s.audioOutputDeviceId);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const rightOpen = usePlayerStore((s) => s.rightOpen);
  const rightTab = usePlayerStore((s) => s.rightTab);
  const activeView = usePlayerStore((s) => s.activeView);
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);
  const miniplayerOpen = usePlayerStore((s) => s.miniplayerOpen);
  const isFullscreen = usePlayerStore((s) => s.isFullscreen);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const loopy = usePlayerStore((s) => s.loopy);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const trackAnalysis = usePlayerStore((s) => s.trackAnalysis);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const setPreservesPitch = usePlayerStore((s) => s.setPreservesPitch);
  const resetPlaybackSpeed = usePlayerStore((s) => s.resetPlaybackSpeed);
  const applyMusicVibe = usePlayerStore((s) => s.applyMusicVibe);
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

  type MoreSubmenuId = 'song' | 'audio' | 'sleep' | 'playlist';

  const [speedOpen, setSpeedOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [activeSubmenu, setActiveSubmenu] = useState<MoreSubmenuId | null>(null);
  const [submenuAnchorY, setSubmenuAnchorY] = useState<number>(0);
  const [submenuBox, setSubmenuBox] = useState<{ top: number; height: number } | null>(null);
  const [audioOutputs, setAudioOutputs] = useState<{ deviceId: string; label: string }[]>([]);
  const [sleepRemaining, setSleepRemaining] = useState('');
  const [loopyExpanded, setLoopyExpanded] = useState(false);
  const [savingPicture, setSavingPicture] = useState(false);
  const [volHover, setVolHover] = useState(false);
  const [volDragging, setVolDragging] = useState(false);

  const speedWrapRef = useRef<HTMLDivElement | null>(null);
  const moreWrapRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const submenuContentRef = useRef<HTMLDivElement | null>(null);
  const submenuCloseTimerRef = useRef<number | null>(null);
  const volTrackRef = useRef<HTMLDivElement | null>(null);

  const clearSubmenuCloseTimer = useCallback(() => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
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

  const openSubmenuAtRow = useCallback(
    (id: MoreSubmenuId, rowEl: HTMLElement | null) => {
      clearSubmenuCloseTimer();
      if (rowEl && moreMenuRef.current) {
        const menuRect = moreMenuRef.current.getBoundingClientRect();
        const rowRect = rowEl.getBoundingClientRect();
        setSubmenuAnchorY(rowRect.top - menuRect.top);
      }
      setActiveSubmenu(id);
      if (id === 'audio') {
        void loadAudioOutputs();
      }
    },
    [clearSubmenuCloseTimer]
  );

  useEffect(() => {
    return () => clearSubmenuCloseTimer();
  }, [clearSubmenuCloseTimer]);

  useEffect(() => {
    if (!speedOpen && !moreOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (speedOpen && speedWrapRef.current && target && !speedWrapRef.current.contains(target)) {
        setSpeedOpen(false);
      }
      if (moreOpen && moreWrapRef.current && target && !moreWrapRef.current.contains(target)) {
        clearSubmenuCloseTimer();
        setMoreOpen(false);
        setActiveSubmenu(null);
        setSubmenuBox(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [speedOpen, moreOpen, clearSubmenuCloseTimer]);

  // Measure active submenu content and compute viewport-clamped top + smooth morphing height
  useLayoutEffect(() => {
    if (!moreOpen || !activeSubmenu) {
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
      // 12px accounts for p-1.5 (6px top + 6px bottom) + 2px border
      const rawH = Math.ceil(contentEl.scrollHeight + 14);
      const height = Math.min(rawH, maxH);

      const minTop = margin - menuRect.top;
      const maxTop = vh - margin - height - menuRect.top;
      const desiredTop = submenuAnchorY - 6;
      const top = Math.max(minTop, Math.min(maxTop, desiredTop));
      setSubmenuBox({ top, height });
    };

    recompute();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(recompute);
    ro.observe(contentEl);
    return () => ro.disconnect();
  }, [moreOpen, activeSubmenu, submenuAnchorY, audioOutputs.length, playlists.length]);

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
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerEndsAt]);

  const loadAudioOutputs = async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId || 'default',
          label: d.label || (d.deviceId === 'default' ? 'System Default' : `Speaker ${idx + 1}`),
        }));
      setAudioOutputs(outputs);
    } catch {
      setAudioOutputs([]);
    }
  };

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
      showToast('Copied track link to clipboard', 'success');
    } catch {
      showToast('Could not copy to clipboard', 'error');
    }
  };

  const handleSaveAsPicture = async () => {
    if (!currentTrack || savingPicture) return;
    setSavingPicture(true);
    try {
      await saveTrackPictureCard(currentTrack, proxyPort, accentColor);
      showToast('Saved track card image (.png)', 'success');
    } catch (err) {
      showToast(
        `Could not save track card: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setSavingPicture(false);
    }
  };

  const isFav = currentTrack ? favorites.some((f) => f.id === currentTrack.id) : false;
  const artUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'thumb', artworkQuality);
  const releaseLabel = formatReleaseDate(currentTrack?.release_date);
  const currentAnalysis = currentTrack ? trackAnalysis[currentTrack.id] ?? null : null;
  const bpmKeyLabel = currentAnalysis
    ? [
        currentAnalysis.bpm ? `${Math.round(currentAnalysis.bpm)} BPM` : null,
        currentAnalysis.camelotKey || null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const artistSegments = currentTrack ? splitArtistSegments(currentTrack.artist) : [];
  const activeVibe = vibePreset
    ? MUSIC_VIBE_PRESETS.find((p) => p.id === vibePreset) ?? null
    : null;
  const isVibeOrSpeedModified =
    (vibePreset !== null && vibePreset !== 'normal') ||
    Math.abs(playbackRate - 1) > 0.005 ||
    !preservesPitch ||
    audioFx !== 'none';

  const speedPillLabel =
    activeVibe && activeVibe.id !== 'normal'
      ? activeVibe.shortLabel
      : Math.abs(playbackRate - 1) < 0.005
        ? '1x'
        : `${playbackRate.toFixed(2).replace(/0$/, '')}x`;

  const userPlaylists = playlists.filter((p) => p.source === 'local' || p.source === 'spotify');

  const VolumeIcon =
    muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <footer className="relative z-30 shrink-0 overflow-visible">
      {/* Stream error quick recovery strip */}
      {streamError && currentTrack && (
        <div className="mb-1.5 flex items-center justify-between rounded-2xl border border-rose-400/35 bg-rose-950/80 px-3.5 py-1.5 text-xs text-rose-100 backdrop-blur-xl animate-fade-up">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span className="truncate">{streamError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSwapSourceTrack(currentTrack)}
            className="ml-3 shrink-0 rounded-full border border-rose-300/40 bg-rose-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-500/50 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96]"
          >
            Swap Audio Source
          </button>
        </div>
      )}

      <div className="glass-dock @container overflow-visible rounded-[var(--radius,26px)] px-2.5 @[820px]:px-4 py-2">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(210px,360px)_minmax(0,1fr)] items-center gap-2 @[820px]:gap-3 overflow-visible">
          {/* LEFT: Now Playing Info */}
          <div className="flex min-w-0 items-center gap-2 @[820px]:gap-3 overflow-visible py-0.5 pl-0.5">
            <button
              type="button"
              onClick={() => setActiveView(activeView === 'expanded' ? 'home' : 'expanded')}
              className={`group relative h-10 w-10 @[760px]:h-12 @[760px]:w-12 @[900px]:h-14 @[900px]:w-14 shrink-0 overflow-hidden rounded-xl border bg-white/[0.06] shadow-lg transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.04] active:scale-[0.96] ${
                activeView === 'expanded'
                  ? 'border-[var(--aether-accent)] ring-2 ring-[var(--aether-accent)]/40'
                  : 'border-white/15'
              }`}
              title={
                activeView === 'expanded'
                  ? 'Close Expanded Player'
                  : 'Open Expanded Player'
              }
            >
              {artUrl ? (
                <img
                  src={artUrl}
                  alt={currentTrack?.title || 'Artwork'}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-white/30">
                  <Music className="h-6 w-6" />
                </div>
              )}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                {activeView === 'expanded' ? (
                  <Minimize2 className="h-4 w-4 text-white" />
                ) : (
                  <Maximize2 className="h-4 w-4 text-white" />
                )}
              </div>
              {isPlaying && (
                <div
                  className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/25"
                  style={{
                    boxShadow:
                      'inset 0 0 18px color-mix(in srgb, var(--aether-accent) 35%, transparent)',
                  }}
                />
              )}
            </button>

            <div className="min-w-0 flex-1">
              {currentTrack ? (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveView('lyrics')}
                      className="truncate text-[13px] @[820px]:text-[13.5px] font-semibold text-white hover:underline text-left"
                    >
                      {currentTrack.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleFavorite(currentTrack)}
                      title={isFav ? 'Remove from Liked Songs (F)' : 'Save to Liked Songs (F)'}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] ${
                        isFav ? 'text-rose-400' : 'text-white/55 hover:text-white'
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-400' : ''}`} />
                    </button>
                  </div>
                  <div className="block max-w-full truncate text-left text-[11.5px] @[820px]:text-xs text-white/60">
                    {artistSegments.map((seg, idx) =>
                      seg.isArtist ? (
                        <button
                          key={`${seg.text}-${idx}`}
                          type="button"
                          onClick={() => void handleGoToArtist(seg.text)}
                          title={`Open artist: ${seg.text}`}
                          className="inline cursor-pointer hover:text-white hover:underline transition-colors"
                        >
                          {seg.text}
                        </button>
                      ) : (
                        <span key={`sep-${idx}`} className="text-white/45">
                          {seg.text}
                        </span>
                      )
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 min-w-0 text-[10.5px] text-white/45">
                    {releaseLabel && (
                      <span
                        title={`Released ${releaseLabel}`}
                        className="hidden @[720px]:inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-full bg-white/[0.06] border border-white/[0.09] px-2 py-0.5 text-[10px] font-medium text-white/75"
                      >
                        <Calendar className="h-2.5 w-2.5 shrink-0 text-[var(--aether-secondary)]" />
                        <span>{releaseLabel}</span>
                      </span>
                    )}
                    {bpmKeyLabel && (
                      <span
                        title={
                          currentAnalysis?.musicalKey
                            ? `${bpmKeyLabel} (${currentAnalysis.musicalKey})`
                            : bpmKeyLabel
                        }
                        className="hidden @[760px]:inline-flex items-center whitespace-nowrap shrink-0 rounded-full bg-white/[0.06] border border-white/[0.09] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-white/80 tabular-nums"
                      >
                        {bpmKeyLabel}
                      </span>
                    )}
                    {loopy?.loop_enabled && (
                      <span className="inline-flex items-center whitespace-nowrap shrink-0 rounded-full bg-violet-500/25 border border-violet-400/40 px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-200">
                        Loopy ON
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-xs text-white/45">
                  <div className="font-medium text-white/65 truncate">Ready to play</div>
                  <div className="truncate">Pick a song or paste a Spotify URL</div>
                </div>
              )}
            </div>

          </div>

          {/* CENTER: Transport Controls + Loopy Seekbar */}
          <div className="flex w-full min-w-0 flex-col items-center gap-1 overflow-visible">
            <div className="flex items-center gap-1 @[820px]:gap-2 overflow-visible py-0.5">
              <button
                type="button"
                onClick={toggleShuffle}
                title="Shuffle (S)"
                className={`flex h-6 w-6 @[760px]:h-7 @[760px]:w-7 items-center justify-center rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] ${
                  shuffle ? 'text-[var(--aether-secondary)]' : 'text-white/55 hover:text-white'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => void prevTrack()}
                disabled={!currentTrack}
                title="Previous Track (Shift+Left)"
                className="flex h-6 w-6 @[760px]:h-7 @[760px]:w-7 @[900px]:h-8 @[900px]:w-8 items-center justify-center rounded-full text-white/80 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] hover:text-white active:scale-[0.96] disabled:opacity-35 disabled:active:scale-100"
              >
                <SkipBack className="h-3.5 w-3.5 @[760px]:h-4 @[760px]:w-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => void togglePlay()}
                disabled={!currentTrack}
                title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                className="accent-glow-btn flex h-8 w-8 @[760px]:h-9 @[760px]:w-9 @[900px]:h-10 @[900px]:w-10 items-center justify-center rounded-full text-white transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] disabled:opacity-40 disabled:active:scale-100"
              >
                {isLoadingStream ? (
                  <Loader2 className="h-4 w-4 @[760px]:h-5 @[760px]:w-5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="h-4 w-4 @[760px]:h-5 @[760px]:w-5 fill-current" />
                ) : (
                  <Play className="h-4 w-4 @[760px]:h-5 @[760px]:w-5 fill-current translate-x-[1px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void nextTrack()}
                disabled={!currentTrack}
                title="Next Track (Shift+Right)"
                className="flex h-6 w-6 @[760px]:h-7 @[760px]:w-7 @[900px]:h-8 @[900px]:w-8 items-center justify-center rounded-full text-white/80 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] hover:text-white active:scale-[0.96] disabled:opacity-35 disabled:active:scale-100"
              >
                <SkipForward className="h-3.5 w-3.5 @[760px]:h-4 @[760px]:w-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={cycleRepeatMode}
                title={`Repeat: ${repeatMode} (R)`}
                className={`relative flex h-6 w-6 @[760px]:h-7 @[760px]:w-7 items-center justify-center rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] ${
                  repeatMode !== 'off'
                    ? 'text-[var(--aether-secondary)]'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="h-3.5 w-3.5" />
                ) : (
                  <Repeat className="h-3.5 w-3.5" />
                )}
                {repeatMode !== 'off' && (
                  <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-[var(--aether-secondary)]" />
                )}
              </button>

              {currentTrack && (
                <button
                  type="button"
                  onClick={() => setLoopyExpanded((v) => !v)}
                  title="Toggle Loopy Loop A-B Bar"
                  className={`ml-0.5 whitespace-nowrap rounded-full border px-1.5 @[820px]:px-2 py-0.5 text-[9.5px] @[820px]:text-[10px] font-semibold transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] ${
                    loopyExpanded || loopy?.loop_enabled
                      ? 'border-violet-400/40 bg-violet-500/20 text-violet-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                      : 'border-white/10 bg-white/[0.04] text-white/50 hover:bg-white/[0.09] hover:text-white'
                  }`}
                >
                  Loopy
                </button>
              )}
            </div>

            <LoopySeekbar showLoopyControls={loopyExpanded} compact />
          </div>

          {/* RIGHT: Panel Toggles, Speed & Vibes, Volume, More Controls */}
          <div className="flex min-w-0 items-center justify-end gap-0.5 @[860px]:gap-1 overflow-visible py-0.5 pr-0.5">
            <button
              type="button"
              onClick={() => toggleRightPanelTab('lyrics')}
              title="Lyrics Panel (L)"
              className={`flex h-7 w-7 @[860px]:h-8 @[860px]:w-8 items-center justify-center rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] ${
                rightOpen && rightTab === 'lyrics'
                  ? 'bg-white/15 text-[var(--aether-accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <Mic2 className="h-3.5 w-3.5 @[860px]:h-4 @[860px]:w-4" />
            </button>

            <button
              type="button"
              onClick={() => toggleRightPanelTab('queue')}
              title="Queue Panel (Q)"
              className={`flex h-7 w-7 @[860px]:h-8 @[860px]:w-8 items-center justify-center rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] ${
                rightOpen && rightTab === 'queue'
                  ? 'bg-white/15 text-[var(--aether-accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <ListMusic className="h-3.5 w-3.5 @[860px]:h-4 @[860px]:w-4" />
            </button>

            <button
              type="button"
              onClick={() => toggleRightPanelTab('details')}
              title="Song details (D)"
              className={`flex h-7 w-7 @[860px]:h-8 @[860px]:w-8 items-center justify-center rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] ${
                rightOpen && rightTab === 'details'
                  ? 'bg-white/15 text-[var(--aether-accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <Info className="h-3.5 w-3.5 @[860px]:h-4 @[860px]:w-4" />
            </button>

            <button
              type="button"
              onClick={() => currentTrack && setCinemaOpen(true)}
              disabled={!currentTrack}
              title="Cinema Mode (C)"
              className={`flex h-7 w-7 @[860px]:h-8 @[860px]:w-8 items-center justify-center rounded-full transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] disabled:opacity-35 ${
                cinemaOpen
                  ? 'bg-white/15 text-[var(--aether-accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <Clapperboard className="h-3.5 w-3.5 @[860px]:h-4 @[860px]:w-4" />
            </button>

            {/* Speed & Music Vibes Control */}
            <div ref={speedWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setSpeedOpen((v) => !v);
                  setMoreOpen(false);
                }}
                title={`Speed & Music Vibes (${playbackRate.toFixed(2).replace(/\.?0+$/, '')}x${!preservesPitch ? ' · Tape Pitch' : ''}${audioFx !== 'none' ? ` · ${audioFx}` : ''})`}
                className={`flex h-7 @[860px]:h-8 items-center gap-1 rounded-full px-1.5 @[820px]:px-2.5 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] ${
                  isVibeOrSpeedModified
                    ? 'border border-[var(--aether-accent)]/50 bg-[var(--aether-accent)]/18 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                <Gauge className={`h-3.5 w-3.5 ${isVibeOrSpeedModified ? 'text-[var(--aether-accent)]' : ''}`} />
                <span className="font-mono text-[10.5px] font-bold tabular-nums whitespace-nowrap">
                  {speedPillLabel}
                </span>
              </button>

              {speedOpen && (
                <div className="glass-menu animate-iris-br absolute bottom-11 right-0 z-50 w-[min(336px,calc(100vw-24px))] max-h-[min(460px,calc(100vh-120px))] overflow-y-auto aether-scroll rounded-2xl p-4 text-xs space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/85">
                        Speed &amp; Vibes
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                        {playbackRate.toFixed(2)}x
                      </span>
                      {isVibeOrSpeedModified && (
                        <button
                          type="button"
                          onClick={resetPlaybackSpeed}
                          title="Reset to Normal (1.00x)"
                          className="flex items-center gap-1 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-semibold text-white/75 hover:bg-white/[0.15] hover:text-white transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reset
                        </button>
                      )}
                    </div>
                  </div>

                  {/* All 11 Music Vibe Presets */}
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                      Music Vibe Presets
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 max-h-[216px] overflow-y-auto aether-scroll pr-0.5">
                      {MUSIC_VIBE_PRESETS.map((preset) => {
                        const active = vibePreset === preset.id;
                        const fxHint =
                          preset.audioFx !== 'none'
                            ? preset.audioFx === '8d'
                              ? '8D'
                              : preset.audioFx === 'underwater'
                                ? 'Muffled'
                                : preset.audioFx
                            : preset.preservesPitch
                              ? 'Clean'
                              : 'Tape';
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => applyMusicVibe(preset.id)}
                            title={preset.subtitle}
                            style={
                              active
                                ? {
                                    borderColor: 'var(--aether-accent)',
                                    backgroundColor:
                                      'color-mix(in srgb, var(--aether-accent) 22%, transparent)',
                                  }
                                : undefined
                            }
                            className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${
                              active
                                ? 'text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                                : 'border-white/[0.08] bg-white/[0.05] text-white/80 hover:bg-white/[0.11] hover:text-white'
                            }`}
                          >
                            <span className="w-full truncate text-[11.5px] font-semibold">
                              {preset.label}
                            </span>
                            <span className="mt-0.5 font-mono text-[10px] text-white/50">
                              {preset.rate.toFixed(2)}x · {fxHint}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Fine Speed Slider (0.01 precision) */}
                  <div className="space-y-1 border-t border-white/10 pt-2.5">
                    <div className="flex items-center justify-between text-[10.5px] text-white/55">
                      <span>Fine Speed</span>
                      <span className="font-mono text-white/85 tabular-nums">
                        {playbackRate.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.01}
                      value={playbackRate}
                      onChange={(e) => setPlaybackRate(parseFloat(e.target.value))}
                      aria-label="Playback speed"
                      className="glass-range w-full"
                    />
                    <div className="flex justify-between font-mono text-[9.5px] text-white/35">
                      <span>0.50x</span>
                      <span>1.00x</span>
                      <span>1.50x</span>
                      <span>2.00x</span>
                    </div>
                  </div>

                  {/* Preserve Pitch Toggle */}
                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white">
                        Preserve Pitch
                      </div>
                      <div className="text-[10px] text-white/45">
                        {preservesPitch
                          ? 'Natural voice pitch (tempo only)'
                          : 'Slowed / Nightcore tape pitch'}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={preservesPitch}
                      onClick={() => setPreservesPitch(!preservesPitch)}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        preservesPitch
                          ? 'bg-[var(--aether-accent)]'
                          : 'bg-white/20'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          preservesPitch ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Volume Control (Overglow tactile slider — mirrors Settings -> Playback 1:1) */}
            {(() => {
              const displayVol = muted ? 0 : Math.max(0, Math.min(1, volume));
              const volPct = `${displayVol * 100}%`;
              const volActive = volHover || volDragging;
              const setVolumeFromClientX = (clientX: number) => {
                const track = volTrackRef.current;
                if (!track) return;
                const rect = track.getBoundingClientRect();
                if (rect.width <= 0) return;
                const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
                setVolume(Math.round(ratio * 100) / 100);
              };
              return (
                <div className="ml-0.5 @[860px]:ml-1 flex min-w-0 shrink items-center gap-1.5">
                  <button
                    type="button"
                    onClick={toggleMute}
                    title={muted ? 'Unmute (M)' : 'Mute (M)'}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/65 hover:bg-white/[0.12] hover:text-white transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96]"
                  >
                    <VolumeIcon className="h-4 w-4" />
                  </button>
                  <div
                    ref={volTrackRef}
                    role="slider"
                    tabIndex={0}
                    aria-label="Volume"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(displayVol * 100)}
                    onMouseEnter={() => setVolHover(true)}
                    onMouseLeave={() => setVolHover(false)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setVolDragging(true);
                      setVolumeFromClientX(e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (!volDragging) return;
                      setVolumeFromClientX(e.clientX);
                    }}
                    onPointerUp={(e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                      setVolDragging(false);
                    }}
                    onPointerCancel={() => setVolDragging(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        setVolume(Math.min(1, Math.round((displayVol + 0.05) * 100) / 100));
                      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        setVolume(Math.max(0, Math.round((displayVol - 0.05) * 100) / 100));
                      }
                    }}
                    className="relative flex h-6 w-12 @[720px]:w-16 @[860px]:w-24 min-w-[40px] shrink cursor-pointer touch-none select-none items-center outline-none"
                  >
                    {/* Track */}
                    <div
                      className="relative w-full overflow-hidden rounded-full"
                      style={{
                        height: volActive ? '6px' : '4px',
                        backgroundColor: 'rgba(255, 255, 255, 0.20)',
                        transition: 'height 150ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    >
                      {/* Crisp pure-white filled track */}
                      <div
                        className="h-full rounded-full bg-white"
                        style={{
                          width: volPct,
                          transition: volDragging ? 'none' : 'width 120ms ease',
                        }}
                      />
                    </div>
                    {/* Pure-white circular thumb */}
                    <div
                      className="pointer-events-none absolute top-1/2 h-3 w-3 rounded-full bg-white"
                      style={{
                        left: volPct,
                        transform: `translate(-50%, -50%) scale(${
                          volDragging ? 1.25 : volHover ? 1.15 : 1
                        })`,
                        boxShadow: volDragging
                          ? '0 0 0 5px rgba(255, 255, 255, 0.24), 0 0 14px rgba(255, 255, 255, 0.72)'
                          : volHover
                            ? '0 0 0 3px rgba(255, 255, 255, 0.14), 0 2px 6px rgba(0, 0, 0, 0.45)'
                            : '0 1px 4px rgba(0, 0, 0, 0.45)',
                        transition: volDragging
                          ? 'transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease'
                          : 'left 120ms ease, transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease',
                      }}
                    />
                  </div>
                </div>
              );
            })()}

            {/* More controls (...) Overglow Popup Menu */}
            <div ref={moreWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  const next = !moreOpen;
                  clearSubmenuCloseTimer();
                  setMoreOpen(next);
                  setSpeedOpen(false);
                  setActiveSubmenu(null);
                  setSubmenuBox(null);
                  if (next) void loadAudioOutputs();
                }}
                title="More controls"
                aria-label="More controls"
                className={`relative flex h-7 @[860px]:h-8 items-center gap-1 rounded-full px-1.5 @[860px]:px-2 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.12] active:scale-[0.96] ${
                  moreOpen || sleepTimerMode !== 'off'
                    ? 'bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                <MoreHorizontal className="h-4 w-4" />
                {(sleepRemaining || sleepTimerMode === 'end_of_track') && (
                  <span className="font-mono text-[10px] font-semibold text-indigo-200">
                    {sleepTimerMode === 'end_of_track' ? 'End' : sleepRemaining}
                  </span>
                )}
              </button>

              {moreOpen && (
                <div
                  ref={moreMenuRef}
                  onMouseLeave={scheduleSubmenuClose}
                  className="absolute bottom-11 right-0 z-50 w-[min(248px,calc(100vw-24px))]"
                >
                  {/* Primary frosted-glass context menu */}
                  <div className="glass-menu animate-iris-br max-h-[min(460px,calc(100vh-120px))] overflow-y-auto aether-scroll rounded-[18px] p-1.5 text-xs text-white">
                    {/* Song options > */}
                    <button
                      type="button"
                      onMouseEnter={(e) => openSubmenuAtRow('song', e.currentTarget)}
                      onClick={(e) => openSubmenuAtRow('song', e.currentTarget)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition-colors ${
                        activeSubmenu === 'song'
                          ? 'bg-white/[0.14] text-white'
                          : 'text-white/85 hover:bg-white/[0.1] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Disc3 className="h-3.5 w-3.5 text-white/65" />
                        Song options
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-white/45" />
                    </button>

                    {/* Add to playlist > */}
                    <button
                      type="button"
                      disabled={!currentTrack}
                      onMouseEnter={(e) => {
                        if (currentTrack) openSubmenuAtRow('playlist', e.currentTarget);
                      }}
                      onClick={(e) => {
                        if (currentTrack) openSubmenuAtRow('playlist', e.currentTarget);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition-colors disabled:opacity-35 ${
                        activeSubmenu === 'playlist'
                          ? 'bg-white/[0.14] text-white'
                          : 'text-white/85 hover:bg-white/[0.1] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Plus className="h-3.5 w-3.5 text-white/65" />
                        Add to playlist
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-white/45" />
                    </button>

                    {/* Sleep timer > */}
                    <button
                      type="button"
                      onMouseEnter={(e) => openSubmenuAtRow('sleep', e.currentTarget)}
                      onClick={(e) => openSubmenuAtRow('sleep', e.currentTarget)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition-colors ${
                        activeSubmenu === 'sleep'
                          ? 'bg-white/[0.14] text-white'
                          : 'text-white/85 hover:bg-white/[0.1] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Moon
                          className={`h-3.5 w-3.5 ${
                            sleepTimerMode !== 'off' ? 'text-indigo-300' : 'text-white/65'
                          }`}
                        />
                        Sleep timer
                      </span>
                      <span className="flex items-center gap-1">
                        {(sleepRemaining || sleepTimerMode === 'end_of_track') && (
                          <span className="font-mono text-[10px] font-semibold text-indigo-200">
                            {sleepTimerMode === 'end_of_track' ? 'End' : sleepRemaining}
                          </span>
                        )}
                        <ChevronRight className="h-3.5 w-3.5 text-white/45" />
                      </span>
                    </button>

                    {/* Audio output > */}
                    <button
                      type="button"
                      onMouseEnter={(e) => openSubmenuAtRow('audio', e.currentTarget)}
                      onClick={(e) => openSubmenuAtRow('audio', e.currentTarget)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition-colors ${
                        activeSubmenu === 'audio'
                          ? 'bg-white/[0.14] text-white'
                          : 'text-white/85 hover:bg-white/[0.1] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Radio className="h-3.5 w-3.5 text-white/65" />
                        Audio output
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-white/45" />
                    </button>

                    <div className="my-1 h-px bg-white/10" />

                    <button
                      type="button"
                      onMouseEnter={scheduleSubmenuClose}
                      onClick={() => {
                        toggleRightPanelTab('details');
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Info className="h-3.5 w-3.5 text-white/65" />
                        Song details
                      </span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={scheduleSubmenuClose}
                      onClick={() => {
                        setActiveView('settings');
                        setSettingsTab('equalizer');
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Sliders className="h-3.5 w-3.5 text-white/65" />
                        Equalizer
                      </span>
                    </button>

                    {/* 8D sound quick toggle */}
                    <button
                      type="button"
                      onMouseEnter={scheduleSubmenuClose}
                      onClick={() => {
                        setAudioFx(audioFx === '8d' ? 'none' : '8d');
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Sparkles
                          className={`h-3.5 w-3.5 ${
                            audioFx === '8d' ? 'text-[var(--aether-accent)]' : 'text-white/65'
                          }`}
                        />
                        8D sound
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          audioFx === '8d'
                            ? 'bg-[var(--aether-accent)]/25 text-[var(--aether-accent)]'
                            : 'bg-white/10 text-white/45'
                        }`}
                      >
                        {audioFx === '8d' ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <div className="my-1 h-px bg-white/10" />

                    <button
                      type="button"
                      disabled={!currentTrack}
                      onMouseEnter={scheduleSubmenuClose}
                      onClick={() => {
                        if (currentTrack) setCinemaOpen(true);
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <Clapperboard className="h-3.5 w-3.5 text-white/65" />
                        Cinema mode
                      </span>
                      <span className="font-mono text-[10px] text-white/40">C</span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={scheduleSubmenuClose}
                      onClick={() => {
                        void toggleMiniplayer();
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <PictureInPicture2
                          className={`h-3.5 w-3.5 ${
                            miniplayerOpen ? 'text-[var(--aether-accent)]' : 'text-white/65'
                          }`}
                        />
                        Mini player
                      </span>
                      <span className="font-mono text-[10px] text-white/40">
                        Ctrl+Shift+M
                      </span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={scheduleSubmenuClose}
                      onClick={() => {
                        void toggleFullscreen();
                        setMoreOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        {isFullscreen ? (
                          <Minimize2 className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                        ) : (
                          <Maximize2 className="h-3.5 w-3.5 text-white/65" />
                        )}
                        {isFullscreen ? 'Exit full screen' : 'Full screen'}
                      </span>
                      <span className="font-mono text-[10px] text-white/40">F11</span>
                    </button>
                  </div>

                  {/* Single shared morphing frosted-glass submenu container (emerges left) */}
                  {activeSubmenu && (
                    <div
                      onMouseEnter={clearSubmenuCloseTimer}
                      onMouseLeave={scheduleSubmenuClose}
                      style={{
                        top: submenuBox ? `${submenuBox.top}px` : `${Math.max(0, submenuAnchorY - 6)}px`,
                        height: submenuBox ? `${submenuBox.height}px` : undefined,
                      }}
                      className="glass-menu overglow-submenu-panel absolute right-[calc(100%+10px)] z-50 w-[232px] overflow-hidden p-1.5 text-xs text-white"
                    >
                      <div className="h-full overflow-y-auto aether-scroll">
                        <div
                          ref={submenuContentRef}
                          key={activeSubmenu}
                          className="overglow-submenu-content space-y-0.5"
                        >
                          {activeSubmenu === 'song' && (
                            <>
                              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                                Song options
                              </div>
                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  void togglePlay();
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                {isPlaying ? (
                                  <Pause className="h-3.5 w-3.5 text-white/65" />
                                ) : (
                                  <Play className="h-3.5 w-3.5 text-white/65" />
                                )}
                                <span>{isPlaying ? 'Pause' : 'Play'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  if (currentTrack) playNext(currentTrack);
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <ListPlus className="h-3.5 w-3.5 text-white/65" />
                                <span>Play next</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  if (currentTrack) void toggleFavorite(currentTrack);
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <Heart
                                  className={`h-3.5 w-3.5 ${
                                    isFav ? 'fill-rose-400 text-rose-400' : 'text-white/65'
                                  }`}
                                />
                                <span>{isFav ? 'Unlike' : 'Like'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  if (currentTrack) addToQueue(currentTrack);
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <ListMusic className="h-3.5 w-3.5 text-white/65" />
                                <span>Add to queue</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  if (currentTrack) setSwapSourceTrack(currentTrack);
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <ArrowLeftRight className="h-3.5 w-3.5 text-white/65" />
                                <span>Swap Audio Source</span>
                              </button>

                              <div className="my-1 h-px bg-white/10" />

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  if (currentTrack) void startTrackRadio(currentTrack);
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <Radio className="h-3.5 w-3.5 text-white/65" />
                                <span>Go to Track Radio</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  if (currentTrack) setCreditsTrack(currentTrack);
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <FileText className="h-3.5 w-3.5 text-white/65" />
                                <span>Track Credits</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  if (currentTrack) void downloadTrack(currentTrack);
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <Download className="h-3.5 w-3.5 text-white/65" />
                                <span>Download Track</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  void handleGoToArtist(currentTrack?.artist);
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <User className="h-3.5 w-3.5 text-white/65" />
                                <span>Go to artist</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack}
                                onClick={() => {
                                  void handleCopyShareLink();
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <Share2 className="h-3.5 w-3.5 text-white/65" />
                                <span>Share / Copy link</span>
                              </button>

                              <button
                                type="button"
                                disabled={!currentTrack || savingPicture}
                                onClick={() => {
                                  void handleSaveAsPicture();
                                  setMoreOpen(false);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white disabled:opacity-35"
                              >
                                <ImageIcon className="h-3.5 w-3.5 text-white/65" />
                                <span>Save as a picture</span>
                              </button>
                            </>
                          )}

                          {activeSubmenu === 'playlist' && (
                            <>
                              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                                Add to playlist
                              </div>
                              {!currentTrack || userPlaylists.length === 0 ? (
                                <div className="px-2.5 py-2 text-[11px] text-white/45">
                                  No playlists yet
                                </div>
                              ) : (
                                userPlaylists.map((pl) => (
                                  <button
                                    key={pl.id}
                                    type="button"
                                    onClick={() => {
                                      void addTrackToPlaylist(pl.id, currentTrack);
                                      setMoreOpen(false);
                                    }}
                                    className="block w-full truncate rounded-xl px-2.5 py-1.5 text-left text-[11.5px] text-white/85 hover:bg-white/[0.12] hover:text-white"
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
                                Sleep timer
                              </div>
                              {SLEEP_OPTIONS.map((opt) => {
                                const isActiveOpt =
                                  (opt.endOfTrack && sleepTimerMode === 'end_of_track') ||
                                  (!opt.endOfTrack && opt.minutes === null && sleepTimerMode === 'off');
                                return (
                                  <button
                                    key={opt.label}
                                    type="button"
                                    onClick={() => {
                                      if (opt.endOfTrack) {
                                        setSleepTimerEndOfTrack();
                                      } else {
                                        setSleepTimer(opt.minutes);
                                      }
                                      setMoreOpen(false);
                                    }}
                                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[11.5px] text-white/85 hover:bg-white/[0.12] hover:text-white"
                                  >
                                    <span>{opt.label}</span>
                                    {isActiveOpt && (
                                      <Check className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                                    )}
                                  </button>
                                );
                              })}
                            </>
                          )}

                          {activeSubmenu === 'audio' && (
                            <>
                              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                                Output device
                              </div>
                              {(audioOutputs.length > 0
                                ? audioOutputs
                                : [{ deviceId: 'default', label: 'System Default' }]
                              ).map((dev) => {
                                const selected = audioOutputDeviceId === dev.deviceId;
                                return (
                                  <button
                                    key={dev.deviceId}
                                    type="button"
                                    onClick={() => {
                                      void setAudioOutputDevice(dev.deviceId);
                                      setMoreOpen(false);
                                    }}
                                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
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
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
