import React, { useEffect, useRef, useState } from 'react';
import { AmbientShaderRenderer } from '../lib/ambientShader';
import { audioEngine } from '../lib/audioEngine';
import { getThumbnailUrl, hexToRgb } from '../lib/format';
import { powerManager } from '../lib/powerManager';
import {
  applyGlassPrefsToDom,
  loadGlassPrefs,
  OVERGLOW_THEMES,
  type GlassPrefs,
} from '../lib/themes';
import { usePlayerStore } from '../store/playerStore';
import type { InterfaceTheme } from '../types/aether';

interface AmbientBackgroundProps {
  accentOverride?: string;
  secondaryOverride?: string;
  themeOverride?: InterfaceTheme;
  intensity?: number;
  className?: string;
  reactive?: boolean;
  forceMusicBackground?: boolean;
}

const SOFT_BLUR_SCENES = new Set(['aurora', 'waves', 'silk', 'lava', 'halo']);

// Deterministic fractional hash for pre-allocated scene seed tables (0..1)
function detHash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

interface StarSeed {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  speed: number;
  bright: boolean;
  useSecondary: boolean;
}

interface FireflySeed {
  bx: number;
  by: number;
  ax: number;
  ay: number;
  fx1: number;
  fx2: number;
  fy1: number;
  fy2: number;
  phase: number;
  pulseSpeed: number;
  radius: number;
  useSecondary: boolean;
}

interface LavaSeed {
  bx: number;
  by: number;
  ax: number;
  ay: number;
  fx: number;
  fy: number;
  phase: number;
  baseR: number;
  useSecondary: boolean;
}

interface StreakSeed {
  angleOffset: number;
  radiusFrac: number;
  speed: number;
  arcLen: number;
  width: number;
  useSecondary: boolean;
}

// Pre-allocated deterministic seed tables (zero per-frame heap churn)
const STAR_SEEDS: readonly StarSeed[] = Array.from({ length: 64 }, (_, i) => ({
  x: detHash(i * 7 + 1),
  y: detHash(i * 7 + 2),
  r: 0.7 + detHash(i * 7 + 3) * 1.9,
  vx: (detHash(i * 7 + 4) - 0.5) * 0.0045,
  vy: -0.0012 - detHash(i * 7 + 5) * 0.003,
  phase: detHash(i * 7 + 6) * Math.PI * 2,
  speed: 0.9 + detHash(i * 7 + 7) * 2.2,
  bright: i % 7 === 0,
  useSecondary: i % 3 === 0,
}));

const FIREFLY_SEEDS: readonly FireflySeed[] = Array.from({ length: 28 }, (_, i) => ({
  bx: 0.08 + detHash(i * 11 + 1) * 0.84,
  by: 0.1 + detHash(i * 11 + 2) * 0.8,
  ax: 0.06 + detHash(i * 11 + 3) * 0.14,
  ay: 0.06 + detHash(i * 11 + 4) * 0.14,
  fx1: 0.28 + detHash(i * 11 + 5) * 0.45,
  fx2: 0.15 + detHash(i * 11 + 6) * 0.35,
  fy1: 0.22 + detHash(i * 11 + 7) * 0.4,
  fy2: 0.12 + detHash(i * 11 + 8) * 0.3,
  phase: detHash(i * 11 + 9) * Math.PI * 2,
  pulseSpeed: 1.1 + detHash(i * 11 + 10) * 1.8,
  radius: 2.2 + detHash(i * 11 + 11) * 3.0,
  useSecondary: i % 3 === 1,
}));

const LAVA_SEEDS: readonly LavaSeed[] = Array.from({ length: 8 }, (_, i) => ({
  bx: 0.15 + detHash(i * 9 + 1) * 0.7,
  by: 0.18 + detHash(i * 9 + 2) * 0.64,
  ax: 0.12 + detHash(i * 9 + 3) * 0.16,
  ay: 0.14 + detHash(i * 9 + 4) * 0.18,
  fx: 0.18 + detHash(i * 9 + 5) * 0.22,
  fy: 0.14 + detHash(i * 9 + 6) * 0.2,
  phase: detHash(i * 9 + 7) * Math.PI * 2,
  baseR: 0.14 + detHash(i * 9 + 8) * 0.11,
  useSecondary: i % 2 === 1,
}));

const BLACKHOLE_STREAKS: readonly StreakSeed[] = Array.from({ length: 18 }, (_, i) => ({
  angleOffset: (i / 18) * Math.PI * 2 + detHash(i * 5 + 1) * 0.4,
  radiusFrac: 1.25 + detHash(i * 5 + 2) * 1.45,
  speed: 0.55 + detHash(i * 5 + 3) * 0.95,
  arcLen: 0.35 + detHash(i * 5 + 4) * 0.75,
  width: 1.2 + detHash(i * 5 + 5) * 2.2,
  useSecondary: i % 2 === 1,
}));

function syncElementColorAttributes(prefs: GlassPrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const ec = prefs.elementColors ?? {};

  const toggleAttr = (attr: string, active: boolean) => {
    if (active) root.setAttribute(attr, 'true');
    else root.removeAttribute(attr);
  };

  toggleAttr('data-custom-panels', Boolean(ec.panelsAndCards));
  toggleAttr('data-custom-text', Boolean(ec.text));
  toggleAttr('data-custom-muted', Boolean(ec.mutedText));
  toggleAttr('data-custom-buttons', Boolean(ec.buttons || ec.buttonText));
  toggleAttr('data-custom-play', Boolean(ec.playButton || ec.playIcon));
}

export const AmbientBackground: React.FC<AmbientBackgroundProps> = ({
  accentOverride,
  secondaryOverride,
  intensity = 1,
  className = '',
  forceMusicBackground = false,
}) => {
  const storeAccent = usePlayerStore((s) => s.accentColor);
  const storeSecondary = usePlayerStore((s) => s.secondaryColor);
  const storeGlassPrefs = usePlayerStore((s) => s.glassPrefs);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const blurredArtwork = usePlayerStore((s) => s.appearanceSettings.blurredArtwork);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const performanceSettings = usePlayerStore((s) => s.performanceSettings);

  const [prefs, setPrefs] = useState<GlassPrefs>(() => storeGlassPrefs || loadGlassPrefs());
  const [glUnavailable, setGlUnavailable] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const blurCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wakeLoopRef = useRef<(() => void) | null>(null);
  const pausedIdleUntilRef = useRef<number>(performance.now() + 1500);
  const animStateRef = useRef({
    t: 0,
    velocity: 0.28,
    energy: 0.08,
    playFactor: 0,
    ar: 139,
    ag: 92,
    ab: 246,
    sr: 236,
    sg: 72,
    sb: 153,
    rgbInit: false,
    barPeaks: new Float32Array(32),
    shaderBars: new Float32Array(32),
  });
  const liveConfigRef = useRef({
    sceneId: prefs.sceneId,
    reduceMotion: prefs.reduceMotion,
    ar: 139,
    ag: 92,
    ab: 246,
    sr: 236,
    sg: 72,
    sb: 153,
    isPlaying,
    profile: performanceSettings.profile ?? 'balanced',
    frameRateLimit: performanceSettings.frameRateLimit,
    autoPerformance: performanceSettings.autoPerformance,
    energySaver: performanceSettings.energySaver,
  });

  useEffect(() => {
    setPrefs(storeGlassPrefs);
    applyGlassPrefsToDom(storeGlassPrefs);
    syncElementColorAttributes(storeGlassPrefs);
  }, [storeGlassPrefs]);

  useEffect(() => {
    applyGlassPrefsToDom(prefs);
    syncElementColorAttributes(prefs);
    const onThemeChange = (e: Event) => {
      const detail = (e as CustomEvent<GlassPrefs>).detail;
      const next = detail || loadGlassPrefs();
      setPrefs(next);
      syncElementColorAttributes(next);
    };
    window.addEventListener('aether-theme-changed', onThemeChange);
    return () => window.removeEventListener('aether-theme-changed', onThemeChange);
  }, []);

  const allPalettes = [...OVERGLOW_THEMES, ...(prefs.customColorThemes ?? [])];
  const activeTheme =
    allPalettes.find((t) => t.id === prefs.themeId) || OVERGLOW_THEMES[0];

  const ec = prefs.elementColors ?? {};
  const accent =
    accentOverride ??
    ec.accent ??
    prefs.accentOverride ??
    (activeTheme.id === 'from_song' ? storeAccent : activeTheme.accent);
  const secondary =
    secondaryOverride ??
    (activeTheme.id === 'from_song' ? storeSecondary : activeTheme.secondary);

  const [ar, ag, ab] = hexToRgb(accent);
  const [sr, sg, sb] = hexToRgb(secondary);
  const boost = Math.min(1.25, Math.max(0.7, intensity));

  // Keep live animation config in a ref so play/pause & color changes transition smoothly without resetting the canvas loop
  liveConfigRef.current = {
    sceneId: prefs.sceneId,
    reduceMotion: prefs.reduceMotion,
    ar,
    ag,
    ab,
    sr,
    sg,
    sb,
    isPlaying,
    profile: performanceSettings.profile ?? 'balanced',
    frameRateLimit: performanceSettings.frameRateLimit,
    autoPerformance: performanceSettings.autoPerformance,
    energySaver: performanceSettings.energySaver,
  };

  // Reset the 1500ms Auto-Static Idle window whenever playback pauses OR accent/secondary/sceneId changes while paused;
  // also wake the loop if autoPerformance is toggled off while paused/idle.
  useEffect(() => {
    if (!isPlaying) {
      pausedIdleUntilRef.current = performance.now() + 1500;
    }
    if (!powerManager.isSleeping()) {
      wakeLoopRef.current?.();
    }
  }, [isPlaying, accent, secondary, prefs.sceneId, performanceSettings.autoPerformance]);

  const isThemeBgMode = !forceMusicBackground && prefs.backgroundMode === 'theme';
  const customBackground = ec.background;

  const blurredArtUrl =
    !isThemeBgMode &&
    (forceMusicBackground || blurredArtwork) &&
    currentTrack?.artwork_url
      ? getThumbnailUrl(currentTrack.artwork_url, proxyPort, 'card', artworkQuality)
      : '';

  // Pre-blur album backdrop ONCE per track change into a tiny 96x64 offscreen canvas (0.0% idle GPU/CPU)
  useEffect(() => {
    const canvas = blurCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!blurredArtUrl) {
      ctx.clearRect(0, 0, 96, 64);
      return;
    }

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      ctx.clearRect(0, 0, 96, 64);
      ctx.filter = 'blur(9px) saturate(1.85) brightness(1.08)';
      ctx.drawImage(img, -24, -24, 144, 112);
      ctx.filter = 'none';
    };
    img.onerror = () => {
      if (cancelled) return;
      ctx.clearRect(0, 0, 96, 64);
    };
    img.src = blurredArtUrl;

    return () => {
      cancelled = true;
    };
  }, [blurredArtUrl]);

  let backgroundColor = customBackground || activeTheme.bg;
  let backgroundImage: string;

  if (customBackground) {
    // Bypass hardcoded dark gradient overlay when Element Colors -> Background is set
    backgroundImage = isThemeBgMode
      ? 'none'
      : [
          `radial-gradient(ellipse 68% 58% at 18% 12%, rgba(${ar}, ${ag}, ${ab}, ${(0.14 * boost).toFixed(3)}) 0%, transparent 65%)`,
          `radial-gradient(ellipse 62% 54% at 84% 18%, rgba(${sr}, ${sg}, ${sb}, ${(0.11 * boost).toFixed(3)}) 0%, transparent 65%)`,
        ].join(', ');
  } else if (isThemeBgMode) {
    // Pure theme background using --bg-top / --bg-bottom (no album wash, no hardcoded dark overlay)
    if (prefs.windowStyle === 'spotify' && activeTheme.id === 'from_song') {
      backgroundColor = '#121212';
      backgroundImage = 'linear-gradient(180deg, #181818 0%, #121212 42%, #0a0a0a 100%)';
    } else if (prefs.windowStyle === 'youtube_music' && activeTheme.id === 'from_song') {
      backgroundColor = '#030303';
      backgroundImage = 'linear-gradient(180deg, #0f0f0f 0%, #030303 100%)';
    } else if (prefs.windowStyle === 'soundcloud' && activeTheme.id === 'from_song') {
      backgroundColor = '#111111';
      backgroundImage = 'linear-gradient(180deg, #181818 0%, #111111 100%)';
    } else {
      backgroundColor = activeTheme.bgBottom;
      backgroundImage = [
        `radial-gradient(ellipse 72% 52% at 18% 10%, rgba(${ar}, ${ag}, ${ab}, ${(0.16 * boost).toFixed(3)}) 0%, transparent 64%)`,
        `radial-gradient(ellipse 60% 48% at 84% 16%, rgba(${sr}, ${sg}, ${sb}, ${(0.12 * boost).toFixed(3)}) 0%, transparent 64%)`,
        `linear-gradient(180deg, var(--bg-top, ${activeTheme.bgTop}) 0%, var(--bg-bottom, ${activeTheme.bgBottom}) 100%)`,
      ].join(', ');
    }
  } else {
    // Music-reactive Overglow luminous multi-tone obsidian-velvet backdrop
    backgroundImage = [
      `radial-gradient(ellipse 70% 60% at 16% 12%, rgba(${ar}, ${ag}, ${ab}, ${(0.28 * boost).toFixed(3)}) 0%, transparent 66%)`,
      `radial-gradient(ellipse 64% 56% at 84% 16%, rgba(${sr}, ${sg}, ${sb}, ${(0.22 * boost).toFixed(3)}) 0%, transparent 66%)`,
      `radial-gradient(ellipse 72% 52% at 52% 94%, rgba(${ar}, ${ag}, ${ab}, ${(0.16 * boost).toFixed(3)}) 0%, transparent 64%)`,
      `radial-gradient(ellipse 50% 42% at 24% 82%, rgba(${sr}, ${sg}, ${sb}, ${(0.12 * boost).toFixed(3)}) 0%, transparent 62%)`,
      `linear-gradient(180deg, rgba(10, 9, 16, 0.22) 0%, rgba(7, 6, 12, 0.58) 100%)`,
    ].join(', ');
  }

  // Optional live audio-reactive scene canvas when scene != 'calm'
  // Uses GPU WebGL2/WebGL1 shader when enabled & supported, with seamless 2D Canvas fallback
  const isCanvasActive = prefs.sceneId !== 'calm';
  const wantGpuShader =
    isCanvasActive &&
    performanceSettings.gpuAcceleratedScenes !== false &&
    !glUnavailable;

  useEffect(() => {
    if (!isCanvasActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let shaderRenderer: AmbientShaderRenderer | null = null;
    let ctx: CanvasRenderingContext2D | null = null;

    if (wantGpuShader) {
      shaderRenderer = AmbientShaderRenderer.create(canvas);
      if (!shaderRenderer) {
        setGlUnavailable(true);
        return;
      }
    } else {
      ctx = canvas.getContext('2d');
      if (!ctx) return;
    }

    let raf = 0;
    let wakeMeasureRaf = 0;
    let lastDrawAt = performance.now();
    const state = animStateRef.current;
    const barPeaks = state.barPeaks;
    const shaderBars = state.shaderBars;
    const profile = performanceSettings.profile ?? 'balanced';
    const resScale = wantGpuShader
      ? performanceSettings.energySaver || profile === 'ultra_light'
        ? 0.45
        : 0.65
      : performanceSettings.energySaver || profile === 'ultra_light'
        ? 0.35
        : 0.5;

    const resize = () => {
      if (powerManager.isSleeping()) return;
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(1, Math.ceil(rect.width || window.innerWidth));
      const cssH = Math.max(1, Math.ceil(rect.height || window.innerHeight));
      if (shaderRenderer) {
        shaderRenderer.resize(cssW, cssH, resScale);
      } else {
        canvas.width = Math.max(240, Math.ceil(cssW * resScale));
        canvas.height = Math.max(150, Math.ceil(cssH * resScale));
      }
    };

    if (!powerManager.isSleeping()) {
      resize();
    } else {
      if (shaderRenderer) shaderRenderer.releaseBackingStore();
      else {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    window.addEventListener('resize', resize);

    const drawFrame = (dtSec: number) => {
      if (powerManager.isSleeping()) return;
      const cfg = liveConfigRef.current;
      const w = canvas.width;
      const h = canvas.height;
      if (w <= 0 || h <= 0) return;

      if (!state.rgbInit) {
        state.ar = cfg.ar;
        state.ag = cfg.ag;
        state.ab = cfg.ab;
        state.sr = cfg.sr;
        state.sg = cfg.sg;
        state.sb = cfg.sb;
        state.playFactor = cfg.isPlaying ? 1 : 0;
        state.velocity = 0.28 + state.playFactor * 0.58 + state.energy * 1.15;
        state.rgbInit = true;
      }

      // Smoothly ease play/pause state, audio energy, velocity, and accent/secondary colors
      const targetPlay = cfg.isPlaying ? 1 : 0;
      const playLerp = 1 - Math.exp(-dtSec * 1.6);
      state.playFactor += (targetPlay - state.playFactor) * playLerp;

      const rawEnergy = cfg.isPlaying && audioEngine.getBassEnergy ? audioEngine.getBassEnergy() : 0.06;
      const energyLerp = 1 - Math.exp(-dtSec * (cfg.isPlaying ? 5.5 : 1.8));
      state.energy += (rawEnergy - state.energy) * energyLerp;

      const colorLerp = 1 - Math.exp(-dtSec * 3.0);
      state.ar += (cfg.ar - state.ar) * colorLerp;
      state.ag += (cfg.ag - state.ag) * colorLerp;
      state.ab += (cfg.ab - state.ab) * colorLerp;
      state.sr += (cfg.sr - state.sr) * colorLerp;
      state.sg += (cfg.sg - state.sg) * colorLerp;
      state.sb += (cfg.sb - state.sb) * colorLerp;

      const ar = Math.round(state.ar);
      const ag = Math.round(state.ag);
      const ab = Math.round(state.ab);
      const sr = Math.round(state.sr);
      const sg = Math.round(state.sg);
      const sb = Math.round(state.sb);
      const energy = state.energy;

      // Smooth velocity coasting: glides organically between gentle idle drift (paused) and lively motion (playing)
      const targetVelocity = 0.28 + state.playFactor * 0.58 + energy * 1.15;
      const velocityLerp = 1 - Math.exp(-dtSec * 2.2);
      state.velocity += (targetVelocity - state.velocity) * velocityLerp;
      state.t += dtSec * state.velocity;
      const t = state.t;
      const scene = cfg.sceneId;

      if (shaderRenderer) {
        if (scene === 'bars') {
          const spec = cfg.isPlaying ? audioEngine.getSpectrum(32) : null;
          const barLerp = 1 - Math.exp(-dtSec * (cfg.isPlaying ? 12 : 4));
          for (let i = 0; i < 32; i++) {
            const centerBias = 1 - Math.abs((i / 31) * 2 - 1) * 0.35;
            const idleWave =
              0.08 +
              (0.5 + 0.35 * Math.sin(t * 2.1 + i * 0.42) + 0.15 * Math.cos(t * 3.4 - i * 0.78)) *
                0.22 *
                centerBias;
            const targetVal = spec ? Math.max(idleWave * 0.4, (spec[i] ?? 0) * 0.9) : idleWave;
            shaderBars[i] += (targetVal - shaderBars[i]) * barLerp;
          }
        }
        shaderRenderer.render({
          sceneId: scene,
          time: t,
          energy,
          ar,
          ag,
          ab,
          sr,
          sg,
          sb,
          bars: scene === 'bars' ? shaderBars : null,
        });
        return;
      }

      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);

      if (scene === 'aurora') {
        // Vertical shimmering northern-lights curtains
        const ribbonCount = 7;
        for (let i = 0; i < ribbonCount; i++) {
          const frac = (i + 0.5) / ribbonCount;
          const sway =
            Math.sin(t * 0.65 + i * 1.15) * w * 0.09 +
            Math.cos(t * 0.38 - i * 0.7) * w * 0.05;
          const cx = frac * w + sway;
          const ribbonW = w * (0.14 + (i % 3) * 0.045 + energy * 0.04);
          const topY = h * (0.02 + Math.sin(t * 0.5 + i * 1.3) * 0.06);
          const botY = h * (0.62 + Math.cos(t * 0.42 + i * 0.9) * 0.16 + energy * 0.1);
          const grad = ctx.createLinearGradient(cx, topY, cx, botY);
          const useSec = i % 2 === 1;
          const r = useSec ? sr : ar;
          const g = useSec ? sg : ag;
          const b = useSec ? sb : ab;
          const alpha = 0.22 + (i % 3) * 0.05 + energy * 0.12;
          grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
          grad.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.75).toFixed(3)})`);
          grad.addColorStop(0.6, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`);
          grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

          ctx.beginPath();
          const steps = 10;
          for (let s = 0; s <= steps; s++) {
            const sy = topY + ((botY - topY) * s) / steps;
            const wave = Math.sin(s * 0.7 + t * 0.9 + i * 1.2) * ribbonW * 0.32;
            const px = cx - ribbonW * 0.5 + wave;
            if (s === 0) ctx.moveTo(px, sy);
            else ctx.lineTo(px, sy);
          }
          for (let s = steps; s >= 0; s--) {
            const sy = topY + ((botY - topY) * s) / steps;
            const wave = Math.sin(s * 0.7 + t * 0.9 + i * 1.2 + 0.5) * ribbonW * 0.32;
            const px = cx + ribbonW * 0.5 + wave;
            ctx.lineTo(px, sy);
          }
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }
      } else if (scene === 'waves') {
        // Flowing horizontal layered ocean/sound ribbons with bright crests
        const layerCount = 5;
        for (let i = 0; i < layerCount; i++) {
          const baseY = h * (0.44 + i * 0.115);
          const amp = (14 + i * 5 + energy * 24) * (h / 320);
          const freq = 0.009 + i * 0.0025;
          const speed = t * (0.85 + i * 0.18) * (i % 2 === 0 ? 1 : -0.8);
          const useSec = i % 2 === 1;
          const r = useSec ? sr : ar;
          const g = useSec ? sg : ag;
          const b = useSec ? sb : ab;

          ctx.beginPath();
          ctx.moveTo(0, h);
          for (let x = 0; x <= w; x += 14) {
            const y =
              baseY +
              Math.sin(x * freq + speed + i * 1.4) * amp +
              Math.cos(x * freq * 0.55 - speed * 0.65) * (amp * 0.45);
            ctx.lineTo(x, y);
          }
          ctx.lineTo(w, h);
          ctx.closePath();

          const fillGrad = ctx.createLinearGradient(0, baseY - amp, 0, h);
          fillGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(0.24 + energy * 0.08).toFixed(3)})`);
          fillGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.03)`);
          ctx.fillStyle = fillGrad;
          ctx.fill();

          // Bright thin crest stroke
          ctx.beginPath();
          for (let x = 0; x <= w; x += 14) {
            const y =
              baseY +
              Math.sin(x * freq + speed + i * 1.4) * amp +
              Math.cos(x * freq * 0.55 - speed * 0.65) * (amp * 0.45);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.45 + energy * 0.2).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      } else if (scene === 'silk') {
        // Diagonal/curved overlapping translucent silk folds
        const foldCount = 6;
        for (let i = 0; i < foldCount; i++) {
          const drift = Math.sin(t * 0.55 + i * 1.1) * h * 0.12;
          const drift2 = Math.cos(t * 0.42 + i * 0.85) * w * 0.1;
          const bandThick = h * (0.14 + (i % 3) * 0.04 + energy * 0.05);
          const yStart = h * (0.08 + i * 0.14) + drift;
          const yEnd = h * (0.88 - i * 0.11) - drift * 0.7;
          const cp1x = w * 0.32 + drift2;
          const cp1y = h * (0.2 + ((i * 0.17) % 0.6)) + Math.sin(t * 0.7 + i) * h * 0.14;
          const cp2x = w * 0.68 - drift2;
          const cp2y = h * (0.75 - ((i * 0.15) % 0.5)) + Math.cos(t * 0.6 + i) * h * 0.14;

          const useSec = i % 2 === 1;
          const r = useSec ? sr : ar;
          const g = useSec ? sg : ag;
          const b = useSec ? sb : ab;

          const grad = ctx.createLinearGradient(0, yStart, w, yEnd);
          grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.02)`);
          grad.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, ${(0.20 + energy * 0.1).toFixed(3)})`);
          grad.addColorStop(0.7, `rgba(${r}, ${g}, ${b}, ${(0.16 + energy * 0.08).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.02)`);

          ctx.beginPath();
          ctx.moveTo(-w * 0.05, yStart);
          ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, w * 1.05, yEnd);
          ctx.lineTo(w * 1.05, yEnd + bandThick);
          ctx.bezierCurveTo(
            cp2x,
            cp2y + bandThick * 0.8,
            cp1x,
            cp1y + bandThick * 1.1,
            -w * 0.05,
            yStart + bandThick
          );
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }
      } else if (scene === 'halo') {
        // Glowing concentric luminous rings pulsing outward
        const cx = w * 0.5;
        const cy = h * 0.48;
        const maxR = Math.min(w, h) * 0.46;
        const ringCount = 5;
        for (let i = 0; i < ringCount; i++) {
          const cycle = (t * 0.22 + i / ringCount) % 1;
          const radius = maxR * (0.16 + cycle * 0.84) + energy * maxR * 0.12;
          const fade = Math.sin(cycle * Math.PI);
          const useSec = i % 2 === 1;
          const r = useSec ? sr : ar;
          const g = useSec ? sg : ag;
          const b = useSec ? sb : ab;

          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(fade * (0.34 + energy * 0.18)).toFixed(3)})`;
          ctx.lineWidth = (4 + (1 - cycle) * 14) + energy * 8;
          ctx.stroke();
        }

        // Soft central core glow
        const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR * 0.45);
        coreGrad.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, ${(0.24 + energy * 0.14).toFixed(3)})`);
        coreGrad.addColorStop(0.55, `rgba(${sr}, ${sg}, ${sb}, 0.08)`);
        coreGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * 0.45, 0, Math.PI * 2);
        ctx.fill();
      } else if (scene === 'blackhole') {
        // Dark event-horizon core + photon ring + tilted swirling accretion disk
        const cx = w * 0.5;
        const cy = h * 0.48;
        const coreR = Math.min(w, h) * (0.14 + energy * 0.025);

        // Outer gravitational lensing halo
        const lensGrad = ctx.createRadialGradient(cx, cy, coreR * 0.85, cx, cy, coreR * 3.1);
        lensGrad.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, ${(0.32 + energy * 0.14).toFixed(3)})`);
        lensGrad.addColorStop(0.35, `rgba(${sr}, ${sg}, ${sb}, 0.14)`);
        lensGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = lensGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 3.1, 0, Math.PI * 2);
        ctx.fill();

        // Tilted accretion disk ellipses & orbital streaks
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.24 + Math.sin(t * 0.25) * 0.04);
        ctx.scale(1, 0.36);

        for (let ring = 0; ring < 3; ring++) {
          const rx = coreR * (1.55 + ring * 0.48);
          ctx.beginPath();
          ctx.arc(0, 0, rx, 0, Math.PI * 2);
          ctx.strokeStyle =
            ring % 2 === 0
              ? `rgba(${ar}, ${ag}, ${ab}, ${(0.28 - ring * 0.06).toFixed(3)})`
              : `rgba(${sr}, ${sg}, ${sb}, ${(0.24 - ring * 0.05).toFixed(3)})`;
          ctx.lineWidth = 8 - ring * 1.8;
          ctx.stroke();
        }

        for (let i = 0; i < BLACKHOLE_STREAKS.length; i++) {
          const s = BLACKHOLE_STREAKS[i];
          const startA = s.angleOffset + t * s.speed;
          const rad = coreR * s.radiusFrac;
          const r = s.useSecondary ? sr : ar;
          const g = s.useSecondary ? sg : ag;
          const b = s.useSecondary ? sb : ab;
          ctx.beginPath();
          ctx.arc(0, 0, rad, startA, startA + s.arcLen);
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.45 + energy * 0.25).toFixed(3)})`;
          ctx.lineWidth = s.width;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();

        // Dark event horizon disc
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(4, 4, 10, 0.92)';
        ctx.fill();

        // Crisp luminous photon ring
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 1.03, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${(0.72 + energy * 0.22).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      } else if (scene === 'cosmos') {
        // Deep-space nebula clouds + ~64 drifting twinkling stars
        for (let n = 0; n < 3; n++) {
          const nx = w * (0.22 + n * 0.28 + Math.sin(t * 0.18 + n * 2.1) * 0.06);
          const ny = h * (0.3 + (n % 2) * 0.35 + Math.cos(t * 0.15 + n * 1.7) * 0.06);
          const nr = Math.min(w, h) * (0.32 + n * 0.06);
          const r = n % 2 === 0 ? ar : sr;
          const g = n % 2 === 0 ? ag : sg;
          const b = n % 2 === 0 ? ab : sb;
          const neb = ctx.createRadialGradient(nx, ny, 0, nx, ny, nr);
          neb.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(0.14 + energy * 0.06).toFixed(3)})`);
          neb.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.04)`);
          neb.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = neb;
          ctx.beginPath();
          ctx.arc(nx, ny, nr, 0, Math.PI * 2);
          ctx.fill();
        }

        for (let i = 0; i < STAR_SEEDS.length; i++) {
          const s = STAR_SEEDS[i];
          const px = (((s.x + t * s.vx) % 1) + 1) % 1 * w;
          const py = (((s.y + t * s.vy) % 1) + 1) % 1 * h;
          const twinkle = 0.32 + 0.68 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
          const r = s.useSecondary ? sr : ar;
          const g = s.useSecondary ? sg : ag;
          const b = s.useSecondary ? sb : ab;

          ctx.beginPath();
          ctx.arc(px, py, s.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(${Math.min(255, r + 90)}, ${Math.min(255, g + 90)}, ${Math.min(255, b + 90)}, ${(twinkle * 0.85).toFixed(3)})`;
          ctx.fill();

          if (s.bright && twinkle > 0.72) {
            const arm = s.r * (3.2 + energy * 2.4);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(twinkle * 0.55).toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(px - arm, py);
            ctx.lineTo(px + arm, py);
            ctx.moveTo(px, py - arm);
            ctx.lineTo(px, py + arm);
            ctx.stroke();
          }
        }
      } else if (scene === 'fireflies') {
        // ~28 organically wandering glowing fireflies with radial halos
        for (let i = 0; i < FIREFLY_SEEDS.length; i++) {
          const f = FIREFLY_SEEDS[i];
          const px =
            (f.bx +
              Math.sin(t * f.fx1 + f.phase) * f.ax +
              Math.cos(t * f.fx2 - f.phase * 0.6) * (f.ax * 0.45)) *
            w;
          const py =
            (f.by +
              Math.cos(t * f.fy1 + f.phase * 1.3) * f.ay +
              Math.sin(t * f.fy2 + f.phase * 0.5) * (f.ay * 0.45)) *
            h;
          const pulse = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * f.pulseSpeed + f.phase), 1.6);
          const r = f.useSecondary ? sr : ar;
          const g = f.useSecondary ? sg : ag;
          const b = f.useSecondary ? sb : ab;
          const glowR = f.radius * (4.2 + energy * 2.5);

          const grad = ctx.createRadialGradient(px, py, 0, px, py, glowR);
          grad.addColorStop(0, `rgba(255, 250, 235, ${(pulse * 0.92).toFixed(3)})`);
          grad.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, ${(pulse * 0.55).toFixed(3)})`);
          grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, glowR, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (scene === 'neon') {
        // Crisp geometric perspective synthwave horizon grid
        const horizonY = h * 0.54;
        const vpX = w * 0.5;

        // Horizon glow band
        const hGrad = ctx.createLinearGradient(0, horizonY - h * 0.22, 0, horizonY + h * 0.16);
        hGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        hGrad.addColorStop(0.55, `rgba(${ar}, ${ag}, ${ab}, ${(0.22 + energy * 0.14).toFixed(3)})`);
        hGrad.addColorStop(0.7, `rgba(${sr}, ${sg}, ${sb}, 0.12)`);
        hGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = hGrad;
        ctx.fillRect(0, horizonY - h * 0.22, w, h * 0.38);

        // Subtle upward neon light beams
        for (let bIdx = 0; bIdx < 5; bIdx++) {
          const bx = w * (0.14 + bIdx * 0.18) + Math.sin(t * 0.5 + bIdx) * w * 0.02;
          const bw = w * 0.035;
          const beamGrad = ctx.createLinearGradient(bx, horizonY, bx, horizonY - h * 0.42);
          beamGrad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${(0.16 + energy * 0.12).toFixed(3)})`);
          beamGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = beamGrad;
          ctx.fillRect(bx - bw * 0.5, horizonY - h * 0.42, bw, h * 0.42);
        }

        // Perspective vertical rays from vanishing point
        ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${(0.34 + energy * 0.16).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        const rayCount = 14;
        for (let i = -rayCount / 2; i <= rayCount / 2; i++) {
          const spread = i / (rayCount / 2);
          const bottomX = vpX + spread * w * 1.15;
          ctx.beginPath();
          ctx.moveTo(vpX, horizonY);
          ctx.lineTo(bottomX, h);
          ctx.stroke();
        }

        // Scrolling perspective horizontal depth lines
        const rowCount = 10;
        const scroll = (t * 0.45) % 1;
        for (let rIdx = 0; rIdx < rowCount; rIdx++) {
          const depth = (rIdx + scroll) / rowCount;
          const y = horizonY + depth * depth * (h - horizonY);
          const alpha = 0.12 + depth * (0.42 + energy * 0.15);
          ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 1 + depth * 1.2;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }

        // Crisp glowing horizon line
        ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, ${(0.72 + energy * 0.2).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        ctx.lineTo(w, horizonY);
        ctx.stroke();
      } else if (scene === 'kaleidoscope') {
        // Symmetrical rotating 6-fold radial geometric petals/mandala
        const cx = w * 0.5;
        const cy = h * 0.5;
        const maxR = Math.min(w, h) * 0.44;
        const sectorAngle = Math.PI / 3;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(t * 0.18);

        for (let s = 0; s < 6; s++) {
          ctx.save();
          ctx.rotate(s * sectorAngle);

          // Outer petal
          const pLen = maxR * (0.78 + Math.sin(t * 0.9 + s) * 0.08 + energy * 0.16);
          const pW = maxR * (0.24 + Math.cos(t * 0.7) * 0.05);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.quadraticCurveTo(pLen * 0.48, -pW, pLen, 0);
          ctx.quadraticCurveTo(pLen * 0.48, pW, 0, 0);
          ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, ${(0.14 + energy * 0.08).toFixed(3)})`;
          ctx.fill();
          ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, 0.46)`;
          ctx.lineWidth = 1.4;
          ctx.stroke();

          // Inner mirrored diamond
          const dLen = maxR * (0.48 + energy * 0.14);
          const dW = maxR * 0.13;
          ctx.beginPath();
          ctx.moveTo(dLen * 0.18, 0);
          ctx.lineTo(dLen * 0.58, -dW);
          ctx.lineTo(dLen, 0);
          ctx.lineTo(dLen * 0.58, dW);
          ctx.closePath();
          ctx.fillStyle = `rgba(${sr}, ${sg}, ${sb}, ${(0.18 + energy * 0.08).toFixed(3)})`;
          ctx.fill();
          ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, 0.52)`;
          ctx.lineWidth = 1.2;
          ctx.stroke();

          // Accent arc
          ctx.beginPath();
          ctx.arc(0, 0, maxR * (0.64 + energy * 0.08), -0.32, 0.32);
          ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, 0.38)`;
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.restore();
        }
        ctx.restore();
      } else if (scene === 'lava') {
        // Slow morphing metaball-style radial-gradient orbs
        const minDim = Math.min(w, h);
        for (let i = 0; i < LAVA_SEEDS.length; i++) {
          const b = LAVA_SEEDS[i];
          const px = (b.bx + Math.sin(t * b.fx + b.phase) * b.ax) * w;
          const py = (b.by + Math.cos(t * b.fy + b.phase * 1.2) * b.ay) * h;
          const rad = minDim * b.baseR * (1 + Math.sin(t * 0.5 + b.phase) * 0.16 + energy * 0.25);
          const r = b.useSecondary ? sr : ar;
          const g = b.useSecondary ? sg : ag;
          const bl = b.useSecondary ? sb : ab;

          const grad = ctx.createRadialGradient(px, py, rad * 0.12, px, py, rad);
          grad.addColorStop(0, `rgba(${r}, ${g}, ${bl}, ${(0.34 + energy * 0.14).toFixed(3)})`);
          grad.addColorStop(0.55, `rgba(${r}, ${g}, ${bl}, 0.16)`);
          grad.addColorStop(1, `rgba(${r}, ${g}, ${bl}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (scene === 'bars') {
        // Live-style 32-bar spectrum horizon with gradient fill & floating peak caps
        const count = 32;
        const bw = w / count;
        const gap = Math.max(2, bw * 0.22);
        const barW = Math.max(2, bw - gap);
        const barGrad = ctx.createLinearGradient(0, h * 0.22, 0, h);
        barGrad.addColorStop(0, `rgba(${sr}, ${sg}, ${sb}, ${(0.62 + energy * 0.22).toFixed(3)})`);
        barGrad.addColorStop(1, `rgba(${ar}, ${ag}, ${ab}, 0.24)`);

        for (let i = 0; i < count; i++) {
          const centerBias = 1 - Math.abs((i / (count - 1)) * 2 - 1) * 0.35;
          const wave =
            0.5 +
            0.35 * Math.sin(t * 2.1 + i * 0.42) +
            0.15 * Math.cos(t * 3.4 - i * 0.78);
          const bh = Math.max(6, (0.08 + wave * (0.28 + energy * 0.48) * centerBias) * h);

          if (bh > barPeaks[i]) {
            barPeaks[i] = bh;
          } else {
            barPeaks[i] = Math.max(bh, barPeaks[i] - h * 0.006);
          }

          const x = i * bw + gap * 0.5;
          const y = h - bh;
          ctx.fillStyle = barGrad;
          ctx.fillRect(x, y, barW, bh);

          // Subtle floating peak cap
          const peakY = h - barPeaks[i] - 4;
          ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, 0.78)`;
          ctx.fillRect(x, peakY, barW, 2.5);
        }
      }
    };

    const getTargetFps = () => {
      const cfg = liveConfigRef.current;
      let baseCap =
        cfg.frameRateLimit === '90'
          ? 90
          : cfg.frameRateLimit === '60'
            ? 60
            : cfg.profile === 'ultra_light'
              ? 24
              : cfg.profile === 'balanced'
                ? 30
                : 60;
      if (cfg.energySaver) {
        baseCap = Math.min(baseCap, cfg.profile === 'ultra_light' ? 24 : 30);
      }
      return baseCap;
    };

    const shouldStopForIdle = (now: number) => {
      const cfg = liveConfigRef.current;
      return !cfg.isPlaying && cfg.autoPerformance && !cfg.reduceMotion && now >= pausedIdleUntilRef.current;
    };

    const loop = (now: number) => {
      raf = 0;
      const cfg = liveConfigRef.current;
      if (powerManager.isSleeping() || cfg.reduceMotion || powerManager.isPanelAnimating()) return;

      if (shouldStopForIdle(now)) {
        // Snap RGB/energy cleanly to rest and render one final static resting frame, then stop rAF (0% CPU/GPU)
        state.ar = cfg.ar;
        state.ag = cfg.ag;
        state.ab = cfg.ab;
        state.sr = cfg.sr;
        state.sg = cfg.sg;
        state.sb = cfg.sb;
        state.playFactor = 0;
        drawFrame(1 / 60);
        return;
      }

      const targetFps = getTargetFps();
      const minFrameMs = 1000 / targetFps;
      const elapsedMs = now - lastDrawAt;
      if (elapsedMs >= minFrameMs - 1.5) {
        lastDrawAt = now;
        const dtSec = Math.min(0.1, Math.max(0.004, elapsedMs / 1000));
        drawFrame(dtSec);
      }
      raf = window.requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (raf || powerManager.isSleeping() || powerManager.isPanelAnimating() || liveConfigRef.current.reduceMotion) return;
      lastDrawAt = performance.now();
      raf = window.requestAnimationFrame(loop);
    };

    wakeLoopRef.current = () => {
      if (powerManager.isSleeping() || powerManager.isPanelAnimating()) return;
      if (canvas.width === 0 || canvas.height === 0) resize();
      if (liveConfigRef.current.reduceMotion) {
        drawFrame(1 / 60);
        return;
      }
      startLoop();
    };

    if (!powerManager.isSleeping()) {
      drawFrame(1 / 60);
      if (!liveConfigRef.current.reduceMotion && !shouldStopForIdle(performance.now())) {
        startLoop();
      }
    }

    if (shaderRenderer) {
      shaderRenderer.setOnContextRestored(() => {
        if (powerManager.isSleeping()) return;
        resize();
        drawFrame(1 / 60);
        if (!liveConfigRef.current.reduceMotion && !shouldStopForIdle(performance.now())) {
          startLoop();
        }
      });
    }

    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
        if (wakeMeasureRaf) {
          window.cancelAnimationFrame(wakeMeasureRaf);
          wakeMeasureRaf = 0;
        }
        if (shaderRenderer) {
          shaderRenderer.releaseBackingStore();
        } else {
          canvas.width = 0;
          canvas.height = 0;
        }
      } else {
        if (wakeMeasureRaf) window.cancelAnimationFrame(wakeMeasureRaf);
        wakeMeasureRaf = window.requestAnimationFrame(() => {
          wakeMeasureRaf = 0;
          if (powerManager.isSleeping()) return;
          resize();
          drawFrame(1 / 60);
          if (!liveConfigRef.current.reduceMotion && !shouldStopForIdle(performance.now())) {
            startLoop();
          }
        });
      }
    });

    const unsubPanelAnim = powerManager.subscribePanelAnimating((animating) => {
      if (animating) {
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (!powerManager.isSleeping()) {
        wakeLoopRef.current?.();
      }
    });

    return () => {
      wakeLoopRef.current = null;
      if (raf) window.cancelAnimationFrame(raf);
      if (wakeMeasureRaf) window.cancelAnimationFrame(wakeMeasureRaf);
      window.removeEventListener('resize', resize);
      unsubPower();
      unsubPanelAnim();
      if (shaderRenderer) {
        shaderRenderer.dispose();
      }
    };
  }, [
    isCanvasActive,
    wantGpuShader,
    prefs.reduceMotion,
    performanceSettings.energySaver,
    performanceSettings.profile,
  ]);

  const canvasBlurClass =
    !wantGpuShader && SOFT_BLUR_SCENES.has(prefs.sceneId)
      ? performanceSettings.energySaver
        ? 'blur-[8px]'
        : 'blur-[14px]'
      : 'blur-none';

  return (
    <div
      className={`pointer-events-none fixed inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
      style={{
        backgroundColor,
        backgroundImage,
        transform: 'translateZ(0)',
        contain: 'layout style paint',
        transition:
          'background-color 0.8s cubic-bezier(0.32, 0.72, 0, 1), background-image 0.8s cubic-bezier(0.32, 0.72, 0, 1)',
      }}
    >
      <canvas
        ref={blurCanvasRef}
        width={96}
        height={64}
        className={`pointer-events-none absolute inset-0 block h-full w-full object-cover transition-opacity duration-700 ${
          blurredArtUrl ? 'opacity-[0.30]' : 'opacity-0'
        }`}
      />
      {prefs.sceneId !== 'calm' && (
        <canvas
          key={wantGpuShader ? 'gl-scene' : '2d-scene'}
          ref={canvasRef}
          className={`pointer-events-none absolute inset-0 block h-full w-full opacity-80 ${canvasBlurClass}`}
        />
      )}
    </div>
  );
};
