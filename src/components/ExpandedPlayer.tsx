import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Copy,
  Disc3,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Mic2,
  MoreHorizontal,
  Music,
  Palette,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Repeat,
  Repeat1,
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
import { audioEngine } from '../lib/audioEngine';
import {
  formatReleaseDate,
  getThumbnailUrl,
  hexToRgb,
  isRtlText,
} from '../lib/format';
import { findActiveLineIndex, isRealSyncedLyrics } from '../lib/lyricsHelper';
import { api, isTauriEnv } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';
import { LoopySeekbar } from './LoopySeekbar';
import { FluidSlider } from './ui/FluidSlider';
import { FluidPopover } from './ui/FluidPopover';

const WaveRibbonCanvas: React.FC<{
  accent: string;
  secondary: string;
  active: boolean;
}> = ({ accent, secondary, active }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let phase = 0;
    let smoothBass = 0;
    const smoothedBins = new Float32Array(40);
    const [ar, ag, ab] = hexToRgb(accent);
    const [sr, sg, sb] = hexToRgb(secondary);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(320, Math.floor(rect.width * dpr));
      canvas.height = Math.max(180, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      const w = canvas.clientWidth || 900;
      const h = canvas.clientHeight || 480;
      ctx.clearRect(0, 0, w, h);

      const bass = active ? audioEngine.getBassEnergy() : 0;
      smoothBass += (bass - smoothBass) * 0.18;
      const spec = active ? audioEngine.getSpectrum(40) : new Array<number>(40).fill(0.08);
      for (let i = 0; i < 40; i++) {
        const target = spec[i] ?? 0.08;
        smoothedBins[i] = active
          ? smoothedBins[i] + (target - smoothedBins[i]) * 0.22
          : 0.08 + Math.sin(i * 0.35) * 0.04;
      }

      if (active) {
        phase += 0.025 + smoothBass * 0.04;
      }

      const midY = h * 0.56;
      const step = Math.max(8, Math.floor(w / 72));

      // Draw 3 overlapping glowing ribbon layers
      for (let layer = 0; layer < 3; layer++) {
        ctx.save();
        ctx.beginPath();
        const ampScale = (1 - layer * 0.22) * (28 + smoothBass * 68);
        const freq = 0.0048 + layer * 0.0014;
        const offset = layer * 1.35;

        ctx.moveTo(0, h);
        for (let x = 0; x <= w + step; x += step) {
          const frac = Math.max(0, Math.min(1, x / Math.max(1, w)));
          const binIdx = Math.min(39, Math.floor(frac * 39));
          const env = Math.sin(frac * Math.PI);
          const specBoost = smoothedBins[binIdx] * (46 + smoothBass * 42);
          const y =
            midY +
            Math.sin(x * freq + phase + offset) * ampScale * env +
            Math.cos(x * freq * 0.55 - phase * 0.7 + layer) * (14 + specBoost * 0.55) * env;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        const fillGrad = ctx.createLinearGradient(0, midY - 120, 0, h);
        if (layer % 2 === 0) {
          fillGrad.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, ${0.18 - layer * 0.04})`);
          fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else {
          fillGrad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${0.15 - layer * 0.03})`);
          fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Top glowing ribbon stroke
        ctx.beginPath();
        for (let x = 0; x <= w + step; x += step) {
          const frac = Math.max(0, Math.min(1, x / Math.max(1, w)));
          const binIdx = Math.min(39, Math.floor(frac * 39));
          const env = Math.sin(frac * Math.PI);
          const specBoost = smoothedBins[binIdx] * (46 + smoothBass * 42);
          const y =
            midY +
            Math.sin(x * freq + phase + offset) * ampScale * env +
            Math.cos(x * freq * 0.55 - phase * 0.7 + layer) * (14 + specBoost * 0.55) * env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
        strokeGrad.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0)`);
        strokeGrad.addColorStop(0.25, `rgba(${ar}, ${ag}, ${ab}, ${0.55 - layer * 0.14})`);
        strokeGrad.addColorStop(0.75, `rgba(${sr}, ${sg}, ${sb}, ${0.55 - layer * 0.14})`);
        strokeGrad.addColorStop(1, `rgba(${sr}, ${sg}, ${sb}, 0)`);
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = layer === 0 ? 2.6 : 1.6;
        ctx.shadowColor = layer % 2 === 0 ? accent : secondary;
        ctx.shadowBlur = layer === 0 ? 18 : 10;
        ctx.stroke();
        ctx.restore();
      }
    };

    const tick = () => {
      rafId = null;
      if (!active || document.hidden) return;
      drawFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    drawFrame();
    if (active && !document.hidden) {
      rafId = window.requestAnimationFrame(tick);
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (active && rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [accent, secondary, active]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-85"
    />
  );
};

export const ExpandedPlayer: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const playingContextLabel = usePlayerStore((s) => s.playingContextLabel);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLoadingStream = usePlayerStore((s) => s.isLoadingStream);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const rightOpen = usePlayerStore((s) => s.rightOpen);
  const rightTab = usePlayerStore((s) => s.rightTab);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const reduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const cinemaConfig = usePlayerStore((s) => s.cinemaConfig);
  const canGoBack = usePlayerStore((s) => s.canGoBack);

  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const goBack = usePlayerStore((s) => s.goBack);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const openCinemaStudio = usePlayerStore((s) => s.openCinemaStudio);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const toggleRightPanelTab = usePlayerStore((s) => s.toggleRightPanelTab);
  const playNext = usePlayerStore((s) => s.playNext);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const addTrackToPlaylist = usePlayerStore((s) => s.addTrackToPlaylist);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);
  const setSettingsTab = usePlayerStore((s) => s.setSettingsTab);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);
  const showToast = usePlayerStore((s) => s.showToast);

  const [moreOpen, setMoreOpen] = useState(false);
  const [playlistSubOpen, setPlaylistSubOpen] = useState(false);
  const [inlineLyricsOpen, setInlineLyricsOpen] = useState(true);
  const [livePosMs, setLivePosMs] = useState(() => audioEngine.getCurrentTimeMs());
  const [loopyExpanded, setLoopyExpanded] = useState(false);

  const moreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!inlineLyricsOpen) return;
    const initialMs = audioEngine.getCurrentTimeMs();
    setLivePosMs(initialMs);
    const synced = isRealSyncedLyrics(lyrics);
    const lines = lyrics?.lines ?? [];
    const offset = lyrics?.offset_ms ?? 0;
    let lastIdx = synced ? findActiveLineIndex(lines, initialMs + offset) : -1;

    return audioEngine.subscribeTime((ms) => {
      if (document.hidden || !synced) return;
      const nextIdx = findActiveLineIndex(lines, ms + offset);
      if (nextIdx !== lastIdx) {
        lastIdx = nextIdx;
        setLivePosMs(ms);
      }
    });
  }, [inlineLyricsOpen, lyrics]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (moreRef.current && target && !moreRef.current.contains(target)) {
        setMoreOpen(false);
        setPlaylistSubOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [moreOpen]);

  const handleOpenArtist = async (artistName: string) => {
    const clean = artistName.trim();
    if (!clean) return;
    if (isTauriEnv()) {
      try {
        const res = await api.spotifySearchAll(clean, 'artists');
        const uri =
          res.artists?.[0]?.uri ||
          (res.top_result?.kind === 'artist' ? res.top_result.uri : null);
        if (uri) {
          await openSpotifyArtist(uri);
          return;
        }
      } catch {
        // fallback to search
      }
    }
    navigateToSearch(clean);
  };

  const handleCopyTrackInfo = async () => {
    if (!currentTrack) return;
    const text = `${currentTrack.title} — ${currentTrack.artist}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied title & artist to clipboard', 'success');
    } catch {
      showToast('Could not copy to clipboard', 'error');
    }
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
      showToast('Could not copy link', 'error');
    }
  };

  const artUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'hero', artworkQuality);
  const isFav = currentTrack ? favorites.some((f) => f.id === currentTrack.id) : false;
  const releaseLabel = formatReleaseDate(currentTrack?.release_date);
  const userPlaylists = playlists.filter((p) => p.source === 'local' || p.source === 'spotify');
  const artistsList = currentTrack?.artist
    ? currentTrack.artist
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
    : [];

  const coverShape = cinemaConfig.adjust.coverShape;
  const isSynced = isRealSyncedLyrics(lyrics);
  const effectiveMs = livePosMs + (lyrics?.offset_ms ?? 0);
  const activeIdx = isSynced && lyrics ? findActiveLineIndex(lyrics.lines, effectiveMs) : -1;
  const activeLine = activeIdx >= 0 && lyrics ? lyrics.lines[activeIdx] : null;
  const nextLine =
    activeIdx >= 0 && lyrics && activeIdx + 1 < lyrics.lines.length
      ? lyrics.lines[activeIdx + 1]
      : null;

  const VolumeIcon =
    muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="glass-panel relative flex h-full w-full flex-col overflow-hidden">
      {/* Subtle ambient cover wash & glowing animated audio wave ribbon */}
      {artUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20 blur-3xl saturate-150"
          style={{
            backgroundImage: `url("${artUrl}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 24% 38%, ${accentColor}26, transparent 58%), radial-gradient(circle at 78% 64%, ${secondaryColor}22, transparent 60%)`,
        }}
      />
      <WaveRibbonCanvas
        accent={accentColor}
        secondary={secondaryColor}
        active={isPlaying && Boolean(currentTrack) && !reduceMotion}
      />

      {/* Top Header */}
      <header className="relative z-20 flex items-center justify-between gap-3 px-6 pt-5 pb-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => (canGoBack ? goBack() : setActiveView('home'))}
            title="Back"
            className="glass-pill flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/75 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="glass-pill flex items-center gap-2 truncate rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--aether-accent)]" />
            <span className="truncate">{playingContextLabel || 'Now Playing'}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!currentTrack}
            onClick={() => setCinemaOpen(true)}
            title="Open Full-Screen Cinema Mode (C)"
            className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85 hover:text-white disabled:opacity-40"
          >
            <Clapperboard className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
            <span>Cinema</span>
          </button>
          <button
            type="button"
            disabled={!currentTrack}
            onClick={() => openCinemaStudio('looks')}
            title="Customize Player Look in Cinema Studio"
            className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85 hover:text-white disabled:opacity-40"
          >
            <Palette className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
            <span>Player look</span>
          </button>
        </div>
      </header>

      {/* Main Content Body */}
      <div className="aether-scroll relative z-10 flex flex-1 min-h-0 items-center justify-center overflow-y-auto px-6 py-4 md:px-10">
        {!currentTrack ? (
          <div className="flex flex-col items-center justify-center gap-4 text-center max-w-md">
            <div className="flex h-36 w-36 items-center justify-center rounded-3xl border border-white/15 bg-white/[0.06] shadow-2xl">
              <Music className="h-14 w-14 text-white/30" />
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-white">Nothing playing yet</h2>
              <p className="mt-1 text-sm text-white/60">
                Choose a song from Home, Search, or your Library to open the Expanded Player.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid w-full max-w-5xl grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(260px,380px)_minmax(0,1fr)] lg:gap-12">
            {/* LEFT COLUMN: Large Cover Art */}
            <div className="flex flex-col items-center justify-center">
              <div className="relative flex items-center justify-center">
                {cinemaConfig.adjust.coverGlows && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-6 rounded-[40px] opacity-65 blur-3xl transition-opacity duration-500"
                    style={{
                      background: `radial-gradient(circle, ${accentColor}88, ${secondaryColor}33 65%, transparent 80%)`,
                    }}
                  />
                )}

                {coverShape === 'vinyl' ? (
                  <div
                    className={`relative flex h-64 w-64 sm:h-76 sm:w-76 xl:h-88 xl:w-88 items-center justify-center rounded-full border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.75)] ${
                      isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                    }`}
                    style={{
                      background:
                        'repeating-radial-gradient(circle at center, #11131a 0px, #11131a 2px, #1a1d28 3px, #0d0f16 5px)',
                    }}
                  >
                    <div className="relative h-32 w-32 sm:h-36 sm:w-36 overflow-hidden rounded-full border-4 border-black/75 shadow-2xl">
                      {artUrl ? (
                        <img
                          src={artUrl}
                          alt={currentTrack.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-zinc-900">
                          <Disc3 className="h-12 w-12 text-white/30" />
                        </div>
                      )}
                      <div className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30 bg-[#08090f]" />
                    </div>
                  </div>
                ) : (
                  <div
                    className={`relative h-64 w-64 sm:h-76 sm:w-76 xl:h-88 xl:w-88 overflow-hidden border border-white/20 bg-white/[0.06] shadow-[0_28px_80px_rgba(0,0,0,0.7)] transition-[border-radius,transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                      coverShape === 'circle'
                        ? 'rounded-full'
                        : coverShape === 'square'
                          ? 'rounded-lg'
                          : 'rounded-[28px]'
                    }`}
                  >
                    {artUrl ? (
                      <img
                        src={artUrl}
                        alt={currentTrack.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Music className="h-16 w-16 text-white/25" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: Metadata, Seekbar, Transport, Volume, Actions */}
            <div className="flex min-w-0 flex-col gap-5">
              {/* Title + Artist + Like */}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <h1 className="truncate text-2xl sm:text-3xl xl:text-4xl font-black tracking-tight text-white">
                    {currentTrack.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm sm:text-base font-medium text-white/70">
                    {artistsList.length > 0 ? (
                      artistsList.map((artistName, idx) => (
                        <React.Fragment key={`${artistName}-${idx}`}>
                          <button
                            type="button"
                            onClick={() => void handleOpenArtist(artistName)}
                            className="hover:text-white hover:underline transition-colors text-left"
                          >
                            {artistName}
                          </button>
                          {idx < artistsList.length - 1 && (
                            <span className="text-white/40">,</span>
                          )}
                        </React.Fragment>
                      ))
                    ) : (
                      <span>{currentTrack.artist}</span>
                    )}
                  </div>

                  {(currentTrack.album || releaseLabel) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-white/55">
                      {currentTrack.album && (
                        <span className="truncate max-w-xs">{currentTrack.album}</span>
                      )}
                      {releaseLabel && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-white/75">
                          <Calendar className="h-3 w-3 text-[var(--aether-secondary)]" />
                          {releaseLabel}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void toggleFavorite(currentTrack)}
                  title={isFav ? 'Remove from Liked Songs (F)' : 'Save to Liked Songs (F)'}
                  className={`glass-pill flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                    isFav ? 'text-rose-400' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Heart className={`h-5 w-5 ${isFav ? 'fill-rose-400' : ''}`} />
                </button>
              </div>

              {/* Seekbar + Loopy toggle */}
              <div className="space-y-1.5">
                <LoopySeekbar showLoopyControls={loopyExpanded} />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setLoopyExpanded((v) => !v)}
                    className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition-[transform,color,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                      loopyExpanded
                        ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                        : 'border-white/10 bg-white/[0.05] text-white/55 hover:text-white'
                    }`}
                  >
                    {loopyExpanded ? 'Hide Loopy A-B' : 'Loopy A-B'}
                  </button>
                </div>
              </div>

              {/* Main Transport */}
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  title="Shuffle (S)"
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${
                    shuffle ? 'text-[var(--aether-secondary)]' : 'text-white/60 hover:text-white'
                  }`}
                >
                  <Shuffle className="h-4.5 w-4.5" />
                </button>

                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => void prevTrack()}
                    title="Previous Track"
                    className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white transition-[transform,color,background-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <SkipBack className="h-5 w-5 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void togglePlay()}
                    title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                    className="accent-glow-btn flex h-14 w-14 items-center justify-center rounded-full text-white shadow-xl"
                  >
                    {isLoadingStream ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="h-6 w-6 fill-current" />
                    ) : (
                      <Play className="h-6 w-6 fill-current translate-x-[1px]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void nextTrack()}
                    title="Next Track"
                    className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white transition-[transform,color,background-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <SkipForward className="h-5 w-5 fill-current" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={cycleRepeatMode}
                  title={`Repeat: ${repeatMode} (R)`}
                  className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${
                    repeatMode !== 'off'
                      ? 'text-[var(--aether-secondary)]'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="h-4.5 w-4.5" />
                  ) : (
                    <Repeat className="h-4.5 w-4.5" />
                  )}
                  {repeatMode !== 'off' && (
                    <span className="absolute bottom-1.5 h-1 w-1 rounded-full bg-[var(--aether-secondary)]" />
                  )}
                </button>
              </div>

              {/* Bottom Utility Bar: Volume + Lyrics + Queue + ... */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {/* Mute & Volume */}
                <div className="glass-pill flex items-center gap-2 rounded-full px-3 py-1.5">
                  <button
                    type="button"
                    onClick={toggleMute}
                    title={muted ? 'Unmute (M)' : 'Mute (M)'}
                    className="text-white/75 hover:text-white transition-colors"
                  >
                    <VolumeIcon className="h-4 w-4" />
                  </button>
                  <FluidSlider
                    value={muted ? 0 : volume}
                    min={0}
                    max={1}
                    step={0.01}
                    onChange={(v) => setVolume(Math.round(v * 100) / 100)}
                    ariaLabel="Volume"
                    className="w-24 sm:w-28"
                  />
                </div>

                {/* Lyrics, Queue, More (...) */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInlineLyricsOpen((v) => !v)}
                    title="Toggle inline Lyrics preview"
                    className={`glass-pill flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      inlineLyricsOpen
                        ? 'border-[var(--aether-accent)]/55 text-[var(--aether-accent)]'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <Mic2 className="h-3.5 w-3.5" />
                    <span>Lyrics</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleRightPanelTab('queue')}
                    title="Toggle Queue panel (Q)"
                    className={`glass-pill flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      rightOpen && rightTab === 'queue'
                        ? 'border-[var(--aether-accent)]/55 text-[var(--aether-accent)]'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <ListMusic className="h-3.5 w-3.5" />
                    <span>Queue</span>
                  </button>

                  {/* Song Actions Popover (...) */}
                  <div ref={moreRef} className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen((v) => !v);
                        setPlaylistSubOpen(false);
                      }}
                      title="Song actions"
                      aria-label="Song actions"
                      className={`glass-pill flex h-8 w-8 items-center justify-center rounded-full ${
                        moreOpen ? 'text-white bg-white/15' : 'text-white/75 hover:text-white'
                      }`}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>

                    <FluidPopover
                      open={moreOpen}
                      origin="bottom right"
                      offset={{ y: 6 }}
                      className="glass-modal absolute bottom-10 right-0 z-50 w-56 rounded-2xl bg-[#0d101f]/95 p-1.5 text-xs text-white shadow-2xl"
                    >
                        <button
                          type="button"
                          onClick={() => {
                            playNext(currentTrack);
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <ListPlus className="h-3.5 w-3.5 text-white/65" />
                          <span>Play next</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            addToQueue(currentTrack);
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <ListMusic className="h-3.5 w-3.5 text-white/65" />
                          <span>Add to queue</span>
                        </button>

                        <div>
                          <button
                            type="button"
                            onClick={() => setPlaylistSubOpen((v) => !v)}
                            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                          >
                            <span className="flex items-center gap-2.5">
                              <Plus className="h-3.5 w-3.5 text-white/65" />
                              <span>Add to playlist</span>
                            </span>
                            {playlistSubOpen ? (
                              <ChevronDown className="h-3.5 w-3.5 text-white/55" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 text-white/45" />
                            )}
                          </button>

                          <FluidPopover
                            open={playlistSubOpen}
                            origin="top center"
                            offset={{ y: -4 }}
                            className="my-1 ml-2 max-h-36 overflow-y-auto aether-scroll rounded-xl border border-white/10 bg-white/[0.04] p-1 space-y-0.5"
                          >
                            {userPlaylists.length === 0 ? (
                              <div className="px-2.5 py-1.5 text-[11px] text-white/45">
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
                                  className="block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[11.5px] text-white/85 transition-colors hover:bg-white/[0.12] hover:text-white active:scale-[0.97]"
                                >
                                  {pl.name}
                                </button>
                              ))
                            )}
                          </FluidPopover>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            void handleOpenArtist(artistsList[0] || currentTrack.artist);
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <User className="h-3.5 w-3.5 text-white/65" />
                          <span>Go to artist</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSwapSourceTrack(currentTrack);
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5 text-white/65" />
                          <span>Swap Audio Source</span>
                        </button>

                        <div className="my-1 h-px bg-white/10" />

                        <button
                          type="button"
                          onClick={() => {
                            void handleCopyTrackInfo();
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <Copy className="h-3.5 w-3.5 text-white/65" />
                          <span>Copy Title / Artist</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            void handleCopyShareLink();
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <Share2 className="h-3.5 w-3.5 text-white/65" />
                          <span>Copy track link</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setActiveView('settings');
                            setSettingsTab('equalizer');
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <Sliders className="h-3.5 w-3.5 text-white/65" />
                          <span>Open Equalizer</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setCinemaOpen(true);
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <Clapperboard className="h-3.5 w-3.5 text-white/65" />
                          <span>Open Cinema</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            void toggleMiniplayer();
                            setMoreOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-white/85 hover:bg-white/[0.12] hover:text-white"
                        >
                          <PictureInPicture2 className="h-3.5 w-3.5 text-white/65" />
                          <span>Mini player</span>
                        </button>
                    </FluidPopover>
                  </div>
                </div>
              </div>

              {/* Inline Lyrics Preview Card */}
              {inlineLyricsOpen && (
                <div className="glass-card rounded-2xl px-4 py-3 text-left">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-white/50">
                      Live Lyrics Preview
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveView('lyrics')}
                      className="text-[11px] font-semibold text-[var(--aether-accent)] hover:underline"
                    >
                      Full Lyrics
                    </button>
                  </div>
                  {activeLine ? (
                    <div className="space-y-1.5 overflow-hidden">
                      <p
                        key={`active-${activeIdx}`}
                        dir={isRtlText(activeLine.text) ? 'rtl' : 'ltr'}
                        className="origin-left text-sm sm:text-base font-bold text-white leading-snug transition-[transform,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] scale-[1.02] opacity-100"
                        style={{
                          textShadow: '0 0 18px rgba(255, 255, 255, 0.35)',
                        }}
                      >
                        {activeLine.text}
                      </p>
                      {nextLine && (
                        <p
                          key={`next-${activeIdx + 1}`}
                          dir={isRtlText(nextLine.text) ? 'rtl' : 'ltr'}
                          className="origin-left text-xs text-white/45 truncate transition-[transform,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] scale-[0.98] opacity-65"
                        >
                          {nextLine.text}
                        </p>
                      )}
                    </div>
                  ) : lyrics?.plain_text ? (
                    <p className="line-clamp-2 text-xs text-white/65 leading-relaxed">
                      {lyrics.plain_text}
                    </p>
                  ) : (
                    <p className="text-xs text-white/45">
                      Lyrics will appear here when synced or available.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
