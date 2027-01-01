import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  OVERGLOW_EASE,
  POPOVER_VARIANTS,
  REDUCED_MOTION_POPOVER_VARIANTS,
  SUBMENU_VARIANTS,
} from '../../lib/motion';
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
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
