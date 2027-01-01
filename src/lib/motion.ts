export const APPLE_EASE = [0.32, 0.72, 0, 1] as const;
export const OVERGLOW_EASE = [0.22, 1, 0.36, 1] as const;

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

export const RIGHT_PANEL_TRANSITION = {
  duration: 0.52,
  ease: OVERGLOW_EASE,
} as const;

export const SIDEBAR_TRANSITION = {
  duration: 0.38,
  ease: OVERGLOW_EASE,
} as const;

export const SPRING_SCRUB_CLICK = {
  type: 'spring',
  stiffness: 520,
  damping: 38,
  mass: 0.8,
} as const;

export const POPOVER_TRANSITION = {
  duration: 0.18,
  ease: OVERGLOW_EASE,
} as const;

export const POPOVER_EXIT_TRANSITION = {
  duration: 0.14,
  ease: OVERGLOW_EASE,
} as const;

export const SUBMENU_TRANSITION = {
  duration: 0.22,
  ease: OVERGLOW_EASE,
} as const;

export const SUBMENU_EXIT_TRANSITION = {
  duration: 0.15,
  ease: OVERGLOW_EASE,
} as const;

export const SELECT_MENU_TRANSITION = {
  duration: 0.18,
  ease: OVERGLOW_EASE,
} as const;

export const SELECT_CHEVRON_TRANSITION = {
  duration: 0.2,
  ease: APPLE_EASE,
} as const;

export function POPOVER_VARIANTS(
  _origin: string,
  offset?: { x?: number; y?: number },
) {
  const x = offset?.x ?? 0;
  const y = offset?.y ?? 8;
  return {
    initial: { opacity: 0, scale: 0.92, x, y },
    animate: {
      opacity: 1,
      scale: 1,
      x: 0,
      y: 0,
      transition: POPOVER_TRANSITION,
    },
    exit: {
      opacity: 0,
      scale: 0.92,
      x,
      y,
      transition: POPOVER_EXIT_TRANSITION,
    },
  } as const;
}

export function SUBMENU_VARIANTS(
  origin = 'right center',
  offset?: { x?: number; y?: number },
  duration?: number,
) {
  const opensRight = origin.includes('left');
  const x = offset?.x ?? (opensRight ? -10 : 10);
  const y = offset?.y ?? 0;
  const clipOrigin = opensRight ? '0% 50%' : '100% 50%';
  const enterTransition =
    duration !== undefined
      ? { duration, ease: OVERGLOW_EASE }
      : SUBMENU_TRANSITION;
  return {
    initial: {
      opacity: 0,
      scale: 0.94,
      x,
      y,
      clipPath: `circle(0% at ${clipOrigin})`,
    },
    animate: {
      opacity: 1,
      scale: 1,
      x: 0,
      y: 0,
      clipPath: `circle(150% at ${clipOrigin})`,
      transition: enterTransition,
    },
    exit: {
      opacity: 0,
      scale: 0.94,
      x,
      y,
      clipPath: `circle(0% at ${clipOrigin})`,
      transition: SUBMENU_EXIT_TRANSITION,
    },
  } as const;
}

export const REDUCED_MOTION_POPOVER_VARIANTS = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.12, ease: APPLE_EASE } },
  exit: { opacity: 0, transition: { duration: 0.1, ease: APPLE_EASE } },
} as const;

export function SELECT_MENU_VARIANTS(placement: 'bottom' | 'top' = 'bottom') {
  const y = placement === 'bottom' ? -4 : 4;
  return {
    initial: { opacity: 0, scaleY: 0.94, y },
    animate: {
      opacity: 1,
      scaleY: 1,
      y: 0,
      transition: SELECT_MENU_TRANSITION,
    },
    exit: {
      opacity: 0,
      scaleY: 0.94,
      y,
      transition: { duration: 0.14, ease: OVERGLOW_EASE },
    },
  } as const;
}

export const HOME_STAGGER_CONTAINER = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.035,
      delayChildren: 0.02,
    },
  },
} as const;

export const HOME_HERO_VARIANTS = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: OVERGLOW_EASE },
  },
} as const;

export const HOME_STATS_VARIANTS = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: OVERGLOW_EASE },
  },
} as const;

export const HOME_SECTION_VARIANTS = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: OVERGLOW_EASE },
  },
} as const;

export const HOME_STAGGER_ITEM = HOME_SECTION_VARIANTS;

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
