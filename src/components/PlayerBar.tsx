import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Clapperboard,
  Gauge,
  Heart,
  Info,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Minimize2,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import { powerManager } from '../lib/powerManager';
import {
  formatReleaseDate,
  getThumbnailUrl,
} from '../lib/format';
import { useT } from '../lib/i18n';
import { MUSIC_VIBE_PRESETS } from '../lib/vibes';
import { usePlayerStore } from '../store/playerStore';
import { LoopySeekbar } from './LoopySeekbar';
import { PlayerMoreMenu } from './PlayerMoreMenu';
import { FluidSlider } from './ui/FluidSlider';
import { FluidPopover } from './ui/FluidPopover';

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

export const PlayerBar: React.FC = React.memo(() => {
  const { t, rtl } = useT();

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
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const rightOpen = usePlayerStore((s) => s.rightOpen);
  const rightTab = usePlayerStore((s) => s.rightTab);
  const activeView = usePlayerStore((s) => s.activeView);
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const favorites = usePlayerStore((s) => s.favorites);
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
  const playingSource = usePlayerStore((s) => s.playingSource);
  const openPlayingSource = usePlayerStore((s) => s.openPlayingSource);
  const toggleRightPanelTab = usePlayerStore((s) => s.toggleRightPanelTab);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);

  const [speedOpen, setSpeedOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sleepRemaining, setSleepRemaining] = useState('');
  const [loopyExpanded, setLoopyExpanded] = useState(false);
  const [artFallbackStage, setArtFallbackStage] = useState<0 | 1 | 2>(0);

  const speedWrapRef = useRef<HTMLDivElement | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!speedOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (speedWrapRef.current && target && !speedWrapRef.current.contains(target)) {
        setSpeedOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [speedOpen]);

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
    let id: number | null = !powerManager.isSleeping() ? window.setInterval(update, 1000) : null;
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
  }, [sleepTimerEndsAt]);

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

  useEffect(() => {
    setArtFallbackStage(0);
  }, [currentTrack?.id, currentTrack?.artwork_url, proxyPort]);

  const isFav = currentTrack ? favorites.some((f) => f.id === currentTrack.id) : false;
  const proxiedArtUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'card', artworkQuality);
  const rawArtUrl = currentTrack?.artwork_url || null;
  const artUrl =
    artFallbackStage === 0
      ? proxiedArtUrl
      : artFallbackStage === 1
        ? rawArtUrl
        : null;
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
            className="ms-3 shrink-0 rounded-full border border-rose-300/40 bg-rose-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-500/50 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            {t('player.swapAudioSource')}
          </button>
        </div>
      )}

      <div className="glass-dock @container overflow-visible rounded-[var(--radius,26px)] px-2.5 @[820px]:px-4 py-2">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(210px,360px)_minmax(0,1fr)] items-center gap-2 @[820px]:gap-3 overflow-visible">
          {/* LEFT: Now Playing Info */}
          <div className="flex min-w-0 items-center gap-2 @[820px]:gap-3 overflow-visible py-0.5 ps-0.5">
            <button
              type="button"
              onClick={() => setActiveView(activeView === 'expanded' ? 'home' : 'expanded')}
              className={`group relative h-10 w-10 @[760px]:h-12 @[760px]:w-12 @[900px]:h-14 @[900px]:w-14 shrink-0 overflow-hidden rounded-xl border bg-white/[0.06] shadow-lg transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.04] active:scale-[0.97] ${
                activeView === 'expanded'
                  ? 'border-[var(--aether-accent)] ring-2 ring-[var(--aether-accent)]/40'
                  : 'border-white/15'
              }`}
              title={
                activeView === 'expanded'
                  ? t('player.closeExpanded')
                  : t('player.openExpanded')
              }
            >
              {artUrl ? (
                <img
                  src={artUrl}
                  alt={currentTrack?.title || 'Artwork'}
                  onError={() => {
                    if (artFallbackStage === 0 && rawArtUrl && rawArtUrl !== proxiedArtUrl) {
                      setArtFallbackStage(1);
                    } else {
                      setArtFallbackStage(2);
                    }
                  }}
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
                      onClick={() => void openPlayingSource()}
                      title={playingSource?.label || currentTrack.album || currentTrack.title}
                      className="truncate text-[13px] @[820px]:text-[13.5px] font-semibold text-white hover:underline text-left"
                    >
                      {currentTrack.title}
                    </button>
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(currentTrack)}
                        title={isFav ? t('player.likeRemove') : t('player.likeSave')}
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] ${
                          isFav ? 'text-rose-400' : 'text-white/55 hover:text-white'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-400' : ''}`} />
                      </button>
                    </div>
                    <div className="block max-w-full truncate text-start text-[11.5px] @[820px]:text-xs text-white/60">
                      {artistSegments.map((seg, idx) =>
                        seg.isArtist ? (
                          <button
                            key={`${seg.text}-${idx}`}
                            type="button"
                            onClick={() => void handleGoToArtist(seg.text)}
                            title={seg.text}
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
                          title={releaseLabel}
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
                          {t('player.loopyOn')}
                        </span>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-white/45">
                    <div className="font-medium text-white/65 truncate">{t('player.readyToPlay')}</div>
                    <div className="truncate">{t('player.pickSongPrompt')}</div>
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
                  title={`${t('player.shuffle')} (S)`}
                  className={`flex h-6 w-6 @[760px]:h-7 @[760px]:w-7 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] ${
                    shuffle ? 'text-[var(--aether-secondary)]' : 'text-white/55 hover:text-white'
                  }`}
                >
                  <Shuffle className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => void prevTrack()}
                  disabled={!currentTrack}
                  title={`${t('player.previous')} (Shift+Left)`}
                  className="flex h-6 w-6 @[760px]:h-7 @[760px]:w-7 @[900px]:h-8 @[900px]:w-8 items-center justify-center rounded-full text-white/80 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] hover:text-white active:scale-[0.97] disabled:opacity-35 disabled:active:scale-100"
                >
                  <SkipBack className="h-3.5 w-3.5 @[760px]:h-4 @[760px]:w-4 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => void togglePlay()}
                  disabled={!currentTrack}
                  title={isPlaying ? `${t('player.pause')} (Space)` : `${t('player.play')} (Space)`}
                  className="accent-glow-btn flex h-8 w-8 @[760px]:h-9 @[760px]:w-9 @[900px]:h-10 @[900px]:w-10 items-center justify-center rounded-full text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100"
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
                  title={`${t('player.next')} (Shift+Right)`}
                  className="flex h-6 w-6 @[760px]:h-7 @[760px]:w-7 @[900px]:h-8 @[900px]:w-8 items-center justify-center rounded-full text-white/80 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] hover:text-white active:scale-[0.97] disabled:opacity-35 disabled:active:scale-100"
                >
                  <SkipForward className="h-3.5 w-3.5 @[760px]:h-4 @[760px]:w-4 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={cycleRepeatMode}
                  title={`${t('player.repeat')}: ${repeatMode} (R)`}
                  className={`relative flex h-6 w-6 @[760px]:h-7 @[760px]:w-7 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] ${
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
                    title={t('player.toggleLoopyTooltip')}
                    className={`ms-0.5 whitespace-nowrap rounded-full border px-1.5 @[820px]:px-2 py-0.5 text-[9.5px] @[820px]:text-[10px] font-semibold transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                      loopyExpanded || loopy?.loop_enabled
                        ? 'border-violet-400/40 bg-violet-500/20 text-violet-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                        : 'border-white/10 bg-white/[0.04] text-white/50 hover:bg-white/[0.09] hover:text-white'
                    }`}
                  >
                    {t('player.loopy')}
                  </button>
                )}
              </div>

              <LoopySeekbar showLoopyControls={loopyExpanded} compact />
            </div>

            {/* RIGHT: Panel Toggles, Speed & Vibes, Volume, More Controls */}
            <div className="flex min-w-0 items-center justify-end gap-0.5 @[860px]:gap-1 overflow-visible py-0.5 pe-0.5">
              <button
                type="button"
                onClick={() => toggleRightPanelTab('lyrics')}
                title={t('player.lyricsPanelTooltip')}
                className={`flex h-7 w-7 @[860px]:h-8 @[860px]:w-8 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] ${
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
                title={t('player.queuePanelTooltip')}
                className={`flex h-7 w-7 @[860px]:h-8 @[860px]:w-8 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] ${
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
                title={t('player.songDetailsTooltip')}
                className={`flex h-7 w-7 @[860px]:h-8 @[860px]:w-8 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] ${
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
                title={t('player.openCinemaTooltip')}
                className={`flex h-7 w-7 @[860px]:h-8 @[860px]:w-8 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] disabled:opacity-35 ${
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
                  title={`${t('player.speedAndVibes')} (${playbackRate.toFixed(2).replace(/\.?0+$/, '')}x)`}
                  className={`flex h-7 @[860px]:h-8 items-center gap-1 rounded-full px-1.5 @[820px]:px-2.5 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] ${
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

                <FluidPopover
                  open={speedOpen}
                  origin={rtl ? 'bottom left' : 'bottom right'}
                  offset={{ y: 6 }}
                  className="glass-menu absolute bottom-11 end-0 z-50 w-[min(336px,calc(100vw-24px))] overflow-hidden rounded-2xl text-xs"
                >
                  <div className="aether-scroll max-h-[min(460px,calc(100vh-120px))] overflow-y-auto p-4 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                        <span className="text-[11px] font-bold uppercase tracking-wider text-white/85">
                          {t('player.speedAndVibes')}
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
                            title={t('player.reset1x')}
                            className="flex items-center gap-1 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-semibold text-white/75 hover:bg-white/[0.15] hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                          >
                            <RotateCcw className="h-3 w-3" />
                            {t('player.reset')}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* All 11 Music Vibe Presets */}
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                        {t('player.vibePresets')}
                      </div>
                    <div className="grid grid-cols-2 gap-1.5 max-h-[216px] overflow-y-auto aether-scroll p-1 -m-1">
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
                            className={`flex flex-col items-start rounded-xl border px-2.5 py-2 text-left transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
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

                  {/* Fine Speed Slider (0.01 precision, strictly LTR in RTL mode) */}
                  <div className="space-y-1 border-t border-white/10 pt-2.5">
                    <div className="flex items-center justify-between text-[10.5px] text-white/55">
                      <span>{t('player.fineSpeed')}</span>
                      <span className="font-mono text-white/85 tabular-nums">
                        {playbackRate.toFixed(2)}x
                      </span>
                    </div>
                    <div dir="ltr" className="space-y-1">
                      <input
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.01}
                        value={playbackRate}
                        onChange={(e) => setPlaybackRate(parseFloat(e.target.value))}
                        aria-label={t('player.playbackSpeed')}
                        className="glass-range w-full"
                      />
                      <div className="flex justify-between font-mono text-[9.5px] text-white/35">
                        <span>0.50x</span>
                        <span>1.00x</span>
                        <span>1.50x</span>
                        <span>2.00x</span>
                      </div>
                    </div>
                  </div>

                  {/* Preserve Pitch Toggle */}
                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white">
                        {t('player.preservePitch')}
                      </div>
                      <div className="text-[10px] text-white/45">
                        {preservesPitch
                          ? t('player.preservePitchOn')
                          : t('player.preservePitchOff')}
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
              </FluidPopover>
            </div>

            {/* Volume Control (FluidSlider — zero-lag GPU scaleX, 4px->8px scaleY, rubber-band overdrag) */}
            <div className="ms-0.5 @[860px]:ms-1 flex min-w-0 shrink items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                title={muted ? `${t('player.unmute')} (M)` : `${t('player.mute')} (M)`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/65 hover:bg-white/[0.12] hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
              >
                <VolumeIcon className="h-4 w-4" />
              </button>
              <FluidSlider
                value={muted ? 0 : Math.max(0, Math.min(1, volume))}
                min={0}
                max={1}
                step={0.01}
                onChange={(v) => setVolume(Math.round(v * 100) / 100)}
                ariaLabel={t('player.volume')}
                className="w-12 @[720px]:w-16 @[860px]:w-24 min-w-[40px] shrink"
              />
            </div>

            {/* More controls (...) Shared Frosted-Glass Overglow Portal Menu */}
            <div className="relative">
              <button
                ref={moreBtnRef}
                type="button"
                onClick={() => {
                  setMoreOpen((v) => !v);
                  setSpeedOpen(false);
                }}
                title={t('player.moreControls')}
                aria-label={t('player.moreControls')}
                className={`relative flex h-7 @[860px]:h-8 items-center gap-1 rounded-full px-1.5 @[860px]:px-2 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-white/[0.12] active:scale-[0.97] ${
                  moreOpen || sleepTimerMode !== 'off'
                    ? 'bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                <MoreHorizontal className="h-4 w-4" />
                {(sleepRemaining || sleepTimerMode === 'end_of_track') && (
                  <span className="font-mono text-[10px] font-semibold text-indigo-200">
                    {sleepTimerMode === 'end_of_track' ? t('player.sleepEndBadge') : sleepRemaining}
                  </span>
                )}
              </button>

              <PlayerMoreMenu
                open={moreOpen}
                anchorEl={moreBtnRef.current}
                onClose={() => setMoreOpen(false)}
              />
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
});
