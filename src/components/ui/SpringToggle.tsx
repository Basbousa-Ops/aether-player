import React, { useState } from 'react';
import { motion } from 'motion/react';
import { SPRING_TOGGLE } from '../../lib/motion';

export interface SpringToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}

export const SpringToggle: React.FC<SpringToggleProps> = ({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}) => {
  const [isPressed, setIsPressed] = useState(false);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      data-checked={checked ? 'true' : 'false'}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      onPointerDown={() => {
        if (!disabled) setIsPressed(true);
      }}
      onPointerUp={() => setIsPressed(false)}
      onPointerLeave={() => setIsPressed(false)}
      onPointerCancel={() => setIsPressed(false)}
      className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border p-0.5 disabled:cursor-not-allowed disabled:opacity-45"
      style={{
        background: checked
          ? 'linear-gradient(135deg, var(--aether-accent, #ec4899) 0%, color-mix(in srgb, var(--aether-accent, #ec4899) 72%, #ffffff 28%) 100%)'
          : 'rgba(255, 255, 255, 0.16)',
        borderColor: checked
          ? 'color-mix(in srgb, var(--aether-accent, #ec4899) 60%, rgba(255, 255, 255, 0.45))'
          : 'rgba(255, 255, 255, 0.14)',
        boxShadow: checked
          ? 'inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 0 12px color-mix(in srgb, var(--aether-accent, #ec4899) 35%, transparent)'
          : 'inset 0 1px 2px rgba(0, 0, 0, 0.28)',
        transition:
          'background-color 180ms cubic-bezier(0.32, 0.72, 0, 1), border-color 180ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 180ms cubic-bezier(0.32, 0.72, 0, 1)',
      }}
    >
      <motion.span
        aria-hidden="true"
        className="block h-[18px] w-[18px] rounded-full bg-white"
        style={{
          transformOrigin: checked ? 'right center' : 'left center',
          boxShadow:
            '0 1px 4px rgba(0, 0, 0, 0.38), 0 0 1px rgba(0, 0, 0, 0.25)',
        }}
        animate={{
          x: checked ? 20 : 0,
          scaleX: isPressed ? 1.15 : 1,
        }}
        transition={SPRING_TOGGLE}
      />
    </button>
  );
};
