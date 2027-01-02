import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/audioEngine';
import { powerManager } from '../lib/powerManager';
import type { HeroSceneId } from '../lib/themes';
import { usePlayerStore } from '../store/playerStore';

interface HeroBackgroundCanvasProps {
  sceneId: HeroSceneId;
  isPlaying: boolean;
  reduceMotion?: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  alpha: number;
}

function hexOrCssToRgb(color: string, fallback: [number, number, number]): [number, number, number] {
  const c = color.trim();
  if (c.startsWith('#')) {
    const hex = c.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
  }
  const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    return [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  return fallback;
}

function readThemeRgb(): {
  accent: [number, number, number];
  secondary: [number, number, number];
} {
  if (typeof document === 'undefined') {
    return { accent: [249, 168, 184], secondary: [192, 132, 252] };
  }
  const cs = getComputedStyle(document.documentElement);
  const acc = cs.getPropertyValue('--accent') || cs.getPropertyValue('--aether-accent');
  const sec = cs.getPropertyValue('--aether-secondary');
  return {
    accent: hexOrCssToRgb(acc, [249, 168, 184]),
    secondary: hexOrCssToRgb(sec, [192, 132, 252]),
  };
}

function rgba(rgb: [number, number, number], a: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

export const HeroBackgroundCanvas: React.FC<HeroBackgroundCanvasProps> = ({
  sceneId,
  isPlaying,
  reduceMotion = false,
}) => {
  const activeView = usePlayerStore((s) => s.activeView);
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);
  const isHomeVisible = activeView === 'home' && !cinemaOpen;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const isHomeVisibleRef = useRef(isHomeVisible);
  isHomeVisibleRef.current = isHomeVisible;
  const pausedUntilRef = useRef<number>(performance.now() + 1500);
  const wakeRef = useRef<(() => void) | null>(null);
  const animStateRef = useRef({
    elapsed: 0,
    velocity: 0.35,
    playFactor: 0,
    energy: 0,
    initialized: false,
    smoothedBars: new Float32Array(32),
  });

  useEffect(() => {
    if (!isPlaying) {
      pausedUntilRef.current = performance.now() + 1500;
    }
    if (isHomeVisible && !powerManager.isSleeping() && !reduceMotion) {
      wakeRef.current?.();
    }
  }, [isPlaying, isHomeVisible, reduceMotion]);

  useEffect(() => {
    if (sceneId === 'none') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let colors = readThemeRgb();

    const updateSize = () => {
      if (powerManager.isSleeping()) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    if (!powerManager.isSleeping()) {
      updateSize();
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }
    const ro = new ResizeObserver(updateSize);
    ro.observe(canvas);

    const onThemeChanged = () => {
      colors = readThemeRgb();
      if (!powerManager.isSleeping() && isHomeVisibleRef.current && canvas.width > 0) {
        drawFrame(performance.now());
      }
    };
    window.addEventListener('aether-theme-changed', onThemeChanged);

    // Deterministic seed particles for cosmos / fireflies
    const stars: Particle[] = Array.from({ length: 48 }, (_, i) => ({
      x: ((i * 73.13) % 100) / 100,
      y: ((i * 41.77) % 100) / 100,
      vx: 0.008 + (i % 5) * 0.003,
      vy: -0.002 + ((i % 3) - 1) * 0.0015,
      r: 0.7 + (i % 4) * 0.45,
      phase: i * 1.1,
      alpha: 0.25 + (i % 5) * 0.12,
    }));

    const fireflies: Particle[] = Array.from({ length: 24 }, (_, i) => ({
      x: ((i * 59.3) % 100) / 100,
      y: ((i * 37.9) % 100) / 100,
      vx: ((i % 2 === 0 ? 1 : -1) * (0.012 + (i % 4) * 0.004)),
      vy: ((i % 3 === 0 ? -1 : 1) * (0.009 + (i % 3) * 0.004)),
      r: 1.8 + (i % 4) * 0.9,
      phase: i * 0.85,
      alpha: 0.4 + (i % 4) * 0.14,
    }));

    let rafId: number | null = null;
    let wakeMeasureRaf: number | null = null;
    let lastTime = performance.now();
    let lastColorPoll = 0;
    const state = animStateRef.current;

    const shouldAnimate = (now: number) =>
      !reduceMotion &&
      !powerManager.isSleeping() &&
      isHomeVisibleRef.current &&
      (isPlayingRef.current || now < pausedUntilRef.current);

    const drawFrame = (now: number) => {
      if (powerManager.isSleeping() || width <= 0 || height <= 0) {
        rafId = null;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (now - lastColorPoll > 1200) {
        lastColorPoll = now;
        colors = readThemeRgb();
      }

      if (!state.initialized) {
        state.playFactor = isPlayingRef.current ? 1 : 0;
        state.velocity = 0.35 + state.playFactor * 0.65 + state.energy * 0.9;
        state.initialized = true;
      }

      const targetPlay = isPlayingRef.current ? 1 : 0;
      state.playFactor += (targetPlay - state.playFactor) * (1 - Math.exp(-dt * 1.6));

      const targetBass = isPlayingRef.current ? audioEngine.getBassEnergy() : 0;
      const energyRate = isPlayingRef.current ? 6.0 : 1.8;
      state.energy += (targetBass - state.energy) * (1 - Math.exp(-dt * energyRate));
      const energy = state.energy;

      const targetVelocity = 0.35 + state.playFactor * 0.65 + energy * 0.9;
      state.velocity += (targetVelocity - state.velocity) * (1 - Math.exp(-dt * 2.2));

      if (!reduceMotion) {
        state.elapsed += dt * state.velocity;
      }
      const elapsed = state.elapsed;

      ctx.clearRect(0, 0, width, height);
      const { accent, secondary } = colors;

      if (sceneId === 'waves') {
        // Signature layered flowing ribbon waves (continuously animated)
        const grad = ctx.createLinearGradient(width * 0.15, 0, width, 0);
        grad.addColorStop(0, rgba(accent, 0));
        grad.addColorStop(0.42, rgba(accent, 0.58 + energy * 0.25));
        grad.addColorStop(0.82, rgba(secondary, 0.72 + energy * 0.22));
        grad.addColorStop(1, rgba(accent, 0.16));

        const layers = [
          { amp: 32 + energy * 24, freq: 0.0085, speed: 0.95, yOff: 0.52, lw: 2.5, alpha: 0.85, phase: 0 },
          { amp: 26 + energy * 18, freq: 0.0072, speed: -0.75, yOff: 0.55, lw: 1.8, alpha: 0.62, phase: 1.9 },
          { amp: 16 + energy * 14, freq: 0.011, speed: 1.25, yOff: 0.5, lw: 1.2, alpha: 0.44, phase: 3.4 },
        ];

        const startX = width * 0.16;
        const step = 10;
        for (const l of layers) {
          ctx.save();
          ctx.beginPath();
          for (let x = startX; x <= width + step; x += step) {
            const norm = (x - startX) / Math.max(1, width - startX);
            const env = Math.sin(Math.min(1, norm) * Math.PI);
            const y =
              height * l.yOff +
              Math.sin(x * l.freq + elapsed * l.speed + l.phase) * l.amp * (0.45 + 0.55 * env) +
              Math.cos(x * l.freq * 0.5 - elapsed * l.speed * 0.6) * (l.amp * 0.25);
            if (x === startX) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = grad;
          ctx.lineWidth = l.lw;
          ctx.globalAlpha = l.alpha;
          ctx.stroke();
          ctx.restore();
        }
      } else if (sceneId === 'aurora') {
        for (let i = 0; i < 3; i++) {
          const yBase = height * (0.28 + i * 0.22);
          const grad = ctx.createLinearGradient(0, yBase - 60, width, yBase + 60);
          const c1 = i % 2 === 0 ? accent : secondary;
          const c2 = i % 2 === 0 ? secondary : accent;
          grad.addColorStop(0, rgba(c1, 0));
          grad.addColorStop(0.35, rgba(c1, 0.22 + energy * 0.14));
          grad.addColorStop(0.7, rgba(c2, 0.26 + energy * 0.16));
          grad.addColorStop(1, rgba(c2, 0));

          ctx.beginPath();
          ctx.moveTo(0, height);
          for (let x = 0; x <= width; x += 16) {
            const y =
              yBase +
              Math.sin(x * 0.005 + elapsed * (0.55 + i * 0.18) + i * 2.1) * (24 + energy * 18) +
              Math.cos(x * 0.009 - elapsed * 0.4 + i) * 12;
            ctx.lineTo(x, y);
          }
          ctx.lineTo(width, height);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }
      } else if (sceneId === 'silk') {
        for (let i = 0; i < 5; i++) {
          ctx.beginPath();
          const yBase = height * (0.22 + i * 0.14);
          for (let x = 0; x <= width; x += 14) {
            const y =
              yBase +
              Math.sin(x * 0.006 + elapsed * 0.6 + i * 0.9) * (18 + energy * 14) +
              Math.sin(x * 0.013 - elapsed * 0.45 + i * 1.4) * 8;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          const grad = ctx.createLinearGradient(0, 0, width, 0);
          grad.addColorStop(0, rgba(accent, 0));
          grad.addColorStop(0.5, rgba(i % 2 === 0 ? accent : secondary, 0.34 + energy * 0.2));
          grad.addColorStop(1, rgba(secondary, 0));
          ctx.strokeStyle = grad;
          ctx.lineWidth = 2.2 - i * 0.22;
          ctx.stroke();
        }
      } else if (sceneId === 'halo') {
        const cx = width * 0.78;
        const cy = height * 0.5;
        const baseR = Math.min(width, height) * 0.36;
        for (let i = 0; i < 3; i++) {
          const pulse = Math.sin(elapsed * 0.9 + i * 1.6) * 8 + energy * (18 + i * 6);
          const r = baseR + i * 24 + pulse;
          const grad = ctx.createRadialGradient(cx, cy, Math.max(2, r - 18), cx, cy, r + 18);
          const col = i % 2 === 0 ? accent : secondary;
          grad.addColorStop(0, rgba(col, 0));
          grad.addColorStop(0.5, rgba(col, 0.24 - i * 0.05 + energy * 0.14));
          grad.addColorStop(1, rgba(col, 0));
          ctx.beginPath();
          ctx.arc(cx, cy, r + 18, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
        }
      } else if (sceneId === 'cosmos') {
        for (const s of stars) {
          const x = ((s.x + elapsed * s.vx * 0.25) % 1) * width;
          const y = ((s.y + elapsed * s.vy * 0.25 + 10) % 1) * height;
          const twinkle = 0.55 + 0.45 * Math.sin(elapsed * 1.8 + s.phase);
          const r = s.r * (1 + energy * 0.35);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = rgba(s.phase % 2 > 1 ? accent : [255, 255, 255], s.alpha * twinkle);
          ctx.fill();
        }
      } else if (sceneId === 'fireflies') {
        for (const f of fireflies) {
          const x = ((f.x + Math.sin(elapsed * 0.45 + f.phase) * 0.08 + elapsed * f.vx * 0.2 + 10) % 1) * width;
          const y = ((f.y + Math.cos(elapsed * 0.52 + f.phase) * 0.12 + elapsed * f.vy * 0.2 + 10) % 1) * height;
          const glow = 0.45 + 0.55 * Math.sin(elapsed * 2.1 + f.phase);
          const r = f.r * (1 + energy * 0.45);
          const col = f.phase % 2 > 1 ? accent : secondary;
          const grad = ctx.createRadialGradient(x, y, 0, x, y, r * 4.5);
          grad.addColorStop(0, rgba(col, f.alpha * glow * (0.85 + energy * 0.3)));
          grad.addColorStop(1, rgba(col, 0));
          ctx.beginPath();
          ctx.arc(x, y, r * 4.5, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
        }
      } else if (sceneId === 'lava') {
        const orbs = [
          { ox: 0.25, oy: 0.5, rx: 0.16, ry: 0.24, sx: 0.38, sy: 0.29, size: 110, col: accent },
          { ox: 0.58, oy: 0.45, rx: 0.18, ry: 0.22, sx: -0.31, sy: 0.42, size: 125, col: secondary },
          { ox: 0.82, oy: 0.55, rx: 0.12, ry: 0.25, sx: 0.27, sy: -0.36, size: 100, col: accent },
        ];
        for (const o of orbs) {
          const cx = width * (o.ox + Math.sin(elapsed * o.sx) * o.rx);
          const cy = height * (o.oy + Math.cos(elapsed * o.sy) * o.ry);
          const r = o.size * (1 + energy * 0.22);
          const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          grad.addColorStop(0, rgba(o.col, 0.28 + energy * 0.14));
          grad.addColorStop(0.55, rgba(o.col, 0.1 + energy * 0.06));
          grad.addColorStop(1, rgba(o.col, 0));
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = grad;
          ctx.fill();
        }
      } else if (sceneId === 'bars') {
        const count = 32;
        const spectrum = isPlayingRef.current ? audioEngine.getSpectrum(count) : null;
        const smoothedBars = state.smoothedBars;
        const barLerp = 1 - Math.exp(-dt * (isPlayingRef.current ? 10 : 3.2));
        const gap = 4;
        const totalW = width * 0.72;
        const startX = width - totalW - 24;
        const barW = Math.max(2, (totalW - gap * (count - 1)) / count);
        for (let i = 0; i < count; i++) {
          const idle = 0.12 + 0.1 * Math.sin(elapsed * 1.4 + i * 0.42);
          const live = spectrum ? Math.max(idle * 0.6, spectrum[i] * 0.85) : idle;
          const targetVal = idle + (live - idle) * state.playFactor;
          smoothedBars[i] += (targetVal - smoothedBars[i]) * barLerp;
          const val = smoothedBars[i];
          const h = Math.max(4, val * height * 0.55);
          const x = startX + i * (barW + gap);
          const y = height - h;
          const grad = ctx.createLinearGradient(x, y, x, height);
          grad.addColorStop(0, rgba(accent, 0.45 + val * 0.35));
          grad.addColorStop(1, rgba(secondary, 0.06));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, h, [3, 3, 0, 0]);
          ctx.fill();
        }
      }

      if (shouldAnimate(now)) {
        rafId = window.requestAnimationFrame(drawFrame);
      } else {
        rafId = null;
      }
    };

    const startLoop = () => {
      if (rafId !== null || powerManager.isSleeping() || !isHomeVisibleRef.current) return;
      if (canvas.width === 0 || canvas.height === 0) updateSize();
      lastTime = performance.now();
      if (reduceMotion) {
        drawFrame(lastTime);
        return;
      }
      rafId = window.requestAnimationFrame(drawFrame);
    };

    wakeRef.current = startLoop;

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
          updateSize();
          if (isHomeVisibleRef.current) {
            lastTime = performance.now();
            drawFrame(lastTime);
            if (shouldAnimate(lastTime)) startLoop();
          }
        });
      }
    });

    if (!powerManager.isSleeping() && isHomeVisibleRef.current) {
      drawFrame(performance.now());
      if (shouldAnimate(performance.now())) {
        startLoop();
      }
    }

    return () => {
      wakeRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
      ro.disconnect();
      window.removeEventListener('aether-theme-changed', onThemeChanged);
      unsubPower();
    };
  }, [sceneId, reduceMotion]);

  if (sceneId === 'none') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
};
