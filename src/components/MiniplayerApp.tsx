import React, { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  AlignCenter,
  Calendar,
  Maximize2,
  Mic2,
  Music,
  Pause,
  Pin,
  PinOff,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import {
  formatReleaseDate,
  formatTime,
  getProxiedArtworkUrl,
  isRtlText,
} from '../lib/format';
import {
  computeLineWords,
  findActiveLineIndex,
  getWordFillStyle,
} from '../lib/lyricsHelper';
import type { PlayerSyncState } from '../types/aether';

export const MiniplayerApp: React.FC = () => {
  const [syncState, setSyncState] = useState<PlayerSyncState | null>(null);
  const [proxyPort, setProxyPort] = useState<number | null>(null);
  const [lyricsOnly, setLyricsOnly] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [freeScrolling, setFreeScrolling] = useState(false);
  const [livePosMs, setLivePosMs] = useState(0);

  const syncAnchorRef = useRef<{ posMs: number; at: number; playing: boolean; durMs: number }>({
    posMs: 0,
    at: performance.now(),
    playing: false,
    durMs: 0,
  });

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const programmaticScrollRef = useRef(false);
  const lastActiveIdxRef = useRef(-1);

  useEffect(() => {
    document.body.style.background = 'transparent';
    document.documentElement.style.background = 'transparent';
  }, []);

  // Hydrate state + subscribe to Tauri "aether://player-state"
  useEffect(() => {
    if (!isTauriEnv()) return;

    const applyState = (st: PlayerSyncState | null) => {
      if (!st) return;
      setSyncState(st);
      syncAnchorRef.current = {
        posMs: st.position_ms,
        at: performance.now(),
        playing: st.is_playing,
        durMs: st.duration_ms,
      };
      setLivePosMs(st.position_ms);
      document.documentElement.style.setProperty(
        '--aether-accent',
        st.accent_color || '#7c6cff'
      );
      document.documentElement.style.setProperty(
        '--aether-secondary',
        st.secondary_color || '#38bdf8'
      );
    };

    void api
      .getAppInfo()
      .then((info) => setProxyPort(info.proxy_port))
      .catch(() => {});

    void api
      .getPlayerState()
      .then(applyState)
      .catch(() => {});

    let unlisten: (() => void) | undefined;
    void listen<PlayerSyncState>('aether://player-state', (event) => {
      applyState(event.payload);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, []);

  // ONLY run RAF while actively playing and window is visible, throttled to ~50ms (20fps)
  const isPlaying = syncState?.is_playing === true;
  useEffect(() => {
    if (!isPlaying) return;

    let rafId: number | null = null;
    let lastEmit = 0;

    const stop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now: number) => {
      rafId = null;
      if (document.hidden) return;
      const a = syncAnchorRef.current;
      if (!a.playing) return;

      if (now - lastEmit >= 50) {
        lastEmit = now;
        const extrapolated = a.posMs + (now - a.at);
        const clamped = a.durMs > 0 ? Math.min(a.durMs, extrapolated) : extrapolated;
        setLivePosMs(clamped);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const start = () => {
      if (rafId === null && !document.hidden) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        start();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    start();

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isPlaying]);

  useEffect(() => {
    setFreeScrolling(false);
    lastActiveIdxRef.current = -1;
  }, [syncState?.track?.id]);

  const lyrics = syncState?.lyrics ?? null;
  const isSynced =
    lyrics != null &&
    (lyrics.sync_type === 'word' || lyrics.sync_type === 'line') &&
    lyrics.lines.length > 0;
  const offsetMs = lyrics?.offset_ms ?? 0;
  const effectiveMs = livePosMs + offsetMs;
  const activeIdx = isSynced ? findActiveLineIndex(lyrics.lines, effectiveMs) : -1;

  useEffect(() => {
    if (!isSynced || freeScrolling || activeIdx < 0) return;
    if (activeIdx === lastActiveIdxRef.current) return;
    lastActiveIdxRef.current = activeIdx;

    const target = lineRefs.current[activeIdx];
    const container = scrollRef.current;
    if (!target || !container) return;

    programmaticScrollRef.current = true;
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const top =
      container.scrollTop + (tRect.top - cRect.top) - cRect.height * 0.35;
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    window.setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 500);
  }, [activeIdx, isSynced, freeScrolling]);

  const sendCmd = (action: string, payload?: unknown) => {
    if (!isTauriEnv()) return;
    void api.sendMiniplayerCommand(action, payload).catch(() => {});
  };

  const handleTogglePin = async () => {
    const next = !alwaysOnTop;
    setAlwaysOnTop(next);
    if (isTauriEnv()) {
      await api.setMiniplayerAlwaysOnTop(next).catch(() => {});
    }
  };

  const handleExpandToMain = () => {
    if (!isTauriEnv()) return;
    void api.expandFromMiniplayer().catch(() => {
      sendCmd('open-main');
    });
  };

  const handleClose = () => {
    if (!isTauriEnv()) return;
    void getCurrentWindow().close().catch(() => {});
  };

  const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!syncState || syncState.duration_ms <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetMs = Math.round(frac * syncState.duration_ms);
    setLivePosMs(targetMs);
    syncAnchorRef.current.posMs = targetMs;
    syncAnchorRef.current.at = performance.now();
    sendCmd('seek', { position_ms: targetMs });
  };

  const accent = syncState?.accent_color || '#7c6cff';
  const secondary = syncState?.secondary_color || '#38bdf8';
  const track = syncState?.track ?? null;
  const artUrl = getProxiedArtworkUrl(track?.artwork_url, proxyPort);
  const releaseLabel = formatReleaseDate(track?.release_date);
  const durationMs = syncState?.duration_ms || track?.duration_ms || 0;
  const progressPct =
    durationMs > 0 ? Math.max(0, Math.min(100, (livePosMs / durationMs) * 100)) : 0;

  const loopy = syncState?.loopy ?? null;
  const durationSec = durationMs / 1000;
  const aPct =
    loopy?.start_sec != null && durationSec > 0
      ? Math.max(0, Math.min(100, (loopy.start_sec / durationSec) * 100))
      : null;
  const bPct =
    loopy?.end_sec != null && durationSec > 0
      ? Math.max(0, Math.min(100, (loopy.end_sec / durationSec) * 100))
      : null;

  return (
    <div
      className="group/mini relative flex h-screen w-screen flex-col overflow-hidden rounded-2xl border border-white/15 text-white select-none shadow-2xl"
      style={{
        background: `radial-gradient(circle at 18% 15%, color-mix(in srgb, ${accent} 34%, rgba(12,14,24,0.95)), rgba(10, 12, 20, 0.94) 58%, color-mix(in srgb, ${secondary} 22%, rgba(8,10,18,0.97)))`,
      }}
    >
      {/* Top Drag Bar */}
      <div
        data-tauri-drag-region
        className={`relative z-20 flex h-9 shrink-0 items-center justify-between px-3 border-b border-white/[0.08] bg-black/30 transition-opacity duration-200 ${
          lyricsOnly ? 'opacity-20 group-hover/mini:opacity-100' : 'opacity-100'
        }`}
      >
        <div data-tauri-drag-region className="flex items-center gap-1.5 min-w-0">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              background: `linear-gradient(135deg, ${accent}, ${secondary})`,
              boxShadow: `0 0 8px ${accent}`,
            }}
          />
          <span
            data-tauri-drag-region
            className="truncate text-[11px] font-semibold tracking-wide text-white/75"
          >
            {lyricsOnly ? track?.title || 'Aether Lyrics' : 'Aether Miniplayer'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setLyricsOnly((v) => !v)}
            title={lyricsOnly ? 'Switch to Compact Mode' : 'Switch to Lyrics-Only Mode'}
            className={`flex h-6 items-center gap-1 rounded-full px-2 text-[10px] font-semibold transition-all ${
              lyricsOnly
                ? 'bg-white/20 text-white'
                : 'bg-white/[0.07] text-white/70 hover:bg-white/15 hover:text-white'
            }`}
          >
            <AlignCenter className="h-3 w-3" />
            <span>{lyricsOnly ? 'Compact' : 'Lyrics Only'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleTogglePin()}
            title={alwaysOnTop ? 'Unpin Always on Top' : 'Pin Always on Top'}
            className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
              alwaysOnTop
                ? 'bg-white/15 text-[var(--aether-secondary)]'
                : 'text-white/55 hover:bg-white/10 hover:text-white'
            }`}
          >
            {alwaysOnTop ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={handleExpandToMain}
            title="Return to Full Player"
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/70 hover:bg-white/15 hover:text-white transition-colors"
          >
            <Maximize2 className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={handleClose}
            title="Close Miniplayer"
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/60 hover:bg-rose-500/80 hover:text-white transition-colors"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Compact Track Header */}
      {!lyricsOnly && (
        <div className="relative z-10 flex items-center gap-3 px-3.5 pt-3 pb-2 shrink-0">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-white/[0.07] shadow-lg">
            {artUrl ? (
              <img
                src={artUrl}
                alt={track?.title || 'Cover'}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white/30">
                <Music className="h-5 w-5" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-white">
              {track?.title || 'Nothing playing'}
            </div>
            <div className="truncate text-xs text-white/65">
              {track?.artist || 'Play a song in Aether'}
            </div>
            {releaseLabel && (
              <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-white/55">
                <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                <span>{releaseLabel}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Synced Lyrics Body */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-8 bg-gradient-to-b from-black/45 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-10 bg-gradient-to-t from-black/55 to-transparent" />

        {isSynced ? (
          <div
            ref={scrollRef}
            onScroll={() => {
              if (!programmaticScrollRef.current) setFreeScrolling(true);
            }}
            className="aether-scroll h-full overflow-y-auto px-4 py-12 space-y-3.5"
          >
            {lyrics.lines.map((line, idx) => {
              const rtl = isRtlText(line.text);
              const isCurrent = idx === activeIdx;
              const isPast = activeIdx >= 0 && idx < activeIdx;
              const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : idx;
              const words = computeLineWords(
                line,
                lyrics.lines[idx + 1],
                effectiveMs,
                isCurrent,
                isPast
              );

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
                    sendCmd('seek', { position_ms: Math.max(0, line.start_ms - offsetMs) });
                  }}
                  className={`block w-full rounded-xl px-2 py-1 transition-all duration-200 cursor-pointer hover:bg-white/[0.06] ${
                    rtl ? 'text-right lyric-rtl' : 'text-left'
                  } ${
                    isCurrent
                      ? 'opacity-100 scale-[1.02]'
                      : dist === 1
                        ? 'opacity-50 hover:opacity-90'
                        : 'opacity-25 hover:opacity-80'
                  }`}
                >
                  <div
                    className={`font-bold leading-snug ${
                      isCurrent
                        ? lyricsOnly
                          ? 'text-xl'
                          : 'text-[17px]'
                        : lyricsOnly
                          ? 'text-base'
                          : 'text-sm'
                    }`}
                  >
                    {words.map((w, wIdx) => (
                      <React.Fragment key={wIdx}>
                        <span
                          className={
                            w.isActive
                              ? 'lyric-word lyric-word-active'
                              : w.isSung
                                ? 'lyric-word lyric-word-sung'
                                : 'lyric-word'
                          }
                          style={
                            w.isActive
                              ? getWordFillStyle(w.progress, rtl)
                              : undefined
                          }
                        >
                          {w.text}
                        </span>
                        {wIdx < words.length - 1 ? ' ' : ''}
                      </React.Fragment>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        ) : lyrics?.plain_text ? (
          <div className="aether-scroll h-full overflow-y-auto px-4 py-6 space-y-2">
            {lyrics.plain_text.split('\n').map((l, idx) => {
              const trimmed = l.trim();
              if (!trimmed) return <div key={idx} className="h-2" />;
              const rtl = isRtlText(trimmed);
              return (
                <p
                  key={idx}
                  dir={rtl ? 'rtl' : 'ltr'}
                  className={`text-sm font-medium text-white/80 ${
                    rtl ? 'text-right lyric-rtl' : 'text-left'
                  }`}
                >
                  {trimmed}
                </p>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-white/45">
            <Mic2 className="h-7 w-7 opacity-50" />
            <span className="text-xs">
              {track ? 'No synced lyrics for this track' : 'Waiting for music…'}
            </span>
          </div>
        )}

        {freeScrolling && isSynced && (
          <button
            type="button"
            onClick={() => {
              setFreeScrolling(false);
              lastActiveIdxRef.current = -1;
            }}
            className="accent-glow-btn absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-white shadow-xl"
          >
            <Sparkles className="h-3 w-3" />
            Resume sync
          </button>
        )}
      </div>

      {/* Bottom Seekbar + Compact Controls */}
      <div
        className={`relative z-20 shrink-0 border-t border-white/[0.08] bg-black/35 px-3.5 transition-all ${
          lyricsOnly
            ? 'py-2 opacity-30 group-hover/mini:opacity-100'
            : 'py-2.5 opacity-100'
        }`}
      >
        <div
          onClick={handleSeekClick}
          className="group relative flex h-4 cursor-pointer items-center"
        >
          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            {durationSec > 0 &&
              loopy?.skip_zones?.map((z) => (
                <div
                  key={z.id}
                  className="skip-zone-stripes absolute inset-y-0"
                  style={{
                    left: `${(z.start_sec / durationSec) * 100}%`,
                    width: `${Math.max(1, ((z.end_sec - z.start_sec) / durationSec) * 100)}%`,
                  }}
                />
              ))}
            {aPct !== null && bPct !== null && bPct > aPct && (
              <div
                className="absolute inset-y-0 rounded-full"
                style={{
                  left: `${aPct}%`,
                  width: `${bPct - aPct}%`,
                  background:
                    'linear-gradient(90deg, rgba(168,85,247,0.75), rgba(56,189,248,0.75))',
                }}
              />
            )}
            <div
              className="absolute inset-y-0 left-0 rounded-full"
              style={{
                width: `${progressPct}%`,
                background: `linear-gradient(90deg, ${accent}, ${secondary})`,
              }}
            />
          </div>
        </div>

        {!lyricsOnly && (
          <div className="mt-1 flex items-center justify-between">
            <span className="font-mono text-[10px] text-white/50">
              {formatTime(livePosMs)}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sendCmd('prev')}
                className="flex h-7 w-7 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
              >
                <SkipBack className="h-3.5 w-3.5 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => sendCmd('toggle')}
                className="accent-glow-btn flex h-8 w-8 items-center justify-center rounded-full text-white"
              >
                {syncState?.is_playing ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => sendCmd('next')}
                className="flex h-7 w-7 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"
              >
                <SkipForward className="h-3.5 w-3.5 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => sendCmd('repeat')}
                title={`Repeat: ${syncState?.repeat_mode ?? 'off'}`}
                className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10 ${
                  syncState?.repeat_mode && syncState.repeat_mode !== 'off'
                    ? 'text-[var(--aether-secondary)]'
                    : 'text-white/50 hover:text-white'
                }`}
              >
                {syncState?.repeat_mode === 'one' ? (
                  <Repeat1 className="h-3.5 w-3.5" />
                ) : (
                  <Repeat className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <span className="font-mono text-[10px] text-white/50">
              {formatTime(durationMs)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
