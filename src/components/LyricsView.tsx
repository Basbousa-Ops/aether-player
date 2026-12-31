import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Clapperboard,
  Disc3,
  Loader2,
  Mic2,
  Minus,
  Music,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { formatReleaseDate, getThumbnailUrl, isRtlText } from '../lib/format';
import {
  computeLineWords,
  findActiveLineIndex,
  getSyncTypeLabel,
  getWordFillStyle,
  isRealSyncedLyrics,
  parseFurigana,
  romanizeCjk,
} from '../lib/lyricsHelper';
import { usePlayerStore } from '../store/playerStore';

export const LyricsView: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const lyricsLoading = usePlayerStore((s) => s.lyricsLoading);
  const lyricsSettings = usePlayerStore((s) => s.lyricsSettings);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const storePositionMs = usePlayerStore((s) => s.positionMs);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const adjustLyricsOffset = usePlayerStore((s) => s.adjustLyricsOffset);
  const resetLyricsOffset = usePlayerStore((s) => s.resetLyricsOffset);
  const refreshLyrics = usePlayerStore((s) => s.refreshLyrics);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);

  const [livePosMs, setLivePosMs] = useState(storePositionMs);
  const [freeScrolling, setFreeScrolling] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const programmaticScrollRef = useRef(false);
  const freeScrollTimerRef = useRef<number | null>(null);
  const lastActiveIdxRef = useRef<number>(-1);

  useEffect(() => {
    setLivePosMs(storePositionMs);
  }, [storePositionMs]);

  useEffect(() => {
    return audioEngine.subscribeTime((ms) => {
      setLivePosMs(ms);
    });
  }, []);

  // Reset scroll state on track change
  useEffect(() => {
    setFreeScrolling(false);
    lastActiveIdxRef.current = -1;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [currentTrack?.id]);

  const isSynced = isRealSyncedLyrics(lyrics);

  const effectiveMs = livePosMs + (lyrics?.offset_ms ?? 0);
  const activeIdx = isSynced && lyrics ? findActiveLineIndex(lyrics.lines, effectiveMs) : -1;

  // Smooth auto-scroll to active line unless user is free-scrolling
  useEffect(() => {
    if (!isSynced || freeScrolling || activeIdx < 0) return;
    if (activeIdx === lastActiveIdxRef.current) return;
    lastActiveIdxRef.current = activeIdx;

    const target = lineRefs.current[activeIdx];
    const container = scrollContainerRef.current;
    if (!target || !container) return;

    programmaticScrollRef.current = true;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const desiredTop =
      container.scrollTop +
      (targetRect.top - containerRect.top) -
      containerRect.height * 0.36;

    container.scrollTo({
      top: Math.max(0, desiredTop),
      behavior: 'smooth',
    });

    window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 550);
  }, [activeIdx, isSynced, freeScrolling]);

  const handleUserScroll = () => {
    if (programmaticScrollRef.current) return;
    if (!isSynced) return;
    setFreeScrolling(true);
    if (freeScrollTimerRef.current) {
      window.clearTimeout(freeScrollTimerRef.current);
    }
  };

  const handleResumeSync = () => {
    setFreeScrolling(false);
    lastActiveIdxRef.current = -1;
  };

  if (!currentTrack) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-10 text-center">
        <div className="glass-panel flex h-20 w-20 items-center justify-center rounded-3xl mb-4">
          <Mic2 className="h-9 w-9 text-white/40" />
        </div>
        <h2 className="text-xl font-bold text-white/90">Spicy Lyrics</h2>
        <p className="mt-1.5 max-w-sm text-sm text-white/50">
          Start playing any song to experience word-by-word Overglow karaoke lyrics with full Arabic RTL & English sync.
        </p>
      </div>
    );
  }

  const artUrl = getThumbnailUrl(currentTrack.artwork_url, proxyPort, 'hero', artworkQuality);
  const releaseLabel = formatReleaseDate(currentTrack.release_date);
  const offsetMs = lyrics?.offset_ms ?? 0;

  const renderTransformedText = (rawText: string) => {
    const segments = parseFurigana(rawText);
    return segments.map((seg, idx) => {
      if (lyricsSettings.romanizeCjk) {
        const sourceForRomanize =
          lyricsSettings.furigana && seg.reading ? seg.reading : seg.base;
        return <React.Fragment key={idx}>{romanizeCjk(sourceForRomanize)}</React.Fragment>;
      }
      if (lyricsSettings.furigana && seg.reading) {
        return (
          <ruby key={idx}>
            {seg.base}
            <rt>{seg.reading}</rt>
          </ruby>
        );
      }
      return <React.Fragment key={idx}>{seg.base}</React.Fragment>;
    });
  };

  return (
    <div className="relative flex h-full w-full flex-col lg:grid lg:grid-cols-[340px_1fr] gap-6 p-6 overflow-hidden">
      {/* LEFT: Floating Album Art & Metadata + Sync Offset Controls */}
      <div className="flex flex-col items-center lg:items-start justify-center shrink-0">
        <div className="glass-panel w-full max-w-[330px] rounded-3xl p-5 space-y-4">
          {/* Glowing Album Cover */}
          <div className="relative mx-auto aspect-square w-full max-w-[270px] overflow-hidden rounded-2xl border border-white/15 shadow-2xl">
            {artUrl ? (
              <img
                src={artUrl}
                alt={currentTrack.title}
                className={`h-full w-full object-cover transition-transform duration-700 ${
                  isPlaying ? 'scale-[1.03]' : 'scale-100'
                }`}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-white/[0.06]">
                <Music className="h-14 w-14 text-white/25" />
              </div>
            )}
            <div
              className="pointer-events-none absolute inset-0 rounded-2xl"
              style={{
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -30px 60px rgba(0,0,0,0.35)',
              }}
            />
          </div>

          {/* Track Meta */}
          <div className="space-y-1">
            <h1
              dir={isRtlText(currentTrack.title) ? 'rtl' : 'ltr'}
              className={`text-lg font-bold tracking-tight text-white line-clamp-2 ${
                isRtlText(currentTrack.title) ? 'lyric-rtl text-right' : ''
              }`}
            >
              {currentTrack.title}
            </h1>
            <p className="text-sm font-medium text-white/70 truncate">
              {currentTrack.artist}
            </p>
            {currentTrack.album && (
              <p className="text-xs text-white/45 truncate">
                {currentTrack.album}
              </p>
            )}
          </div>

          {/* Badges: Release Date + Sync Provider */}
          <div className="flex flex-wrap items-center gap-1.5">
            {releaseLabel && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-white/85">
                <Calendar className="h-3 w-3 text-[var(--aether-secondary)]" />
                {releaseLabel}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white/75">
              <Sparkles className="h-3 w-3 text-[var(--aether-accent)]" />
              {getSyncTypeLabel(lyrics)}
            </span>
            {lyrics?.provider && (
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] text-white/50">
                {lyrics.provider}
              </span>
            )}
          </div>

          {/* Timing Offset Stepper + Actions */}
          <div className="space-y-2 pt-1 border-t border-white/[0.08]">
            <div className="flex items-center justify-between text-[11px] text-white/55">
              <span>Timing Offset</span>
              <span className="font-mono text-white/85">
                {offsetMs >= 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
              </span>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
              <button
                type="button"
                onClick={() => void adjustLyricsOffset(-100)}
                className="glass-pill flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-medium text-white/80 hover:text-white"
              >
                <Minus className="h-3 w-3" />
                100ms
              </button>
              <button
                type="button"
                onClick={() => void resetLyricsOffset()}
                title="Reset timing offset to 0ms"
                className="glass-pill flex h-8 w-8 items-center justify-center rounded-xl text-white/65 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void adjustLyricsOffset(100)}
                className="glass-pill flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-medium text-white/80 hover:text-white"
              >
                <Plus className="h-3 w-3" />
                100ms
              </button>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void refreshLyrics()}
                disabled={lyricsLoading}
                className="glass-pill flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium text-white/80 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${lyricsLoading ? 'animate-spin' : ''}`}
                />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setCinemaOpen(true)}
                className="accent-glow-btn flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-white"
              >
                <Clapperboard className="h-3.5 w-3.5" />
                Cinema
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT: Luminous Scrolling Spicy Lyrics Stage */}
      <div className="lyrics-font-surface relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl glass-panel">
        {/* Top & Bottom soft gradient masks */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 bg-gradient-to-b from-[#090b14]/80 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-20 bg-gradient-to-t from-[#090b14]/85 to-transparent" />

        {lyricsLoading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-white/60">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--aether-secondary)]" />
            <span className="text-sm font-medium">Fetching synced lyrics…</span>
          </div>
        ) : lyrics?.sync_type === 'instrumental' ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
            <div
              className="flex h-24 w-24 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] animate-pulse-glow"
              style={{
                boxShadow:
                  '0 0 50px color-mix(in srgb, var(--aether-accent) 45%, transparent)',
              }}
            >
              <Disc3 className="h-10 w-10 text-white/85 animate-vinyl" />
            </div>
            <div>
              <h3 className="text-2xl font-bold text-white">Instrumental</h3>
              <p className="mt-1 text-sm text-white/55">
                Sit back and let the Overglow ambient visuals breathe with the music.
              </p>
            </div>
          </div>
        ) : isSynced && lyrics ? (
          <div
            ref={scrollContainerRef}
            onScroll={handleUserScroll}
            className="aether-scroll flex-1 overflow-y-auto px-8 py-28 space-y-6"
          >
            {lyrics.lines.map((line, idx) => {
              const rtl = isRtlText(line.text);
              const isCurrent = idx === activeIdx;
              const isPast = activeIdx >= 0 && idx < activeIdx;
              const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : idx;
              const nextLine = lyrics.lines[idx + 1];

              const lineEndMs =
                line.end_ms && line.end_ms > line.start_ms + 150
                  ? line.end_ms
                  : nextLine && nextLine.start_ms > line.start_ms + 250
                    ? Math.min(line.start_ms + 6500, nextLine.start_ms - 80)
                    : line.start_ms + 2500;
              const lineProgress = isCurrent
                ? Math.max(
                    0,
                    Math.min(
                      1,
                      (effectiveMs - line.start_ms) /
                        Math.max(300, lineEndMs - line.start_ms)
                    )
                  )
                : isPast
                  ? 1
                  : 0;

              const words =
                lyricsSettings.highlightMode === 'word'
                  ? computeLineWords(
                      line,
                      nextLine,
                      effectiveMs,
                      isCurrent,
                      isPast
                    )
                  : null;

              const opacityClass = isCurrent
                ? 'opacity-100'
                : dist === 1
                  ? 'opacity-55 hover:opacity-95'
                  : dist === 2
                    ? 'opacity-35 hover:opacity-90'
                    : 'opacity-22 hover:opacity-85';

              const blurStyle: React.CSSProperties =
                !isCurrent && dist >= 3
                  ? { filter: 'blur(0.7px)' }
                  : {};

              return (
                <button
                  key={`${idx}-${line.start_ms}`}
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  type="button"
                  dir={rtl ? 'rtl' : 'ltr'}
                  onClick={() => {
                    setFreeScrolling(false);
                    seekTo(Math.max(0, line.start_ms - offsetMs));
                  }}
                  style={blurStyle}
                  className={`group block w-full rounded-2xl px-4 py-2 transition-all duration-300 ease-out cursor-pointer hover:bg-white/[0.04] hover:blur-none ${
                    rtl ? 'text-right lyric-rtl' : 'text-left'
                  } ${opacityClass} ${
                    isCurrent ? 'scale-[1.02] origin-left' : 'scale-100'
                  }`}
                >
                  <div
                    className={`font-bold tracking-tight leading-snug transition-all duration-300 ${
                      isCurrent
                        ? 'text-2xl sm:text-3xl md:text-[34px]'
                        : 'text-xl sm:text-2xl md:text-[26px]'
                    }`}
                  >
                    <span className="lyrics-scaled-line inline-block">
                      {words ? (
                        words.map((w, wIdx) => {
                          const cls = w.isActive
                            ? 'lyric-word lyric-word-active'
                            : w.isSung
                              ? 'lyric-word lyric-word-sung'
                              : isCurrent
                                ? 'lyric-word'
                                : 'lyric-word text-white/75';
                          return (
                            <React.Fragment key={wIdx}>
                              <span
                                className={cls}
                                style={
                                  w.isActive
                                    ? getWordFillStyle(w.progress, rtl)
                                    : undefined
                                }
                              >
                                {renderTransformedText(w.text)}
                              </span>
                              {wIdx < words.length - 1 ? ' ' : ''}
                            </React.Fragment>
                          );
                        })
                      ) : lyricsSettings.highlightMode === 'fill' && isCurrent ? (
                        <span
                          className="lyric-line-fill"
                          style={getWordFillStyle(lineProgress, rtl)}
                        >
                          {renderTransformedText(line.text || '♪')}
                        </span>
                      ) : (
                        <span
                          className={
                            isCurrent
                              ? 'lyric-line-active'
                              : isPast
                                ? 'text-white/85'
                                : 'text-white/70'
                          }
                        >
                          {renderTransformedText(line.text || '♪')}
                        </span>
                      )}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : lyrics?.plain_text ? (
          <div className="aether-scroll flex-1 overflow-y-auto px-10 py-14 space-y-3">
            {lyrics.plain_text.split('\n').map((rawLine, idx) => {
              const trimmed = rawLine.trim();
              if (!trimmed) return <div key={idx} className="h-3" />;
              const rtl = isRtlText(trimmed);
              return (
                <p
                  key={idx}
                  dir={rtl ? 'rtl' : 'ltr'}
                  className={`text-xl font-semibold leading-relaxed text-white/85 ${
                    rtl ? 'text-right lyric-rtl' : 'text-left'
                  }`}
                >
                  <span className="lyrics-scaled-line inline-block">
                    {renderTransformedText(trimmed)}
                  </span>
                </p>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <Mic2 className="h-10 w-10 text-white/30" />
            <div className="text-base font-semibold text-white/80">
              No lyrics found for this track
            </div>
            <p className="max-w-xs text-xs text-white/45">
              Try refreshing or swapping the audio source if the song title differs slightly.
            </p>
            <button
              type="button"
              onClick={() => void refreshLyrics()}
              className="glass-pill mt-1 rounded-full px-4 py-1.5 text-xs font-semibold text-white/85"
            >
              Try Again
            </button>
          </div>
        )}

        {/* Free-Scroll "Resume sync" floating pill */}
        {freeScrolling && isSynced && (
          <button
            type="button"
            onClick={handleResumeSync}
            className="accent-glow-btn absolute bottom-5 right-6 z-20 flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white shadow-2xl animate-fade-up"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Resume sync
          </button>
        )}
      </div>
    </div>
  );
};
