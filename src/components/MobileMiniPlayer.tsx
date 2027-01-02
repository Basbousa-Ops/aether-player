import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Music, Pause, Play, SkipForward } from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { getThumbnailUrl } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';

interface MobileMiniPlayerProps {
  onOpenSheet: () => void;
}

export const MobileMiniPlayer: React.FC<MobileMiniPlayerProps> = React.memo(
  ({ onOpenSheet }) => {
    const currentTrack = usePlayerStore((s) => s.currentTrack);
    const isPlaying = usePlayerStore((s) => s.isPlaying);
    const isLoadingStream = usePlayerStore((s) => s.isLoadingStream);
    const durationMs = usePlayerStore((s) => s.durationMs);
    const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
    const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
    const togglePlay = usePlayerStore((s) => s.togglePlay);
    const nextTrack = usePlayerStore((s) => s.nextTrack);

    const [progressPct, setProgressPct] = useState(0);
    const [artError, setArtError] = useState(false);
    const touchStartYRef = useRef<number | null>(null);

    useEffect(() => {
      setArtError(false);
    }, [currentTrack?.id, currentTrack?.artwork_url]);

    useEffect(() => {
      if (!currentTrack) {
        setProgressPct(0);
        return;
      }
      const update = () => {
        const dur = durationMs || currentTrack.duration_ms || 0;
        if (dur <= 0) {
          setProgressPct(0);
          return;
        }
        const pos = audioEngine.getCurrentTimeMs();
        setProgressPct(Math.max(0, Math.min(100, (pos / dur) * 100)));
      };
      update();
      const id = window.setInterval(update, 500);
      return () => window.clearInterval(id);
    }, [currentTrack, durationMs, isPlaying]);

    if (!currentTrack) return null;

    const artUrl = !artError
      ? getThumbnailUrl(currentTrack.artwork_url, proxyPort, 'card', artworkQuality) ||
        currentTrack.artwork_url ||
        null
      : null;

    const handleTouchStart = (e: React.TouchEvent) => {
      touchStartYRef.current = e.touches[0]?.clientY ?? null;
    };

    const handleTouchEnd = (e: React.TouchEvent) => {
      if (touchStartYRef.current === null) return;
      const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
      const deltaY = endY - touchStartYRef.current;
      touchStartYRef.current = null;
      if (deltaY < -30) {
        onOpenSheet();
      }
    };

    return (
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="relative z-20 mx-2 mb-1.5 shrink-0"
      >
        <div
          role="button"
          tabIndex={0}
          onClick={onOpenSheet}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenSheet();
            }
          }}
          className="glass-dock relative flex items-center gap-3 overflow-hidden rounded-2xl px-3 py-2 shadow-lg active:scale-[0.99] transition-transform"
        >
          {/* Artwork */}
          <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/10 border border-white/10">
            {artUrl ? (
              <img
                src={artUrl}
                alt={currentTrack.title}
                onError={() => setArtError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white/45">
                <Music className="h-5 w-5" />
              </div>
            )}
          </div>

          {/* Track info */}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-white leading-tight">
              {currentTrack.title}
            </div>
            <div className="truncate text-xs text-white/60 mt-0.5">
              {currentTrack.artist}
            </div>
          </div>

          {/* Transport controls */}
          <div
            className="flex items-center gap-1 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--play-bg,var(--accent))] text-[var(--play-color,var(--ink))] shadow active:scale-95 transition-transform"
            >
              {isLoadingStream ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="h-5 w-5 fill-current translate-x-[1px]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void nextTrack()}
              aria-label="Next track"
              className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white active:scale-95 transition-transform"
            >
              <SkipForward className="h-5 w-5 fill-current" />
            </button>
          </div>

          {/* Thin bottom progress bar */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] bg-white/10">
            <div
              className="h-full bg-[var(--accent)] transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>
    );
  }
);

MobileMiniPlayer.displayName = 'MobileMiniPlayer';
