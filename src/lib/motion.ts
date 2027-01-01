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

export const SPRING_DROPLET = {
  type: 'spring',
  stiffness: 300,
  damping: 26,
  mass: 0.9,
} as const;

function resolveDropletClipOrigin(origin: string): string {
  const x = origin.includes('left')
    ? '10%'
    : origin.includes('right')
      ? '90%'
      : '50%';
  const y = origin.includes('top')
    ? '10%'
    : origin.includes('bottom')
      ? '90%'
      : '50%';
  return `${x} ${y}`;
}

export const RIGHT_PANEL_TRANSITION = {
  duration: 0.3,
  ease: APPLE_EASE,
} as const;

export const SIDEBAR_TRANSITION = {
  duration: 0.3,
  ease: APPLE_EASE,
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

export const DROPLET_CONTENT_VARIANTS = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: 0.16, delay: 0.05, ease: OVERGLOW_EASE },
  },
  exit: {
    opacity: 0,
    transition: { duration: 0.08, ease: APPLE_EASE },
  },
} as const;

export function POPOVER_VARIANTS(
  origin = 'bottom right',
  offset?: { x?: number; y?: number },
) {
  const defaultX = origin.includes('left') ? -8 : origin.includes('right') ? 8 : 0;
  const defaultY = origin.includes('top') ? -8 : origin.includes('bottom') ? 8 : 0;
  const x = offset?.x ?? defaultX;
  const y = offset?.y ?? defaultY;
  const clipOrigin = resolveDropletClipOrigin(origin);
  return {
    initial: {
      opacity: 0,
      scale: 0.72,
      x,
      y,
      clipPath: `circle(6% at ${clipOrigin})`,
    },
    animate: {
      opacity: 1,
      scale: 1,
      x: 0,
      y: 0,
      clipPath: `circle(150% at ${clipOrigin})`,
      transition: SPRING_DROPLET,
      transitionEnd: { clipPath: 'none' },
    },
    exit: {
      opacity: 0,
      scale: 0.72,
      x,
      y,
      clipPath: [`circle(150% at ${clipOrigin})`, `circle(6% at ${clipOrigin})`],
      transition: { duration: 0.2, ease: APPLE_EASE },
    },
  };
}

export function SUBMENU_VARIANTS(
  origin = 'right center',
  offset?: { x?: number; y?: number },
  duration?: number,
) {
  const opensRight = origin.includes('left');
  const enterX = offset?.x ?? (opensRight ? -14 : 14);
  const exitX = offset?.x ?? (opensRight ? -12 : 12);
  const y = offset?.y ?? 0;
  const clipOrigin = resolveDropletClipOrigin(origin);
  const enterTransition =
    duration !== undefined
      ? { duration, ease: OVERGLOW_EASE }
      : SPRING_DROPLET;
  return {
    initial: {
      opacity: 0,
      scale: 0.72,
      x: enterX,
      y,
      clipPath: `circle(6% at ${clipOrigin})`,
    },
    animate: {
      opacity: 1,
      scale: 1,
      x: 0,
      y: 0,
      clipPath: `circle(150% at ${clipOrigin})`,
      transition: enterTransition,
      transitionEnd: { clipPath: 'none' },
    },
    exit: {
      opacity: 0,
      scale: 0.72,
      x: exitX,
      y,
      clipPath: [`circle(150% at ${clipOrigin})`, `circle(6% at ${clipOrigin})`],
      transition: { duration: 0.2, ease: APPLE_EASE },
    },
  };
}

export const REDUCED_MOTION_POPOVER_VARIANTS = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.12, ease: APPLE_EASE } },
  exit: { opacity: 0, transition: { duration: 0.1, ease: APPLE_EASE } },
} as const;

export function SELECT_MENU_VARIANTS(
  placement: 'bottom' | 'top' = 'bottom',
  align: 'left' | 'right' = 'left',
) {
  const clipOrigin =
    placement === 'bottom'
      ? align === 'right'
        ? '90% 10%'
        : '10% 10%'
      : align === 'right'
        ? '90% 90%'
        : '10% 90%';
  return {
    initial: {
      opacity: 0,
      scale: 0.72,
      y: placement === 'bottom' ? -8 : 8,
      clipPath: `circle(6% at ${clipOrigin})`,
    },
    animate: {
      opacity: 1,
      scale: 1,
      y: 0,
      clipPath: `circle(150% at ${clipOrigin})`,
      transition: SPRING_DROPLET,
      transitionEnd: { clipPath: 'none' },
    },
    exit: {
      opacity: 0,
      scale: 0.72,
      y: placement === 'bottom' ? -6 : 6,
      clipPath: [`circle(150% at ${clipOrigin})`, `circle(6% at ${clipOrigin})`],
      transition: { duration: 0.18, ease: APPLE_EASE },
    },
  };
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
