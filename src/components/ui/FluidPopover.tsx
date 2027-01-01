import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { POPOVER_TRANSITION, POPOVER_VARIANTS } from '../../lib/motion';

export interface FluidPopoverProps {
  open: boolean;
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
  origin = 'bottom right',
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
  const variants = POPOVER_VARIANTS(origin, offset);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role={role}
          aria-label={ariaLabel}
          className={className}
          style={{ transformOrigin: origin, ...style }}
          initial={variants.initial}
          animate={variants.animate}
          exit={variants.exit}
          transition={POPOVER_TRANSITION}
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
