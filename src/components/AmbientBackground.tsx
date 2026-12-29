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
 * Rich multi-orb Overglow ambient color bloom using pure GPU-composited static CSS radial gradients.
 * Zero <canvas>, zero requestAnimationFrame, zero SVG filters — 0.0% idle CPU while making
 * frosted Liquid Glass backdrop-filter panels shine gorgeously!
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
  const mr = Math.round(ar * 0.55 + sr * 0.45);
  const mg = Math.round(ag * 0.55 + sg * 0.45);
  const mb = Math.round(ab * 0.55 + sb * 0.45);

  const boost = Math.min(1.4, Math.max(0.75, intensity));

  const backgroundImage =
    theme === 'classic'
      ? `radial-gradient(ellipse 80% 48% at 50% -10%, rgba(${ar}, ${ag}, ${ab}, ${(0.20 * boost).toFixed(3)}), transparent 70%)`
      : [
          `radial-gradient(circle at 16% 16%, rgba(${ar}, ${ag}, ${ab}, ${(0.52 * boost).toFixed(3)}) 0%, rgba(${ar}, ${ag}, ${ab}, ${(0.22 * boost).toFixed(3)}) 32%, transparent 62%)`,
          `radial-gradient(circle at 84% 20%, rgba(${sr}, ${sg}, ${sb}, ${(0.44 * boost).toFixed(3)}) 0%, rgba(${sr}, ${sg}, ${sb}, ${(0.18 * boost).toFixed(3)}) 34%, transparent 64%)`,
          `radial-gradient(circle at 48% 82%, rgba(${mr}, ${mg}, ${mb}, ${(0.40 * boost).toFixed(3)}) 0%, rgba(${mr}, ${mg}, ${mb}, ${(0.14 * boost).toFixed(3)}) 36%, transparent 64%)`,
          `radial-gradient(circle at 88% 84%, rgba(${ar}, ${ag}, ${ab}, ${(0.30 * boost).toFixed(3)}) 0%, transparent 52%)`,
          `radial-gradient(circle at 12% 76%, rgba(${sr}, ${sg}, ${sb}, ${(0.26 * boost).toFixed(3)}) 0%, transparent 50%)`,
          `radial-gradient(circle at 50% 48%, rgba(6, 7, 14, 0.06) 0%, rgba(4, 5, 11, 0.54) 100%)`,
        ].join(', ');

  return (
    <div
      className={`pointer-events-none fixed inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
      style={{
        backgroundColor: theme === 'classic' ? '#0b0c12' : '#070811',
        backgroundImage,
        transition: 'background 1.2s ease, opacity 0.9s ease',
      }}
    />
  );
};
