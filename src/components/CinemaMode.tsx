import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FluidPopover } from './ui/FluidPopover';
import {
  BookOpen,
  Calendar,
  Clock,
  Disc3,
  Film,
  Flame,
  Heart,
  Layers,
  MessageSquare,
  Mic2,
  Mountain,
  Music,
  Orbit,
  Palette,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Ticket,
  Trees,
  Tv,
  Waves,
  X,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { powerManager } from '../lib/powerManager';
import {
  CINEMA_GRADIENT_ORBS,
  CINEMA_LAYOUTS,
  CINEMA_LOOKS,
  CINEMA_WORD_STYLES,
  type CinemaAdjustConfig,
  type CinemaCoverShape,
  type CinemaDrawerTab,
  type CinemaLookId,
  type CinemaWordStyleId,
} from '../lib/cinemaConfig';
import { renderCinemaLookFrame, resolveCinemaPalette } from '../lib/cinemaRenderer';
import {
  extractReleaseYear,
  formatReleaseDate,
  getThumbnailUrl,
  hexToRgb,
  isRtlText,
} from '../lib/format';
import {
  computeLineFillProgress,
  computeLineWords,
  findActiveLineIndex,
  getInstrumentalGapProgress,
  getWordFillStyle,
  isRealSyncedLyrics,
  parseFurigana,
  romanizeCjk,
} from '../lib/lyricsHelper';
import { LYRIC_FONTS, resolveLyricFontCss } from '../lib/vibes';
import { usePlayerStore } from '../store/playerStore';
import type { CinemaStyle } from '../types/aether';
import { AmbientBackground } from './AmbientBackground';
import { LoopySeekbar } from './LoopySeekbar';
import '../styles/cinema-lyrics.css';

function useLoadedCoverImage(url: string): HTMLImageElement | null {
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!url) {
      setImgEl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) setImgEl(img);
    };
    img.onerror = () => {
      if (!cancelled) setImgEl(null);
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);

  return imgEl;
}

const CinemaLookStageCanvas: React.FC<{
  lookId: CinemaLookId;
  adjust: CinemaAdjustConfig;
  accent: string;
  secondary: string;
  coverImage: HTMLImageElement | null;
  active: boolean;
}> = ({ lookId, adjust, accent, secondary, coverImage, active }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let wakeMeasureRaf: number | null = null;
    const startMs = performance.now();
    let smoothBass = 0;

    const resize = () => {
      if (powerManager.isSleeping()) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      canvas.width = Math.max(320, Math.floor(rect.width * dpr));
      canvas.height = Math.max(200, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    if (!powerManager.isSleeping()) {
      resize();
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }
    window.addEventListener('resize', resize);

    const draw = (now: number) => {
      if (powerManager.isSleeping() || canvas.width === 0 || canvas.height === 0) return;
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      const rawBass = active ? audioEngine.getBassEnergy() : 0;
      smoothBass = active ? smoothBass + (rawBass - smoothBass) * 0.22 : 0;
      const spec = active ? audioEngine.getSpectrum(48) : [];

      renderCinemaLookFrame(ctx, w, h, lookId, {
        timeSec: active ? (now - startMs) * 0.001 : 2.2,
        bass: smoothBass,
        spectrum: spec,
        accent,
        secondary,
        adjust,
        coverImage,
        isThumb: false,
      });
    };

    const loop = (now: number) => {
      rafId = null;
      if (!active || powerManager.isSleeping()) return;
      draw(now);
      rafId = window.requestAnimationFrame(loop);
    };

    if (!powerManager.isSleeping()) {
      draw(performance.now());
      if (active) {
        rafId = window.requestAnimationFrame(loop);
      }
    }

    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (wakeMeasureRaf !== null) {
          window.cancelAnimationFrame(wakeMeasureRaf);
          wakeMeasureRaf = null;
        }
        canvas.width = 0;
        canvas.height = 0;
      } else {
        if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
        wakeMeasureRaf = window.requestAnimationFrame(() => {
          wakeMeasureRaf = null;
          if (powerManager.isSleeping()) return;
          resize();
          draw(performance.now());
          if (active && rafId === null) {
            rafId = window.requestAnimationFrame(loop);
          }
        });
      }
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
      window.removeEventListener('resize', resize);
      unsubPower();
    };
  }, [lookId, adjust, accent, secondary, coverImage, active]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[1] h-full w-full"
    />
  );
};

const LookThumbCanvas: React.FC<{
  lookId: CinemaLookId;
  adjust: CinemaAdjustConfig;
  accent: string;
  secondary: string;
  coverImage: HTMLImageElement | null;
  animateThumb: boolean;
}> = ({ lookId, adjust, accent, secondary, coverImage, animateThumb }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 164;
    const H = 92;
    let rafId: number | null = null;
    let wakeMeasureRaf: number | null = null;
    const startMs = performance.now();

    const syncThumbSize = () => {
      if (powerManager.isSleeping()) return;
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawStaticOrAnimated = (now: number) => {
      if (powerManager.isSleeping() || canvas.width === 0 || canvas.height === 0) return;
      renderCinemaLookFrame(ctx, W, H, lookId, {
        timeSec: animateThumb ? (now - startMs) * 0.001 + 1.8 : 2.1,
        bass: animateThumb ? Math.max(0.2, audioEngine.getBassEnergy()) : 0.35,
        spectrum: animateThumb ? audioEngine.getSpectrum(32) : [],
        accent,
        secondary,
        adjust,
        coverImage,
        isThumb: true,
      });
    };

    const tick = (now: number) => {
      rafId = null;
      if (!animateThumb || powerManager.isSleeping()) return;
      drawStaticOrAnimated(now);
      rafId = window.requestAnimationFrame(tick);
    };

    if (!powerManager.isSleeping()) {
      syncThumbSize();
      drawStaticOrAnimated(performance.now());
      if (animateThumb) {
        rafId = window.requestAnimationFrame(tick);
      }
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }

    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (wakeMeasureRaf !== null) {
          window.cancelAnimationFrame(wakeMeasureRaf);
          wakeMeasureRaf = null;
        }
        canvas.width = 0;
        canvas.height = 0;
      } else {
        if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
        wakeMeasureRaf = window.requestAnimationFrame(() => {
          wakeMeasureRaf = null;
          if (powerManager.isSleeping()) return;
          syncThumbSize();
          drawStaticOrAnimated(performance.now());
          if (animateThumb && rafId === null) {
            rafId = window.requestAnimationFrame(tick);
          }
        });
      }
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
      unsubPower();
    };
  }, [lookId, adjust, accent, secondary, coverImage, animateThumb]);

  return (
    <canvas
      ref={canvasRef}
      className="h-full w-full object-cover"
    />
  );
};

const StageVisualizerCanvas: React.FC<{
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
    let wakeMeasureRaf: number | null = null;
    const smoothed = new Float32Array(48);

    const resize = () => {
      if (powerManager.isSleeping()) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      canvas.width = Math.max(300, Math.floor(rect.width * dpr));
      canvas.height = Math.max(120, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    if (!powerManager.isSleeping()) {
      resize();
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      if (powerManager.isSleeping() || canvas.width === 0 || canvas.height === 0) return;
      const w = canvas.clientWidth || 800;
      const h = canvas.clientHeight || 180;
      ctx.clearRect(0, 0, w, h);

      const spec = active ? audioEngine.getSpectrum(48) : new Array<number>(48).fill(0.12);
      const barCount = spec.length;
      const gap = 5;
      const barW = Math.max(3, (w - gap * (barCount - 1)) / barCount);

      const grad = ctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.65, secondary);
      grad.addColorStop(1, '#ffffff');

      for (let i = 0; i < barCount; i++) {
        const distFromCenter = Math.abs(i - (barCount - 1) / 2) / ((barCount - 1) / 2);
        const specIdx = Math.min(barCount - 1, Math.floor(distFromCenter * (barCount - 1)));
        const target = spec[specIdx] ?? 0.12;
        smoothed[i] = active ? smoothed[i] + (target - smoothed[i]) * 0.24 : target;

        const barH = Math.max(4, smoothed[i] * (h * 0.88));
        const x = i * (barW + gap);
        const y = h - barH;

        ctx.fillStyle = grad;
        ctx.shadowColor = accent;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, [barW / 2, barW / 2, 2, 2]);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    };

    const render = () => {
      rafId = null;
      if (!active || powerManager.isSleeping()) return;
      drawFrame();
      rafId = window.requestAnimationFrame(render);
    };

    if (!powerManager.isSleeping()) {
      drawFrame();
      if (active) {
        rafId = window.requestAnimationFrame(render);
      }
    }

    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (wakeMeasureRaf !== null) {
          window.cancelAnimationFrame(wakeMeasureRaf);
          wakeMeasureRaf = null;
        }
        canvas.width = 0;
        canvas.height = 0;
      } else {
        if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
        wakeMeasureRaf = window.requestAnimationFrame(() => {
          wakeMeasureRaf = null;
          if (powerManager.isSleeping()) return;
          resize();
          drawFrame();
          if (active && rafId === null) {
            rafId = window.requestAnimationFrame(render);
          }
        });
      }
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
      window.removeEventListener('resize', resize);
      unsubPower();
    };
  }, [accent, secondary, active]);

  return <canvas ref={canvasRef} className="h-40 w-full max-w-4xl" />;
};

const OrbitVisualizerCanvas: React.FC<{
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
    let wakeMeasureRaf: number | null = null;
    const start = performance.now();
    const smoothSpec = new Float32Array(64);
    const [ar, ag, ab] = hexToRgb(accent);
    const [sr, sg, sb] = hexToRgb(secondary);

    const resize = () => {
      if (powerManager.isSleeping()) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      canvas.width = Math.max(400, Math.floor(rect.width * dpr));
      canvas.height = Math.max(400, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    if (!powerManager.isSleeping()) {
      resize();
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }
    window.addEventListener('resize', resize);

    const drawFrame = (now: number) => {
      if (powerManager.isSleeping() || canvas.width === 0 || canvas.height === 0) return;
      const t = (now - start) * 0.001;
      const w = canvas.clientWidth || 700;
      const h = canvas.clientHeight || 500;
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const baseR = Math.min(w, h) * 0.23;
      const bass = active ? audioEngine.getBassEnergy() : 0;
      const spec = active ? audioEngine.getSpectrum(64) : new Array<number>(64).fill(0.1);

      for (let i = 0; i < 64; i++) {
        smoothSpec[i] = active
          ? smoothSpec[i] + ((spec[i] ?? 0) - smoothSpec[i]) * 0.22
          : 0.1;
      }

      for (let rIdx = 0; rIdx < 4; rIdx++) {
        const radius = baseR + 36 + rIdx * 36 + bass * (16 + rIdx * 8);
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle =
          rIdx % 2 === 0
            ? `rgba(${ar}, ${ag}, ${ab}, ${0.28 - rIdx * 0.05})`
            : `rgba(${sr}, ${sg}, ${sb}, ${0.26 - rIdx * 0.04})`;
        ctx.lineWidth = 1.4;
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();

        const speed = (rIdx % 2 === 0 ? 1 : -1) * (0.35 + rIdx * 0.14);
        const angle = (active ? t : 1.5) * speed + rIdx * 1.7;
        const px = cx + Math.cos(angle) * radius;
        const py = cy + Math.sin(angle) * radius;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = rIdx % 2 === 0 ? accent : secondary;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(px, py, 3.2 + bass * 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      for (let i = 0; i < 64; i++) {
        const angle = (i / 64) * Math.PI * 2 + (active ? t * 0.18 : 0.2);
        const amp = smoothSpec[i];
        const inner = baseR + 10;
        const outer = inner + 8 + amp * 62;
        const x1 = cx + Math.cos(angle) * inner;
        const y1 = cy + Math.sin(angle) * inner;
        const x2 = cx + Math.cos(angle) * outer;
        const y2 = cy + Math.sin(angle) * outer;

        const mix = i / 64;
        const cr = Math.round(ar * (1 - mix) + sr * mix);
        const cg = Math.round(ag * (1 - mix) + sg * mix);
        const cb = Math.round(ab * (1 - mix) + sb * mix);

        ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${0.45 + amp * 0.55})`;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();
    };

    const render = (now: number) => {
      rafId = null;
      if (!active || powerManager.isSleeping()) return;
      drawFrame(now);
      rafId = window.requestAnimationFrame(render);
    };

    if (!powerManager.isSleeping()) {
      drawFrame(performance.now());
      if (active) {
        rafId = window.requestAnimationFrame(render);
      }
    }

    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (wakeMeasureRaf !== null) {
          window.cancelAnimationFrame(wakeMeasureRaf);
          wakeMeasureRaf = null;
        }
        canvas.width = 0;
        canvas.height = 0;
      } else {
        if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
        wakeMeasureRaf = window.requestAnimationFrame(() => {
          wakeMeasureRaf = null;
          if (powerManager.isSleeping()) return;
          resize();
          drawFrame(performance.now());
          if (active && rafId === null) {
            rafId = window.requestAnimationFrame(render);
          }
        });
      }
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
      window.removeEventListener('resize', resize);
      unsubPower();
    };
  }, [accent, secondary, active]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
};

interface CinemaCoverArtProps {
  artUrl: string;
  title: string;
  shape: CinemaCoverShape;
  sizeClass?: string;
  glows: boolean;
  moves: boolean;
  bass: number;
  isPlaying: boolean;
  accent: string;
  secondary: string;
}

const CinemaCoverArt: React.FC<CinemaCoverArtProps> = ({
  artUrl,
  title,
  shape,
  sizeClass = 'h-64 w-64 sm:h-76 sm:w-76',
  glows,
  moves,
  bass,
  isPlaying,
  accent,
  secondary,
}) => {
  const scale = moves ? 1 + bass * 0.055 : 1;

  if (shape === 'vinyl') {
    return (
      <div className="relative flex items-center justify-center shrink-0">
        {glows && (
          <div
            className="pointer-events-none absolute -inset-6 rounded-full opacity-60 blur-3xl transition-transform duration-150"
            style={{
              background: `radial-gradient(circle, ${accent}, ${secondary}44 55%, transparent 72%)`,
              transform: `scale(${scale})`,
            }}
          />
        )}
        <div
          className={`relative flex ${sizeClass} items-center justify-center rounded-full border border-white/15 shadow-[0_30px_80px_rgba(0,0,0,0.85)] ${
            isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
          }`}
          style={{
            background:
              'repeating-radial-gradient(circle at center, #11131a 0px, #11131a 2px, #1a1d28 3px, #0d0f16 5px)',
          }}
        >
          <div
            className="pointer-events-none absolute inset-0 rounded-full opacity-35"
            style={{
              background:
                'conic-gradient(from 35deg, transparent 0deg, rgba(255,255,255,0.28) 28deg, transparent 70deg, transparent 180deg, rgba(255,255,255,0.22) 215deg, transparent 260deg)',
            }}
          />
          <div className="relative h-[46%] w-[46%] overflow-hidden rounded-full border-4 border-black/75 shadow-2xl">
            {artUrl ? (
              <img src={artUrl} alt={title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-zinc-900">
                <Disc3 className="h-10 w-10 text-white/30" />
              </div>
            )}
            <div className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30 bg-[#08090f]" />
          </div>
        </div>
      </div>
    );
  }

  const radiusClass =
    shape === 'circle'
      ? 'rounded-full'
      : shape === 'square'
        ? 'rounded-md'
        : 'rounded-[28px]';

  return (
    <div className="relative flex items-center justify-center shrink-0">
      {glows && (
        <div
          className={`pointer-events-none absolute -inset-6 ${radiusClass} opacity-65 blur-3xl transition-transform duration-150`}
          style={{
            background: `radial-gradient(circle, ${accent}77, ${secondary}33 60%, transparent 80%)`,
            transform: `scale(${1 + bass * 0.16})`,
          }}
        />
      )}
      <div
        className={`relative ${sizeClass} overflow-hidden ${radiusClass} border border-white/20 bg-white/10 shadow-[0_28px_85px_rgba(0,0,0,0.75)] transition-transform duration-150`}
        style={{ transform: `scale(${scale})` }}
      >
        {artUrl ? (
          <img src={artUrl} alt={title} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Music className="h-14 w-14 text-white/30" />
          </div>
        )}
      </div>
    </div>
  );
};

const LayoutPreviewThumbnail: React.FC<{
  layoutId: CinemaStyle;
  artUrl: string;
  accent: string;
  secondary: string;
}> = ({ layoutId, artUrl, accent, secondary }) => {
  return (
    <div
      className="relative h-20 w-full overflow-hidden rounded-xl border border-white/10 bg-[#0b0c14]"
      style={{
        backgroundImage: `radial-gradient(circle at 22% 20%, ${accent}44, transparent 60%), radial-gradient(circle at 82% 80%, ${secondary}33, transparent 60%)`,
      }}
    >
      {layoutId === 'covers' && (
        <div className="flex h-full items-center justify-center gap-1.5 px-3">
          {artUrl && (
            <>
              <img src={artUrl} alt="" className="h-9 w-9 -rotate-6 rounded-md object-cover opacity-55" />
              <img src={artUrl} alt="" className="z-10 h-12 w-12 rounded-lg object-cover shadow-lg ring-1 ring-white/30" />
              <img src={artUrl} alt="" className="h-9 w-9 rotate-6 rounded-md object-cover opacity-55" />
            </>
          )}
        </div>
      )}
      {layoutId === 'magazine' && (
        <div className="flex h-full items-center justify-between px-3">
          <div className="space-y-1 text-left">
            <div className="h-1.5 w-8 rounded bg-white/75" />
            <div className="h-1 w-12 rounded bg-white/35" />
          </div>
          {artUrl && <img src={artUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />}
        </div>
      )}
      {layoutId === 'music-video' && (
        <div className="flex h-full flex-col justify-between bg-black">
          <div className="h-2.5 bg-black" />
          <div className="relative flex-1 overflow-hidden">
            {artUrl && <img src={artUrl} alt="" className="h-full w-full object-cover opacity-75" />}
            <div className="absolute inset-x-4 bottom-1 h-1 rounded-full bg-white/80" />
          </div>
          <div className="h-2.5 bg-black" />
        </div>
      )}
      {layoutId === 'stage' && (
        <div className="flex h-full flex-col items-center justify-between py-2">
          {artUrl && <img src={artUrl} alt="" className="h-8 w-8 rounded-md object-cover" />}
          <div className="flex items-end gap-1">
            {[4, 8, 12, 9, 13, 7, 5].map((h, i) => (
              <div
                key={i}
                className="w-1.5 rounded-t"
                style={{ height: `${h * 2}px`, background: accent }}
              />
            ))}
          </div>
        </div>
      )}
      {layoutId === 'lyric-focus' && (
        <div className="flex h-full flex-col items-center justify-center gap-1.5 px-3">
          <div className="h-1 w-12 rounded bg-white/25" />
          <div className="h-2 w-20 rounded bg-white/90" />
          <div className="h-1 w-14 rounded bg-white/25" />
        </div>
      )}
      {layoutId === 'spotlight' && (
        <div className="relative flex h-full items-center justify-center">
          <div
            className="absolute inset-x-4 top-0 h-16 opacity-60 blur-sm"
            style={{
              background: `linear-gradient(180deg, rgba(255,255,255,0.45), transparent)`,
              clipPath: 'polygon(35% 0%, 65% 0%, 100% 100%, 0% 100%)',
            }}
          />
          {artUrl && <img src={artUrl} alt="" className="relative h-10 w-10 rounded-full object-cover ring-2 ring-white/40" />}
        </div>
      )}
      {layoutId === 'glass-cards' && (
        <div className="flex h-full items-center justify-center gap-1.5 px-2.5">
          <div className="flex h-12 w-14 items-center justify-center rounded-lg border border-white/20 bg-white/10">
            {artUrl && <img src={artUrl} alt="" className="h-8 w-8 rounded object-cover" />}
          </div>
          <div className="h-12 flex-1 rounded-lg border border-white/20 bg-white/10 p-1.5 space-y-1">
            <div className="h-1.5 w-10 rounded bg-white/80" />
            <div className="h-1 w-7 rounded bg-white/40" />
          </div>
        </div>
      )}
      {(layoutId === 'disc' || layoutId === 'turntable') && (
        <div className="flex h-full items-center justify-center gap-2">
          <div className="relative flex h-13 w-13 items-center justify-center rounded-full border border-white/25 bg-zinc-900">
            {artUrl && <img src={artUrl} alt="" className="h-6 w-6 rounded-full object-cover" />}
          </div>
          {layoutId === 'turntable' && <div className="h-9 w-1 rotate-12 rounded-full bg-white/60" />}
        </div>
      )}
      {layoutId === 'orbit' && (
        <div className="relative flex h-full items-center justify-center">
          <div className="absolute h-16 w-16 rounded-full border border-white/25" />
          <div className="absolute h-12 w-12 rounded-full border" style={{ borderColor: accent }} />
          {artUrl && <img src={artUrl} alt="" className="h-8 w-8 rounded-full object-cover" />}
        </div>
      )}
      {layoutId === 'flight' && (
        <div className="flex h-full items-center justify-center" style={{ perspective: '160px' }}>
          <div
            className="flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 p-1.5"
            style={{ transform: 'rotateX(28deg)' }}
          >
            {artUrl && <img src={artUrl} alt="" className="h-8 w-8 rounded object-cover" />}
            <div className="h-1.5 w-10 rounded bg-white/75" />
          </div>
        </div>
      )}
      {(layoutId === 'big-clock' || layoutId === 'lock-screen') && (
        <div className="flex h-full flex-col items-center justify-center gap-1">
          <div className="font-mono text-lg font-black leading-none text-white/90">12:45</div>
          <div className="flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5">
            {artUrl && <img src={artUrl} alt="" className="h-3.5 w-3.5 rounded-full object-cover" />}
            <div className="h-1 w-8 rounded bg-white/70" />
          </div>
        </div>
      )}
      {layoutId === 'tunnel' && (
        <div className="relative flex h-full items-center justify-center">
          <div className="absolute h-16 w-28 rounded border border-white/15" />
          <div className="absolute h-12 w-20 rounded border border-white/30" />
          {artUrl && <img src={artUrl} alt="" className="relative h-8 w-8 rounded object-cover" />}
        </div>
      )}
      {layoutId === 'messages' && (
        <div className="flex h-full flex-col justify-center gap-1 px-3">
          <div className="self-start rounded-full bg-white/15 px-2.5 py-1 text-[8px] text-white/60">prev line</div>
          <div className="self-end rounded-full px-2.5 py-1 text-[8px] font-bold text-black" style={{ background: accent }}>
            now singing
          </div>
        </div>
      )}
      {layoutId === 'art-gallery' && (
        <div className="flex h-full items-center justify-center">
          <div className="border-2 border-amber-200/70 bg-white/10 p-1 shadow-lg">
            {artUrl && <img src={artUrl} alt="" className="h-10 w-10 object-cover" />}
          </div>
        </div>
      )}
      {layoutId === 'song-sheet' && (
        <div className="flex h-full items-center justify-center p-2">
          <div className="flex h-full w-24 items-center gap-1.5 rounded border border-white/20 bg-white/[0.08] p-1.5">
            {artUrl && <img src={artUrl} alt="" className="h-9 w-9 rounded-sm object-cover" />}
            <div className="flex-1 space-y-1">
              <div className="h-1 w-full rounded bg-white/80" />
              <div className="h-1 w-2/3 rounded bg-white/35" />
            </div>
          </div>
        </div>
      )}
      {layoutId === 'ticket' && (
        <div className="flex h-full items-center justify-center px-3">
          <div className="flex h-12 w-full items-center justify-between rounded-lg border border-dashed border-white/35 bg-white/10 px-2">
            {artUrl && <img src={artUrl} alt="" className="h-8 w-8 rounded object-cover" />}
            <div className="h-8 w-px border-l border-dashed border-white/35" />
            <div className="text-[8px] font-mono text-white/75">VIP</div>
          </div>
        </div>
      )}
      {layoutId === 'radio-dial' && (
        <div className="flex h-full flex-col items-center justify-center gap-1.5 px-3">
          <div className="flex w-full items-center justify-between border-b border-white/25 pb-1">
            <span className="h-2 w-0.5 bg-white/40" />
            <span className="h-3 w-0.5 bg-rose-400" />
            <span className="h-2 w-0.5 bg-white/40" />
            <span className="h-2.5 w-0.5 bg-white/50" />
            <span className="h-2 w-0.5 bg-white/40" />
          </div>
          <div className="text-[9px] font-mono text-white/80">98.4 MHz</div>
        </div>
      )}
      {layoutId === 'film-strip' && (
        <div className="flex h-full flex-col justify-between bg-zinc-950 p-1">
          <div className="flex justify-around">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-1.5 w-2 rounded-xs bg-white/40" />
            ))}
          </div>
          <div className="flex justify-center">
            {artUrl && <img src={artUrl} alt="" className="h-9 w-16 rounded-xs object-cover" />}
          </div>
          <div className="flex justify-around">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-1.5 w-2 rounded-xs bg-white/40" />
            ))}
          </div>
        </div>
      )}
      {layoutId === 'marquee' && (
        <div className="flex h-full items-center justify-center p-2">
          <div className="flex h-full w-full items-center justify-center rounded-lg border-2 border-dotted border-amber-300/75 bg-black/50">
            {artUrl && <img src={artUrl} alt="" className="h-9 w-9 rounded object-cover" />}
          </div>
        </div>
      )}
      {layoutId === 'highway' && (
        <div className="relative flex h-full items-end justify-center overflow-hidden">
          <div
            className="h-10 w-full opacity-55"
            style={{
              background: `linear-gradient(180deg, transparent, ${accent}55)`,
              clipPath: 'polygon(42% 0%, 58% 0%, 100% 100%, 0% 100%)',
            }}
          />
          {artUrl && <img src={artUrl} alt="" className="absolute top-2 h-8 w-8 rounded object-cover" />}
        </div>
      )}
      {layoutId === 'rainy-window' && (
        <div className="relative flex h-full items-center justify-center">
          {artUrl && <img src={artUrl} alt="" className="h-10 w-10 rounded-lg object-cover opacity-80" />}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_30%,rgba(255,255,255,0.45)_1px,transparent_2px),radial-gradient(circle_at_70%_60%,rgba(255,255,255,0.45)_1px,transparent_2px)] bg-[length:22px_22px]" />
        </div>
      )}
      {layoutId === 'daylight' && (
        <div className="relative flex h-full items-center justify-center bg-gradient-to-b from-amber-300/30 to-sky-400/20">
          {artUrl && <img src={artUrl} alt="" className="h-10 w-10 rounded-xl object-cover shadow-lg" />}
        </div>
      )}
      {layoutId === 'mountains' && (
        <div className="relative flex h-full items-center justify-center">
          {artUrl && <img src={artUrl} alt="" className="mb-3 h-8 w-8 rounded-lg object-cover" />}
          <div
            className="absolute inset-x-0 bottom-0 h-8 bg-white/15"
            style={{ clipPath: 'polygon(0 100%, 25% 25%, 52% 80%, 76% 18%, 100% 100%)' }}
          />
        </div>
      )}
      {layoutId === 'winter-forest' && (
        <div className="relative flex h-full items-center justify-center bg-gradient-to-b from-sky-900/40 to-slate-950">
          {artUrl && <img src={artUrl} alt="" className="mb-2 h-8 w-8 rounded-lg object-cover" />}
          <div
            className="absolute inset-x-0 bottom-0 h-6 bg-emerald-200/20"
            style={{ clipPath: 'polygon(0 100%, 15% 20%, 30% 100%, 50% 10%, 70% 100%, 85% 25%, 100% 100%)' }}
          />
        </div>
      )}
      {layoutId === 'deep-water' && (
        <div className="relative flex h-full items-center justify-center bg-gradient-to-b from-cyan-500/25 to-blue-950/80">
          {artUrl && <img src={artUrl} alt="" className="h-10 w-10 rounded-full object-cover ring-1 ring-cyan-300/40" />}
        </div>
      )}
      {layoutId === 'ambient' && (
        <div className="flex h-full items-center justify-center">
          {artUrl && <img src={artUrl} alt="" className="h-12 w-12 rounded-xl object-cover shadow-lg" />}
        </div>
      )}
    </div>
  );
};

export const CinemaMode: React.FC = () => {
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);
  const cinemaStyle = usePlayerStore((s) => s.cinemaStyle);
  const cinemaDrawerOpen = usePlayerStore((s) => s.cinemaDrawerOpen);
  const cinemaDrawerTab = usePlayerStore((s) => s.cinemaDrawerTab);
  const cinemaConfig = usePlayerStore((s) => s.cinemaConfig);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const lyricsSettings = usePlayerStore((s) => s.lyricsSettings);
  const lyricsTranslation = usePlayerStore((s) => s.lyricsTranslation);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const reduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const favorites = usePlayerStore((s) => s.favorites);

  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const setCinemaStyle = usePlayerStore((s) => s.setCinemaStyle);
  const setCinemaDrawerOpen = usePlayerStore((s) => s.setCinemaDrawerOpen);
  const setCinemaDrawerTab = usePlayerStore((s) => s.setCinemaDrawerTab);
  const updateCinemaConfig = usePlayerStore((s) => s.updateCinemaConfig);
  const updateCinemaAdjust = usePlayerStore((s) => s.updateCinemaAdjust);
  const resetCinemaConfig = usePlayerStore((s) => s.resetCinemaConfig);
  const updateLyricsSettings = usePlayerStore((s) => s.updateLyricsSettings);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [livePosMs, setLivePosMs] = useState(() => audioEngine.getCurrentTimeMs());
  const [bassEnergy, setBassEnergy] = useState(0);
  const [nowDate, setNowDate] = useState(() => new Date());
  const [showLyricsInCinema, setShowLyricsInCinema] = useState(true);
  const [hoveredLookId, setHoveredLookId] = useState<CinemaLookId | null>(null);

  const hideTimerRef = useRef<number | null>(null);

  const artUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'hero', artworkQuality);
  const thumbArtUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'card', artworkQuality);
  const loadedCoverImg = useLoadedCoverImage(artUrl);

  const activePalette = useMemo(
    () => resolveCinemaPalette(cinemaConfig.adjust, accentColor, secondaryColor, 0),
    [cinemaConfig.adjust, accentColor, secondaryColor]
  );

  // Subscribe time while open; sample bass energy ONLY while playing & visible (~20Hz)
  useEffect(() => {
    if (!cinemaOpen) return;
    const initialMs = audioEngine.getCurrentTimeMs();
    setLivePosMs(initialMs);
    const synced = isRealSyncedLyrics(lyrics);
    const lines = lyrics?.lines ?? [];
    const offset = lyrics?.offset_ms ?? 0;
    const needsSmooth =
      showLyricsInCinema &&
      (lyricsSettings.highlightMode === 'word' || lyricsSettings.highlightMode === 'fill');
    let lastIdx = synced ? findActiveLineIndex(lines, initialMs + offset) : -1;
    let lastGapAfter = synced
      ? (getInstrumentalGapProgress(lines, initialMs + offset)?.afterIndex ?? null)
      : null;
    let lastTimeEmit = 0;

    const unsub = audioEngine.subscribeTime((ms) => {
      if (powerManager.isSleeping() || !synced || !showLyricsInCinema) return;
      const effMs = ms + offset;
      const gap = getInstrumentalGapProgress(lines, effMs);
      if (needsSmooth || gap !== null) {
        const now = performance.now();
        if (now - lastTimeEmit < 66) return;
        lastTimeEmit = now;
        lastIdx = findActiveLineIndex(lines, effMs);
        lastGapAfter = gap?.afterIndex ?? null;
        setLivePosMs(ms);
        return;
      }
      const nextIdx = findActiveLineIndex(lines, effMs);
      if (nextIdx !== lastIdx || lastGapAfter !== null) {
        lastIdx = nextIdx;
        lastGapAfter = null;
        setLivePosMs(ms);
      }
    });

    if (!isPlaying) {
      setBassEnergy(0);
      const unsubWakeOnly = powerManager.subscribe((ps) => {
        if (!ps.sleeping) {
          const curMs = audioEngine.getCurrentTimeMs();
          lastIdx = synced ? findActiveLineIndex(lines, curMs + offset) : -1;
          lastGapAfter = synced
            ? (getInstrumentalGapProgress(lines, curMs + offset)?.afterIndex ?? null)
            : null;
          setLivePosMs(curMs);
        }
      });
      return () => {
        unsub();
        unsubWakeOnly();
      };
    }

    let rafId: number | null = null;
    let smooth = 0;
    let lastEmit = 0;

    const loop = (now: number) => {
      rafId = null;
      if (powerManager.isSleeping()) return;
      if (now - lastEmit >= 50) {
        lastEmit = now;
        const target = audioEngine.getBassEnergy();
        smooth += (target - smooth) * 0.2;
        setBassEnergy(smooth);
      }
      rafId = window.requestAnimationFrame(loop);
    };

    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else {
        const curMs = audioEngine.getCurrentTimeMs();
        lastIdx = synced ? findActiveLineIndex(lines, curMs + offset) : -1;
        lastGapAfter = synced
          ? (getInstrumentalGapProgress(lines, curMs + offset)?.afterIndex ?? null)
          : null;
        setLivePosMs(curMs);
        if (rafId === null) {
          rafId = window.requestAnimationFrame(loop);
        }
      }
    });

    if (!powerManager.isSleeping()) {
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      unsub();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      unsubPower();
    };
  }, [cinemaOpen, isPlaying, lyrics, lyricsSettings.highlightMode, showLyricsInCinema]);

  // Live clock ticker for Big Clock & Lock Screen styles (paused during Deep Sleep)
  useEffect(() => {
    if (!cinemaOpen || (cinemaStyle !== 'big-clock' && cinemaStyle !== 'lock-screen')) return;
    setNowDate(new Date());
    let id: number | null = !powerManager.isSleeping()
      ? window.setInterval(() => setNowDate(new Date()), 1000)
      : null;
    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (id !== null) {
          window.clearInterval(id);
          id = null;
        }
      } else {
        setNowDate(new Date());
        if (id === null) {
          id = window.setInterval(() => setNowDate(new Date()), 1000);
        }
      }
    });
    return () => {
      if (id !== null) window.clearInterval(id);
      unsubPower();
    };
  }, [cinemaOpen, cinemaStyle]);

  // Auto-hide controls after 3.2s of inactivity — PAUSED while cinemaDrawerOpen is true!
  const bumpControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (cinemaDrawerOpen) return;
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 3200);
  };

  useEffect(() => {
    if (!cinemaOpen) return;
    if (cinemaDrawerOpen) {
      setControlsVisible(true);
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      return;
    }
    bumpControls();
    return () => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cinemaOpen, cinemaDrawerOpen]);

  if (!cinemaOpen || !currentTrack) return null;

  const { adjust, lookId, wordStyleId } = cinemaConfig;
  const effectiveBass = adjust.bassBeats ? bassEnergy : bassEnergy * 0.2;
  const releaseLabel = formatReleaseDate(currentTrack.release_date);
  const releaseYear = extractReleaseYear(currentTrack.release_date) || 'NOW';
  const isFav = favorites.some((f) => f.id === currentTrack.id);

  const isSynced = isRealSyncedLyrics(lyrics);
  const effectiveMs = livePosMs + (lyrics?.offset_ms ?? 0);
  const activeIdx = isSynced && lyrics ? findActiveLineIndex(lyrics.lines, effectiveMs) : -1;
  const activeLine = activeIdx >= 0 && lyrics ? lyrics.lines[activeIdx] : null;
  const instrumentalGap =
    isSynced && lyrics ? getInstrumentalGapProgress(lyrics.lines, effectiveMs) : null;
  const prevLine = activeIdx > 0 && lyrics ? lyrics.lines[activeIdx - 1] : null;
  const nextLine =
    activeIdx >= 0 && lyrics && activeIdx + 1 < lyrics.lines.length
      ? lyrics.lines[activeIdx + 1]
      : null;

  const wordStyleClass = `cinema-word-base cinema-word-${wordStyleId}`;
  const lyricFontCss = resolveLyricFontCss(lyricsSettings.fontFamily);
  const shadeOpacity = Math.max(0, Math.min(0.85, (adjust.shadeBehindWords / 100) * 0.72));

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

  const renderInstrumentalDots = (progress: number) => (
    <div className="inline-flex items-center justify-center gap-2.5 py-2" aria-label="Instrumental break">
      {[0, 1, 2].map((dotIdx) => {
        const dotThreshold = dotIdx / 3;
        const dotProgress = Math.max(0, Math.min(1, (progress - dotThreshold) * 3));
        return (
          <span
            key={dotIdx}
            className="h-2.5 w-2.5 rounded-full transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
            style={{
              backgroundColor: activePalette.hexA,
              opacity: 0.25 + dotProgress * 0.75,
              transform: `scale(${0.8 + dotProgress * 0.45})`,
              boxShadow: dotProgress > 0.2 ? `0 0 12px ${activePalette.hexA}` : undefined,
            }}
          />
        );
      })}
    </div>
  );

  const renderKaraokeLine = (
    line: typeof activeLine,
    next: typeof nextLine,
    isCurrent: boolean,
    sizeClass: string
  ) => {
    if (!line || !showLyricsInCinema) return null;
    const rtl = isRtlText(line.text);
    const isBg = Boolean(line.is_background);
    const isDuetRight = !rtl && line.agent === 'v2';
    const lineProgress = computeLineFillProgress(
      line,
      next ?? undefined,
      effectiveMs,
      isCurrent,
      false
    );
    const words =
      lyricsSettings.highlightMode === 'word'
        ? computeLineWords(line, next ?? undefined, effectiveMs, isCurrent, false)
        : null;

    const transText =
      isCurrent && lyricsSettings.showTranslation
        ? (lyricsTranslation?.translations?.[activeIdx] ?? line.translation ?? null)
        : null;
    const romText =
      isCurrent && lyricsSettings.showRomanization
        ? (lyricsTranslation?.romanizations?.[activeIdx] ?? line.romanization ?? null)
        : null;
    const transRtl = transText ? isRtlText(transText) : false;

    return (
      <div
        dir={rtl ? 'rtl' : 'ltr'}
        style={
          {
            fontFamily: lyricFontCss,
            '--cw-accent': activePalette.hexA,
            '--cw-secondary': activePalette.hexB,
          } as React.CSSProperties
        }
        className={`lyrics-font-surface font-extrabold tracking-tight leading-tight ${
          isDuetRight ? 'text-right' : 'text-center'
        } ${rtl ? 'lyric-rtl' : ''} ${isBg ? 'italic opacity-75 scale-90' : ''} ${sizeClass}`}
      >
        <span
          className="lyrics-scaled-line inline-block rounded-2xl px-4 py-1.5 transition-colors"
          style={
            isCurrent && shadeOpacity > 0.02
              ? {
                  backgroundColor: `rgba(5, 6, 12, ${shadeOpacity.toFixed(3)})`,
                  boxShadow: `0 8px 36px rgba(0, 0, 0, ${shadeOpacity.toFixed(3)})`,
                }
              : undefined
          }
        >
          {words ? (
            words.map((w, idx) => (
              <React.Fragment key={idx}>
                <span
                  style={
                    {
                      ...(isCurrent && w.isActive ? getWordFillStyle(w.progress, rtl) : {}),
                      '--wi': idx,
                    } as React.CSSProperties
                  }
                  className={`${
                    isCurrent
                      ? w.isActive
                        ? `lyric-word lyric-word-active ${wordStyleClass} cinema-word-active`
                        : w.isSung
                          ? `lyric-word lyric-word-sung ${wordStyleClass}`
                          : `lyric-word ${wordStyleClass}`
                      : 'text-white/40'
                  }`}
                >
                  {renderTransformedText(w.text)}
                </span>
                {idx < words.length - 1 ? ' ' : ''}
              </React.Fragment>
            ))
          ) : lyricsSettings.highlightMode === 'fill' && isCurrent ? (
            <span
              className={`lyric-line-fill ${wordStyleClass} cinema-word-active`}
              style={getWordFillStyle(lineProgress, rtl)}
            >
              {renderTransformedText(line.text)}
            </span>
          ) : (
            <span
              className={
                isCurrent
                  ? `lyric-line-active ${wordStyleClass} cinema-word-active`
                  : 'text-white/40'
              }
            >
              {renderTransformedText(line.text)}
            </span>
          )}
        </span>
        {romText && (
          <div className="mt-1 text-sm sm:text-base font-medium tracking-normal text-white/60">
            {romText}
          </div>
        )}
        {transText && (
          <div
            dir={transRtl ? 'rtl' : 'ltr'}
            className={`mt-1 text-sm sm:text-base font-medium tracking-normal text-white/70 ${
              transRtl ? 'lyric-rtl' : ''
            }`}
          >
            {transText}
          </div>
        )}
        {isCurrent && instrumentalGap && instrumentalGap.afterIndex === activeIdx && (
          <div className="mt-2 flex justify-center">
            {renderInstrumentalDots(instrumentalGap.progress)}
          </div>
        )}
      </div>
    );
  };

  const renderFallbackLyric = (sizeClass = 'text-xl sm:text-2xl') => {
    if (!showLyricsInCinema) return null;
    if (instrumentalGap && instrumentalGap.afterIndex === -1) {
      return <div className="flex justify-center">{renderInstrumentalDots(instrumentalGap.progress)}</div>;
    }
    if (activeLine) return renderKaraokeLine(activeLine, nextLine, true, sizeClass);
    if (lyrics?.plain_text) {
      const firstLine = lyrics.plain_text.split('\n').find((l) => l.trim().length > 0);
      if (firstLine) {
        return (
          <div
            style={
              {
                fontFamily: lyricFontCss,
                backgroundColor:
                  shadeOpacity > 0.02
                    ? `rgba(5, 6, 12, ${shadeOpacity.toFixed(3)})`
                    : undefined,
              } as React.CSSProperties
            }
            className={`inline-block rounded-2xl px-4 py-2 font-bold text-white/80 ${sizeClass}`}
          >
            {firstLine}
          </div>
        );
      }
    }
    return null;
  };

  const toggleDrawerTab = (tab: CinemaDrawerTab) => {
    if (cinemaDrawerOpen && cinemaDrawerTab === tab) {
      setCinemaDrawerOpen(false);
    } else {
      setCinemaDrawerTab(tab);
      setCinemaDrawerOpen(true);
    }
  };

  const hoursStr = String(nowDate.getHours()).padStart(2, '0');
  const minsStr = String(nowDate.getMinutes()).padStart(2, '0');
  const secsStr = String(nowDate.getSeconds()).padStart(2, '0');
  const dateReadable = nowDate.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const DRAWER_TABS: { id: CinemaDrawerTab; label: string }[] = [
    { id: 'looks', label: 'Looks' },
    { id: 'adjust', label: 'Adjust' },
    { id: 'words', label: 'Words' },
    { id: 'cinema', label: 'Cinema' },
    { id: 'font', label: 'Font' },
  ];

  const COVER_SHAPES: { id: CinemaCoverShape; label: string }[] = [
    { id: 'rounded', label: 'Rounded' },
    { id: 'square', label: 'Square' },
    { id: 'circle', label: 'Circle' },
    { id: 'vinyl', label: 'Vinyl' },
  ];

  return (
    <div
      onMouseMove={bumpControls}
      onClick={bumpControls}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#05060b] text-white"
    >
      {/* Layer 0: Base Ambient Glow */}
      <AmbientBackground
        accentOverride={activePalette.hexA}
        secondaryOverride={activePalette.hexB}
        themeOverride="liquid-glass"
        intensity={1.35}
        forceMusicBackground
        className="z-0"
      />

      {/* Layer 1: Cover Behind the Cinema (optional toggle in Adjust) */}
      {adjust.coverBehindCinema && artUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] opacity-25 blur-3xl saturate-150 transition-opacity duration-500"
          style={{
            backgroundImage: `url("${artUrl}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}

      {/* Layer 2: 28-Look Audio-Reactive Canvas */}
      <CinemaLookStageCanvas
        lookId={lookId}
        adjust={adjust}
        accent={accentColor}
        secondary={secondaryColor}
        coverImage={loadedCoverImg}
        active={cinemaOpen && isPlaying && !reduceMotion}
      />

      {/* TOP BAR: Minimal Auto-Hiding HUD */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-30 flex items-center justify-between gap-4 px-6 pt-5 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          controlsVisible
            ? 'opacity-100 translate-y-0'
            : 'pointer-events-none opacity-0 -translate-y-3'
        }`}
      >
        {/* Top-left: mini cover + artist/title */}
        <div className="glass-panel flex min-w-0 max-w-md items-center gap-3 rounded-full py-1.5 pl-2 pr-4">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/20 bg-white/10">
            {thumbArtUrl ? (
              <img src={thumbArtUrl} alt={currentTrack.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Music className="h-4 w-4 text-white/40" />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-white">{currentTrack.title}</div>
            <div className="truncate text-[11px] text-white/65">{currentTrack.artist}</div>
          </div>
          {releaseLabel && (
            <span className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[10px] text-white/70">
              <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
              {releaseLabel}
            </span>
          )}
        </div>

        {/* Top-right: 3-icon glass capsule (All styles | Player look | Leave cinema) */}
        <div className="glass-panel flex items-center gap-1 rounded-full p-1">
          <button
            type="button"
            onClick={() => toggleDrawerTab('cinema')}
            title="All styles (Cinema layouts)"
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              cinemaDrawerOpen && cinemaDrawerTab === 'cinema'
                ? 'bg-white text-black shadow-md'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">All styles</span>
          </button>

          <button
            type="button"
            onClick={() => toggleDrawerTab('looks')}
            title="Player look (Looks & Adjust)"
            className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              cinemaDrawerOpen && cinemaDrawerTab === 'looks'
                ? 'bg-white text-black shadow-md'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Player look</span>
          </button>

          <button
            type="button"
            onClick={() => setCinemaOpen(false)}
            title="Leave cinema (Esc)"
            aria-label="Leave cinema"
            className="flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-rose-500/25 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* CENTER STAGE: 28 Distinct Cinema Layouts */}
      <div
        className={`relative z-10 flex flex-1 min-h-0 items-center justify-center px-8 py-4 ${
          cinemaDrawerOpen ? 'lg:pr-[430px]' : ''
        }`}
      >
        {/* 1. COVERS (Floating multi-cover showcase) */}
        {cinemaStyle === 'covers' && (
          <div className="flex flex-col items-center justify-center gap-7 text-center max-w-4xl">
            <div className="relative flex items-center justify-center">
              {artUrl && (
                <>
                  <div className="hidden sm:block -mr-12 -rotate-12 scale-90 opacity-50 blur-[1px] overflow-hidden rounded-3xl border border-white/15 shadow-2xl h-56 w-56">
                    <img src={artUrl} alt="" className="h-full w-full object-cover" />
                  </div>
                  <div className="z-10">
                    <CinemaCoverArt
                      artUrl={artUrl}
                      title={currentTrack.title}
                      shape={adjust.coverShape}
                      sizeClass="h-64 w-64 sm:h-76 sm:w-76"
                      glows={adjust.coverGlows}
                      moves={adjust.coverMoves}
                      bass={effectiveBass}
                      isPlaying={isPlaying}
                      accent={activePalette.hexA}
                      secondary={activePalette.hexB}
                    />
                  </div>
                  <div className="hidden sm:block -ml-12 rotate-12 scale-90 opacity-50 blur-[1px] overflow-hidden rounded-3xl border border-white/15 shadow-2xl h-56 w-56">
                    <img src={artUrl} alt="" className="h-full w-full object-cover" />
                  </div>
                </>
              )}
            </div>
            <div className="space-y-1">
              <h2 className="text-3xl font-black tracking-tight">{currentTrack.title}</h2>
              <p className="text-sm text-white/70">{currentTrack.artist}</p>
            </div>
            {renderFallbackLyric('text-2xl sm:text-3xl')}
          </div>
        )}

        {/* 2. MAGAZINE */}
        {cinemaStyle === 'magazine' && (
          <div className="relative flex w-full max-w-6xl flex-col lg:flex-row items-center justify-between gap-10 px-4">
            <div className="pointer-events-none absolute -top-10 left-0 select-none text-[140px] sm:text-[210px] font-black leading-none tracking-tighter text-white/[0.05]">
              {releaseYear}
            </div>
            <div className="relative z-10 flex-1 space-y-4 text-left">
              <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.26em] text-white/60">
                <span>Overglow Editorial</span>
                <span className="h-px w-10 bg-white/30" />
                <span>{releaseLabel || 'Featured Release'}</span>
              </div>
              <h1 className="text-4xl sm:text-6xl font-black tracking-tight leading-[1] text-white">
                {currentTrack.title}
              </h1>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-white/45">Artist</div>
                  <div className="text-lg font-bold text-white/90">{currentTrack.artist}</div>
                </div>
                {currentTrack.album && (
                  <div className="border-l border-white/15 pl-4">
                    <div className="text-[10px] uppercase tracking-widest text-white/45">Album</div>
                    <div className="text-base font-semibold text-white/80">{currentTrack.album}</div>
                  </div>
                )}
              </div>
              {showLyricsInCinema && activeLine && (
                <div className="mt-4 border-l-2 border-white/35 pl-4 py-1">
                  {renderKaraokeLine(activeLine, nextLine, true, 'text-xl sm:text-2xl text-left')}
                </div>
              )}
            </div>
            <div className="relative z-10 shrink-0">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-68 w-68 sm:h-84 sm:w-84"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
            </div>
          </div>
        )}

        {/* 3. MUSIC VIDEO (Widescreen letterbox frame) */}
        {cinemaStyle === 'music-video' && (
          <div className="relative flex h-full w-full max-w-5xl flex-col justify-between py-6">
            <div className="h-6 w-full rounded-b-xl bg-black/85 border-b border-white/10 flex items-center justify-between px-4 text-[10px] font-mono tracking-widest text-white/45">
              <span>2.39:1 ANAMORPHIC</span>
              <span>{currentTrack.title.toUpperCase()}</span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-6 py-4">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-56 w-56 sm:h-68 sm:w-68"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              {renderFallbackLyric('text-2xl sm:text-3xl')}
            </div>
            <div className="h-6 w-full rounded-t-xl bg-black/85 border-t border-white/10 flex items-center justify-center text-[10px] font-mono tracking-widest text-white/45">
              {currentTrack.artist.toUpperCase()}
            </div>
          </div>
        )}

        {/* 4. STAGE */}
        {cinemaStyle === 'stage' && (
          <div className="flex h-full w-full flex-col items-center justify-between py-4">
            <div className="flex flex-col items-center gap-5 text-center mt-2">
              <div className="flex items-center gap-5 glass-panel rounded-3xl p-4 pr-6">
                <CinemaCoverArt
                  artUrl={artUrl}
                  title={currentTrack.title}
                  shape={adjust.coverShape}
                  sizeClass="h-24 w-24"
                  glows={adjust.coverGlows}
                  moves={adjust.coverMoves}
                  bass={effectiveBass}
                  isPlaying={isPlaying}
                  accent={activePalette.hexA}
                  secondary={activePalette.hexB}
                />
                <div className="text-left">
                  <h2 className="text-2xl font-extrabold text-white">{currentTrack.title}</h2>
                  <p className="text-sm text-white/70">{currentTrack.artist}</p>
                  {releaseLabel && (
                    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-white/80">
                      <Calendar className="h-3 w-3 text-[var(--aether-secondary)]" />
                      {releaseLabel}
                    </span>
                  )}
                </div>
              </div>
              {renderFallbackLyric('text-3xl sm:text-4xl')}
            </div>
            <div className="w-full flex justify-center">
              <StageVisualizerCanvas
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
                active={cinemaOpen && isPlaying && !reduceMotion}
              />
            </div>
          </div>
        )}

        {/* 5. LYRIC FOCUS */}
        {cinemaStyle === 'lyric-focus' && (
          <div className="flex w-full max-w-5xl flex-col items-center justify-center gap-8 text-center">
            <div className="flex items-center gap-3.5 rounded-full border border-white/15 bg-black/35 px-4 py-2 backdrop-blur-xl">
              {artUrl && (
                <img
                  src={artUrl}
                  alt={currentTrack.title}
                  className="h-10 w-10 rounded-full object-cover border border-white/20"
                />
              )}
              <div className="text-left">
                <div className="text-sm font-bold text-white">{currentTrack.title}</div>
                <div className="text-xs text-white/65">{currentTrack.artist}</div>
              </div>
            </div>
            {showLyricsInCinema && isSynced && activeLine ? (
              <div className="space-y-6 w-full px-4">
                <div className="min-h-[2.2rem] opacity-60">
                  {renderKaraokeLine(prevLine, activeLine, false, 'text-xl md:text-2xl')}
                </div>
                <div
                  className="transition-transform duration-200"
                  style={{ transform: `scale(${1 + effectiveBass * 0.04})` }}
                >
                  {renderKaraokeLine(activeLine, nextLine, true, 'text-4xl sm:text-5xl md:text-6xl')}
                </div>
                <div className="min-h-[2.2rem] opacity-55">
                  {renderKaraokeLine(nextLine, null, false, 'text-xl md:text-2xl')}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <h2 className="text-4xl md:text-5xl font-black tracking-tight text-white">
                  {currentTrack.title}
                </h2>
                <p className="text-xl text-white/65">{currentTrack.artist}</p>
                {renderFallbackLyric('text-2xl')}
              </div>
            )}
          </div>
        )}

        {/* 6. SPOTLIGHT */}
        {cinemaStyle === 'spotlight' && (
          <div className="relative flex flex-col items-center justify-center gap-7 text-center max-w-4xl">
            <div
              className="pointer-events-none fixed inset-x-0 top-0 h-[75vh] opacity-55"
              style={{
                background: `conic-gradient(from 180deg at 50% -10%, transparent 145deg, ${activePalette.hexA}44 175deg, rgba(255,255,255,0.22) 180deg, ${activePalette.hexB}44 185deg, transparent 215deg)`,
                filter: 'blur(26px)',
              }}
            />
            <CinemaCoverArt
              artUrl={artUrl}
              title={currentTrack.title}
              shape={adjust.coverShape === 'rounded' ? 'circle' : adjust.coverShape}
              sizeClass="h-64 w-64 sm:h-76 sm:w-76"
              glows={adjust.coverGlows}
              moves={adjust.coverMoves}
              bass={effectiveBass}
              isPlaying={isPlaying}
              accent={activePalette.hexA}
              secondary={activePalette.hexB}
            />
            <div className="space-y-1">
              <h2 className="text-3xl font-extrabold text-white">{currentTrack.title}</h2>
              <p className="text-sm text-white/65">{currentTrack.artist}</p>
            </div>
            {renderFallbackLyric('text-3xl sm:text-4xl')}
          </div>
        )}

        {/* 7. GLASS CARDS */}
        {cinemaStyle === 'glass-cards' && (
          <div className="grid w-full max-w-4xl grid-cols-1 md:grid-cols-[auto_1fr] items-center gap-6">
            <div className="glass-panel p-4 flex items-center justify-center">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-60 w-60 sm:h-68 sm:w-68"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
            </div>
            <div className="flex flex-col gap-4">
              <div className="glass-panel p-6 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-widest text-white/50">
                  Now Playing
                </div>
                <h2 className="text-3xl font-black text-white">{currentTrack.title}</h2>
                <p className="text-base text-white/75">{currentTrack.artist}</p>
                {currentTrack.album && (
                  <p className="text-xs text-white/50">{currentTrack.album}</p>
                )}
              </div>
              {showLyricsInCinema && (
                <div className="glass-panel p-5 min-h-[110px] flex items-center justify-center">
                  {renderFallbackLyric('text-xl sm:text-2xl') || (
                    <span className="text-xs text-white/45">Listening in Liquid Glass</span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 8. AMBIENT */}
        {cinemaStyle === 'ambient' && (
          <div className="flex flex-col items-center justify-center gap-7 text-center max-w-3xl">
            <CinemaCoverArt
              artUrl={artUrl}
              title={currentTrack.title}
              shape={adjust.coverShape}
              sizeClass="h-72 w-72 sm:h-80 sm:w-80"
              glows={adjust.coverGlows}
              moves={adjust.coverMoves}
              bass={effectiveBass}
              isPlaying={isPlaying}
              accent={activePalette.hexA}
              secondary={activePalette.hexB}
            />
            <div className="space-y-1.5">
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                {currentTrack.title}
              </h2>
              <p className="text-base text-white/70">
                {currentTrack.artist}
                {currentTrack.album ? ` · ${currentTrack.album}` : ''}
              </p>
            </div>
            {renderFallbackLyric('text-2xl sm:text-3xl')}
          </div>
        )}

        {/* 9. DISC */}
        {cinemaStyle === 'disc' && (
          <div className="flex flex-col lg:flex-row items-center justify-center gap-12 max-w-5xl w-full">
            <CinemaCoverArt
              artUrl={artUrl}
              title={currentTrack.title}
              shape="vinyl"
              sizeClass="h-76 w-76 sm:h-92 sm:w-92"
              glows={adjust.coverGlows}
              moves={adjust.coverMoves}
              bass={effectiveBass}
              isPlaying={isPlaying}
              accent={activePalette.hexA}
              secondary={activePalette.hexB}
            />
            <div className="flex flex-col items-center lg:items-start text-center lg:text-left space-y-4 max-w-lg">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3 py-1 text-xs font-semibold text-white/85">
                <Disc3 className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                <span>33⅓ RPM · High-Fidelity</span>
              </div>
              <h2 className="text-3xl sm:text-5xl font-black tracking-tight text-white">
                {currentTrack.title}
              </h2>
              <p className="text-lg font-medium text-white/70">{currentTrack.artist}</p>
              {renderFallbackLyric('text-2xl sm:text-3xl lg:text-left')}
            </div>
          </div>
        )}

        {/* 10. ORBIT */}
        {cinemaStyle === 'orbit' && (
          <div className="relative flex h-full w-full flex-col items-center justify-center">
            <OrbitVisualizerCanvas
              accent={activePalette.hexA}
              secondary={activePalette.hexB}
              active={cinemaOpen && isPlaying && !reduceMotion}
            />
            <div className="relative z-10 flex flex-col items-center gap-6 text-center">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape === 'rounded' ? 'circle' : adjust.coverShape}
                sizeClass="h-52 w-52 sm:h-60 sm:w-60"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div className="glass-panel rounded-2xl px-6 py-3">
                <div className="text-xl font-bold text-white">{currentTrack.title}</div>
                <div className="text-xs text-white/65">{currentTrack.artist}</div>
              </div>
              {renderFallbackLyric('text-2xl sm:text-3xl')}
            </div>
          </div>
        )}

        {/* 11. FLIGHT (3D tilted perspective deck) */}
        {cinemaStyle === 'flight' && (
          <div
            className="flex flex-col items-center justify-center gap-8"
            style={{ perspective: '1000px' }}
          >
            <div
              className="glass-panel flex flex-col sm:flex-row items-center gap-6 p-6 transition-transform duration-300"
              style={{
                transform: `rotateX(${16 - effectiveBass * 6}deg) scale(${1 + effectiveBass * 0.03})`,
                boxShadow: `0 40px 100px -20px ${activePalette.hexA}55`,
              }}
            >
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-52 w-52"
                glows={adjust.coverGlows}
                moves={false}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div className="text-center sm:text-left max-w-sm space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-white/50">
                  Horizon Flight Deck
                </div>
                <h2 className="text-3xl font-black">{currentTrack.title}</h2>
                <p className="text-sm text-white/70">{currentTrack.artist}</p>
              </div>
            </div>
            {renderFallbackLyric('text-2xl sm:text-3xl')}
          </div>
        )}

        {/* 12. BIG CLOCK */}
        {cinemaStyle === 'big-clock' && (
          <div className="flex flex-col items-center justify-center gap-6 text-center">
            <div className="text-sm font-semibold uppercase tracking-[0.28em] text-white/55">
              {dateReadable}
            </div>
            <div
              className="flex items-baseline gap-3 font-black tracking-tight tabular-nums select-none transition-transform duration-150"
              style={{
                transform: `scale(${1 + effectiveBass * 0.035})`,
                textShadow: `0 0 60px ${activePalette.hexA}88`,
              }}
            >
              <span className="text-[88px] sm:text-[142px] leading-none bg-gradient-to-b from-white via-white to-white/60 bg-clip-text text-transparent">
                {hoursStr}:{minsStr}
              </span>
              <span className="text-3xl sm:text-4xl font-bold text-white/45">{secsStr}</span>
            </div>
            <div className="glass-panel flex items-center gap-4 rounded-full px-5 py-2.5">
              {artUrl && (
                <img
                  src={artUrl}
                  alt={currentTrack.title}
                  className="h-11 w-11 rounded-full object-cover border border-white/20"
                />
              )}
              <div className="text-left">
                <div className="text-sm font-bold text-white">{currentTrack.title}</div>
                <div className="text-xs text-white/65">{currentTrack.artist}</div>
              </div>
            </div>
            {renderFallbackLyric('text-2xl sm:text-3xl')}
          </div>
        )}

        {/* 13. TUNNEL */}
        {cinemaStyle === 'tunnel' && (
          <div className="relative flex flex-col items-center justify-center gap-6">
            {[0, 1, 2, 3].map((ring) => (
              <div
                key={ring}
                aria-hidden="true"
                className="pointer-events-none absolute rounded-3xl border transition-transform duration-150"
                style={{
                  width: `${280 + ring * 95}px`,
                  height: `${280 + ring * 95}px`,
                  borderColor:
                    ring % 2 === 0
                      ? `${activePalette.hexA}44`
                      : `${activePalette.hexB}33`,
                  transform: `scale(${1 + effectiveBass * (0.04 + ring * 0.02)}) rotate(${ring * 4}deg)`,
                }}
              />
            ))}
            <div className="relative z-10 flex flex-col items-center gap-5 text-center">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-56 w-56 sm:h-64 sm:w-64"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div>
                <h2 className="text-2xl font-black">{currentTrack.title}</h2>
                <p className="text-xs text-white/65">{currentTrack.artist}</p>
              </div>
              {renderFallbackLyric('text-2xl sm:text-3xl')}
            </div>
          </div>
        )}

        {/* 14. MESSAGES (Lyric chat bubble stream) */}
        {cinemaStyle === 'messages' && (
          <div className="flex w-full max-w-2xl flex-col gap-5">
            <div className="glass-panel flex items-center gap-3 rounded-2xl px-4 py-3">
              {artUrl && (
                <img src={artUrl} alt="" className="h-12 w-12 rounded-xl object-cover" />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-base font-bold">{currentTrack.title}</div>
                <div className="truncate text-xs text-white/65">{currentTrack.artist}</div>
              </div>
              <MessageSquare className="h-4 w-4 text-[var(--aether-accent)]" />
            </div>

            {showLyricsInCinema && (
              <div className="space-y-3">
                {prevLine && (
                  <div className="mr-auto max-w-[82%] rounded-2xl rounded-bl-sm border border-white/10 bg-white/[0.08] px-4 py-2.5 text-base text-white/60 backdrop-blur-md">
                    {prevLine.text}
                  </div>
                )}
                <div
                  className="ml-auto max-w-[88%] rounded-3xl rounded-br-sm px-5 py-3.5 shadow-xl"
                  style={{
                    background: `linear-gradient(135deg, ${activePalette.hexA}cc, ${activePalette.hexB}aa)`,
                  }}
                >
                  {activeLine ? (
                    renderKaraokeLine(activeLine, nextLine, true, 'text-2xl sm:text-3xl text-left')
                  ) : (
                    <span className="text-lg font-bold text-white">
                      {lyrics?.plain_text?.split('\n')[0] || currentTrack.title}
                    </span>
                  )}
                </div>
                {nextLine && (
                  <div className="mr-auto max-w-[78%] rounded-2xl rounded-bl-sm border border-white/10 bg-white/[0.05] px-4 py-2 text-sm text-white/45">
                    {nextLine.text}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 15. ART GALLERY */}
        {cinemaStyle === 'art-gallery' && (
          <div className="flex flex-col items-center justify-center gap-6 text-center">
            <div className="rounded-xl border-8 border-[#e7dfd1]/85 bg-[#1a1816] p-5 shadow-[0_35px_95px_rgba(0,0,0,0.85)]">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape="square"
                sizeClass="h-64 w-64 sm:h-76 sm:w-76"
                glows={false}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
            </div>
            <div className="rounded-lg border border-white/20 bg-white/[0.07] px-6 py-3 backdrop-blur-md">
              <div className="text-lg font-bold tracking-wide text-white">{currentTrack.title}</div>
              <div className="text-xs text-white/70">
                {currentTrack.artist}
                {releaseYear !== 'NOW' ? `, ${releaseYear}` : ''}
              </div>
            </div>
            {renderFallbackLyric('text-xl sm:text-2xl')}
          </div>
        )}

        {/* 16. TURNTABLE */}
        {cinemaStyle === 'turntable' && (
          <div className="glass-panel flex flex-col lg:flex-row items-center gap-10 p-8 max-w-4xl">
            <div className="relative flex items-center justify-center">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape="vinyl"
                sizeClass="h-68 w-68 sm:h-76 sm:w-76"
                glows={adjust.coverGlows}
                moves={false}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              {/* Tonearm SVG */}
              <svg
                viewBox="0 0 80 140"
                className={`pointer-events-none absolute -right-4 -top-2 h-44 w-24 transition-transform duration-500 origin-[58px_22px] ${
                  isPlaying ? 'rotate-12' : '-rotate-6'
                }`}
              >
                <circle cx="58" cy="22" r="12" fill="#27272a" stroke="rgba(255,255,255,0.3)" strokeWidth="2" />
                <path d="M58 22 L48 92 L28 118" fill="none" stroke="#e4e4e7" strokeWidth="4" strokeLinecap="round" />
                <rect x="20" y="114" width="14" height="8" rx="2" fill={activePalette.hexA} />
              </svg>
            </div>
            <div className="space-y-4 text-center lg:text-left max-w-md">
              <div className="flex items-center justify-center lg:justify-start gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
                <span className="font-mono text-xs uppercase tracking-widest text-white/60">
                  Direct Drive · Phono Out
                </span>
              </div>
              <h2 className="text-3xl font-black">{currentTrack.title}</h2>
              <p className="text-base text-white/70">{currentTrack.artist}</p>
              {/* Dual VU Bars */}
              <div className="space-y-1.5 pt-1">
                {['L', 'R'].map((ch, idx) => (
                  <div key={ch} className="flex items-center gap-2 font-mono text-[10px] text-white/55">
                    <span>{ch}</span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full transition-transform duration-100 ease-[cubic-bezier(0.32,0.72,0,1)]"
                        style={{
                          width: `${Math.min(100, (isPlaying ? 32 + effectiveBass * (58 + idx * 8) : 8))}%`,
                          background: `linear-gradient(90deg, ${activePalette.hexA}, ${activePalette.hexB})`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {renderFallbackLyric('text-xl sm:text-2xl lg:text-left')}
            </div>
          </div>
        )}

        {/* 17. SONG SHEET */}
        {cinemaStyle === 'song-sheet' && (
          <div className="glass-panel w-full max-w-3xl p-8 space-y-6">
            <div className="flex items-center gap-5 border-b border-white/15 pb-5">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-24 w-24"
                glows={false}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-[0.25em] text-white/50">
                  Liner Notes &amp; Sheet
                </div>
                <h2 className="truncate text-3xl font-black">{currentTrack.title}</h2>
                <p className="truncate text-sm text-white/75">{currentTrack.artist}</p>
              </div>
              <BookOpen className="h-6 w-6 text-white/35" />
            </div>
            <div className="space-y-4 py-2 text-center">
              {showLyricsInCinema && isSynced && activeLine ? (
                <>
                  <div className="opacity-50">{renderKaraokeLine(prevLine, activeLine, false, 'text-lg')}</div>
                  <div>{renderKaraokeLine(activeLine, nextLine, true, 'text-2xl sm:text-3xl')}</div>
                  <div className="opacity-45">{renderKaraokeLine(nextLine, null, false, 'text-lg')}</div>
                </>
              ) : (
                renderFallbackLyric('text-2xl')
              )}
            </div>
          </div>
        )}

        {/* 18. TICKET (Perforated concert pass) */}
        {cinemaStyle === 'ticket' && (
          <div className="flex flex-col items-center gap-6">
            <div className="glass-panel relative flex flex-col sm:flex-row items-stretch overflow-hidden rounded-3xl border border-white/25 max-w-3xl w-full">
              <div className="flex flex-1 items-center gap-5 p-6">
                <CinemaCoverArt
                  artUrl={artUrl}
                  title={currentTrack.title}
                  shape={adjust.coverShape}
                  sizeClass="h-36 w-36"
                  glows={adjust.coverGlows}
                  moves={adjust.coverMoves}
                  bass={effectiveBass}
                  isPlaying={isPlaying}
                  accent={activePalette.hexA}
                  secondary={activePalette.hexB}
                />
                <div className="space-y-1.5 min-w-0">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-[var(--aether-secondary)]">
                    <Ticket className="h-3 w-3" />
                    Admit One · Live Session
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black truncate">{currentTrack.title}</h2>
                  <p className="text-sm text-white/75 truncate">{currentTrack.artist}</p>
                  <p className="font-mono text-[11px] text-white/50">
                    {releaseLabel || 'AETHER PASS'} · ROW A · SEAT 01
                  </p>
                </div>
              </div>
              <div className="border-t sm:border-t-0 sm:border-l border-dashed border-white/30 bg-white/[0.04] px-6 py-4 flex sm:flex-col items-center justify-between gap-2 font-mono text-xs text-white/65">
                <span className="font-bold text-white">OVERGLOW</span>
                <span className="tracking-widest">||| || |||| ||</span>
                <span>{releaseYear}</span>
              </div>
            </div>
            {renderFallbackLyric('text-2xl sm:text-3xl')}
          </div>
        )}

        {/* 19. RADIO DIAL */}
        {cinemaStyle === 'radio-dial' && (
          <div className="glass-panel flex w-full max-w-3xl flex-col items-center gap-6 p-8">
            <div className="w-full space-y-2">
              <div className="flex items-center justify-between font-mono text-xs text-white/60">
                <span className="flex items-center gap-1.5">
                  <Radio className="h-4 w-4 text-[var(--aether-accent)]" />
                  FM STEREO TUNER
                </span>
                <span className="text-white font-bold">104.8 MHz</span>
              </div>
              <div className="relative h-12 w-full rounded-xl border border-white/15 bg-black/50 px-4 flex items-center justify-between">
                {Array.from({ length: 29 }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`w-0.5 rounded-full ${
                      idx === 14
                        ? 'h-8 bg-rose-400 shadow-[0_0_12px_#fb7185]'
                        : idx % 4 === 0
                          ? 'h-5 bg-white/55'
                          : 'h-3 bg-white/25'
                    }`}
                  />
                ))}
              </div>
            </div>
            <div className="flex items-center gap-5">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-28 w-28"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div className="text-left">
                <h2 className="text-2xl sm:text-3xl font-black">{currentTrack.title}</h2>
                <p className="text-sm text-white/70">{currentTrack.artist}</p>
              </div>
            </div>
            {renderFallbackLyric('text-xl sm:text-2xl')}
          </div>
        )}

        {/* 20. LOCK SCREEN */}
        {cinemaStyle === 'lock-screen' && (
          <div className="flex flex-col items-center justify-center gap-6 w-full max-w-md text-center">
            <div className="space-y-1">
              <div className="text-xs font-semibold uppercase tracking-[0.22em] text-white/65">
                {dateReadable}
              </div>
              <div className="text-7xl font-black tracking-tight tabular-nums text-white">
                {hoursStr}:{minsStr}
              </div>
            </div>
            <div className="glass-panel w-full rounded-3xl p-4 flex items-center gap-4 text-left">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-16 w-16"
                glows={false}
                moves={false}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-base font-bold text-white">{currentTrack.title}</div>
                <div className="truncate text-xs text-white/65">{currentTrack.artist}</div>
              </div>
            </div>
            {showLyricsInCinema && (
              <div className="glass-panel w-full rounded-2xl px-4 py-3">
                {renderFallbackLyric('text-lg sm:text-xl') || (
                  <span className="text-xs text-white/45">Now Playing</span>
                )}
              </div>
            )}
          </div>
        )}

        {/* 21. FILM STRIP */}
        {cinemaStyle === 'film-strip' && (
          <div className="flex w-full max-w-4xl flex-col items-center gap-5">
            <div className="w-full rounded-2xl border border-white/15 bg-black/80 p-3 shadow-2xl">
              <div className="mb-2 flex justify-between px-2">
                {Array.from({ length: 14 }).map((_, i) => (
                  <div key={i} className="h-3 w-4 rounded-sm bg-white/25" />
                ))}
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-6 rounded-xl bg-white/[0.04] p-6">
                <CinemaCoverArt
                  artUrl={artUrl}
                  title={currentTrack.title}
                  shape="square"
                  sizeClass="h-52 w-52"
                  glows={adjust.coverGlows}
                  moves={adjust.coverMoves}
                  bass={effectiveBass}
                  isPlaying={isPlaying}
                  accent={activePalette.hexA}
                  secondary={activePalette.hexB}
                />
                <div className="space-y-2 text-center sm:text-left">
                  <div className="flex items-center justify-center sm:justify-start gap-1.5 font-mono text-[11px] text-amber-300/80">
                    <Film className="h-3.5 w-3.5" />
                    <span>35MM KODAK · FRAME 024</span>
                  </div>
                  <h2 className="text-3xl font-black">{currentTrack.title}</h2>
                  <p className="text-sm text-white/70">{currentTrack.artist}</p>
                </div>
              </div>
              <div className="mt-2 flex justify-between px-2">
                {Array.from({ length: 14 }).map((_, i) => (
                  <div key={i} className="h-3 w-4 rounded-sm bg-white/25" />
                ))}
              </div>
            </div>
            {renderFallbackLyric('text-2xl sm:text-3xl')}
          </div>
        )}

        {/* 22. MARQUEE */}
        {cinemaStyle === 'marquee' && (
          <div className="flex flex-col items-center gap-6 text-center max-w-3xl">
            <div className="rounded-3xl border-4 border-dotted border-amber-300/80 bg-black/55 px-8 py-6 shadow-[0_0_50px_rgba(251,191,36,0.22)]">
              <div className="text-[10px] font-bold uppercase tracking-[0.35em] text-amber-300">
                ★ Now Showing ★
              </div>
              <h1 className="mt-1 text-3xl sm:text-5xl font-black tracking-tight text-white">
                {currentTrack.title}
              </h1>
              <p className="mt-1 text-sm font-semibold text-amber-100/80">{currentTrack.artist}</p>
            </div>
            <CinemaCoverArt
              artUrl={artUrl}
              title={currentTrack.title}
              shape={adjust.coverShape}
              sizeClass="h-48 w-48"
              glows={adjust.coverGlows}
              moves={adjust.coverMoves}
              bass={effectiveBass}
              isPlaying={isPlaying}
              accent={activePalette.hexA}
              secondary={activePalette.hexB}
            />
            {renderFallbackLyric('text-2xl sm:text-3xl')}
          </div>
        )}

        {/* 23. HIGHWAY */}
        {cinemaStyle === 'highway' && (
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-6">
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-x-0 bottom-0 h-[42vh] opacity-40"
              style={{
                background: `linear-gradient(180deg, transparent, ${activePalette.hexA}44)`,
                clipPath: 'polygon(44% 0%, 56% 0%, 100% 100%, 0% 100%)',
              }}
            />
            <div className="relative z-10 flex flex-col items-center gap-5 text-center">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-56 w-56"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div className="glass-panel rounded-full px-5 py-2">
                <span className="font-bold text-white">{currentTrack.title}</span>
                <span className="mx-2 text-white/40">·</span>
                <span className="text-sm text-white/75">{currentTrack.artist}</span>
              </div>
              {renderFallbackLyric('text-2xl sm:text-3xl')}
            </div>
          </div>
        )}

        {/* 24. RAINY WINDOW */}
        {cinemaStyle === 'rainy-window' && (
          <div className="relative flex flex-col items-center justify-center gap-6 text-center max-w-3xl">
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 opacity-25"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 20% 25%, rgba(255,255,255,0.6) 1.5px, transparent 2.5px), radial-gradient(circle at 75% 40%, rgba(255,255,255,0.5) 1px, transparent 2px), radial-gradient(circle at 45% 80%, rgba(255,255,255,0.55) 1.5px, transparent 2.5px)',
                backgroundSize: '90px 110px',
              }}
            />
            <div className="glass-panel p-6 rounded-3xl flex flex-col items-center gap-5">
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-56 w-56 sm:h-64 sm:w-64"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div>
                <h2 className="text-2xl sm:text-3xl font-black">{currentTrack.title}</h2>
                <p className="text-sm text-white/70">{currentTrack.artist}</p>
              </div>
            </div>
            {renderFallbackLyric('text-2xl sm:text-3xl')}
          </div>
        )}

        {/* 25. DAYLIGHT */}
        {cinemaStyle === 'daylight' && (
          <div className="relative flex flex-col items-center justify-center gap-6 text-center max-w-3xl">
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 opacity-35"
              style={{
                background:
                  'radial-gradient(circle at 50% 10%, rgba(253, 224, 71, 0.55), rgba(56, 189, 248, 0.25) 45%, transparent 75%)',
              }}
            />
            <div className="relative z-10 flex flex-col items-center gap-5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-300/20 border border-amber-200/35 px-3 py-1 text-xs font-semibold text-amber-100">
                <Sun className="h-3.5 w-3.5" />
                <span>Golden Daylight</span>
              </div>
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-60 w-60 sm:h-72 sm:w-72"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent="#fde047"
                secondary="#38bdf8"
              />
              <div>
                <h2 className="text-3xl font-black">{currentTrack.title}</h2>
                <p className="text-sm text-white/75">{currentTrack.artist}</p>
              </div>
              {renderFallbackLyric('text-2xl sm:text-3xl')}
            </div>
          </div>
        )}

        {/* 26. MOUNTAINS */}
        {cinemaStyle === 'mountains' && (
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-6 text-center">
            <svg
              viewBox="0 0 1200 260"
              preserveAspectRatio="none"
              className="pointer-events-none fixed inset-x-0 bottom-0 h-56 w-full opacity-45"
            >
              <polygon points="0,260 180,95 390,210 610,60 850,195 1040,85 1200,260" fill="rgba(255,255,255,0.09)" />
              <polygon points="0,260 120,150 320,240 520,120 760,235 980,140 1200,260" fill="rgba(8,10,18,0.85)" />
            </svg>
            <div className="relative z-10 flex flex-col items-center gap-5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs text-white/80">
                <Mountain className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                <span>Alpine Horizon</span>
              </div>
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-56 w-56 sm:h-64 sm:w-64"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent={activePalette.hexA}
                secondary={activePalette.hexB}
              />
              <div>
                <h2 className="text-3xl font-black">{currentTrack.title}</h2>
                <p className="text-sm text-white/70">{currentTrack.artist}</p>
              </div>
              {renderFallbackLyric('text-2xl sm:text-3xl')}
            </div>
          </div>
        )}

        {/* 27. WINTER FOREST */}
        {cinemaStyle === 'winter-forest' && (
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-6 text-center">
            <svg
              viewBox="0 0 1200 220"
              preserveAspectRatio="none"
              className="pointer-events-none fixed inset-x-0 bottom-0 h-44 w-full opacity-50"
            >
              <polygon
                points="0,220 55,110 110,220 155,80 210,220 270,120 330,220 420,90 500,220 620,105 710,220 820,85 910,220 1020,115 1110,220 1160,95 1200,220"
                fill="rgba(186, 230, 253, 0.14)"
              />
            </svg>
            <div className="relative z-10 flex flex-col items-center gap-5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-sky-300/15 border border-sky-200/25 px-3 py-1 text-xs text-sky-100">
                <Trees className="h-3.5 w-3.5" />
                <span>Winter Forest</span>
              </div>
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-56 w-56 sm:h-64 sm:w-64"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent="#7dd3fc"
                secondary="#e0f2fe"
              />
              <div>
                <h2 className="text-3xl font-black">{currentTrack.title}</h2>
                <p className="text-sm text-white/75">{currentTrack.artist}</p>
              </div>
              {renderFallbackLyric('text-2xl sm:text-3xl')}
            </div>
          </div>
        )}

        {/* 28. DEEP WATER */}
        {cinemaStyle === 'deep-water' && (
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-6 text-center">
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 opacity-40"
              style={{
                background:
                  'radial-gradient(ellipse at 50% 0%, rgba(34, 211, 238, 0.36), rgba(14, 116, 144, 0.2) 45%, rgba(4, 12, 24, 0.75) 85%)',
              }}
            />
            <div className="relative z-10 flex flex-col items-center gap-5">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-cyan-400/15 border border-cyan-300/30 px-3 py-1 text-xs text-cyan-100">
                <Waves className="h-3.5 w-3.5" />
                <span>Deep Water Sanctuary</span>
              </div>
              <CinemaCoverArt
                artUrl={artUrl}
                title={currentTrack.title}
                shape={adjust.coverShape}
                sizeClass="h-56 w-56 sm:h-64 sm:w-64"
                glows={adjust.coverGlows}
                moves={adjust.coverMoves}
                bass={effectiveBass}
                isPlaying={isPlaying}
                accent="#22d3ee"
                secondary="#3b82f6"
              />
              <div>
                <h2 className="text-3xl font-black">{currentTrack.title}</h2>
                <p className="text-sm text-cyan-100/75">{currentTrack.artist}</p>
              </div>
              {renderFallbackLyric('text-2xl sm:text-3xl')}
            </div>
          </div>
        )}
      </div>

      {/* 5-TAB LIVE CUSTOMIZER STUDIO DRAWER */}
      <FluidPopover
        open={cinemaDrawerOpen}
        origin="top right"
        offset={{ x: 8, y: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="glass-menu fixed right-5 top-18 bottom-28 z-40 flex w-[calc(100vw-2.5rem)] max-w-[404px] flex-col overflow-hidden rounded-3xl shadow-2xl"
      >
          {/* Drawer Header + 5-Tab Bar */}
          <div className="border-b border-white/10 px-4 pt-3.5 pb-2.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white/85">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                <span>Cinema Studio</span>
              </div>
              <button
                type="button"
                onClick={() => setCinemaDrawerOpen(false)}
                className="rounded-full p-1 text-white/55 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1 rounded-2xl bg-white/[0.06] p-1">
              {DRAWER_TABS.map((tab) => {
                const active = cinemaDrawerTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCinemaDrawerTab(tab.id)}
                    className={`rounded-xl py-1.5 text-[11.5px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                      active
                        ? 'bg-white text-black shadow-sm'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Drawer Tab Body */}
          <div className="aether-scroll flex-1 overflow-y-auto p-4">
            {/* TAB 1: LOOKS (28 Visualizers with live song-cover thumbnails) */}
            {cinemaDrawerTab === 'looks' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px] text-white/55">
                  <span>28 audio-reactive looks</span>
                  <span className="font-semibold text-white/85">
                    {CINEMA_LOOKS.find((l) => l.id === lookId)?.name}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {CINEMA_LOOKS.map((look) => {
                    const selected = lookId === look.id;
                    const shouldAnimateThumb =
                      isPlaying && !reduceMotion && hoveredLookId === look.id;
                    return (
                      <button
                        key={look.id}
                        type="button"
                        onMouseEnter={() => setHoveredLookId(look.id)}
                        onMouseLeave={() =>
                          setHoveredLookId((cur) => (cur === look.id ? null : cur))
                        }
                        onClick={() => updateCinemaConfig({ lookId: look.id })}
                        className={`group relative flex flex-col overflow-hidden rounded-2xl border text-left transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] ${
                          selected
                            ? 'border-[var(--aether-accent)] bg-white/[0.12] ring-2 ring-[var(--aether-accent)]/40 hover:border-white/75'
                            : 'border-white/10 bg-white/[0.04] hover:border-white/75 hover:bg-white/[0.08]'
                        }`}
                      >
                        <div className="relative h-20 w-full overflow-hidden bg-black">
                          <LookThumbCanvas
                            lookId={look.id}
                            adjust={adjust}
                            accent={accentColor}
                            secondary={secondaryColor}
                            coverImage={loadedCoverImg}
                            animateThumb={shouldAnimateThumb}
                          />
                          {thumbArtUrl && (
                            <img
                              src={thumbArtUrl}
                              alt=""
                              className="pointer-events-none absolute bottom-1.5 right-1.5 h-6 w-6 rounded-md border border-white/30 object-cover shadow-md"
                            />
                          )}
                        </div>
                        <div className="px-2.5 py-2">
                          <div className="truncate text-xs font-bold text-white">
                            {look.name}
                          </div>
                          <div className="truncate text-[10px] text-white/50">
                            {look.sub}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 2: ADJUST (5 toggles, 7 sliders, From music + 8 orbs + 2 hue sliders, 4 cover shapes) */}
            {cinemaDrawerTab === 'adjust' && (
              <div className="space-y-5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-white/55">
                    Behavior
                  </span>
                  <button
                    type="button"
                    onClick={resetCinemaConfig}
                    className="flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-1 text-[10.5px] font-semibold text-white/75 hover:bg-white/15 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                </div>

                {/* 5 Toggles */}
                <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                  {(
                    [
                      { key: 'bassBeats', label: 'Bass beats' },
                      { key: 'coverMoves', label: 'Cover moves' },
                      { key: 'coverGlows', label: 'Cover glows' },
                      { key: 'newLookPerSong', label: 'New look for every song' },
                      { key: 'coverBehindCinema', label: 'Cover behind the cinema' },
                    ] as const
                  ).map((item) => {
                    const checked = adjust[item.key];
                    return (
                      <div
                        key={item.key}
                        className="flex items-center justify-between py-1"
                      >
                        <span className="font-medium text-white/85">{item.label}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          onClick={() => updateCinemaAdjust({ [item.key]: !checked })}
                          className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                            checked ? 'bg-[var(--aether-accent)]' : 'bg-white/20'
                          }`}
                        >
                          <span
                            className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                              checked ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* 7 Sliders */}
                <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-white/55">
                    Tuning
                  </div>
                  {(
                    [
                      { key: 'movesWithMusic', label: 'Moves with the music', min: 0, max: 100, unit: '%' },
                      { key: 'speed', label: 'Speed', min: 10, max: 200, unit: '%' },
                      { key: 'brightness', label: 'Brightness', min: 20, max: 150, unit: '%' },
                      { key: 'patternSize', label: 'Pattern size', min: 30, max: 200, unit: '%' },
                      { key: 'colorStrength', label: 'Color strength', min: 0, max: 150, unit: '%' },
                      { key: 'colorChanges', label: 'Color changes', min: 0, max: 100, unit: '%' },
                      { key: 'shadeBehindWords', label: 'Shade behind the words', min: 0, max: 100, unit: '%' },
                    ] as const
                  ).map((sl) => (
                    <div key={sl.key} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-white/80">{sl.label}</span>
                        <span className="font-mono text-white/60 tabular-nums">
                          {adjust[sl.key]}
                          {sl.unit}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={sl.min}
                        max={sl.max}
                        step={1}
                        value={adjust[sl.key]}
                        onChange={(e) =>
                          updateCinemaAdjust({ [sl.key]: parseInt(e.target.value, 10) })
                        }
                        className="glass-range w-full"
                      />
                    </div>
                  ))}
                </div>

                {/* Colors: From music + 8 Gradient Orbs + First/Second hue sliders */}
                <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 font-semibold text-white/85">
                      <Palette className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                      From music
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={adjust.colorMode === 'music'}
                      onClick={() =>
                        updateCinemaAdjust({
                          colorMode: adjust.colorMode === 'music' ? 'custom' : 'music',
                        })
                      }
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        adjust.colorMode === 'music'
                          ? 'bg-[var(--aether-accent)]'
                          : 'bg-white/20'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                          adjust.colorMode === 'music' ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {CINEMA_GRADIENT_ORBS.map((orb) => {
                      const activeOrb =
                        adjust.colorMode === 'custom' &&
                        adjust.firstHue === orb.firstHue &&
                        adjust.secondHue === orb.secondHue;
                      return (
                        <button
                          key={orb.id}
                          type="button"
                          title={orb.label}
                          onClick={() =>
                            updateCinemaAdjust({
                              colorMode: 'custom',
                              firstHue: orb.firstHue,
                              secondHue: orb.secondHue,
                            })
                          }
                          className={`mx-auto h-9 w-9 rounded-full border-2 transition-transform hover:scale-110 ${
                            activeOrb
                              ? 'border-white ring-2 ring-[var(--aether-accent)]/60 scale-105'
                              : 'border-white/20'
                          }`}
                          style={{
                            background: `linear-gradient(135deg, ${orb.hexA}, ${orb.hexB})`,
                          }}
                        />
                      );
                    })}
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-white/80">First color</span>
                        <span className="font-mono text-white/60">{adjust.firstHue}°</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={1}
                        value={adjust.firstHue}
                        onChange={(e) =>
                          updateCinemaAdjust({
                            colorMode: 'custom',
                            firstHue: parseInt(e.target.value, 10),
                          })
                        }
                        style={{
                          background:
                            'linear-gradient(90deg, #ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff2d55, #ff3b30)',
                        }}
                        className="h-2 w-full cursor-pointer appearance-none rounded-full"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-white/80">Second color</span>
                        <span className="font-mono text-white/60">{adjust.secondHue}°</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={360}
                        step={1}
                        value={adjust.secondHue}
                        onChange={(e) =>
                          updateCinemaAdjust({
                            colorMode: 'custom',
                            secondHue: parseInt(e.target.value, 10),
                          })
                        }
                        style={{
                          background:
                            'linear-gradient(90deg, #ff3b30, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff2d55, #ff3b30)',
                        }}
                        className="h-2 w-full cursor-pointer appearance-none rounded-full"
                      />
                    </div>
                  </div>
                </div>

                {/* Shape of the cover */}
                <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-white/55">
                    Shape of the cover
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {COVER_SHAPES.map((sh) => {
                      const active = adjust.coverShape === sh.id;
                      return (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => updateCinemaAdjust({ coverShape: sh.id })}
                          className={`rounded-xl border py-1.5 text-[11px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                            active
                              ? 'border-[var(--aether-accent)] bg-white text-black'
                              : 'border-white/10 bg-white/[0.05] text-white/75 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {sh.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: WORDS (28 kinetic word animations with live "la la la" preview) */}
            {cinemaDrawerTab === 'words' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px] text-white/55">
                  <span>28 kinetic lyric animations</span>
                  <span className="font-semibold text-white/85">
                    {CINEMA_WORD_STYLES.find((w) => w.id === wordStyleId)?.name}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {CINEMA_WORD_STYLES.map((ws) => {
                    const selected = wordStyleId === ws.id;
                    return (
                      <button
                        key={ws.id}
                        type="button"
                        onClick={() =>
                          updateCinemaConfig({ wordStyleId: ws.id as CinemaWordStyleId })
                        }
                        className={`flex flex-col items-center justify-between gap-2 rounded-2xl border p-3 text-center transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] ${
                          selected
                            ? 'border-[var(--aether-accent)] bg-white/[0.12] ring-2 ring-[var(--aether-accent)]/40'
                            : 'border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.08]'
                        }`}
                      >
                        <div
                          className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-black/40 px-2 text-base font-extrabold text-white"
                          style={
                            {
                              fontFamily: lyricFontCss,
                              '--cw-accent': activePalette.hexA,
                              '--cw-secondary': activePalette.hexB,
                            } as React.CSSProperties
                          }
                        >
                          {['la', 'la', 'la'].map((syllable, idx) => (
                            <span
                              key={idx}
                              style={{ '--wi': idx } as React.CSSProperties}
                              className={`cinema-word-base cinema-word-${ws.id} cinema-word-preview-loop cinema-word-active`}
                            >
                              {syllable}
                            </span>
                          ))}
                        </div>
                        <div className="w-full">
                          <div className="truncate text-xs font-bold text-white">
                            {ws.name}
                          </div>
                          <div className="truncate text-[10px] text-white/50">
                            {ws.sub}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 4: CINEMA (28 Full-Screen Layouts with live cover previews) */}
            {cinemaDrawerTab === 'cinema' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px] text-white/55">
                  <span>28 Cinema layouts</span>
                  <span className="font-semibold text-white/85">
                    {CINEMA_LAYOUTS.find((l) => l.id === cinemaStyle)?.name}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {CINEMA_LAYOUTS.map((layout) => {
                    const selected = cinemaStyle === layout.id;
                    return (
                      <button
                        key={layout.id}
                        type="button"
                        onClick={() => setCinemaStyle(layout.id)}
                        className={`flex flex-col overflow-hidden rounded-2xl border p-2 text-left transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] ${
                          selected
                            ? 'border-[var(--aether-accent)] bg-white/[0.12] ring-2 ring-[var(--aether-accent)]/40'
                            : 'border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.08]'
                        }`}
                      >
                        <LayoutPreviewThumbnail
                          layoutId={layout.id}
                          artUrl={thumbArtUrl}
                          accent={activePalette.hexA}
                          secondary={activePalette.hexB}
                        />
                        <div className="px-1 pt-2">
                          <div className="truncate text-xs font-bold text-white">
                            {layout.name}
                          </div>
                          <div className="truncate text-[10px] text-white/50">
                            {layout.sub}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 5: FONT (16 visual Aa cards synced with lyricsSettings.fontFamily) */}
            {cinemaDrawerTab === 'font' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[11px] text-white/55">
                  <span>16 lyric fonts (synced with Settings)</span>
                  <span className="font-semibold text-white/85">
                    {LYRIC_FONTS.find((f) => f.id === lyricsSettings.fontFamily)?.label}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {LYRIC_FONTS.map((font) => {
                    const selected = lyricsSettings.fontFamily === font.id;
                    return (
                      <button
                        key={font.id}
                        type="button"
                        onClick={() => updateLyricsSettings({ fontFamily: font.id })}
                        className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-3 text-center transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] ${
                          selected
                            ? 'border-[var(--aether-accent)] bg-white/[0.12] ring-2 ring-[var(--aether-accent)]/40'
                            : 'border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.08]'
                        }`}
                      >
                        <div
                          className="text-3xl font-extrabold leading-none text-white"
                          style={{ fontFamily: font.cssFamily }}
                        >
                          Aa
                        </div>
                        <div className="w-full truncate text-[11.5px] font-semibold text-white/80">
                          {font.label}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
      </FluidPopover>

      {/* BOTTOM AUTO-HIDING TRANSPORT + LOOPY SEEKBAR */}
      <div
        className={`relative z-30 mx-auto mb-5 w-full max-w-3xl px-6 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          controlsVisible
            ? 'opacity-100 translate-y-0'
            : 'pointer-events-none opacity-0 translate-y-4'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="glass-dock rounded-3xl px-6 py-3 space-y-2">
          <LoopySeekbar showLoopyControls compact />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleFavorite(currentTrack)}
                title={isFav ? 'Unlike (F)' : 'Like (F)'}
                className={`flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 ${
                  isFav ? 'text-rose-400' : 'text-white/60 hover:text-white'
                }`}
              >
                <Heart className={`h-4 w-4 ${isFav ? 'fill-rose-400' : ''}`} />
              </button>
              <button
                type="button"
                onClick={toggleShuffle}
                title="Shuffle (S)"
                className={`flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 ${
                  shuffle ? 'text-[var(--aether-secondary)]' : 'text-white/60 hover:text-white'
                }`}
              >
                <Shuffle className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void prevTrack()}
                title="Previous"
                className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/10"
              >
                <SkipBack className="h-4.5 w-4.5 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => void togglePlay()}
                title={isPlaying ? 'Pause' : 'Play'}
                className="accent-glow-btn flex h-11 w-11 items-center justify-center rounded-full text-white"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void nextTrack()}
                title="Next"
                className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/10"
              >
                <SkipForward className="h-4.5 w-4.5 fill-current" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cycleRepeatMode}
                title={`Repeat: ${repeatMode}`}
                className={`flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 ${
                  repeatMode !== 'off'
                    ? 'text-[var(--aether-secondary)]'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="h-4 w-4" />
                ) : (
                  <Repeat className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowLyricsInCinema((v) => !v)}
                title={showLyricsInCinema ? 'Hide lyrics in Cinema' : 'Show lyrics in Cinema'}
                className={`flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 ${
                  showLyricsInCinema
                    ? 'text-[var(--aether-accent)]'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <Mic2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => void toggleMiniplayer()}
                title="Floating Lyric Miniplayer"
                className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
