import React from 'react';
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

/**
 * Pure GPU-composited static CSS radial-gradient Overglow ambient backdrop.
 * Zero <canvas>, zero requestAnimationFrame, zero SVG noise filter — 0.0% idle & playback CPU!
 */
export const AmbientBackground: React.FC<AmbientBackgroundProps> = ({
  accentOverride,
  secondaryOverride,
  themeOverride,
  intensity = 1,
  className = '',
}) => {
  const storeAccent = usePlayerStore((s) => s.accentColor);
  const storeSecondary = usePlayerStore((s) => s.secondaryColor);
  const storeTheme = usePlayerStore((s) => s.interfaceTheme);

  const accent = accentOverride ?? storeAccent;
  const secondary = secondaryOverride ?? storeSecondary;
  const theme = themeOverride ?? storeTheme;

  const [ar, ag, ab] = hexToRgb(accent);
  const [sr, sg, sb] = hexToRgb(secondary);

  const boost = Math.min(1.45, Math.max(0.7, intensity));

  const backgroundImage =
    theme === 'classic'
      ? `radial-gradient(ellipse 80% 45% at 50% -10%, rgba(${ar}, ${ag}, ${ab}, ${(0.18 * boost).toFixed(3)}), transparent 70%)`
      : [
          `radial-gradient(circle at 18% 18%, rgba(${ar}, ${ag}, ${ab}, ${(0.34 * boost).toFixed(3)}) 0%, rgba(${ar}, ${ag}, ${ab}, ${(0.12 * boost).toFixed(3)}) 34%, transparent 64%)`,
          `radial-gradient(circle at 82% 24%, rgba(${sr}, ${sg}, ${sb}, ${(0.28 * boost).toFixed(3)}) 0%, rgba(${sr}, ${sg}, ${sb}, ${(0.09 * boost).toFixed(3)}) 32%, transparent 62%)`,
          `radial-gradient(circle at 52% 86%, rgba(${Math.round((ar + sr) / 2)}, ${Math.round((ag + sg) / 2)}, ${Math.round((ab + sb) / 2)}, ${(0.24 * boost).toFixed(3)}) 0%, transparent 60%)`,
          `radial-gradient(circle at 86% 84%, rgba(${ar}, ${ag}, ${ab}, ${(0.16 * boost).toFixed(3)}) 0%, transparent 52%)`,
          `radial-gradient(circle at 50% 48%, rgba(6, 7, 13, 0.08) 0%, rgba(4, 5, 10, 0.62) 100%)`,
        ].join(', ');

  return (
    <div
      className={`pointer-events-none fixed inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
      style={{
        backgroundColor: theme === 'classic' ? '#0b0c12' : '#07080f',
        backgroundImage,
        transition: 'background 1.2s ease, opacity 0.8s ease',
      }}
    />
  );
};
