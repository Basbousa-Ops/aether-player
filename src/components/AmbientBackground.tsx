import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/audioEngine';
import { hexToRgb } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { InterfaceTheme } from '../types/aether';

interface AmbientBackgroundProps {
  accentOverride?: string;
  secondaryOverride?: string;
  themeOverride?: InterfaceTheme;
  intensity?: number; // 1 = standard, 1.35 = cinema
  className?: string;
  reactive?: boolean;
}

interface Orb {
  xBase: number;
  yBase: number;
  xAmp: number;
  yAmp: number;
  xSpeed: number;
  ySpeed: number;
  phase: number;
  radiusFrac: number;
  colorMix: number; // 0 = primary, 1 = secondary, 0.5 = blend
  alpha: number;
}

const ORBS: Orb[] = [
  { xBase: 0.22, yBase: 0.24, xAmp: 0.14, yAmp: 0.12, xSpeed: 0.23, ySpeed: 0.19, phase: 0.2, radiusFrac: 0.54, colorMix: 0, alpha: 0.42 },
  { xBase: 0.78, yBase: 0.28, xAmp: 0.16, yAmp: 0.14, xSpeed: 0.18, ySpeed: 0.25, phase: 1.8, radiusFrac: 0.52, colorMix: 1, alpha: 0.36 },
  { xBase: 0.48, yBase: 0.76, xAmp: 0.18, yAmp: 0.1, xSpeed: 0.21, ySpeed: 0.16, phase: 3.4, radiusFrac: 0.58, colorMix: 0.45, alpha: 0.34 },
  { xBase: 0.85, yBase: 0.78, xAmp: 0.12, yAmp: 0.15, xSpeed: 0.27, ySpeed: 0.22, phase: 4.9, radiusFrac: 0.42, colorMix: 0.15, alpha: 0.28 },
  { xBase: 0.15, yBase: 0.74, xAmp: 0.13, yAmp: 0.11, xSpeed: 0.16, ySpeed: 0.24, phase: 5.7, radiusFrac: 0.44, colorMix: 0.85, alpha: 0.26 },
];

export const AmbientBackground: React.FC<AmbientBackgroundProps> = ({
  accentOverride,
  secondaryOverride,
  themeOverride,
  intensity = 1,
  className = '',
  reactive = true,
}) => {
  const storeAccent = usePlayerStore((s) => s.accentColor);
  const storeSecondary = usePlayerStore((s) => s.secondaryColor);
  const storeTheme = usePlayerStore((s) => s.interfaceTheme);

  const accent = accentOverride ?? storeAccent;
  const secondary = secondaryOverride ?? storeSecondary;
  const theme = themeOverride ?? storeTheme;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetRef = useRef({
    primary: hexToRgb(accent),
    secondary: hexToRgb(secondary),
    theme,
    intensity,
    reactive,
  });

  useEffect(() => {
    targetRef.current = {
      primary: hexToRgb(accent),
      secondary: hexToRgb(secondary),
      theme,
      intensity,
      reactive,
    };
  }, [accent, secondary, theme, intensity, reactive]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;

    // Smoothly interpolated RGB colors & bass energy
    const currPrimary = [...targetRef.current.primary];
    const currSecondary = [...targetRef.current.secondary];
    let smoothBass = 0;
    let startTime = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      // Render at lower internal resolution for silky buttery performance + natural dreamy blur
      const scale = 0.45;
      width = Math.max(160, Math.floor((rect.width || window.innerWidth) * scale));
      height = Math.max(100, Math.floor((rect.height || window.innerHeight) * scale));
      canvas.width = width;
      canvas.height = height;
    };

    resize();
    window.addEventListener('resize', resize);

    const render = (now: number) => {
      const t = (now - startTime) * 0.001;
      const cfg = targetRef.current;

      // Lerp colors smoothly (~2.5s visual melt between album arts)
      const colorLerp = 0.035;
      for (let i = 0; i < 3; i++) {
        currPrimary[i] += (cfg.primary[i] - currPrimary[i]) * colorLerp;
        currSecondary[i] += (cfg.secondary[i] - currSecondary[i]) * colorLerp;
      }

      const rawBass = cfg.reactive ? audioEngine.getBassEnergy() : 0;
      smoothBass += (rawBass - smoothBass) * 0.14;

      // Deep obsidian base
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = cfg.theme === 'classic' ? '#0b0c12' : '#07080f';
      ctx.fillRect(0, 0, width, height);

      const minDim = Math.min(width, height);
      const maxDim = Math.max(width, height);

      if (cfg.theme === 'classic') {
        // Subtle refined top-glow in Classic mode
        const grad = ctx.createRadialGradient(
          width * 0.5,
          -height * 0.1,
          minDim * 0.05,
          width * 0.5,
          height * 0.15,
          maxDim * 0.75
        );
        const [r, g, b] = currPrimary;
        grad.addColorStop(0, `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${0.18 + smoothBass * 0.08})`);
        grad.addColorStop(0.6, `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, 0.04)`);
        grad.addColorStop(1, 'rgba(11, 12, 18, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      } else {
        // Overglow Liquid Glass multi-orb fluid bloom
        ctx.globalCompositeOperation = 'screen';

        for (let i = 0; i < ORBS.length; i++) {
          const orb = ORBS[i];
          const x =
            (orb.xBase + Math.sin(t * orb.xSpeed + orb.phase) * orb.xAmp) * width;
          const y =
            (orb.yBase + Math.cos(t * orb.ySpeed + orb.phase * 1.3) * orb.yAmp) * height;

          const bassBoost = 1 + smoothBass * (0.24 * cfg.intensity);
          const radius = maxDim * orb.radiusFrac * bassBoost;

          const r = Math.round(
            currPrimary[0] * (1 - orb.colorMix) + currSecondary[0] * orb.colorMix
          );
          const g = Math.round(
            currPrimary[1] * (1 - orb.colorMix) + currSecondary[1] * orb.colorMix
          );
          const b = Math.round(
            currPrimary[2] * (1 - orb.colorMix) + currSecondary[2] * orb.colorMix
          );

          const alpha = Math.min(
            0.72,
            orb.alpha * cfg.intensity * (0.85 + smoothBass * 0.45)
          );

          const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
          grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha})`);
          grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${alpha * 0.42})`);
          grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(x, y, radius, 0, Math.PI * 2);
          ctx.fill();
        }

        // Subtle obsidian radial vignette for rich legibility & depth
        ctx.globalCompositeOperation = 'source-over';
        const vig = ctx.createRadialGradient(
          width * 0.5,
          height * 0.48,
          minDim * 0.15,
          width * 0.5,
          height * 0.5,
          maxDim * 0.85
        );
        vig.addColorStop(0, 'rgba(6, 7, 13, 0.16)');
        vig.addColorStop(1, 'rgba(4, 5, 10, 0.72)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, width, height);
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div
      className={`pointer-events-none fixed inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className="h-full w-full block"
        style={{ filter: theme === 'liquid-glass' ? 'blur(26px) saturate(125%)' : 'none' }}
      />
      {/* Delicate film grain texture for Apple Music / Overglow tactile polish */}
      <div
        className="absolute inset-0 opacity-[0.035] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
        }}
      />
    </div>
  );
};
