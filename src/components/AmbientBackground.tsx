import React, { useEffect, useRef, useState } from 'react';
import { hexToRgb } from '../lib/format';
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
}

export const AmbientBackground: React.FC<AmbientBackgroundProps> = ({
  accentOverride,
  secondaryOverride,
  intensity = 1,
  className = '',
}) => {
  const storeAccent = usePlayerStore((s) => s.accentColor);
  const storeSecondary = usePlayerStore((s) => s.secondaryColor);
  const [prefs, setPrefs] = useState<GlassPrefs>(() => loadGlassPrefs());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    applyGlassPrefsToDom(prefs);
    const onThemeChange = (e: Event) => {
      const detail = (e as CustomEvent<GlassPrefs>).detail;
      if (detail) setPrefs(detail);
      else setPrefs(loadGlassPrefs());
    };
    window.addEventListener('aether-theme-changed', onThemeChange);
    return () => window.removeEventListener('aether-theme-changed', onThemeChange);
  }, []);

  const activeTheme =
    OVERGLOW_THEMES.find((t) => t.id === prefs.themeId) || OVERGLOW_THEMES[0];
  const accent =
    accentOverride ??
    (activeTheme.id === 'from_song' ? storeAccent : activeTheme.accent);
  const secondary =
    secondaryOverride ??
    (activeTheme.id === 'from_song' ? storeSecondary : activeTheme.secondary);

  const [ar, ag, ab] = hexToRgb(accent);
  const [sr, sg, sb] = hexToRgb(secondary);
  const boost = Math.min(1.25, Math.max(0.7, intensity));

  // Subtle, refined Overglow obsidian-velvet backdrop (never muddy neon soup!)
  const backgroundImage = [
    `radial-gradient(ellipse 68% 58% at 18% 12%, rgba(${ar}, ${ag}, ${ab}, ${(0.20 * boost).toFixed(3)}) 0%, transparent 65%)`,
    `radial-gradient(ellipse 62% 54% at 84% 18%, rgba(${sr}, ${sg}, ${sb}, ${(0.16 * boost).toFixed(3)}) 0%, transparent 65%)`,
    `radial-gradient(ellipse 70% 50% at 50% 92%, rgba(${ar}, ${ag}, ${ab}, ${(0.12 * boost).toFixed(3)}) 0%, transparent 62%)`,
    `linear-gradient(180deg, rgba(10, 9, 16, 0.25) 0%, rgba(7, 6, 12, 0.62) 100%)`,
  ].join(', ');

  // Optional live audio-reactive scene canvas when scene != 'calm'
  useEffect(() => {
    if (prefs.sceneId === 'calm') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let t = 0;
    const resize = () => {
      canvas.width = Math.max(320, Math.floor(window.innerWidth * 0.5));
      canvas.height = Math.max(200, Math.floor(window.innerHeight * 0.5));
    };
    resize();
    window.addEventListener('resize', resize);

    const draw = () => {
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
          const px = ((Math.sin(t * 0.35 + i * 2.1) * 0.45 + 0.5) * w);
          const py = ((Math.cos(t * 0.28 + i * 1.7) * 0.45 + 0.5) * h);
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
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [prefs.sceneId, ar, ag, ab, sr, sg, sb]);

  return (
    <div
      className={`pointer-events-none fixed inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
      style={{
        backgroundColor: activeTheme.bg,
        backgroundImage,
        transition: 'background-color 0.8s ease, background-image 0.8s ease',
      }}
    >
      {prefs.sceneId !== 'calm' && (
        <canvas
          ref={canvasRef}
          className="h-full w-full opacity-80 blur-[18px]"
        />
      )}
    </div>
  );
};
