import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { getThumbnailUrl } from '../lib/format';

function formatTimeMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
import { OVERGLOW_EASE } from '../lib/motion';
import { usePlayerStore } from '../store/playerStore';
import { LyricsView } from './LyricsView';

interface MobileNowPlayingSheetProps {
  open: boolean;
  onClose: () => void;
}

export const MobileNowPlayingSheet: React.FC<MobileNowPlayingSheetProps> = ({
  open,
  onClose,
}) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLoadingStream = usePlayerStore((s) => s.isLoadingStream);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const favorites = usePlayerStore((s) => s.favorites);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const reduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);

  const [tab, setTab] = useState<'player' | 'lyrics'>('player');
  const [posMs, setPosMs] = useState(0);
  const [seekingMs, setSeekingMs] = useState<number | null>(null);
  const [artError, setArtError] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    setArtError(false);
  }, [currentTrack?.id, currentTrack?.artwork_url]);

  useEffect(() => {
    if (!open || !currentTrack) return;
    const update = () => {
      setPosMs(audioEngine.getCurrentTimeMs());
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [open, currentTrack, isPlaying]);

  const totalDurationMs = durationMs || currentTrack?.duration_ms || 0;
  const displayPosMs = seekingMs !== null ? seekingMs : posMs;
  const progressPct =
    totalDurationMs > 0
      ? Math.max(0, Math.min(100, (displayPosMs / totalDurationMs) * 100))
      : 0;

  const isFav = currentTrack
    ? favorites.some((f) => f.id === currentTrack.id)
    : false;

  const artUrl =
    currentTrack && !artError
      ? getThumbnailUrl(currentTrack.artwork_url, proxyPort, 'hero', artworkQuality) ||
        currentTrack.artwork_url ||
        null
      : null;

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleHeaderTouchEnd = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
    const deltaY = endY - touchStartYRef.current;
    touchStartYRef.current = null;
    if (deltaY > 60) {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && currentTrack && (
        <motion.div
          key="mobile-now-playing-sheet"
          initial={reduceMotion ? { opacity: 0 } : { y: '100%' }}
          animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { y: '100%' }}
          transition={
            reduceMotion
              ? { duration: 0 }
              : { duration: 0.32, ease: OVERGLOW_EASE }
          }
          className="fixed inset-0 z-50 flex flex-col bg-[#0d0b16]/95 backdrop-blur-2xl safe-area-top safe-area-bottom"
        >
          {/* Drag handle & Top bar */}
          <div
            onTouchStart={handleHeaderTouchStart}
            onTouchEnd={handleHeaderTouchEnd}
            className="shrink-0 px-4 pt-2 pb-2"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/25" />
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Now Playing"
                className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:text-white"
              >
                <ChevronDown className="h-5 w-5" />
              </button>

              {/* Player / Lyrics Tab Switcher */}
              <div className="flex items-center rounded-full border border-white/12 bg-white/[0.06] p-0.5">
                <button
                  type="button"
                  onClick={() => setTab('player')}
                  className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    tab === 'player'
                      ? 'bg-[var(--accent)] text-[var(--ink)]'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Disc3 className="h-3.5 w-3.5" />
                  Player
                </button>
                <button
                  type="button"
                  onClick={() => setTab('lyrics')}
                  className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    tab === 'lyrics'
                      ? 'bg-[var(--accent)] text-[var(--ink)]'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Mic2 className="h-3.5 w-3.5" />
                  Lyrics
                </button>
              </div>

              <button
                type="button"
                onClick={() => setQueueOpen(true)}
                aria-label="Open Queue"
                className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:text-white"
              >
                <ListMusic className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Sheet Body */}
          {tab === 'player' ? (
            <div className="flex flex-1 flex-col justify-between overflow-y-auto px-6 py-4">
              {/* Large Artwork */}
              <div className="my-auto flex items-center justify-center py-2">
                <div className="relative aspect-square w-full max-w-[320px] overflow-hidden rounded-3xl border border-white/15 bg-white/5 shadow-2xl">
                  {artUrl ? (
                    <img
                      src={artUrl}
                      alt={currentTrack.title}
                      onError={() => setArtError(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/35">
                      <Music className="h-16 w-16" />
                    </div>
                  )}
                </div>
              </div>

              {/* Track Metadata + Like */}
              <div className="mt-4 space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-xl font-extrabold text-white tracking-tight">
                      {currentTrack.title}
                    </h2>
                    <p className="truncate text-sm text-white/65 mt-0.5">
                      {currentTrack.artist}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(currentTrack)}
                    aria-label={isFav ? 'Remove from favorites' : 'Add to favorites'}
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors active:scale-95 ${
                      isFav
                        ? 'bg-rose-500/20 text-rose-400'
                        : 'bg-white/[0.08] text-white/70 hover:text-white'
                    }`}
                  >
                    <Heart className={`h-5 w-5 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                </div>

                {/* Touch-friendly Seekbar */}
                <div className="space-y-1.5">
                  <div className="relative flex h-6 items-center">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, totalDurationMs)}
                      value={Math.min(displayPosMs, Math.max(1, totalDurationMs))}
                      onChange={(e) => setSeekingMs(Number(e.target.value))}
                      onPointerUp={(e) => {
                        const target = Number((e.target as HTMLInputElement).value);
                        setSeekingMs(null);
                        seekTo(target);
                      }}
                      onTouchEnd={(e) => {
                        const target = Number((e.target as HTMLInputElement).value);
                        setSeekingMs(null);
                        seekTo(target);
                      }}
                      aria-label="Seek position"
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-white/55">
                    <span>{formatTimeMs(displayPosMs)}</span>
                    <span>{formatTimeMs(totalDurationMs)}</span>
                  </div>
                </div>

                {/* Transport Controls */}
                <div className="flex items-center justify-between pb-2">
                  <button
                    type="button"
                    onClick={toggleShuffle}
                    aria-label="Toggle shuffle"
                    className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors active:scale-95 ${
                      shuffle ? 'text-[var(--accent)]' : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <Shuffle className="h-5 w-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void prevTrack()}
                    aria-label="Previous track"
                    className="flex h-12 w-12 items-center justify-center rounded-full text-white hover:bg-white/10 active:scale-95 transition-transform"
                  >
                    <SkipBack className="h-7 w-7 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void togglePlay()}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--play-bg,var(--accent))] text-[var(--play-color,var(--ink))] shadow-xl active:scale-95 transition-transform"
                  >
                    {isLoadingStream ? (
                      <Loader2 className="h-7 w-7 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="h-7 w-7 fill-current" />
                    ) : (
                      <Play className="h-7 w-7 fill-current translate-x-[2px]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void nextTrack()}
                    aria-label="Next track"
                    className="flex h-12 w-12 items-center justify-center rounded-full text-white hover:bg-white/10 active:scale-95 transition-transform"
                  >
                    <SkipForward className="h-7 w-7 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={cycleRepeatMode}
                    aria-label={`Repeat mode: ${repeatMode}`}
                    className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors active:scale-95 ${
                      repeatMode !== 'off'
                        ? 'text-[var(--accent)]'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className="h-5 w-5" />
                    ) : (
                      <Repeat className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-hidden px-2 pb-2">
              <LyricsView />
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
