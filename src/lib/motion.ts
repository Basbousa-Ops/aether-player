export const APPLE_EASE = [0.32, 0.72, 0, 1] as const;

export const SPRING_SNAPPY = {
  type: 'spring',
  stiffness: 450,
  damping: 35,
  mass: 1,
} as const;

export const SPRING_TOGGLE = {
  type: 'spring',
  stiffness: 550,
  damping: 32,
  mass: 0.9,
} as const;

export const SPRING_PANEL = {
  type: 'spring',
  duration: 0.32,
  bounce: 0,
} as const;

export const SPRING_SCRUB_CLICK = {
  type: 'spring',
  stiffness: 520,
  damping: 38,
  mass: 0.8,
} as const;

export const POPOVER_TRANSITION = {
  duration: 0.18,
  ease: APPLE_EASE,
} as const;

export function POPOVER_VARIANTS(
  _origin: string,
  offset?: { x?: number; y?: number },
) {
  const x = offset?.x ?? 0;
  const y = offset?.y ?? 4;
  return {
    initial: { opacity: 0, scale: 0.95, x, y, filter: 'blur(2px)' },
    animate: { opacity: 1, scale: 1, x: 0, y: 0, filter: 'blur(0px)' },
    exit: { opacity: 0, scale: 0.95, x, y, filter: 'blur(2px)' },
  } as const;
}

/**
 * Returns a damped horizontal pixel shift (translateX) when a slider pointer
 * drags past 0% (< 0) or 100% (> 1). Returns 0 within [0, 1].
 */
export function computeRubberBand(
  rawFrac: number,
  maxOverdragPx = 10,
  trackWidth = 200,
): number {
  if (rawFrac >= 0 && rawFrac <= 1) return 0;
  const overflowFrac = rawFrac < 0 ? rawFrac : rawFrac - 1;
  const overflowPx = Math.abs(overflowFrac) * Math.max(trackWidth, 1);
  const damped =
    maxOverdragPx * (1 - Math.exp(-overflowPx / (maxOverdragPx * 3.5)));
  return overflowFrac < 0 ? -damped : damped;
}
