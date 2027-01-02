import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import {
  OVERGLOW_EASE,
  REDUCED_MOTION_POPOVER_VARIANTS,
  SELECT_CHEVRON_TRANSITION,
  SELECT_MENU_VARIANTS,
} from '../../lib/motion';
import { usePlayerStore } from '../../store/playerStore';

export interface FluidSelectOption<T extends string = string> {
  value: T;
  label: string;
  group?: string;
  disabled?: boolean;
}

export interface FluidSelectProps<T extends string = string> {
  value: T;
  options: readonly FluidSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  align?: 'left' | 'right';
  placement?: 'bottom' | 'top';
  size?: 'sm' | 'md';
  className?: string;
  menuClassName?: string;
  prefixIcon?: React.ReactNode;
}

interface MenuCoords {
  top: number;
  left: number;
  minWidth: number;
  placement: 'bottom' | 'top';
}

const MENU_MAX_HEIGHT = 260;
const MENU_GAP = 6;
const VIEWPORT_PADDING = 8;

export function FluidSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = 'Select...',
  disabled = false,
  align = 'left',
  placement = 'bottom',
  size = 'md',
  className = '',
  menuClassName = '',
  prefixIcon,
}: FluidSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();

  const systemReduceMotion = useReducedMotion();
  const prefReduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const reduceMotion = Boolean(systemReduceMotion || prefReduceMotion);

  const selectedIndex = options.findIndex((opt) => opt.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const findNextEnabledIndex = useCallback(
    (start: number, direction: 1 | -1): number => {
      const len = options.length;
      if (len === 0) return -1;
      for (let step = 1; step <= len; step++) {
        const idx = (start + direction * step + len) % len;
        if (!options[idx]?.disabled) return idx;
      }
      return -1;
    },
    [options],
  );

  const computeCoords = useCallback((): MenuCoords | null => {
    const trigger = triggerRef.current;
    if (!trigger) return null;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const spaceBelow = vh - rect.bottom - MENU_GAP - VIEWPORT_PADDING;
    const spaceAbove = rect.top - MENU_GAP - VIEWPORT_PADDING;

    let resolvedPlacement: 'bottom' | 'top' = placement;
    if (placement === 'bottom' && spaceBelow < MENU_MAX_HEIGHT && spaceAbove > spaceBelow) {
      resolvedPlacement = 'top';
    } else if (placement === 'top' && spaceAbove < MENU_MAX_HEIGHT && spaceBelow > spaceAbove) {
      resolvedPlacement = 'bottom';
    }

    const menuWidth = menuRef.current?.offsetWidth ?? Math.max(rect.width, 140);
    const minWidth = Math.max(rect.width, 140);
    const effectiveWidth = Math.max(menuWidth, minWidth);

    let left = align === 'right' ? rect.right - effectiveWidth : rect.left;
    left = Math.max(VIEWPORT_PADDING, Math.min(left, vw - effectiveWidth - VIEWPORT_PADDING));

    const top = resolvedPlacement === 'bottom' ? rect.bottom + MENU_GAP : rect.top - MENU_GAP;

    return {
      top,
      left,
      minWidth,
      placement: resolvedPlacement,
    };
  }, [align, placement]);

  const openMenu = useCallback(() => {
    if (disabled) return;
    const nextCoords = computeCoords();
    if (nextCoords) setCoords(nextCoords);
    const initialIdx =
      selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : findNextEnabledIndex(-1, 1);
    setHighlightedIndex(initialIdx);
    setOpen(true);
  }, [computeCoords, disabled, findNextEnabledIndex, options, selectedIndex]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const commitSelection = useCallback(
    (index: number) => {
      const opt = options[index];
      if (!opt || opt.disabled) return;
      onChange(opt.value);
      closeMenu(true);
    },
    [closeMenu, onChange, options],
  );

  // Recompute coordinates once menu mounts (so actual width is respected for align="right")
  useLayoutEffect(() => {
    if (!open) return;
    const next = computeCoords();
    if (next) setCoords(next);
  }, [open, computeCoords]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!open || highlightedIndex < 0) return;
    const el = optionRefs.current[highlightedIndex];
    el?.scrollIntoView({ block: 'nearest' });
  }, [open, highlightedIndex]);

  // Capture-phase window keydown listener so Escape / Arrows / Enter / Space never leak
  // to global playback shortcuts (playerStore.ts) or parent modals (EqualizerModal.tsx).
  useEffect(() => {
    if (!open) return;

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowDown': {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          setHighlightedIndex((prev) => findNextEnabledIndex(prev, 1));
          break;
        }
        case 'ArrowUp': {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          setHighlightedIndex((prev) =>
            findNextEnabledIndex(prev < 0 ? options.length : prev, -1),
          );
          break;
        }
        case 'Home': {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          setHighlightedIndex(findNextEnabledIndex(-1, 1));
          break;
        }
        case 'End': {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          setHighlightedIndex(findNextEnabledIndex(options.length, -1));
          break;
        }
        case 'Enter':
        case ' ': {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          if (highlightedIndex >= 0) {
            commitSelection(highlightedIndex);
          } else {
            closeMenu(true);
          }
          break;
        }
        case 'Escape': {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          closeMenu(true);
          break;
        }
        case 'Tab': {
          closeMenu(false);
          break;
        }
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown, true);
    };
  }, [open, highlightedIndex, options.length, findNextEnabledIndex, commitSelection, closeMenu]);

  // Click-outside & viewport resize/scroll handling
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      closeMenu(false);
    };

    const handleReposition = (e?: Event) => {
      if (e && e.type === 'scroll' && menuRef.current?.contains(e.target as Node)) {
        return;
      }
      const next = computeCoords();
      if (next) setCoords(next);
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, closeMenu, computeCoords]);

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      openMenu();
    }
  };

  const effectivePlacement = coords?.placement ?? placement;
  const menuVariants = reduceMotion
    ? REDUCED_MOTION_POPOVER_VARIANTS
    : SELECT_MENU_VARIANTS(effectivePlacement, align);

  const sizeClasses =
    size === 'sm'
      ? 'px-2.5 py-1 text-xs gap-1.5'
      : 'px-3 py-1.5 text-[13px] gap-2';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)' }}
        className={`inline-flex items-center justify-between rounded-xl bg-white/[0.06] hover:bg-white/[0.10] border border-white/[0.12] text-white/90 transition-colors duration-150 focus:outline-none focus-visible:ring-1 focus-visible:ring-white/30 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer select-none ${sizeClasses} ${className}`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0 flex-1 text-left">
          {prefixIcon && <span className="shrink-0 text-white/60">{prefixIcon}</span>}
          <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        </span>
        <motion.span
          aria-hidden="true"
          className="shrink-0 text-white/55 inline-flex items-center"
          animate={{ rotate: open ? 180 : 0 }}
          transition={reduceMotion ? { duration: 0 } : SELECT_CHEVRON_TRANSITION}
        >
          <ChevronDown className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        </motion.span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={menuRef}
                id={listboxId}
                role="listbox"
                aria-label={ariaLabel}
                initial={menuVariants.initial}
                animate={menuVariants.animate}
                exit={menuVariants.exit}
                style={{
                  position: 'fixed',
                  top: coords.placement === 'bottom' ? coords.top : undefined,
                  bottom:
                    coords.placement === 'top'
                      ? window.innerHeight - coords.top
                      : undefined,
                  left: coords.left,
                  minWidth: coords.minWidth,
                  transformOrigin:
                    coords.placement === 'bottom'
                      ? align === 'right'
                        ? 'top right'
                        : 'top left'
                      : align === 'right'
                        ? 'bottom right'
                        : 'bottom left',
                  zIndex: 9999,
                }}
                className={`glass-menu shadow-lg rounded-[14px] overflow-hidden ${menuClassName}`}
              >
                <div className="aether-scroll max-h-[260px] overflow-y-auto p-1.5">
                {options.map((opt, idx) => {
                  const prevGroup = idx > 0 ? options[idx - 1]?.group : undefined;
                  const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);
                  const isSelected = opt.value === value;
                  const isHighlighted = idx === highlightedIndex;

                  return (
                    <React.Fragment key={`${opt.group ?? ''}:${opt.value}`}>
                      {showGroupHeader && (
                        <div
                          role="presentation"
                          className="text-[10px] font-bold uppercase tracking-wider text-white/40 px-2.5 pt-2 pb-1 select-none"
                        >
                          {opt.group}
                        </div>
                      )}
                      <motion.button
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        aria-disabled={opt.disabled || undefined}
                        disabled={opt.disabled}
                        initial={reduceMotion ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={
                          reduceMotion
                            ? { duration: 0 }
                            : { duration: 0.12, delay: 0.05 + Math.min(idx * 0.015, 0.1), ease: OVERGLOW_EASE }
                        }
                        onMouseEnter={() => {
                          if (!opt.disabled) setHighlightedIndex(idx);
                        }}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          commitSelection(idx);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors duration-100 select-none ${size === 'sm' ? 'text-xs' : 'text-[13px]'} ${
                          opt.disabled
                            ? 'opacity-40 cursor-not-allowed text-white/50'
                            : isSelected
                              ? 'bg-white/[0.10] text-white font-medium cursor-pointer'
                              : isHighlighted
                                ? 'bg-white/[0.10] text-white cursor-pointer'
                                : 'text-white/80 hover:bg-white/[0.10] hover:text-white cursor-pointer'
                        }`}
                        style={
                          isSelected
                            ? { backgroundColor: 'color-mix(in srgb, var(--aether-accent) 16%, rgba(255,255,255,0.06))' }
                            : undefined
                        }
                      >
                        <span className="truncate">{opt.label}</span>
                        {isSelected && (
                          <Check
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: 'var(--aether-accent)' }}
                          />
                        )}
                      </motion.button>
                    </React.Fragment>
                  );
                })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
