import React, { useEffect, useRef, useState } from 'react';
import { getThumbnailUrl, hexToRgb } from '../lib/format';
import { audioEngine } from '../lib/audioEngine';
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const blurCanvasRef = useRef<HTMLCanvasElement | null>(null);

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

  // Sync document.hidden to <html data-window-hidden="true"> so CSS animations pause when hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncHiddenAttr = () => {
      if (document.hidden) {
        document.documentElement.setAttribute('data-window-hidden', 'true');
      } else {
        document.documentElement.removeAttribute('data-window-hidden');
      }
    };
    syncHiddenAttr();
    document.addEventListener('visibilitychange', syncHiddenAttr);
    return () => {
      document.removeEventListener('visibilitychange', syncHiddenAttr);
      document.documentElement.removeAttribute('data-window-hidden');
    };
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
  // Throttled cleanly by PerformanceSettings (energySaver 30fps cap, frameRateLimit 60/90/adaptive, autoPerformance)
  useEffect(() => {
    if (prefs.sceneId === 'calm') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let t = 0;
    let lastDrawAt = 0;

    const targetFps = performanceSettings.energySaver
      ? 30
      : performanceSettings.frameRateLimit === '90'
        ? 90
        : performanceSettings.frameRateLimit === 'adaptive'
          ? performanceSettings.autoPerformance && !isPlaying
            ? 24
            : 60
          : 60;
    const minFrameMs = 1000 / targetFps;
    const resScale = performanceSettings.energySaver ? 0.35 : 0.5;

    const resize = () => {
      canvas.width = Math.max(240, Math.floor(window.innerWidth * resScale));
      canvas.height = Math.max(150, Math.floor(window.innerHeight * resScale));
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      const w = canvas.width;
      const h = canvas.height;
      const energy = audioEngine.getBassEnergy ? audioEngine.getBassEnergy() : 0.15;
      t += 0.012 + energy * 0.025;

      ctx.clearRect(0, 0, w, h);
      if (prefs.sceneId === 'aurora' || prefs.sceneId === 'silk' || prefs.sceneId === 'waves') {
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          const baseY = h * (0.28 + i * 0.22);
          for (let x = 0; x <= w; x += 16) {
            const y =
              baseY +
              Math.sin(x * 0.008 + t + i * 1.4) * (24 + energy * 38) +
              Math.cos(x * 0.004 - t * 0.7) * 18;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle =
            i % 2 === 0
              ? `rgba(${ar}, ${ag}, ${ab}, 0.22)`
              : `rgba(${sr}, ${sg}, ${sb}, 0.18)`;
          ctx.lineWidth = 28;
          ctx.stroke();
        }
      } else if (prefs.sceneId === 'halo' || prefs.sceneId === 'blackhole') {
        const r = Math.min(w, h) * (0.24 + energy * 0.12);
        ctx.beginPath();
        ctx.arc(w * 0.5, h * 0.48, r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${ar}, ${ag}, ${ab}, 0.28)`;
        ctx.lineWidth = 14 + energy * 18;
        ctx.stroke();
      } else if (prefs.sceneId === 'bars') {
        const count = 32;
        const bw = w / count;
        for (let i = 0; i < count; i++) {
          const bh = (0.12 + Math.abs(Math.sin(t * 1.6 + i * 0.45)) * (0.25 + energy * 0.45)) * h;
          ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, 0.18)`;
          ctx.fillRect(i * bw + 3, h - bh, bw - 6, bh);
        }
      } else {
        // Cosmos / Fireflies / Lava / Neon / Kaleidoscope drifting orbs
        for (let i = 0; i < 18; i++) {
          const px = (Math.sin(t * 0.35 + i * 2.1) * 0.45 + 0.5) * w;
          const py = (Math.cos(t * 0.28 + i * 1.7) * 0.45 + 0.5) * h;
          const rad = prefs.sceneId === 'lava' ? 42 + energy * 30 : 3 + (i % 4) * 1.5;
          ctx.beginPath();
          ctx.arc(px, py, rad, 0, Math.PI * 2);
          ctx.fillStyle =
            i % 2 === 0
              ? `rgba(${ar}, ${ag}, ${ab}, ${prefs.sceneId === 'lava' ? 0.12 : 0.35})`
              : `rgba(${sr}, ${sg}, ${sb}, ${prefs.sceneId === 'lava' ? 0.10 : 0.28})`;
          ctx.fill();
        }
      }
    };

    const loop = (now: number) => {
      raf = 0;
      if (document.hidden || prefs.reduceMotion) return;
      if (now - lastDrawAt >= minFrameMs - 1.5) {
        lastDrawAt = now;
        drawFrame();
      }
      raf = window.requestAnimationFrame(loop);
    };

    drawFrame();
    if (!prefs.reduceMotion && !document.hidden) {
      raf = window.requestAnimationFrame(loop);
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (!prefs.reduceMotion && !raf) {
        raf = window.requestAnimationFrame(loop);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    prefs.sceneId,
    prefs.reduceMotion,
    ar,
    ag,
    ab,
    sr,
    sg,
    sb,
    isPlaying,
    performanceSettings.frameRateLimit,
    performanceSettings.autoPerformance,
    performanceSettings.energySaver,
  ]);

  return (
    <div
      className={`pointer-events-none fixed inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
      style={{
        backgroundColor,
        backgroundImage,
        transform: 'translateZ(0)',
        contain: 'layout style paint',
        transition: 'background-color 0.8s ease, background-image 0.8s ease',
      }}
    >
      <canvas
        ref={blurCanvasRef}
        width={96}
        height={64}
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
          blurredArtUrl ? 'opacity-[0.30]' : 'opacity-0'
        }`}
      />
      {prefs.sceneId !== 'calm' && (
        <canvas
          ref={canvasRef}
          className={`relative h-full w-full opacity-80 ${
            performanceSettings.energySaver ? 'blur-[10px]' : 'blur-[18px]'
          }`}
        />
      )}
    </div>
  );
};
