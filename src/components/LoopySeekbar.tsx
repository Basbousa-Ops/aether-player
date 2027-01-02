import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { animate, type AnimationPlaybackControls } from 'motion/react';
import { Plus, Repeat2, Scissors, Trash2, X } from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { formatSec, formatSecPrecise, formatTime } from '../lib/format';
import { computeRubberBand, SPRING_SCRUB_CLICK } from '../lib/motion';
import { powerManager } from '../lib/powerManager';
import { usePlayerStore } from '../store/playerStore';
import type { SkipZone } from '../types/aether';
import { FluidPopover } from './ui/FluidPopover';

interface LoopySeekbarProps {
  showLoopyControls?: boolean;
  compact?: boolean;
  className?: string;
}

type DragTarget = 'seek' | 'a' | 'b' | null;

export function generateFallbackWaveform(
  seedKey: string,
  durationMs: number,
  count = 120,
): number[] {
  const safeCount = Math.max(1, Math.floor(count));
  const durSec = Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs / 1000) : 0;
  const seedStr = `${seedKey}:${durSec}`;

  // FNV-1a 32-bit hash
  let h = 0x811c9dc5;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let state = (h >>> 0) || 0x9e3779b9;

  // Mulberry32 PRNG returning [0, 1)
  const nextRand = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const phraseFreq1 = 2.0 + nextRand() * 2.5;
  const phrasePhase1 = nextRand() * Math.PI * 2;
  const phraseFreq2 = 5.0 + nextRand() * 4.5;
  const phrasePhase2 = nextRand() * Math.PI * 2;
  const beatFreq = 14.0 + nextRand() * 10.0;
  const beatPhase = nextRand() * Math.PI * 2;

  const bars: number[] = new Array(safeCount);
  let prev = 0.5;
  for (let i = 0; i < safeCount; i++) {
    const t = safeCount > 1 ? i / (safeCount - 1) : 0.5;
    const intro = t < 0.1 ? 0.38 + 0.62 * Math.sin((t / 0.1) * (Math.PI * 0.5)) : 1;
    const outro = t > 0.88 ? 0.35 + 0.65 * Math.sin(((1 - t) / 0.12) * (Math.PI * 0.5)) : 1;
    const taper = Math.min(intro, outro);

    const macro = 0.54 + 0.24 * Math.sin(t * Math.PI * phraseFreq1 + phrasePhase1);
    const meso = 0.12 * Math.sin(t * Math.PI * phraseFreq2 + phrasePhase2);
    const pulse = 0.08 * Math.sin(t * Math.PI * beatFreq + beatPhase);
    const noise = (nextRand() - 0.5) * 0.3;

    const raw = (macro + meso + pulse + noise) * taper;
    const smoothed = prev * 0.22 + raw * 0.78;
    prev = smoothed;

    const clamped = Math.max(0, Math.min(1, smoothed));
    bars[i] = Math.round(24 + clamped * (235 - 24));
  }

  return bars;
}

export const LoopySeekbar: React.FC<LoopySeekbarProps> = ({
  showLoopyControls = true,
  compact = false,
  className = '',
}) => {
  const storePositionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const trackBeatMap = usePlayerStore((s) => s.trackBeatMap);
  const loopy = usePlayerStore((s) => s.loopy);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const glassPrefs = usePlayerStore((s) => s.glassPrefs);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const updateLoopy = usePlayerStore((s) => s.updateLoopy);
  const clearLoopy = usePlayerStore((s) => s.clearLoopy);
  const showToast = usePlayerStore((s) => s.showToast);

  // Ref-driven playback bar glide (0 React re-renders per tick); only integer second updates 1x/sec
  const livePosMsRef = useRef(storePositionMs);
  const durationMsRef = useRef(durationMs);
  durationMsRef.current = durationMs;

  const [displayedSec, setDisplayedSec] = useState(() => Math.floor(storePositionMs / 1000));
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const [skipPopoverOpen, setSkipPopoverOpen] = useState(false);
  const [trackWidth, setTrackWidth] = useState<number>(compact ? 240 : 480);

  // Skip zone creation form state
  const [skipStartStr, setSkipStartStr] = useState('0');
  const [skipEndStr, setSkipEndStr] = useState('15');
  const [skipLabel, setSkipLabel] = useState('');

  const trackRef = useRef<HTMLDivElement | null>(null);
  const trackShellRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragTarget>(null);
  dragRef.current = dragTarget;

  const [themeTick, setThemeTick] = useState(0);

  const currentFracRef = useRef(0);
  const lastDprRef = useRef(0);
  const waveformRef = useRef<number[] | null>(null);
  const isHoveredRef = useRef(isHovered);
  isHoveredRef.current = isHovered;
  const accentColorRef = useRef(accentColor);
  accentColorRef.current = accentColor;
  const secondaryColorRef = useRef(secondaryColor);
  secondaryColorRef.current = secondaryColor;
  const startXRef = useRef(0);
  const hasMovedRef = useRef(false);
  const overdragRef = useRef(0);
  const fracAnimRef = useRef<AnimationPlaybackControls | null>(null);
  const overdragAnimRef = useRef<AnimationPlaybackControls | null>(null);

  const drawWaveform = useCallback((frac: number) => {
    if (powerManager.isSleeping()) return;
    const canvas = waveCanvasRef.current;
    const bars = waveformRef.current;
    if (!canvas || !bars || bars.length === 0) return;

    const w = Math.max(1, canvas.clientWidth || trackRef.current?.clientWidth || 1);
    const h = Math.max(1, canvas.clientHeight || 20);
    const dpr = Math.max(1, Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 3));
    const targetW = Math.max(1, Math.floor(w * dpr));
    const targetH = Math.max(1, Math.floor(h * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (canvas.width !== targetW || canvas.height !== targetH || lastDprRef.current !== dpr) {
      if (canvas.width !== targetW) canvas.width = targetW;
      if (canvas.height !== targetH) canvas.height = targetH;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastDprRef.current = dpr;
    }
    ctx.clearRect(0, 0, w, h);

    const f = Number.isFinite(frac) ? Math.max(0, Math.min(1, frac)) : 0;
    const slotW = w / bars.length;
    const gap = Math.max(0.8, Math.min(1.4, slotW * 0.31));
    const barW = Math.max(1.2, slotW - gap);
    const radius = barW * 0.5;

    const appendBarsPath = () => {
      ctx.beginPath();
      const hasNativeRoundRect = typeof ctx.roundRect === 'function';
      for (let i = 0; i < bars.length; i++) {
        const val = bars[i];
        const barH = Math.max(3.2, Math.min(18, (val / 255) * 18));
        const x = i * slotW + gap * 0.5;
        const y = (h - barH) * 0.5;
        const r = Math.min(radius, barW * 0.5, barH * 0.5);
        if (hasNativeRoundRect) {
          ctx.roundRect(x, y, barW, barH, r);
        } else {
          ctx.moveTo(x + r, y);
          ctx.lineTo(x + barW - r, y);
          ctx.arcTo(x + barW, y, x + barW, y + r, r);
          ctx.lineTo(x + barW, y + barH - r);
          ctx.arcTo(x + barW, y + barH, x + barW - r, y + barH, r);
          ctx.lineTo(x + r, y + barH);
          ctx.arcTo(x, y + barH, x, y + barH - r, r);
          ctx.lineTo(x, y + r);
          ctx.arcTo(x, y, x + r, y, r);
          ctx.closePath();
        }
      }
    };

    // Pass 1: Crisp unplayed bars across full width
    appendBarsPath();
    ctx.fillStyle = isHoveredRef.current
      ? 'rgba(255, 255, 255, 0.44)'
      : 'rgba(255, 255, 255, 0.30)';
    ctx.fill();

    // Pass 2: Played bars clipped to [0, w * f] with accent -> secondary vertical gradient
    if (f > 0) {
      let resolvedAccent = accentColorRef.current || '#f9a8b8';
      let resolvedSecondary = secondaryColorRef.current || '#c084fc';
      try {
        if (typeof document !== 'undefined') {
          const styleTarget = canvas || trackRef.current || document.body;
          const cs = styleTarget ? getComputedStyle(styleTarget) : null;
          const rootCs = document.documentElement ? getComputedStyle(document.documentElement) : null;
          const cssAccent =
            cs?.getPropertyValue('--aether-accent').trim() ||
            rootCs?.getPropertyValue('--aether-accent').trim();
          const cssSecondary =
            cs?.getPropertyValue('--aether-secondary').trim() ||
            rootCs?.getPropertyValue('--aether-secondary').trim();
          if (cssAccent) resolvedAccent = cssAccent;
          if (cssSecondary) resolvedSecondary = cssSecondary;
        }
      } catch {
        // Fallback to store color refs
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * f, h);
      ctx.clip();

      const grad = ctx.createLinearGradient(0, 0, 0, h);
      try {
        grad.addColorStop(0, resolvedAccent);
      } catch {
        grad.addColorStop(0, '#f9a8b8');
      }
      try {
        grad.addColorStop(1, resolvedSecondary);
      } catch {
        grad.addColorStop(1, '#c084fc');
      }

      appendBarsPath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }
  }, []);

  const applyFracToDom = useCallback(
    (frac: number) => {
      const f = Number.isFinite(frac) ? Math.max(0, Math.min(1, frac)) : 0;
      currentFracRef.current = f;
      if (fillRef.current) {
        fillRef.current.style.transform = `scaleX(${f})`;
      }
      drawWaveform(f);
      if (thumbRef.current && trackRef.current) {
        const x = f * trackRef.current.clientWidth;
        thumbRef.current.style.transform = `translate3d(${x}px, -50%, 0)`;
      }
    },
    [drawWaveform],
  );

  const applyOverdragToDom = useCallback((px: number) => {
    overdragRef.current = px;
    if (trackShellRef.current) {
      trackShellRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
    }
  }, []);

  const applyProgressToDom = useCallback(
    (posMs: number, durMs: number) => {
      const safePos = Number.isFinite(posMs) ? posMs : 0;
      const frac =
        durMs > 0 && Number.isFinite(durMs) ? Math.max(0, Math.min(1, safePos / durMs)) : 0;
      applyFracToDom(frac);
    },
    [applyFracToDom],
  );

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const syncWidth = () => {
      const w = el.clientWidth;
      if (w > 0) {
        setTrackWidth((prev) => (Math.abs(w - prev) >= 8 ? w : prev));
      }
    };
    const syncCanvasSize = () => {
      if (powerManager.isSleeping() || powerManager.isPanelAnimating()) return;
      const canvas = waveCanvasRef.current;
      if (!canvas) return;
      const cw = Math.max(1, canvas.clientWidth || el.clientWidth || 1);
      const ch = Math.max(1, canvas.clientHeight || 20);
      const dpr = Math.max(1, Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 3));
      const targetW = Math.max(1, Math.floor(cw * dpr));
      const targetH = Math.max(1, Math.floor(ch * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH || lastDprRef.current !== dpr) {
        if (canvas.width !== targetW) canvas.width = targetW;
        if (canvas.height !== targetH) canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }
        lastDprRef.current = dpr;
      }
    };
    if (!powerManager.isSleeping()) {
      syncWidth();
      syncCanvasSize();
    } else if (waveCanvasRef.current) {
      waveCanvasRef.current.width = 0;
      waveCanvasRef.current.height = 0;
      lastDprRef.current = 0;
    }
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (powerManager.isSleeping() || powerManager.isPanelAnimating()) return;
        syncWidth();
        syncCanvasSize();
        applyFracToDom(currentFracRef.current);
      });
      ro.observe(el);
    }
    const unsubPanelAnim = powerManager.subscribePanelAnimating((animating) => {
      if (!animating && !powerManager.isSleeping()) {
        syncWidth();
        syncCanvasSize();
        applyFracToDom(currentFracRef.current);
      }
    });
    let wakeMeasureRaf = 0;
    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (wakeMeasureRaf) {
          window.cancelAnimationFrame(wakeMeasureRaf);
          wakeMeasureRaf = 0;
        }
        if (waveCanvasRef.current) {
          waveCanvasRef.current.width = 0;
          waveCanvasRef.current.height = 0;
          lastDprRef.current = 0;
        }
      } else {
        if (wakeMeasureRaf) window.cancelAnimationFrame(wakeMeasureRaf);
        wakeMeasureRaf = window.requestAnimationFrame(() => {
          wakeMeasureRaf = 0;
          if (powerManager.isSleeping()) return;
          syncWidth();
          syncCanvasSize();
          const curMs = audioEngine.getCurrentTimeMs();
          livePosMsRef.current = curMs;
          applyProgressToDom(curMs, durationMsRef.current);
          const nextSec = Math.floor(curMs / 1000);
          setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));
        });
      }
    });
    return () => {
      if (wakeMeasureRaf) window.cancelAnimationFrame(wakeMeasureRaf);
      ro?.disconnect();
      unsubPower();
      unsubPanelAnim();
    };
  }, [applyFracToDom, applyProgressToDom]);

  useEffect(() => {
    const onThemeChanged = () => setThemeTick((t) => t + 1);
    window.addEventListener('aether-theme-changed', onThemeChanged);
    return () => window.removeEventListener('aether-theme-changed', onThemeChanged);
  }, []);

  useEffect(() => {
    return () => {
      fracAnimRef.current?.stop();
      overdragAnimRef.current?.stop();
    };
  }, []);

  useLayoutEffect(() => {
    if (dragRef.current === 'seek') return;
    livePosMsRef.current = storePositionMs;
    if (!fracAnimRef.current) {
      applyProgressToDom(storePositionMs, durationMs);
    }
    const nextSec = Math.floor(storePositionMs / 1000);
    setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));
  }, [storePositionMs, durationMs, applyProgressToDom]);

  useEffect(() => {
    return audioEngine.subscribeTime((ms) => {
      if (powerManager.isSleeping()) return;
      if (dragRef.current !== 'seek') {
        livePosMsRef.current = ms;
        if (!fracAnimRef.current) {
          applyProgressToDom(ms, durationMsRef.current);
        }
        const nextSec = Math.floor(ms / 1000);
        setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));
      }
    });
  }, [applyProgressToDom]);

  const durationSec = Math.max(0, durationMs / 1000);
  const displayPosMs = displayedSec * 1000;

  const getPointerMetrics = useCallback((clientX: number) => {
    const el = trackRef.current;
    if (!el) return { rawFrac: 0, clampedFrac: 0, width: 200 };
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const rawFrac = (clientX - rect.left) / width;
    return { rawFrac, clampedFrac: Math.max(0, Math.min(1, rawFrac)), width };
  }, []);

  useEffect(() => {
    if (!dragTarget) return;

    const handleMove = (e: PointerEvent) => {
      const { rawFrac, clampedFrac, width } = getPointerMetrics(e.clientX);
      if (dragTarget === 'seek') {
        if (!hasMovedRef.current && Math.abs(e.clientX - startXRef.current) > 2) {
          hasMovedRef.current = true;
          if (fracAnimRef.current) {
            fracAnimRef.current.stop();
            fracAnimRef.current = null;
          }
        }
        if (hasMovedRef.current) {
          applyFracToDom(clampedFrac);
        }
        applyOverdragToDom(computeRubberBand(rawFrac, 10, width));
        const targetMs = clampedFrac * durationMs;
        livePosMsRef.current = targetMs;
        const nextSec = Math.floor(targetMs / 1000);
        setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));
      } else if (dragTarget === 'a' && durationSec > 0) {
        const sec = Number((clampedFrac * durationSec).toFixed(2));
        void updateLoopy({ start_sec: sec });
      } else if (dragTarget === 'b' && durationSec > 0) {
        const sec = Number((clampedFrac * durationSec).toFixed(2));
        void updateLoopy({ end_sec: sec });
      }
    };

    const handleUp = (e: PointerEvent) => {
      const { clampedFrac } = getPointerMetrics(e.clientX);
      if (dragTarget === 'seek') {
        const targetMs = clampedFrac * durationMs;
        livePosMsRef.current = targetMs;
        if (hasMovedRef.current) {
          applyFracToDom(clampedFrac);
        }
        setDisplayedSec(Math.floor(targetMs / 1000));
        seekTo(targetMs);
        if (overdragRef.current !== 0) {
          overdragAnimRef.current?.stop();
          overdragAnimRef.current = animate(overdragRef.current, 0, {
            ...SPRING_SCRUB_CLICK,
            onUpdate: (latest) => applyOverdragToDom(latest),
            onComplete: () => {
              overdragAnimRef.current = null;
            },
          });
        }
      }
      setDragTarget(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [dragTarget, durationMs, durationSec, seekTo, updateLoopy, getPointerMetrics, applyFracToDom, applyOverdragToDom]);

  const handleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !currentTrack || durationMs <= 0) return;
    e.preventDefault();
    fracAnimRef.current?.stop();
    fracAnimRef.current = null;
    overdragAnimRef.current?.stop();
    overdragAnimRef.current = null;

    startXRef.current = e.clientX;
    hasMovedRef.current = false;
    const { rawFrac, clampedFrac, width } = getPointerMetrics(e.clientX);
    setDragTarget('seek');

    const fromFrac = currentFracRef.current;
    if (Math.abs(clampedFrac - fromFrac) > 0.002) {
      fracAnimRef.current = animate(fromFrac, clampedFrac, {
        ...SPRING_SCRUB_CLICK,
        onUpdate: (latest) => applyFracToDom(latest),
        onComplete: () => {
          fracAnimRef.current = null;
        },
      });
    } else {
      applyFracToDom(clampedFrac);
    }
    applyOverdragToDom(computeRubberBand(rawFrac, 10, width));
    const targetMs = clampedFrac * durationMs;
    livePosMsRef.current = targetMs;
    setDisplayedSec(Math.floor(targetMs / 1000));
  };

  const handleSetA = () => {
    if (!currentTrack) return;
    const sec = Number((livePosMsRef.current / 1000).toFixed(2));
    const hasB = loopy?.end_sec != null && loopy.end_sec > sec + 0.2;
    void updateLoopy({
      start_sec: sec,
      loop_enabled: hasB ? true : loopy?.loop_enabled ?? false,
    });
    showToast(`Loop point A set at ${formatSecPrecise(sec)}`, 'info');
  };

  const handleSetB = () => {
    if (!currentTrack) return;
    const sec = Number((livePosMsRef.current / 1000).toFixed(2));
    const startSec = loopy?.start_sec ?? 0;
    const valid = sec > startSec + 0.2;
    void updateLoopy({
      start_sec: loopy?.start_sec ?? 0,
      end_sec: sec,
      loop_enabled: valid,
    });
    showToast(`Loop point B set at ${formatSecPrecise(sec)}`, 'info');
  };

  const handleToggleLoop = () => {
    if (!currentTrack) return;
    if (loopy?.loop_enabled) {
      void updateLoopy({ loop_enabled: false });
      return;
    }
    const startSec = loopy?.start_sec ?? Math.max(0, livePosMsRef.current / 1000 - 5);
    const endSec =
      loopy?.end_sec ??
      Math.min(durationSec || startSec + 10, startSec + 15);
    if (endSec <= startSec + 0.2) {
      showToast('Set A and B markers at least 0.2s apart first', 'error');
      return;
    }
    void updateLoopy({
      start_sec: Number(startSec.toFixed(2)),
      end_sec: Number(endSec.toFixed(2)),
      loop_enabled: true,
    });
  };

  const openSkipPopover = () => {
    const cur = Math.floor(livePosMsRef.current / 1000);
    setSkipStartStr(String(cur));
    setSkipEndStr(String(Math.min(Math.floor(durationSec || cur + 15), cur + 15)));
    setSkipLabel('');
    setSkipPopoverOpen((v) => !v);
  };

  const handleAddSkipZone = (e: React.FormEvent) => {
    e.preventDefault();
    const s = parseFloat(skipStartStr);
    const en = parseFloat(skipEndStr);
    if (!Number.isFinite(s) || !Number.isFinite(en) || en <= s + 0.2) {
      showToast('Skip zone end must be greater than start', 'error');
      return;
    }
    const zone: SkipZone = {
      id: `sz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      start_sec: Math.max(0, s),
      end_sec: durationSec > 0 ? Math.min(durationSec, en) : en,
      label: skipLabel.trim() || null,
    };
    const existing = loopy?.skip_zones ?? [];
    void updateLoopy({ skip_zones: [...existing, zone] });
    setSkipLabel('');
    showToast(`Added skip zone ${formatSec(zone.start_sec)} – ${formatSec(zone.end_sec)}`, 'success');
  };

  const handleDeleteSkipZone = (id: string) => {
    const next = (loopy?.skip_zones ?? []).filter((z) => z.id !== id);
    void updateLoopy({ skip_zones: next });
  };

  const aPct =
    loopy?.start_sec != null && durationSec > 0
      ? Math.max(0, Math.min(100, (loopy.start_sec / durationSec) * 100))
      : null;
  const bPct =
    loopy?.end_sec != null && durationSec > 0
      ? Math.max(0, Math.min(100, (loopy.end_sec / durationSec) * 100))
      : null;
  const hasLoopBand = aPct !== null && bPct !== null && bPct > aPct;
  const skipZones = loopy?.skip_zones ?? [];
  const rawWaveform =
    trackBeatMap && trackBeatMap.track_id === currentTrack?.id && (trackBeatMap.waveform?.length ?? 0) > 0
      ? trackBeatMap.waveform!
      : null;

  const durationSecRounded =
    Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs / 1000) : 0;
  const fallbackWaveform = useMemo(() => {
    if (!currentTrack) return null;
    return generateFallbackWaveform(currentTrack.id, durationSecRounded * 1000, 120);
  }, [currentTrack, durationSecRounded]);

  const sourceWaveform = rawWaveform ?? fallbackWaveform;

  // Adapt bar density to the live seekbar width (~3.5px per bar+gap) so compact bars
  // never collapse to subpixel widths where unplayed bars vanish.
  const waveform = useMemo(() => {
    if (!sourceWaveform || sourceWaveform.length === 0) return null;
    const targetCount = Math.max(28, Math.min(sourceWaveform.length, Math.floor(trackWidth / 3.5)));
    if (targetCount >= sourceWaveform.length) return sourceWaveform;
    const out: number[] = new Array(targetCount);
    const step = sourceWaveform.length / targetCount;
    for (let i = 0; i < targetCount; i++) {
      const start = Math.floor(i * step);
      const end = Math.max(start + 1, Math.min(sourceWaveform.length, Math.ceil((i + 1) * step)));
      let peak = 0;
      for (let j = start; j < end; j++) {
        if (sourceWaveform[j] > peak) peak = sourceWaveform[j];
      }
      out[i] = peak;
    }
    return out;
  }, [sourceWaveform, trackWidth]);

  waveformRef.current = waveform;

  const hasWaveform = Boolean(waveform && waveform.length > 0);

  useLayoutEffect(() => {
    if (!hasWaveform) return;
    drawWaveform(currentFracRef.current);
  }, [
    hasWaveform,
    waveform,
    accentColor,
    secondaryColor,
    glassPrefs,
    isHovered,
    trackWidth,
    currentTrack?.id,
    themeTick,
    drawWaveform,
  ]);

  return (
    <div dir="ltr" className={`w-full select-none ${className}`}>
      {/* Timeline Row */}
      <div dir="ltr" className="flex items-center gap-2.5">
        <span className="w-10 text-right font-mono text-[11px] tabular-nums text-white/55">
          {formatTime(displayPosMs)}
        </span>

        <div
          ref={trackRef}
          onPointerDown={handleBarPointerDown}
          onPointerEnter={() => setIsHovered(true)}
          onPointerMove={(e) => setHoverFrac(getPointerMetrics(e.clientX).clampedFrac)}
          onPointerLeave={() => {
            setIsHovered(false);
            setHoverFrac(null);
          }}
          className="group relative flex h-6 flex-1 cursor-pointer touch-none items-center"
        >
          {/* Hover Time Tooltip */}
          {hoverFrac !== null && durationMs > 0 && (
            <div
              className="pointer-events-none absolute -top-7 z-30 -translate-x-1/2 rounded-md border border-white/15 bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-white shadow-lg backdrop-blur-md"
              style={{ left: `${hoverFrac * 100}%` }}
            >
              {formatTime(hoverFrac * durationMs)}
            </div>
          )}

          {/* Rubber-band overdrag shell */}
          <div
            ref={trackShellRef}
            className="relative flex w-full items-center"
            style={{ willChange: 'transform' }}
          >
            {waveform ? (
              /* Single high-DPI <canvas> waveform progress bar (0 React re-renders per tick) */
              <div className="relative h-5 w-full overflow-hidden">
                <canvas
                  ref={waveCanvasRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-10 h-full w-full"
                />

                {/* Skip Zone Stripes */}
                {durationSec > 0 &&
                  skipZones.map((zone) => {
                    const left = Math.max(0, (zone.start_sec / durationSec) * 100);
                    const width = Math.max(
                      0.6,
                      ((zone.end_sec - zone.start_sec) / durationSec) * 100
                    );
                    return (
                      <div
                        key={zone.id}
                        title={`Skip Zone${zone.label ? ` (${zone.label})` : ''}: ${formatSec(zone.start_sec)} – ${formatSec(zone.end_sec)}`}
                        className="skip-zone-stripes pointer-events-none absolute inset-y-0.5 z-20 rounded-sm border border-rose-400/60"
                        style={{ left: `${left}%`, width: `${width}%` }}
                      />
                    );
                  })}

                {/* Loopy A-B Region Highlight */}
                {hasLoopBand && (
                  <div
                    className={`pointer-events-none absolute inset-y-0.5 z-20 rounded-sm transition-opacity ${
                      loopy?.loop_enabled ? 'opacity-90' : 'opacity-40'
                    }`}
                    style={{
                      left: `${aPct}%`,
                      width: `${bPct - aPct}%`,
                      background:
                        'linear-gradient(90deg, rgba(168,85,247,0.38), rgba(56,189,248,0.38))',
                    }}
                  />
                )}
              </div>
            ) : (
              /* Base Glass Track: 8px inner track scaled via GPU scaleY(0.5 -> 1) for 4px -> 8px expansion */
              <div
                className="relative h-2 w-full overflow-hidden rounded-full bg-white/[0.14]"
                style={{
                  transform: isHovered || dragTarget === 'seek' ? 'scaleY(1)' : 'scaleY(0.5)',
                  transformOrigin: 'center center',
                  transition: 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)',
                  willChange: 'transform',
                }}
              >
                {/* Skip Zone Stripes */}
                {durationSec > 0 &&
                  skipZones.map((zone) => {
                    const left = Math.max(0, (zone.start_sec / durationSec) * 100);
                    const width = Math.max(
                      0.6,
                      ((zone.end_sec - zone.start_sec) / durationSec) * 100
                    );
                    return (
                      <div
                        key={zone.id}
                        title={`Skip Zone${zone.label ? ` (${zone.label})` : ''}: ${formatSec(zone.start_sec)} – ${formatSec(zone.end_sec)}`}
                        className="skip-zone-stripes pointer-events-none absolute inset-y-0 z-10 rounded-sm border border-rose-400/60"
                        style={{ left: `${left}%`, width: `${width}%` }}
                      />
                    );
                  })}

                {/* Loopy A-B Region Highlight */}
                {hasLoopBand && (
                  <div
                    className={`pointer-events-none absolute inset-y-0 z-10 rounded-full transition-opacity ${
                      loopy?.loop_enabled ? 'opacity-100' : 'opacity-45'
                    }`}
                    style={{
                      left: `${aPct}%`,
                      width: `${bPct - aPct}%`,
                      background:
                        'linear-gradient(90deg, rgba(168,85,247,0.72), rgba(56,189,248,0.72))',
                      boxShadow: loopy?.loop_enabled
                        ? '0 0 12px rgba(139, 92, 246, 0.7)'
                        : 'none',
                    }}
                  />
                )}

                {/* Playback Fill (zero-lag GPU scaleX owned exclusively by applyFracToDom) */}
                <div
                  ref={fillRef}
                  className="pointer-events-none absolute inset-y-0 left-0 right-0 z-20 rounded-full"
                  style={{
                    transformOrigin: 'left center',
                    willChange: 'transform',
                    background:
                      'linear-gradient(90deg, var(--aether-accent), var(--aether-secondary))',
                    boxShadow:
                      '0 0 10px color-mix(in srgb, var(--aether-accent) 65%, transparent)',
                  }}
                />
              </div>
            )}

            {/* Draggable Playhead Thumb (zero-lag GPU translate3d) */}
            <div
              ref={thumbRef}
              className="pointer-events-none absolute top-1/2 left-0 z-30 -ml-[7px] h-3.5 w-3.5 rounded-full bg-white"
              style={{
                opacity: isHovered || dragTarget === 'seek' ? 1 : 0,
                boxShadow:
                  dragTarget === 'seek'
                    ? '0 0 0 5px rgba(255,255,255,0.22), 0 0 14px rgba(255,255,255,0.9)'
                    : '0 0 12px rgba(255,255,255,0.9)',
                transition:
                  'opacity 160ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 160ms cubic-bezier(0.32, 0.72, 0, 1)',
                willChange: 'transform, opacity',
              }}
            />

            {/* Draggable Loopy A Marker */}
            {aPct !== null && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragTarget('a');
                }}
                title={`Drag Loop A (${formatSecPrecise(loopy!.start_sec!)})`}
                className="absolute top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-white/60 bg-violet-500 text-[9px] font-extrabold text-white shadow-[0_0_10px_rgba(139,92,246,0.9)] hover:scale-115 transition-transform duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] cursor-ew-resize"
                style={{ left: `${aPct}%` }}
              >
                A
              </button>
            )}

            {/* Draggable Loopy B Marker */}
            {bPct !== null && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragTarget('b');
                }}
                title={`Drag Loop B (${formatSecPrecise(loopy!.end_sec!)})`}
                className="absolute top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-white/60 bg-cyan-500 text-[9px] font-extrabold text-white shadow-[0_0_10px_rgba(6,182,212,0.9)] hover:scale-115 transition-transform duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] cursor-ew-resize"
                style={{ left: `${bPct}%` }}
              >
                B
              </button>
            )}
          </div>
        </div>

        <span className="w-10 font-mono text-[11px] tabular-nums text-white/55">
          {formatTime(durationMs)}
        </span>
      </div>

      {/* Inline Loopy Loop & Skip Zones Controls */}
      {showLoopyControls && currentTrack && (
        <div className="relative mt-1 flex flex-wrap items-center justify-center gap-1.5 text-[10.5px]">
          <button
            type="button"
            onClick={handleSetA}
            className={`rounded-full border px-2 py-0.5 font-medium transition-[transform,color,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              loopy?.start_sec != null
                ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                : 'border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white'
            }`}
          >
            {loopy?.start_sec != null
              ? `A ${formatSec(loopy.start_sec)}`
              : 'Set A'}
          </button>

          <button
            type="button"
            onClick={handleSetB}
            className={`rounded-full border px-2 py-0.5 font-medium transition-[transform,color,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              loopy?.end_sec != null
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                : 'border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white'
            }`}
          >
            {loopy?.end_sec != null ? `B ${formatSec(loopy.end_sec)}` : 'Set B'}
          </button>

          <button
            type="button"
            onClick={handleToggleLoop}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold transition-[transform,color,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              loopy?.loop_enabled
                ? 'border-violet-300/60 bg-gradient-to-r from-violet-500/40 to-cyan-500/40 text-white shadow-[0_0_12px_rgba(139,92,246,0.45)]'
                : 'border-white/10 bg-white/[0.04] text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Repeat2 className="h-3 w-3" />
            <span>{compact ? 'A-B' : 'Loop A-B'}</span>
          </button>

          {(loopy?.start_sec != null || loopy?.end_sec != null) && (
            <button
              type="button"
              onClick={() => void clearLoopy()}
              title="Clear A-B Loop"
              className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-white/50 hover:bg-white/10 hover:text-white transition-[transform,color,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
            >
              Clear
            </button>
          )}

          {/* Skip Zones Manager Trigger */}
          <button
            type="button"
            onClick={openSkipPopover}
            className={`flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium transition-[transform,color,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              skipZones.length > 0
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                : 'border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Scissors className="h-2.5 w-2.5" />
            <span>
              {skipZones.length > 0 ? `Skip (${skipZones.length})` : '+ Skip Zone'}
            </span>
          </button>

          {/* Skip Zones Popover */}
          <FluidPopover
            open={skipPopoverOpen}
            origin="bottom center"
            offset={{ y: 6 }}
            className="glass-modal absolute bottom-8 left-1/2 z-50 w-76 -translate-x-1/2 rounded-2xl p-3.5 text-left"
          >
              <div className="mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                  <Scissors className="h-3.5 w-3.5 text-rose-400" />
                  <span>Skip Zones</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSkipPopoverOpen(false)}
                  className="rounded-md p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Existing skip zones */}
              {skipZones.length > 0 && (
                <div className="mb-3 max-h-28 space-y-1.5 overflow-y-auto aether-scroll">
                  {skipZones.map((zone) => (
                    <div
                      key={zone.id}
                      className="flex items-center justify-between rounded-xl border border-rose-400/25 bg-rose-500/10 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-rose-200">
                          {formatSec(zone.start_sec)} → {formatSec(zone.end_sec)}
                        </span>
                        {zone.label && (
                          <span className="ml-2 text-white/60 truncate">
                            {zone.label}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSkipZone(zone.id)}
                        className="ml-2 text-rose-300/70 hover:text-rose-200"
                        title="Delete skip zone"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Add skip zone form */}
              <form onSubmit={handleAddSkipZone} className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-white/50 mb-0.5">
                      Start (sec)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={skipStartStr}
                      onChange={(e) => setSkipStartStr(e.target.value)}
                      className="glass-input w-full rounded-lg px-2 py-1 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-white/50 mb-0.5">
                      End (sec)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={skipEndStr}
                      onChange={(e) => setSkipEndStr(e.target.value)}
                      className="glass-input w-full rounded-lg px-2 py-1 text-xs text-white"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={skipLabel}
                  onChange={(e) => setSkipLabel(e.target.value)}
                  placeholder="Label (e.g. Intro, Skit, Outro)"
                  className="glass-input w-full rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/35"
                />
                <button
                  type="submit"
                  className="accent-glow-btn flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Skip Zone</span>
                </button>
              </form>
          </FluidPopover>
        </div>
      )}
    </div>
  );
};
