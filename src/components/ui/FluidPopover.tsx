import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  DROPLET_CONTENT_VARIANTS,
  OVERGLOW_EASE,
  POPOVER_VARIANTS,
  REDUCED_MOTION_POPOVER_VARIANTS,
  SUBMENU_VARIANTS,
} from '../../lib/motion';

const INNER_LAYOUT_TOKEN_RE =
  /^(flex|flex-col|flex-row|grid|items-|justify-|gap-|space-y-|space-x-)/;

function extractInnerLayoutClass(className: string): string | undefined {
  if (!className) return undefined;
  const tokens = className.split(/\s+/).filter((t) => INNER_LAYOUT_TOKEN_RE.test(t));
  if (tokens.length === 0) return undefined;
  if (tokens.includes('flex')) {
    tokens.push('flex-1', 'min-h-0', 'min-w-0');
  }
  return tokens.join(' ');
}
import { usePlayerStore } from '../../store/playerStore';

export interface FluidPopoverProps {
  open: boolean;
  variant?: 'default' | 'submenu' | 'iris';
  duration?: number;
  origin?: string;
  offset?: { x?: number; y?: number };
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
  onMouseEnter?: React.MouseEventHandler<HTMLDivElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  role?: string;
  ariaLabel?: string;
}

export const FluidPopover: React.FC<FluidPopoverProps> = ({
  open,
  variant = 'default',
  duration,
  origin,
  offset,
  className = '',
  style,
  children,
  onMouseEnter,
  onMouseLeave,
  onClick,
  role,
  ariaLabel,
}) => {
  const systemReduceMotion = useReducedMotion();
  const prefReduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const reduceMotion = Boolean(systemReduceMotion || prefReduceMotion);

  const isSubmenuVariant = variant === 'submenu' || variant === 'iris';
  const resolvedOrigin =
    origin ?? (isSubmenuVariant ? 'right center' : 'bottom right');

  const resolvedDuration =
    duration ?? (variant === 'iris' ? 0.32 : undefined);

  const baseVariants = reduceMotion
    ? REDUCED_MOTION_POPOVER_VARIANTS
    : isSubmenuVariant
      ? SUBMENU_VARIANTS(resolvedOrigin, offset, resolvedDuration)
      : POPOVER_VARIANTS(resolvedOrigin, offset);

  const variants =
    !reduceMotion && resolvedDuration !== undefined
      ? {
          ...baseVariants,
          animate: {
            ...baseVariants.animate,
            transition: {
              duration: resolvedDuration,
              ease: OVERGLOW_EASE,
            },
          },
        }
      : baseVariants;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role={role}
          aria-label={ariaLabel}
          className={className}
          style={{ transformOrigin: resolvedOrigin, ...style }}
          initial={variants.initial}
          animate={variants.animate}
          exit={variants.exit}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          onClick={onClick}
        >
          {reduceMotion ? (
            children
          ) : (
            <motion.div
              className={extractInnerLayoutClass(className)}
              initial={DROPLET_CONTENT_VARIANTS.initial}
              animate={DROPLET_CONTENT_VARIANTS.animate}
              exit={DROPLET_CONTENT_VARIANTS.exit}
            >
              {children}
            </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
