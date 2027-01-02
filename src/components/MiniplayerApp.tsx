import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { animate, AnimatePresence, motion, type AnimationPlaybackControls } from 'motion/react';
import { listen } from '@tauri-apps/api/event';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  CassetteTape,
  Disc3,
  Image as ImageIcon,
  Maximize2,
  Mic2,
  Music,
  Pause,
  Pin,
  PinOff,
  Play,
  Repeat,
  Repeat1,
  Repeat2,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import { powerManager } from '../lib/powerManager';
import {
  formatSecPrecise,
  formatTime,
  getProxiedArtworkUrl,
  isRtlText,
} from '../lib/format';
import {
  findActiveLineIndex,
  getInstrumentalGapProgress,
  isRealSyncedLyrics,
  resolveLineWords,
} from '../lib/lyricsHelper';
import { APPLE_EASE, computeRubberBand, SPRING_SCRUB_CLICK } from '../lib/motion';
import type { LyricWord, PlayerSyncState } from '../types/aether';
import { FluidSlider } from './ui/FluidSlider';

type MiniplayerSkin = 'cover' | 'vinyl' | 'cassette' | 'lyrics';

const SKIN_ORDER: MiniplayerSkin[] = ['cover', 'vinyl', 'cassette', 'lyrics'];
const SKIN_LABELS: Record<MiniplayerSkin, string> = {
  cover: 'Cover',
  vinyl: 'Vinyl',
  cassette: 'Cassette',
  lyrics: 'Lyrics',
};
const LS_MINIPLAYER_SKIN = 'aether_miniplayer_skin_v1';

function loadSavedSkin(): MiniplayerSkin {
  try {
    const raw = localStorage.getItem(LS_MINIPLAYER_SKIN);
    if (raw === 'cover' || raw === 'vinyl' || raw === 'cassette' || raw === 'lyrics') {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'cover';
}

export const MiniplayerApp: React.FC = () => {
  const [syncState, setSyncState] = useState<PlayerSyncState | null>(null);
  const [proxyPort, setProxyPort] = useState<number | null>(null);
  const [skin, setSkin] = useState<MiniplayerSkin>(loadSavedSkin);
  const [lastVisualSkin, setLastVisualSkin] = useState<'cover' | 'vinyl' | 'cassette'>(() => {
    const initial = loadSavedSkin();
    return initial === 'lyrics' ? 'cover' : initial;
  });
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [freeScrolling, setFreeScrolling] = useState(false);
  const [displayedSec, setDisplayedSec] = useState(0);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [instrumentalGapAfterIdx, setInstrumentalGapAfterIdx] = useState<number | null>(null);
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const [localVolume, setLocalVolume] = useState(0.85);

  const livePosMsRef = useRef(0);
  const syncAnchorRef = useRef<{
    posMs: number;
    at: number;
    playing: boolean;
    durMs: number;
    trackId: string | null;
  }>({
    posMs: 0,
    at: performance.now(),
    playing: false,
    durMs: 0,
    trackId: null,
  });

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const expectedScrollTopRef = useRef<number | null>(null);
  const wheelAccumRef = useRef(0);
  const wheelResetTimerRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const pointerStartYRef = useRef<number | null>(null);
  const lastActiveIdxRef = useRef(-1);
  const activeIdxRef = useRef(-1);
  const instrumentalGapAfterIdxRef = useRef<number | null>(null);
  const activeWordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const activeLineWordsRef = useRef<LyricWord[]>([]);
  const gapDotRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const seekTrackRef = useRef<HTMLDivElement | null>(null);
  const seekTrackShellRef = useRef<HTMLDivElement | null>(null);
  const seekFillRef = useRef<HTMLDivElement | null>(null);
  const seekThumbRef = useRef<HTMLSpanElement | null>(null);
  const isScrubbingRef = useRef(false);
  const seekHoldUntilRef = useRef(0);
  const isDraggingVolRef = useRef(false);
  const volSyncHoldUntilRef = useRef(0);
  const [seekHovered, setSeekHovered] = useState(false);
  const [seekDragging, setSeekDragging] = useState(false);
  const seekFracRef = useRef(0);
  const seekOverdragRef = useRef(0);
  const seekFracAnimRef = useRef<AnimationPlaybackControls | null>(null);
  const seekOverdragAnimRef = useRef<AnimationPlaybackControls | null>(null);

  const applySeekFracDom = useCallback((frac: number) => {
    const f = Math.max(0, Math.min(1, frac));
    seekFracRef.current = f;
    if (seekFillRef.current) {
      seekFillRef.current.style.transform = `scaleX(${f})`;
    }
    if (seekThumbRef.current && seekTrackRef.current) {
      const x = f * seekTrackRef.current.clientWidth;
      seekThumbRef.current.style.transform = `translate3d(${x}px, -50%, 0)`;
    }
  }, []);

  const applySeekOverdragDom = useCallback((px: number) => {
    seekOverdragRef.current = px;
    if (seekTrackShellRef.current) {
      seekTrackShellRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
    }
  }, []);

  const applySeekDom = useCallback(
    (posMs: number, durMs: number) => {
      const frac = durMs > 0 ? Math.max(0, Math.min(1, posMs / durMs)) : 0;
      if (!seekFracAnimRef.current) {
        applySeekFracDom(frac);
      }
    },
    [applySeekFracDom],
  );

  useEffect(() => {
    return () => {
      seekFracAnimRef.current?.stop();
      seekOverdragAnimRef.current?.stop();
    };
  }, []);

  const syncActiveWordsDom = useCallback((effectiveMs: number) => {
    const words = activeLineWordsRef.current;
    const refs = activeWordRefs.current;
    for (let i = 0; i < words.length; i++) {
      const el = refs[i];
      if (!el) continue;
      const w = words[i];
      if (effectiveMs <= w.start_ms) {
        if (el.className !== 'lyric-word') {
          el.className = 'lyric-word';
        }
        if (el.style.getPropertyValue('--word-p')) {
          el.style.removeProperty('--word-p');
        }
      } else if (effectiveMs >= w.end_ms) {
        if (el.className !== 'lyric-word lyric-word-sung') {
          el.className = 'lyric-word lyric-word-sung';
        }
        if (el.style.getPropertyValue('--word-p')) {
          el.style.removeProperty('--word-p');
        }
      } else {
        const dur = Math.max(80, w.end_ms - w.start_ms);
        const pct = `${Math.round(Math.max(0, Math.min(1, (effectiveMs - w.start_ms) / dur)) * 100)}%`;
        if (el.className !== 'lyric-word lyric-word-active') {
          el.className = 'lyric-word lyric-word-active';
        }
        if (el.style.getPropertyValue('--word-p') !== pct) {
          el.style.setProperty('--word-p', pct);
        }
      }
    }
  }, []);

  const syncGapDotsDom = useCallback((progress: number) => {
    const dots = gapDotRefs.current;
    for (let dotIdx = 0; dotIdx < 3; dotIdx++) {
      const el = dots[dotIdx];
      if (!el) continue;
      const p = Math.max(0, Math.min(1, (progress - dotIdx / 3) * 3));
      const nextOpacity = (0.25 + p * 0.75).toFixed(3);
      const nextTransform = `scale(${(0.8 + p * 0.4).toFixed(3)})`;
      if (el.style.opacity !== nextOpacity) el.style.opacity = nextOpacity;
      if (el.style.transform !== nextTransform) el.style.transform = nextTransform;
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('aether-miniplayer');
    document.body.style.background = 'transparent';
    document.documentElement.style.background = 'transparent';
    return () => {
      document.documentElement.classList.remove('aether-miniplayer');
    };
  }, []);

  // Resize miniplayer window cleanly on mount (320x320), Lyrics-only mode (340x360), or Lyrics drawer (320x440)
  useEffect(() => {
    if (!isTauriEnv()) return;
    const isLyricsOnly = skin === 'lyrics';
    const targetWidth = isLyricsOnly ? 340 : 320;
    const targetHeight = isLyricsOnly ? 360 : lyricsOpen ? 440 : 320;
    void getCurrentWindow()
      .setSize(new LogicalSize(targetWidth, targetHeight))
      .catch(() => {});
  }, [lyricsOpen, skin]);

  const sendCmd = useCallback((action: string, payload?: unknown) => {
    if (!isTauriEnv()) return;
    void api.sendMiniplayerCommand(action, payload).catch(() => {});
  }, []);

  // Hydrate state + subscribe to Tauri "aether://player-state"
  useEffect(() => {
    if (!isTauriEnv()) return;

    const applyState = (st: PlayerSyncState | null) => {
      if (!st) return;
      setSyncState((prev) => {
        if (
          st.lyrics == null &&
          prev?.track?.id != null &&
          prev.track.id === st.track?.id &&
          prev.lyrics != null
        ) {
          return { ...st, lyrics: prev.lyrics };
        }
        return st;
      });

      const now = performance.now();
      const a = syncAnchorRef.current;
      const incomingTrackId = st.track?.id ?? null;
      const trackChanged = incomingTrackId !== a.trackId;
      const playToggled = st.is_playing !== a.playing;
      const inSeekHold = now < seekHoldUntilRef.current && !trackChanged && !playToggled;

      if (!inSeekHold) {
        const extrapolated = a.playing ? a.posMs + (now - a.at) : a.posMs;
        const drift = Math.abs(extrapolated - st.position_ms);
        const shouldSnap = trackChanged || playToggled || !st.is_playing || drift > 350;

        if (shouldSnap) {
          syncAnchorRef.current = {
            posMs: st.position_ms,
            at: now,
            playing: st.is_playing,
            durMs: st.duration_ms,
            trackId: incomingTrackId,
          };
          if (!isScrubbingRef.current) {
            livePosMsRef.current = st.position_ms;
            applySeekDom(st.position_ms, st.duration_ms);
            const nextSec = Math.floor(st.position_ms / 1000);
            setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));

            const ls = lyricsStateRef.current;
            const effectiveLyrics = st.lyrics ?? (trackChanged ? null : ls.lyrics);
            const effectiveSynced = isRealSyncedLyrics(effectiveLyrics);
            if (ls.lyricsVisible && effectiveSynced && effectiveLyrics) {
              const eff = st.position_ms + (effectiveLyrics.offset_ms ?? 0);
              const idx = findActiveLineIndex(effectiveLyrics.lines, eff);
              if (idx !== activeIdxRef.current) {
                activeIdxRef.current = idx;
                setActiveIdx(idx);
              }
              const gap = getInstrumentalGapProgress(effectiveLyrics.lines, eff);
              const nextGapAfter = gap ? gap.afterIndex : null;
              if (nextGapAfter !== instrumentalGapAfterIdxRef.current) {
                instrumentalGapAfterIdxRef.current = nextGapAfter;
                setInstrumentalGapAfterIdx(nextGapAfter);
              }
              syncActiveWordsDom(eff);
              if (gap) syncGapDotsDom(gap.progress);
            } else if (trackChanged) {
              if (activeIdxRef.current !== -1) {
                activeIdxRef.current = -1;
                setActiveIdx(-1);
              }
              if (instrumentalGapAfterIdxRef.current !== null) {
                instrumentalGapAfterIdxRef.current = null;
                setInstrumentalGapAfterIdx(null);
              }
            }
          }
        } else {
          // Non-snap tick: keep monotonic clock untouched; only refresh duration
          syncAnchorRef.current.durMs = st.duration_ms;
        }
      }

      if (!isDraggingVolRef.current && now >= volSyncHoldUntilRef.current) {
        setLocalVolume(st.volume);
      }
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
      .then((st) => {
        applyState(st);
        if (st && st.track && !st.lyrics) {
          sendCmd('request-full-state');
        }
      })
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
  }, [sendCmd, syncActiveWordsDom, syncGapDotsDom]);

  const lyrics = syncState?.lyrics ?? null;
  const isSynced = isRealSyncedLyrics(lyrics);
  const offsetMs = lyrics?.offset_ms ?? 0;
  const lyricsVisible = skin === 'lyrics' || lyricsOpen;
  const isPlaying = syncState?.is_playing === true;

  const lyricsStateRef = useRef({
    lyricsVisible,
    isSynced,
    lyrics,
    offsetMs,
  });
  lyricsStateRef.current = {
    lyricsVisible,
    isSynced,
    lyrics,
    offsetMs,
  };

  // Resolve and cache the active line's word timings so RAF can sweep them at 60 FPS with 0 React re-renders
  const activeLineWords = useMemo<LyricWord[]>(() => {
    if (!isSynced || !lyrics || activeIdx < 0 || activeIdx >= lyrics.lines.length) {
      return [];
    }
    return resolveLineWords(lyrics.lines[activeIdx], lyrics.lines[activeIdx + 1]);
  }, [isSynced, lyrics, activeIdx]);

  activeLineWordsRef.current = activeLineWords;

  // Hydrate activeIdx / gap / word DOM styles whenever lyrics view, track, lyrics, play state, or scrub changes
  useLayoutEffect(() => {
    const posMs = scrubMs !== null ? scrubMs : livePosMsRef.current;
    if (!lyricsVisible || !isSynced || !lyrics) {
      if (activeIdxRef.current !== -1) {
        activeIdxRef.current = -1;
        setActiveIdx(-1);
      }
      if (instrumentalGapAfterIdxRef.current !== null) {
        instrumentalGapAfterIdxRef.current = null;
        setInstrumentalGapAfterIdx(null);
      }
      return;
    }

    const eff = posMs + offsetMs;
    const idx = findActiveLineIndex(lyrics.lines, eff);
    if (idx !== activeIdxRef.current) {
      activeIdxRef.current = idx;
      setActiveIdx(idx);
    }
    const gap = getInstrumentalGapProgress(lyrics.lines, eff);
    const nextGapAfter = gap ? gap.afterIndex : null;
    if (nextGapAfter !== instrumentalGapAfterIdxRef.current) {
      instrumentalGapAfterIdxRef.current = nextGapAfter;
      setInstrumentalGapAfterIdx(nextGapAfter);
    }
    syncActiveWordsDom(eff);
    if (gap) syncGapDotsDom(gap.progress);
  }, [
    activeIdx,
    activeLineWords,
    isPlaying,
    isSynced,
    lyrics,
    lyricsOpen,
    lyricsVisible,
    offsetMs,
    scrubMs,
    skin,
    syncActiveWordsDom,
    syncGapDotsDom,
    syncState?.track?.id,
  ]);

  // ONLY run RAF while actively playing and window is visible.
  // 60 FPS direct DOM seekbar + word karaoke sweep (0 React re-renders per frame);
  // 1x/sec time text; React state updates ONLY on activeIdx / instrumentalGap change.
  useEffect(() => {
    if (!isPlaying) return;

    let rafId: number | null = null;

    const stop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const tick = (now: number) => {
      rafId = null;
      if (powerManager.isSleeping()) return;
      const a = syncAnchorRef.current;
      if (!a.playing) return;

      if (!isScrubbingRef.current) {
        const extrapolated = a.posMs + (now - a.at);
        const clamped = a.durMs > 0 ? Math.min(a.durMs, extrapolated) : extrapolated;
        livePosMsRef.current = clamped;
        applySeekDom(clamped, a.durMs);

        const nextSec = Math.floor(clamped / 1000);
        setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));

        const ls = lyricsStateRef.current;
        if (ls.lyricsVisible && ls.isSynced && ls.lyrics) {
          const eff = clamped + ls.offsetMs;
          const idx = findActiveLineIndex(ls.lyrics.lines, eff);
          if (idx !== activeIdxRef.current) {
            activeIdxRef.current = idx;
            setActiveIdx(idx);
          }
          const gap = getInstrumentalGapProgress(ls.lyrics.lines, eff);
          const nextGapAfter = gap ? gap.afterIndex : null;
          if (nextGapAfter !== instrumentalGapAfterIdxRef.current) {
            instrumentalGapAfterIdxRef.current = nextGapAfter;
            setInstrumentalGapAfterIdx(nextGapAfter);
          }
          syncActiveWordsDom(eff);
          if (gap) syncGapDotsDom(gap.progress);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const start = () => {
      if (rafId === null && !powerManager.isSleeping()) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const unsubPower = powerManager.subscribe((st) => {
      if (st.sleeping) {
        stop();
      } else {
        start();
      }
    });

    start();

    return () => {
      stop();
      unsubPower();
    };
  }, [isPlaying, syncActiveWordsDom, syncGapDotsDom]);

  useEffect(() => {
    setFreeScrolling(false);
    lastActiveIdxRef.current = -1;
    expectedScrollTopRef.current = 0;
    wheelAccumRef.current = 0;
    touchStartYRef.current = null;
    pointerStartYRef.current = null;
  }, [syncState?.track?.id]);

  useEffect(() => {
    return () => {
      if (programmaticScrollTimerRef.current) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
      if (wheelResetTimerRef.current) {
        window.clearTimeout(wheelResetTimerRef.current);
      }
    };
  }, []);

  // Ensure volume drag state clears even if pointer is released outside the slider
  useEffect(() => {
    const releaseDrag = () => {
      if (isDraggingVolRef.current) {
        isDraggingVolRef.current = false;
        volSyncHoldUntilRef.current = performance.now() + 350;
      }
    };
    window.addEventListener('pointerup', releaseDrag);
    window.addEventListener('pointercancel', releaseDrag);
    return () => {
      window.removeEventListener('pointerup', releaseDrag);
      window.removeEventListener('pointercancel', releaseDrag);
    };
  }, []);

  useEffect(() => {
    if (!lyricsVisible || !isSynced || freeScrolling || activeIdx < 0) return;
    if (activeIdx === lastActiveIdxRef.current) return;
    lastActiveIdxRef.current = activeIdx;

    const target = lineRefs.current[activeIdx];
    const container = scrollRef.current;
    if (!target || !container) return;

    programmaticScrollRef.current = true;
    wheelAccumRef.current = 0;
    const cRect = container.getBoundingClientRect();
    const tRect = target.getBoundingClientRect();
    const top = Math.max(
      0,
      container.scrollTop + (tRect.top - cRect.top) - cRect.height * 0.35
    );
    expectedScrollTopRef.current = top;
    container.scrollTo({ top, behavior: 'smooth' });
    if (programmaticScrollTimerRef.current) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      programmaticScrollRef.current = false;
      programmaticScrollTimerRef.current = null;
    }, 600);
  }, [activeIdx, isSynced, freeScrolling, lyricsVisible]);

  const resetLyricsScrollIntent = () => {
    wheelAccumRef.current = 0;
    if (wheelResetTimerRef.current) {
      window.clearTimeout(wheelResetTimerRef.current);
      wheelResetTimerRef.current = null;
    }
    touchStartYRef.current = null;
    pointerStartYRef.current = null;
  };

  const handleLyricsWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!isSynced || freeScrolling) return;
    if (e.deltaY === 0) return;
    if (
      wheelAccumRef.current !== 0 &&
      Math.sign(e.deltaY) !== Math.sign(wheelAccumRef.current)
    ) {
      wheelAccumRef.current = 0;
    }
    wheelAccumRef.current += e.deltaY;
    if (wheelResetTimerRef.current) {
      window.clearTimeout(wheelResetTimerRef.current);
    }
    wheelResetTimerRef.current = window.setTimeout(() => {
      wheelAccumRef.current = 0;
      wheelResetTimerRef.current = null;
    }, 400);
    if (Math.abs(wheelAccumRef.current) >= 56) {
      setFreeScrolling(true);
      resetLyricsScrollIntent();
    }
  };

  const handleLyricsTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleLyricsTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isSynced || freeScrolling || touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY;
    if (typeof currentY === 'number' && Math.abs(currentY - touchStartYRef.current) >= 56) {
      setFreeScrolling(true);
      touchStartYRef.current = null;
    }
  };

  const handleLyricsTouchEnd = () => {
    touchStartYRef.current = null;
  };

  const handleLyricsPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    pointerStartYRef.current = e.clientY;
  };

  const handleLyricsPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSynced || freeScrolling || pointerStartYRef.current === null) return;
    if ((e.buttons & 1) === 0 && e.pointerType === 'mouse') return;
    if (Math.abs(e.clientY - pointerStartYRef.current) >= 56) {
      setFreeScrolling(true);
      pointerStartYRef.current = null;
    }
  };

  const handleLyricsPointerUp = () => {
    pointerStartYRef.current = null;
  };

  const handleLyricsScroll = () => {
    if (programmaticScrollRef.current) return;
    if (!isSynced || freeScrolling) return;
    const container = scrollRef.current;
    if (!container) return;
    const refTop = expectedScrollTopRef.current;
    if (refTop !== null && Math.abs(container.scrollTop - refTop) >= 64) {
      setFreeScrolling(true);
      resetLyricsScrollIntent();
    }
  };

  const handleRootPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('button, input, a, select, textarea, [role="slider"], [data-no-drag]')) return;
    e.preventDefault();
    if (isTauriEnv()) {
      void getCurrentWindow().startDragging().catch(() => {});
    }
  };

  const applySkin = (next: MiniplayerSkin) => {
    if (next !== 'lyrics') {
      setLastVisualSkin(next);
    }
    setSkin(next);
    try {
      localStorage.setItem(LS_MINIPLAYER_SKIN, next);
    } catch {
      // ignore
    }
  };

  const handleCycleSkin = () => {
    const next = SKIN_ORDER[(SKIN_ORDER.indexOf(skin) + 1) % SKIN_ORDER.length];
    applySkin(next);
  };

  const handleReturnToVisualSkin = () => {
    applySkin(lastVisualSkin);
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

  const accent = syncState?.accent_color || '#7c6cff';
  const secondary = syncState?.secondary_color || '#38bdf8';
  const track = syncState?.track ?? null;
  const artUrl = getProxiedArtworkUrl(track?.artwork_url, proxyPort);
  const durationMs = syncState?.duration_ms || track?.duration_ms || 0;
  const displayPosMs = scrubMs !== null ? scrubMs : displayedSec * 1000;

  useLayoutEffect(() => {
    if (isScrubbingRef.current || seekFracAnimRef.current) return;
    applySeekDom(livePosMsRef.current, durationMs);
  }, [durationMs, skin, lyricsOpen, applySeekDom]);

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
  const hasLoopPoints =
    loopy?.start_sec != null || loopy?.end_sec != null || Boolean(loopy?.loop_enabled);

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !syncState || durationMs <= 0) return;
    e.stopPropagation();
    e.preventDefault();

    seekFracAnimRef.current?.stop();
    seekFracAnimRef.current = null;
    seekOverdragAnimRef.current?.stop();
    seekOverdragAnimRef.current = null;

    const getMetrics = (clientX: number) => {
      const el = seekTrackRef.current;
      if (!el) return { rawFrac: 0, clampedFrac: 0, width: 200 };
      const rect = el.getBoundingClientRect();
      const width = Math.max(rect.width, 1);
      const rawFrac = (clientX - rect.left) / width;
      return { rawFrac, clampedFrac: Math.max(0, Math.min(1, rawFrac)), width };
    };

    const startX = e.clientX;
    let hasMoved = false;
    isScrubbingRef.current = true;
    setSeekDragging(true);

    const initial = getMetrics(e.clientX);
    const initialMs = Math.round(initial.clampedFrac * durationMs);
    const fromFrac = seekFracRef.current;
    if (Math.abs(initial.clampedFrac - fromFrac) > 0.002) {
      seekFracAnimRef.current = animate(fromFrac, initial.clampedFrac, {
        ...SPRING_SCRUB_CLICK,
        onUpdate: (latest) => applySeekFracDom(latest),
        onComplete: () => {
          seekFracAnimRef.current = null;
        },
      });
    } else {
      applySeekFracDom(initial.clampedFrac);
    }
    applySeekOverdragDom(computeRubberBand(initial.rawFrac, 8, initial.width));
    setScrubMs(initialMs);

    const onMove = (ev: PointerEvent) => {
      if (!hasMoved && Math.abs(ev.clientX - startX) > 2) {
        hasMoved = true;
        if (seekFracAnimRef.current) {
          seekFracAnimRef.current.stop();
          seekFracAnimRef.current = null;
        }
      }
      const m = getMetrics(ev.clientX);
      if (hasMoved) {
        applySeekFracDom(m.clampedFrac);
      }
      applySeekOverdragDom(computeRubberBand(m.rawFrac, 8, m.width));
      const nextMs = Math.round(m.clampedFrac * durationMs);
      const nextSec = Math.floor(nextMs / 1000);
      setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));
      livePosMsRef.current = nextMs;
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const m = getMetrics(ev.clientX);
      const finalMs = Math.round(m.clampedFrac * durationMs);
      const now = performance.now();
      isScrubbingRef.current = false;
      setSeekDragging(false);
      seekHoldUntilRef.current = now + 350;
      setScrubMs(null);
      livePosMsRef.current = finalMs;
      if (hasMoved) {
        applySeekFracDom(m.clampedFrac);
      }
      if (seekOverdragRef.current !== 0) {
        seekOverdragAnimRef.current?.stop();
        seekOverdragAnimRef.current = animate(seekOverdragRef.current, 0, {
          ...SPRING_SCRUB_CLICK,
          onUpdate: (latest) => applySeekOverdragDom(latest),
          onComplete: () => {
            seekOverdragAnimRef.current = null;
          },
        });
      }
      setDisplayedSec(Math.floor(finalMs / 1000));
      syncAnchorRef.current.posMs = finalMs;
      syncAnchorRef.current.at = now;
      if (isSynced && lyrics) {
        const eff = finalMs + offsetMs;
        const idx = findActiveLineIndex(lyrics.lines, eff);
        if (idx !== activeIdxRef.current) {
          activeIdxRef.current = idx;
          setActiveIdx(idx);
        }
        const gap = getInstrumentalGapProgress(lyrics.lines, eff);
        const nextGapAfter = gap ? gap.afterIndex : null;
        if (nextGapAfter !== instrumentalGapAfterIdxRef.current) {
          instrumentalGapAfterIdxRef.current = nextGapAfter;
          setInstrumentalGapAfterIdx(nextGapAfter);
        }
        syncActiveWordsDom(eff);
        if (gap) syncGapDotsDom(gap.progress);
      }
      sendCmd('seek', { position_ms: finalMs });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const seekToPositionMs = useCallback(
    (rawTargetMs: number) => {
      const maxMs = durationMs > 500 ? durationMs - 250 : durationMs;
      const targetMs = maxMs > 0 ? Math.max(0, Math.min(maxMs, rawTargetMs)) : Math.max(0, rawTargetMs);
      const now = performance.now();
      seekHoldUntilRef.current = now + 350;
      syncAnchorRef.current.posMs = targetMs;
      syncAnchorRef.current.at = now;
      livePosMsRef.current = targetMs;
      applySeekDom(targetMs, durationMs);
      setDisplayedSec(Math.floor(targetMs / 1000));
      const ls = lyricsStateRef.current;
      if (ls.isSynced && ls.lyrics) {
        const eff = targetMs + ls.offsetMs;
        const idx = findActiveLineIndex(ls.lyrics.lines, eff);
        if (idx !== activeIdxRef.current) {
          activeIdxRef.current = idx;
          setActiveIdx(idx);
        }
        const gap = getInstrumentalGapProgress(ls.lyrics.lines, eff);
        const nextGapAfter = gap ? gap.afterIndex : null;
        if (nextGapAfter !== instrumentalGapAfterIdxRef.current) {
          instrumentalGapAfterIdxRef.current = nextGapAfter;
          setInstrumentalGapAfterIdx(nextGapAfter);
        }
        syncActiveWordsDom(eff);
        if (gap) syncGapDotsDom(gap.progress);
      }
      sendCmd('seek', { position_ms: targetMs });
    },
    [applySeekDom, durationMs, sendCmd, syncActiveWordsDom, syncGapDotsDom]
  );

  const handleLyricLineSeek = (lineStartMs: number) => {
    resetLyricsScrollIntent();
    setFreeScrolling(false);
    lastActiveIdxRef.current = -1;
    seekToPositionMs(Math.max(0, lineStartMs - offsetMs));
  };

  // Keyboard shortcuts for miniplayer: Left/Right seek, Shift+Left/Right prev/next, Space play/pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          sendCmd('prev');
        } else {
          seekToPositionMs(livePosMsRef.current - 5000);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          sendCmd('next');
        } else {
          seekToPositionMs(livePosMsRef.current + 5000);
        }
      } else if (e.key === 'MediaTrackPrevious') {
        e.preventDefault();
        sendCmd('prev');
      } else if (e.key === 'MediaTrackNext') {
        e.preventDefault();
        sendCmd('next');
      } else if (e.key === ' ' && target?.tagName !== 'BUTTON') {
        e.preventDefault();
        sendCmd('toggle');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seekToPositionMs, sendCmd]);

  const handleSetLoopA = () => {
    if (!track) return;
    const sec = Number((livePosMsRef.current / 1000).toFixed(2));
    sendCmd('set-loop-a', { sec });
  };

  const handleSetLoopB = () => {
    if (!track) return;
    const sec = Number((livePosMsRef.current / 1000).toFixed(2));
    sendCmd('set-loop-b', { sec });
  };

  const handleFluidVolumeChange = (next: number) => {
    isDraggingVolRef.current = true;
    setLocalVolume(next);
    volSyncHoldUntilRef.current = performance.now() + 350;
    sendCmd('set-volume', { volume: next });
  };

  const handleFluidVolumeCommit = () => {
    isDraggingVolRef.current = false;
    volSyncHoldUntilRef.current = performance.now() + 350;
  };

  const handleToggleMute = () => {
    volSyncHoldUntilRef.current = 0;
    isDraggingVolRef.current = false;
    sendCmd('toggle-mute');
  };

  const SkinIcon =
    skin === 'vinyl'
      ? Disc3
      : skin === 'cassette'
        ? CassetteTape
        : skin === 'lyrics'
          ? Mic2
          : ImageIcon;
  const VolumeIcon =
    localVolume <= 0.01 ? VolumeX : localVolume < 0.5 ? Volume1 : Volume2;

  if (skin === 'lyrics') {
    return (
      <div
        data-tauri-drag-region
        onPointerDown={handleRootPointerDown}
        className="aether-miniplayer-shell group/mini relative flex h-screen w-screen flex-col overflow-hidden rounded-[8px] border border-white/15 text-white select-none shadow-2xl cursor-grab active:cursor-grabbing"
        style={{
          background: `radial-gradient(circle at 20% 15%, color-mix(in srgb, ${accent} 38%, rgba(10,12,22,0.97)), rgba(7, 8, 16, 0.98) 60%, color-mix(in srgb, ${secondary} 24%, rgba(7,9,16,0.99)))`,
        }}
      >
        {/* Subtle Blurred Artwork Backdrop */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {artUrl && (
            <img
              src={artUrl}
              alt=""
              aria-hidden="true"
              className="h-full w-full scale-125 object-cover opacity-22 blur-3xl"
            />
          )}
          <div className="absolute inset-0 bg-black/58" />
        </div>

        {/* Hover-Revealed Top Controls + Quick Toggle Back to Visual Skin */}
        <div
          data-tauri-drag-region
          className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 bg-gradient-to-b from-black/85 via-black/45 to-transparent px-3 pt-2.5 pb-4 opacity-0 group-hover/mini:opacity-100 focus-within:opacity-100 transition-opacity duration-200"
        >
          <button
            type="button"
            data-no-drag
            onClick={handleReturnToVisualSkin}
            title={`Switch back to ${SKIN_LABELS[lastVisualSkin]} view`}
            className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/70 px-2.5 py-1 text-[10.5px] font-semibold text-white/90 shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:border-white/35 hover:bg-black/85 hover:text-white cursor-pointer"
          >
            {lastVisualSkin === 'vinyl' ? (
              <Disc3 className="h-3 w-3 text-[var(--aether-secondary)]" />
            ) : lastVisualSkin === 'cassette' ? (
              <CassetteTape className="h-3 w-3 text-[var(--aether-secondary)]" />
            ) : (
              <ImageIcon className="h-3 w-3 text-[var(--aether-secondary)]" />
            )}
            <span>{SKIN_LABELS[lastVisualSkin]}</span>
          </button>

          <div data-no-drag className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleCycleSkin}
              title={`Skin: ${SKIN_LABELS[skin]} (click to switch)`}
              aria-label={`Switch skin, current ${SKIN_LABELS[skin]}`}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/85 shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:scale-105 hover:border-white/30 hover:bg-black/80 hover:text-white"
            >
              <SkinIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void handleTogglePin()}
              title={alwaysOnTop ? 'Unpin Always on Top' : 'Pin Always on Top'}
              aria-label={alwaysOnTop ? 'Unpin Always on Top' : 'Pin Always on Top'}
              className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:scale-105 ${
                alwaysOnTop
                  ? 'border-white/25 bg-black/65 text-[var(--aether-secondary)] hover:bg-black/80'
                  : 'border-white/15 bg-black/65 text-white/60 hover:border-white/30 hover:bg-black/80 hover:text-white'
              }`}
            >
              {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleExpandToMain}
              title="Restore Main Window"
              aria-label="Restore Main Window"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/85 shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:scale-105 hover:border-white/30 hover:bg-black/80 hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              title="Close Miniplayer"
              aria-label="Close Miniplayer"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/80 shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:scale-105 hover:border-rose-400/50 hover:bg-rose-500/85 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Full-Viewport High-Contrast Live-Synced Lyrics */}
        <div data-no-drag className="relative z-10 flex-1 min-h-0 overflow-hidden">
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-10 bg-gradient-to-b from-black/65 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-14 bg-gradient-to-t from-black/75 to-transparent" />

          {isSynced && lyrics ? (
            <div
              ref={scrollRef}
              onWheel={handleLyricsWheel}
              onTouchStart={handleLyricsTouchStart}
              onTouchMove={handleLyricsTouchMove}
              onTouchEnd={handleLyricsTouchEnd}
              onTouchCancel={handleLyricsTouchEnd}
              onPointerDown={handleLyricsPointerDown}
              onPointerMove={handleLyricsPointerMove}
              onPointerUp={handleLyricsPointerUp}
              onPointerCancel={handleLyricsPointerUp}
              onScroll={handleLyricsScroll}
              className="aether-scroll h-full overflow-y-auto px-5 py-12 space-y-4"
            >
              {instrumentalGapAfterIdx === -1 && (
                <div className="flex items-center gap-1.5 px-2 py-1">
                  {[0, 1, 2].map((dotIdx) => (
                    <span
                      key={dotIdx}
                      ref={(el) => {
                        gapDotRefs.current[dotIdx] = el;
                      }}
                      className="h-1.5 w-1.5 rounded-full bg-white"
                      style={{ opacity: 0.25, transform: 'scale(0.8)' }}
                    />
                  ))}
                </div>
              )}
              {lyrics.lines.map((line, idx) => {
                const rtl = isRtlText(line.text);
                const isBg = Boolean(line.is_background);
                const isDuetRight = !rtl && line.agent === 'v2';
                const isCurrent = idx === activeIdx;
                const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : idx;
                const words = isCurrent && activeLineWords.length > 0 ? activeLineWords : null;

                return (
                  <React.Fragment key={`${idx}-${line.start_ms}`}>
                    <button
                      ref={(el) => {
                        lineRefs.current[idx] = el;
                      }}
                      type="button"
                      dir={rtl ? 'rtl' : 'ltr'}
                      onClick={() => handleLyricLineSeek(line.start_ms)}
                      className={`block w-full rounded-xl px-2 py-1.5 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] duration-200 cursor-pointer hover:bg-white/[0.06] ${
                        rtl ? 'text-right lyric-rtl' : isDuetRight ? 'text-right' : 'text-left'
                      } ${isBg ? 'italic opacity-75' : ''} ${
                        isCurrent
                          ? 'opacity-100 scale-[1.03]'
                          : dist === 1
                            ? 'opacity-55 hover:opacity-90'
                            : 'opacity-25 hover:opacity-80'
                      }`}
                    >
                      <div
                        className={`font-extrabold leading-snug tracking-tight ${
                          isBg ? 'text-[13px]' : isCurrent ? 'text-[22px]' : 'text-[15px]'
                        }`}
                        style={
                          isCurrent
                            ? ({ '--word-dir': rtl ? 'to left' : 'to right' } as React.CSSProperties)
                            : undefined
                        }
                      >
                        {words
                          ? words.map((w, wIdx) => (
                              <React.Fragment key={wIdx}>
                                <span
                                  ref={(el) => {
                                    activeWordRefs.current[wIdx] = el;
                                  }}
                                  className="lyric-word"
                                >
                                  {w.text}
                                </span>
                                {wIdx < words.length - 1 ? ' ' : ''}
                              </React.Fragment>
                            ))
                          : line.text}
                      </div>
                      {isCurrent && line.romanization && (
                        <div className="mt-0.5 text-[11px] font-medium text-white/60">
                          {line.romanization}
                        </div>
                      )}
                      {isCurrent && line.translation && (
                        <div
                          dir={isRtlText(line.translation) ? 'rtl' : 'ltr'}
                          className="mt-0.5 text-[11px] font-medium text-white/70"
                        >
                          {line.translation}
                        </div>
                      )}
                    </button>
                    {instrumentalGapAfterIdx === idx && (
                      <div className="flex items-center gap-1.5 px-2 py-1">
                        {[0, 1, 2].map((dotIdx) => (
                          <span
                            key={dotIdx}
                            ref={(el) => {
                              gapDotRefs.current[dotIdx] = el;
                            }}
                            className="h-1.5 w-1.5 rounded-full bg-white"
                            style={{ opacity: 0.25, transform: 'scale(0.8)' }}
                          />
                        ))}
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          ) : lyrics?.sync_type === 'instrumental' ? (
            <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center">
              <Music className="h-8 w-8 text-[var(--aether-secondary)] opacity-80" />
              <div className="text-base font-bold text-white/90">Instrumental</div>
              {track && (
                <div className="truncate max-w-full text-xs text-white/55">
                  {track.title} · {track.artist}
                </div>
              )}
            </div>
          ) : lyrics?.plain_text ? (
            <div className="aether-scroll h-full overflow-y-auto px-5 py-10 space-y-2.5">
              {lyrics.plain_text.split('\n').map((l, idx) => {
                const trimmed = l.trim();
                if (!trimmed) return <div key={idx} className="h-2" />;
                const rtl = isRtlText(trimmed);
                return (
                  <p
                    key={idx}
                    dir={rtl ? 'rtl' : 'ltr'}
                    className={`text-[15px] font-semibold leading-relaxed text-white/90 ${
                      rtl ? 'text-right lyric-rtl' : 'text-left'
                    }`}
                  >
                    {trimmed}
                  </p>
                );
              })}
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2.5 px-6 text-center text-white/55">
              <Mic2 className="h-8 w-8 opacity-55" />
              <div className="text-sm font-semibold text-white/80">
                {track ? 'No lyrics available for this track' : 'Waiting for music…'}
              </div>
              {track && (
                <div className="truncate max-w-full text-xs text-white/50">
                  {track.title} — {track.artist}
                </div>
              )}
            </div>
          )}

          <AnimatePresence>
            {freeScrolling && isSynced && (
              <motion.button
                type="button"
                data-no-drag
                initial={{ opacity: 0, scale: 0.94, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: 6 }}
                transition={{ duration: 0.18, ease: APPLE_EASE }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  resetLyricsScrollIntent();
                  setFreeScrolling(false);
                  lastActiveIdxRef.current = -1;
                }}
                className="accent-glow-btn absolute bottom-[78px] right-3 z-40 flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold text-white shadow-xl"
              >
                <Sparkles className="h-3 w-3" />
                Resume sync
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        {/* Hover-Revealed Bottom Transport Bar */}
        <div
          data-no-drag
          className="absolute inset-x-0 bottom-0 z-30 flex flex-col gap-1.5 bg-gradient-to-t from-black/92 via-black/75 to-transparent px-3.5 pt-6 pb-3 opacity-0 group-hover/mini:opacity-100 focus-within:opacity-100 transition-opacity duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold text-white">
                {track?.title || 'Nothing playing'}
              </div>
              <div className="truncate text-[10.5px] text-white/65">
                {track?.artist || 'Play a song in Aether'}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => sendCmd('prev')}
                title="Previous"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white transition-colors"
              >
                <SkipBack className="h-3.5 w-3.5 fill-current" />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => sendCmd('toggle')}
                title={isPlaying ? 'Pause' : 'Play'}
                className="accent-glow-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                )}
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => sendCmd('next')}
                title="Next"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white transition-colors"
              >
                <SkipForward className="h-3.5 w-3.5 fill-current" />
              </button>
            </div>
          </div>

          <div
            ref={seekTrackRef}
            onPointerDown={handleSeekPointerDown}
            onPointerEnter={() => setSeekHovered(true)}
            onPointerLeave={() => setSeekHovered(false)}
            className="group/seek relative flex h-5 cursor-pointer touch-none items-center"
          >
            <div
              ref={seekTrackShellRef}
              className="relative flex w-full items-center"
              style={{ willChange: 'transform' }}
            >
              <div
                className="relative h-2 w-full overflow-hidden rounded-full bg-white/18"
                style={{
                  transform: seekHovered || seekDragging ? 'scaleY(1)' : 'scaleY(0.5)',
                  transformOrigin: 'center center',
                  transition: 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)',
                  willChange: 'transform',
                }}
              >
                <div
                  ref={seekFillRef}
                  className="absolute inset-y-0 left-0 right-0 rounded-full"
                  style={{
                    transformOrigin: 'left center',
                    willChange: 'transform',
                    background: `linear-gradient(90deg, ${accent}, ${secondary})`,
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-tauri-drag-region
      onPointerDown={handleRootPointerDown}
      className="aether-miniplayer-shell group/mini relative flex h-screen w-screen flex-col overflow-hidden rounded-[8px] border border-white/15 text-white select-none shadow-2xl cursor-grab active:cursor-grabbing"
      style={{
        background: `radial-gradient(circle at 20% 15%, color-mix(in srgb, ${accent} 38%, rgba(12,14,24,0.96)), rgba(9, 10, 18, 0.96) 60%, color-mix(in srgb, ${secondary} 26%, rgba(8,10,18,0.98)))`,
      }}
    >
      {/* Background Artwork / Ambient Layer */}
      {!lyricsOpen ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {skin === 'cover' ? (
            <>
              {artUrl ? (
                <img
                  src={artUrl}
                  alt={track?.title || 'Album cover'}
                  className="h-full w-full object-cover transition-transform duration-700 group-hover/mini:scale-[1.03]"
                />
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center"
                  style={{
                    background: `radial-gradient(circle at 30% 25%, color-mix(in srgb, ${accent} 45%, #181426), #0b0c14 75%)`,
                  }}
                >
                  <Music className="h-14 w-14 text-white/25" />
                </div>
              )}
              <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/65 via-black/20 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/95 via-black/70 to-transparent" />
            </>
          ) : (
            <>
              {artUrl && (
                <img
                  src={artUrl}
                  alt=""
                  aria-hidden="true"
                  className="h-full w-full scale-125 object-cover opacity-40 blur-2xl"
                />
              )}
              <div
                className="absolute inset-0"
                style={{
                  background: `radial-gradient(circle at 50% 34%, color-mix(in srgb, ${accent} 22%, transparent), rgba(8, 10, 18, 0.88) 78%)`,
                }}
              />
            </>
          )}
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {artUrl && (
            <img
              src={artUrl}
              alt=""
              aria-hidden="true"
              className="h-full w-full scale-125 object-cover opacity-28 blur-2xl"
            />
          )}
          <div className="absolute inset-0 bg-black/55" />
        </div>
      )}

      {/* Floating Top-Left Subtle Skin / Loop Status Chip */}
      <div className="pointer-events-none absolute top-2.5 left-3 z-30 flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-white/80">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              background: `linear-gradient(135deg, ${accent}, ${secondary})`,
              boxShadow: `0 0 8px ${accent}`,
            }}
          />
          <span>{SKIN_LABELS[skin]}</span>
        </span>
        {loopy?.loop_enabled && (
          <span
            className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold"
            style={{
              borderColor: `color-mix(in srgb, ${accent} 55%, rgba(255,255,255,0.2))`,
              background: `color-mix(in srgb, ${accent} 25%, rgba(0,0,0,0.7))`,
            }}
          >
            A–B
          </span>
        )}
      </div>

      {/* Floating Top-Right Dark Glass Circular Controls */}
      <div
        data-no-drag
        className="absolute top-2.5 right-2.5 z-30 flex items-center gap-1"
      >
        <button
          type="button"
          onClick={handleCycleSkin}
          title={`Skin: ${SKIN_LABELS[skin]} (click to switch)`}
          aria-label={`Switch skin, current ${SKIN_LABELS[skin]}`}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/85 shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:scale-105 hover:border-white/30 hover:bg-black/80 hover:text-white"
        >
          <SkinIcon className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setLyricsOpen((v) => !v)}
          title={lyricsOpen ? 'Collapse Lyrics Drawer' : 'Open Lyrics Drawer'}
          aria-label={lyricsOpen ? 'Collapse Lyrics Drawer' : 'Open Lyrics Drawer'}
          className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:scale-105 ${
            lyricsOpen
              ? 'border-white/40 text-white'
              : 'border-white/15 bg-black/65 text-white/80 hover:border-white/30 hover:bg-black/80 hover:text-white'
          }`}
          style={
            lyricsOpen
              ? {
                  background: `color-mix(in srgb, ${accent} 45%, rgba(12,14,24,0.75))`,
                  boxShadow: `0 0 12px color-mix(in srgb, ${accent} 55%, transparent)`,
                }
              : undefined
          }
        >
          <Mic2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => void handleTogglePin()}
          title={alwaysOnTop ? 'Unpin Always on Top' : 'Pin Always on Top'}
          aria-label={alwaysOnTop ? 'Unpin Always on Top' : 'Pin Always on Top'}
          className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:scale-105 ${
            alwaysOnTop
              ? 'border-white/25 bg-black/65 text-[var(--aether-secondary)] hover:bg-black/80'
              : 'border-white/15 bg-black/65 text-white/60 hover:border-white/30 hover:bg-black/80 hover:text-white'
          }`}
        >
          {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={handleExpandToMain}
          title="Restore Main Window"
          aria-label="Restore Main Window"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/85 shadow-lg transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] hover:scale-105 hover:border-white/30 hover:bg-black/80 hover:text-white"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={handleClose}
          title="Close Miniplayer"
          aria-label="Close Miniplayer"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/65 text-white/80 shadow-lg opacity-0 group-hover/mini:opacity-100 focus:opacity-100 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] duration-150 hover:scale-105 hover:border-rose-400/50 hover:bg-rose-500/85 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Main Compact Player Stage (320x320 full-bleed OR compact top header when Lyrics Drawer is open) */}
      <div
        className={`relative z-10 flex flex-col justify-between ${
          lyricsOpen ? 'shrink-0 px-3.5 pt-10 pb-2.5' : 'flex-1 min-h-0 px-3.5 pt-10 pb-3'
        }`}
      >
        {/* Skin Visual Stage */}
        {!lyricsOpen ? (
          <div className="flex flex-1 min-h-0 items-center justify-center">
            {skin === 'vinyl' && (
              <div className="relative flex items-center justify-center -mt-2">
                {/* Ambient glow behind vinyl */}
                <div
                  className="pointer-events-none absolute h-44 w-44 rounded-full opacity-45 blur-xl"
                  style={{
                    background: `radial-gradient(circle, ${accent}, ${secondary} 65%, transparent)`,
                  }}
                />
                {/* Grooved Spinning Disc */}
                <div
                  className={`relative flex h-[168px] w-[168px] items-center justify-center rounded-full border border-white/15 shadow-[0_14px_38px_rgba(0,0,0,0.8)] ${
                    isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                  }`}
                  style={{
                    backgroundImage: `
                      conic-gradient(from 30deg, transparent 0deg, rgba(255,255,255,0.12) 28deg, transparent 62deg, transparent 185deg, rgba(255,255,255,0.09) 215deg, transparent 250deg),
                      repeating-radial-gradient(circle at center, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.01) 1.5px, rgba(10,11,18,0.92) 3px)
                    `,
                    backgroundColor: '#0c0d14',
                  }}
                >
                  {/* Inner Label Ring */}
                  <div className="relative h-[68px] w-[68px] overflow-hidden rounded-full border-2 border-white/25 bg-black/60 shadow-inner">
                    {artUrl ? (
                      <img
                        src={artUrl}
                        alt={track?.title || 'Vinyl Label'}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div
                        className="flex h-full w-full items-center justify-center"
                        style={{
                          background: `linear-gradient(135deg, ${accent}, ${secondary})`,
                        }}
                      >
                        <Music className="h-5 w-5 text-white/80" />
                      </div>
                    )}
                    {/* Spindle Hole */}
                    <div className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 bg-[#08090f] shadow-inner" />
                  </div>
                </div>
              </div>
            )}

            {skin === 'cassette' && (
              <div className="relative -mt-1 flex flex-col items-center">
                <div
                  className="relative flex h-[146px] w-[254px] flex-col justify-between overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-b from-white/[0.13] via-[#151722]/90 to-black/92 p-2.5 shadow-[0_18px_42px_rgba(0,0,0,0.75)] backdrop-blur-md"
                >
                  {/* Corner Screws */}
                  <span className="absolute left-2 top-2 h-1.5 w-1.5 rounded-full bg-white/30" />
                  <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-white/30" />
                  <span className="absolute bottom-2 left-2 h-1.5 w-1.5 rounded-full bg-white/30" />
                  <span className="absolute bottom-2 right-2 h-1.5 w-1.5 rounded-full bg-white/30" />

                  {/* Cassette Label Area */}
                  <div className="relative mx-2 mt-0.5 flex items-center gap-2 overflow-hidden rounded-lg border border-white/15 bg-black/55 px-2 py-1.5">
                    <div
                      className="absolute inset-x-0 top-0 h-0.5"
                      style={{
                        background: `linear-gradient(90deg, ${accent}, ${secondary})`,
                      }}
                    />
                    <div className="h-8 w-8 shrink-0 overflow-hidden rounded border border-white/15 bg-white/10">
                      {artUrl ? (
                        <img
                          src={artUrl}
                          alt={track?.title || 'Cassette art'}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/40">
                          <Music className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10px] font-bold uppercase tracking-wider text-white/90">
                        {track?.title || 'AETHER TYPE-II'}
                      </div>
                      <div className="truncate text-[9px] text-white/55">
                        {track?.artist || 'HI-FI CHROME • 90 MIN'}
                      </div>
                    </div>
                  </div>

                  {/* Translucent Tape Window with Dual Spinning Reels */}
                  <div className="relative mx-4 flex h-12 items-center justify-between overflow-hidden rounded-lg border border-white/20 bg-black/80 px-4 shadow-inner">
                    {/* Subtle Artwork Reflection Inside Window */}
                    {artUrl && (
                      <img
                        src={artUrl}
                        alt=""
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 blur-[1px]"
                      />
                    )}
                    {/* Tape Ribbon Bridge */}
                    <div className="pointer-events-none absolute inset-x-10 top-1/2 h-3 -translate-y-1/2 border-y border-white/10 bg-[#1a1312]/80" />

                    {/* Left Reel */}
                    <div
                      className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white/35 bg-[#0e1018]/90 ${
                        isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                      }`}
                    >
                      <span className="h-full w-[1.5px] bg-white/30" />
                      <span className="absolute h-[1.5px] w-full bg-white/30" />
                      <span className="absolute h-3 w-3 rounded-full border border-white/40 bg-black" />
                    </div>

                    <div className="relative z-10 rounded px-1.5 py-0.5 text-[8px] font-mono uppercase tracking-widest text-white/45 bg-black/60">
                      C-90
                    </div>

                    {/* Right Reel */}
                    <div
                      className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white/35 bg-[#0e1018]/90 ${
                        isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                      }`}
                    >
                      <span className="h-full w-[1.5px] bg-white/30" />
                      <span className="absolute h-[1.5px] w-full bg-white/30" />
                      <span className="absolute h-3 w-3 rounded-full border border-white/40 bg-black" />
                    </div>
                  </div>

                  {/* Bottom Trapezoid Capstan Housing */}
                  <div className="mx-auto flex h-3 w-32 items-center justify-between rounded-t-md border-x border-t border-white/15 bg-black/70 px-4">
                    <span className="h-1 w-1 rounded-full bg-white/30" />
                    <span className="h-1 w-6 rounded-full bg-white/15" />
                    <span className="h-1 w-1 rounded-full bg-white/30" />
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Compact Header Strip when Lyrics Drawer is Expanded */
          <div className="mb-1.5 flex items-center gap-2.5">
            {skin === 'vinyl' ? (
              <div
                className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-white/20 bg-[#0d0f17] shadow-lg ${
                  isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                }`}
                style={{
                  backgroundImage:
                    'repeating-radial-gradient(circle at center, rgba(255,255,255,0.06) 0px, rgba(10,11,18,0.92) 2.5px)',
                }}
              >
                <div className="h-6 w-6 overflow-hidden rounded-full border border-white/25">
                  {artUrl ? (
                    <img src={artUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div
                      className="h-full w-full"
                      style={{ background: accent }}
                    />
                  )}
                </div>
                <div className="absolute h-1.5 w-1.5 rounded-full bg-black border border-white/40" />
              </div>
            ) : skin === 'cassette' ? (
              <div className="relative flex h-11 w-14 shrink-0 flex-col justify-between overflow-hidden rounded-lg border border-white/20 bg-black/70 p-1 shadow-lg">
                <div
                  className="h-1 w-full rounded-full"
                  style={{
                    background: `linear-gradient(90deg, ${accent}, ${secondary})`,
                  }}
                />
                <div className="flex items-center justify-between px-1">
                  <span
                    className={`h-3.5 w-3.5 rounded-full border border-white/45 ${
                      isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                    }`}
                  />
                  <span
                    className={`h-3.5 w-3.5 rounded-full border border-white/45 ${
                      isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                    }`}
                  />
                </div>
              </div>
            ) : (
              <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-white/10 shadow-lg">
                {artUrl ? (
                  <img
                    src={artUrl}
                    alt={track?.title || 'Cover'}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-white/35">
                    <Music className="h-5 w-5" />
                  </div>
                )}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-bold leading-tight text-white">
                {track?.title || 'Nothing playing'}
              </div>
              <div className="truncate text-[11px] text-white/65">
                {track?.artist || 'Play a song in Aether'}
              </div>
            </div>
          </div>
        )}

        {/* Bottom HUD: Track Info (in 320x320) + Inline A/B Loop + Transport + Volume + Seekbar */}
        <div className="flex flex-col gap-1.5">
          {/* Track Title + Inline A/B Loop Row */}
          <div className="flex items-end justify-between gap-2">
            {!lyricsOpen ? (
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-bold leading-snug text-white drop-shadow">
                  {track?.title || 'Nothing playing'}
                </div>
                <div className="truncate text-[11px] text-white/70">
                  {track?.artist || 'Play a song in Aether'}
                </div>
              </div>
            ) : (
              <div className="text-[10px] font-medium text-white/50">
                {hasLoopPoints ? 'A–B Loop' : 'Loop Points'}
              </div>
            )}

            {/* Inline A / B Loop Start & End Buttons */}
            <div data-no-drag className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={!track}
                onClick={handleSetLoopA}
                title={
                  loopy?.start_sec != null
                    ? `Loop A: ${formatSecPrecise(loopy.start_sec)} (click to update)`
                    : 'Set Loop Start (A)'
                }
                className={`flex h-6 min-w-[24px] cursor-pointer items-center justify-center rounded-md border px-1.5 text-[10px] font-bold transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 ${
                  loopy?.start_sec != null
                    ? 'border-white/35 text-white shadow-sm'
                    : 'border-white/15 bg-black/45 text-white/75 hover:border-white/30 hover:bg-white/15 hover:text-white'
                }`}
                style={
                  loopy?.start_sec != null
                    ? {
                        background: `color-mix(in srgb, ${accent} 42%, rgba(0,0,0,0.6))`,
                      }
                    : undefined
                }
              >
                A
              </button>

              <button
                type="button"
                disabled={!track}
                onClick={handleSetLoopB}
                title={
                  loopy?.end_sec != null
                    ? `Loop B: ${formatSecPrecise(loopy.end_sec)} (click to update)`
                    : 'Set Loop End (B)'
                }
                className={`flex h-6 min-w-[24px] cursor-pointer items-center justify-center rounded-md border px-1.5 text-[10px] font-bold transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 ${
                  loopy?.end_sec != null
                    ? 'border-white/35 text-white shadow-sm'
                    : 'border-white/15 bg-black/45 text-white/75 hover:border-white/30 hover:bg-white/15 hover:text-white'
                }`}
                style={
                  loopy?.end_sec != null
                    ? {
                        background: `color-mix(in srgb, ${secondary} 42%, rgba(0,0,0,0.6))`,
                      }
                    : undefined
                }
              >
                B
              </button>

              {hasLoopPoints && (
                <>
                  <button
                    type="button"
                    onClick={() => sendCmd('toggle-loop')}
                    title={loopy?.loop_enabled ? 'Disable A–B Loop' : 'Enable A–B Loop'}
                    className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                      loopy?.loop_enabled
                        ? 'border-white/40 text-white'
                        : 'border-white/15 bg-black/45 text-white/65 hover:text-white'
                    }`}
                    style={
                      loopy?.loop_enabled
                        ? {
                            background: `linear-gradient(135deg, ${accent}, ${secondary})`,
                          }
                        : undefined
                    }
                  >
                    <Repeat2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => sendCmd('clear-loop')}
                    title="Clear A–B Loop"
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-white/15 bg-black/45 text-white/60 hover:border-rose-400/40 hover:bg-rose-500/30 hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Transport + Mute + Volume Slider Row */}
          <div className="flex items-center justify-between gap-2">
            {/* Transport */}
            <div data-no-drag className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => sendCmd('toggle-shuffle')}
                title={syncState?.shuffle ? 'Shuffle On' : 'Shuffle Off'}
                className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/10 ${
                  syncState?.shuffle
                    ? 'text-[var(--aether-secondary)]'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                <Shuffle className="h-3 w-3" />
              </button>

              <button
                type="button"
                onClick={() => sendCmd('prev')}
                title="Previous"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white transition-colors"
              >
                <SkipBack className="h-3.5 w-3.5 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => sendCmd('toggle')}
                title={isPlaying ? 'Pause' : 'Play'}
                className="accent-glow-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-white"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => sendCmd('next')}
                title="Next"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white transition-colors"
              >
                <SkipForward className="h-3.5 w-3.5 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => sendCmd('repeat')}
                title={`Repeat: ${syncState?.repeat_mode ?? 'off'}`}
                className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-white/10 ${
                  syncState?.repeat_mode && syncState.repeat_mode !== 'off'
                    ? 'text-[var(--aether-secondary)]'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                {syncState?.repeat_mode === 'one' ? (
                  <Repeat1 className="h-3 w-3" />
                ) : (
                  <Repeat className="h-3 w-3" />
                )}
              </button>
            </div>

            {/* Mute + Volume Slider */}
            <div data-no-drag className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={handleToggleMute}
                title={localVolume <= 0.01 ? 'Unmute' : 'Mute'}
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-white/75 hover:bg-white/10 hover:text-white transition-colors"
              >
                <VolumeIcon className="h-3.5 w-3.5" />
              </button>
              <FluidSlider
                value={localVolume}
                min={0}
                max={1}
                step={0.01}
                onChange={handleFluidVolumeChange}
                onCommit={handleFluidVolumeCommit}
                ariaLabel="Miniplayer Volume"
                className="w-[76px]"
              />
            </div>
          </div>

          {/* Bottom Interactive Seekbar */}
          <div data-no-drag className="flex flex-col">
            <div
              ref={seekTrackRef}
              onPointerDown={handleSeekPointerDown}
              onPointerEnter={() => setSeekHovered(true)}
              onPointerLeave={() => setSeekHovered(false)}
              className="group/seek relative flex h-5 cursor-pointer touch-none items-center"
            >
              <div
                ref={seekTrackShellRef}
                className="relative flex w-full items-center"
                style={{ willChange: 'transform' }}
              >
                <div
                  className="relative h-2 w-full overflow-hidden rounded-full bg-white/15"
                  style={{
                    transform: seekHovered || seekDragging ? 'scaleY(1)' : 'scaleY(0.5)',
                    transformOrigin: 'center center',
                    transition: 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)',
                    willChange: 'transform',
                  }}
                >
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
                        opacity: loopy?.loop_enabled ? 0.9 : 0.45,
                        background: `linear-gradient(90deg, ${accent}, ${secondary})`,
                      }}
                    />
                  )}
                  <div
                    ref={seekFillRef}
                    className="absolute inset-y-0 left-0 right-0 rounded-full"
                    style={{
                      transformOrigin: 'left center',
                      willChange: 'transform',
                      background: `linear-gradient(90deg, ${accent}, ${secondary})`,
                    }}
                  />
                </div>

                {aPct !== null && (
                  <span
                    className="pointer-events-none absolute top-1/2 h-2.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/85"
                    style={{ left: `${aPct}%` }}
                  />
                )}
                {bPct !== null && (
                  <span
                    className="pointer-events-none absolute top-1/2 h-2.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-300"
                    style={{ left: `${bPct}%` }}
                  />
                )}
                <span
                  ref={seekThumbRef}
                  className="pointer-events-none absolute top-1/2 left-0 -ml-[5px] h-2.5 w-2.5 rounded-full bg-white shadow"
                  style={{
                    opacity: seekHovered || seekDragging ? 1 : 0,
                    transition: 'opacity 160ms cubic-bezier(0.32, 0.72, 0, 1)',
                    willChange: 'transform, opacity',
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between font-mono text-[10px] leading-none text-white/55">
              <span>{formatTime(displayPosMs)}</span>
              <span>{formatTime(durationMs)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Expandable Frosted-Glass Synced Lyrics Drawer (320x440) */}
      <AnimatePresence>
        {lyricsOpen && (
          <motion.div
            data-no-drag
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            className="relative z-10 flex-1 min-h-0 overflow-hidden border-t border-white/12 bg-black/45 backdrop-blur-xl"
          >
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-black/50 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-8 bg-gradient-to-t from-black/60 to-transparent" />

          {isSynced && lyrics ? (
            <div
              ref={scrollRef}
              onWheel={handleLyricsWheel}
              onTouchStart={handleLyricsTouchStart}
              onTouchMove={handleLyricsTouchMove}
              onTouchEnd={handleLyricsTouchEnd}
              onTouchCancel={handleLyricsTouchEnd}
              onPointerDown={handleLyricsPointerDown}
              onPointerMove={handleLyricsPointerMove}
              onPointerUp={handleLyricsPointerUp}
              onPointerCancel={handleLyricsPointerUp}
              onScroll={handleLyricsScroll}
              className="aether-scroll h-full overflow-y-auto px-4 py-7 space-y-3"
            >
              {lyrics.lines.map((line, idx) => {
                const rtl = isRtlText(line.text);
                const isCurrent = idx === activeIdx;
                const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : idx;
                const words = isCurrent && activeLineWords.length > 0 ? activeLineWords : null;

                return (
                  <button
                    key={`${idx}-${line.start_ms}`}
                    ref={(el) => {
                      lineRefs.current[idx] = el;
                    }}
                    type="button"
                    dir={rtl ? 'rtl' : 'ltr'}
                    onClick={() => handleLyricLineSeek(line.start_ms)}
                    className={`block w-full rounded-xl px-2 py-1 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] duration-200 cursor-pointer hover:bg-white/[0.06] ${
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
                        line.is_background
                          ? 'text-[11px] italic opacity-75'
                          : isCurrent
                            ? 'text-[16px]'
                            : 'text-[13px]'
                      }`}
                      style={
                        isCurrent
                          ? ({ '--word-dir': rtl ? 'to left' : 'to right' } as React.CSSProperties)
                          : undefined
                      }
                    >
                      {words
                        ? words.map((w, wIdx) => (
                            <React.Fragment key={wIdx}>
                              <span
                                ref={(el) => {
                                  activeWordRefs.current[wIdx] = el;
                                }}
                                className="lyric-word"
                              >
                                {w.text}
                              </span>
                              {wIdx < words.length - 1 ? ' ' : ''}
                            </React.Fragment>
                          ))
                        : line.text}
                    </div>
                    {isCurrent && line.romanization && (
                      <div className="mt-0.5 text-[10px] font-medium text-white/60">
                        {line.romanization}
                      </div>
                    )}
                    {isCurrent && line.translation && (
                      <div
                        dir={isRtlText(line.translation) ? 'rtl' : 'ltr'}
                        className="mt-0.5 text-[10px] font-medium text-white/70"
                      >
                        {line.translation}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ) : lyrics?.plain_text ? (
            <div className="aether-scroll h-full overflow-y-auto px-4 py-5 space-y-2">
              {lyrics.plain_text.split('\n').map((l, idx) => {
                const trimmed = l.trim();
                if (!trimmed) return <div key={idx} className="h-2" />;
                const rtl = isRtlText(trimmed);
                return (
                  <p
                    key={idx}
                    dir={rtl ? 'rtl' : 'ltr'}
                    className={`text-[13px] font-medium text-white/80 ${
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
              <Mic2 className="h-6 w-6 opacity-50" />
              <span className="text-xs">
                {track ? 'No synced lyrics for this track' : 'Waiting for music…'}
              </span>
            </div>
          )}

          <AnimatePresence>
            {freeScrolling && isSynced && (
              <motion.button
                type="button"
                initial={{ opacity: 0, scale: 0.94, y: 6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: 6 }}
                transition={{ duration: 0.18, ease: APPLE_EASE }}
                onClick={() => {
                  resetLyricsScrollIntent();
                  setFreeScrolling(false);
                  lastActiveIdxRef.current = -1;
                }}
                className="accent-glow-btn absolute bottom-3 right-3 z-20 flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold text-white shadow-xl"
              >
                <Sparkles className="h-3 w-3" />
                Resume sync
              </motion.button>
            )}
          </AnimatePresence>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
};
