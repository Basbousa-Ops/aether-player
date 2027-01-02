import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, type AnimationPlaybackControls } from 'motion/react';
import { computeRubberBand, SPRING_SCRUB_CLICK } from '../../lib/motion';

export interface FluidSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
  onCommit?: (v: number) => void;
  ariaLabel: string;
  className?: string;
  trackClassName?: string;
  fillClassName?: string;
  showThumbOnHover?: boolean;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function snapValue(raw: number, min: number, max: number, step?: number): number {
  const clamped = clamp(raw, min, max);
  if (!step || step <= 0) return clamped;
  const steps = Math.round((clamped - min) / step);
  const snapped = min + steps * step;
  const decimals = (step.toString().split('.')[1] || '').length;
  return clamp(Number(snapped.toFixed(decimals)), min, max);
}

export const FluidSlider: React.FC<FluidSliderProps> = ({
  value,
  min = 0,
  max = 100,
  step,
  onChange,
  onCommit,
  ariaLabel,
  className = '',
  trackClassName = '',
  fillClassName = '',
  showThumbOnHover = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackShellRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const isDraggingRef = useRef(false);
  const hasMovedRef = useRef(false);
  const startXRef = useRef(0);
  const currentFracRef = useRef(0);
  const lastValueRef = useRef(value);
  const overdragRef = useRef(0);
  const fracAnimRef = useRef<AnimationPlaybackControls | null>(null);
  const overdragAnimRef = useRef<AnimationPlaybackControls | null>(null);

  const range = max - min;
  const valueToFrac = useCallback(
    (v: number) => (range > 0 ? clamp((v - min) / range, 0, 1) : 0),
    [min, range],
  );

  const applyVisualFrac = useCallback((frac: number) => {
    const f = clamp(frac, 0, 1);
    currentFracRef.current = f;
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleX(${f})`;
    }
    if (thumbRef.current && containerRef.current) {
      const width = containerRef.current.clientWidth;
      const x = f * width;
      thumbRef.current.style.transform = `translate3d(${x}px, -50%, 0)`;
    }
  }, []);

  const applyOverdrag = useCallback((px: number) => {
    overdragRef.current = px;
    if (trackShellRef.current) {
      trackShellRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
    }
  }, []);

  // Keep visual position synced with external value when not actively dragging
  useLayoutEffect(() => {
    if (isDraggingRef.current) return;
    const targetFrac = valueToFrac(value);
    if (!fracAnimRef.current) {
      applyVisualFrac(targetFrac);
    }
  }, [value, valueToFrac, applyVisualFrac]);

  // Re-sync thumb pixel offset on container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      applyVisualFrac(currentFracRef.current);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [applyVisualFrac]);

  // Cleanup animations on unmount
  useEffect(() => {
    return () => {
      fracAnimRef.current?.stop();
      overdragAnimRef.current?.stop();
    };
  }, []);

  const getPointerMetrics = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return { rawFrac: 0, clampedFrac: 0, width: 200 };
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const rawFrac = (clientX - rect.left) / width;
    return { rawFrac, clampedFrac: clamp(rawFrac, 0, 1), width };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    fracAnimRef.current?.stop();
    fracAnimRef.current = null;
    overdragAnimRef.current?.stop();
    overdragAnimRef.current = null;

    isDraggingRef.current = true;
    hasMovedRef.current = false;
    startXRef.current = e.clientX;
    setIsDragging(true);

    const { rawFrac, clampedFrac, width } = getPointerMetrics(e.clientX);
    const nextVal = snapValue(min + clampedFrac * range, min, max, step);
    const targetFrac = valueToFrac(nextVal);
    lastValueRef.current = nextVal;

    // Smooth click-to-jump spring; immediately cancelled if pointer moves
    const fromFrac = currentFracRef.current;
    if (Math.abs(targetFrac - fromFrac) > 0.002) {
      fracAnimRef.current = animate(fromFrac, targetFrac, {
        ...SPRING_SCRUB_CLICK,
        onUpdate: (latest) => applyVisualFrac(latest),
        onComplete: () => {
          fracAnimRef.current = null;
        },
      });
    } else {
      applyVisualFrac(targetFrac);
    }

    const shift = computeRubberBand(rawFrac, 10, width);
    applyOverdrag(shift);

    onChange(nextVal);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;

    if (!hasMovedRef.current && Math.abs(e.clientX - startXRef.current) > 2) {
      hasMovedRef.current = true;
      if (fracAnimRef.current) {
        fracAnimRef.current.stop();
        fracAnimRef.current = null;
      }
    }

    const { rawFrac, clampedFrac, width } = getPointerMetrics(e.clientX);
    const nextVal = snapValue(min + clampedFrac * range, min, max, step);
    const targetFrac = valueToFrac(nextVal);

    // Zero-lag direct GPU transform update during drag
    if (hasMovedRef.current) {
      applyVisualFrac(targetFrac);
    }

    const shift = computeRubberBand(rawFrac, 10, width);
    applyOverdrag(shift);

    if (nextVal !== lastValueRef.current) {
      lastValueRef.current = nextVal;
      onChange(nextVal);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    isDraggingRef.current = false;
    setIsDragging(false);

    if (overdragRef.current !== 0) {
      overdragAnimRef.current?.stop();
      overdragAnimRef.current = animate(overdragRef.current, 0, {
        ...SPRING_SCRUB_CLICK,
        onUpdate: (latest) => applyOverdrag(latest),
        onComplete: () => {
          overdragAnimRef.current = null;
        },
      });
    }

    onCommit?.(lastValueRef.current);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const delta = step && step > 0 ? step : range / 20 || 1;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + delta;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - delta;
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;

    if (next !== null) {
      e.preventDefault();
      const snapped = snapValue(next, min, max, step);
      const targetFrac = valueToFrac(snapped);
      fracAnimRef.current?.stop();
      fracAnimRef.current = animate(currentFracRef.current, targetFrac, {
        ...SPRING_SCRUB_CLICK,
        onUpdate: (latest) => applyVisualFrac(latest),
        onComplete: () => {
          fracAnimRef.current = null;
        },
      });
      lastValueRef.current = snapped;
      onChange(snapped);
      onCommit?.(snapped);
    }
  };

  const expanded = isHovered || isDragging;
  const thumbVisible = !showThumbOnHover || expanded;

  return (
    <div
      ref={containerRef}
      dir="ltr"
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      data-dragging={isDragging ? 'true' : 'false'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
      onKeyDown={handleKeyDown}
      className={`relative flex h-6 cursor-pointer touch-none select-none items-center outline-none focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:rounded-full ${className}`}
    >
      <div
        ref={trackShellRef}
        className="relative flex w-full items-center"
        style={{ willChange: 'transform' }}
      >
        {/* 8px inner track scaled via GPU scaleY(0.5 -> 1) for 4px -> 8px expansion */}
        <div
          className={`pointer-events-none relative h-2 w-full overflow-hidden rounded-full bg-white/20 ${trackClassName}`}
          style={{
            transform: expanded ? 'scaleY(1)' : 'scaleY(0.5)',
            transformOrigin: 'center center',
            transition: 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)',
            willChange: 'transform',
          }}
        >
          <div
            ref={fillRef}
            className={`h-full w-full rounded-full bg-white ${fillClassName}`}
            style={{
              transformOrigin: 'left center',
              willChange: 'transform',
            }}
          />
        </div>

        {/* GPU-positioned thumb via translate3d */}
        <div
          ref={thumbRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-0 -ml-[6.5px] h-[13px] w-[13px] rounded-full bg-white"
          style={{
            opacity: thumbVisible ? 1 : 0,
            boxShadow: isDragging
              ? '0 0 0 6px rgba(255, 255, 255, 0.22), 0 0 14px rgba(255, 255, 255, 0.55), 0 2px 8px rgba(0, 0, 0, 0.55)'
              : isHovered
                ? '0 0 0 4px rgba(255, 255, 255, 0.14), 0 2px 6px rgba(0, 0, 0, 0.5)'
                : '0 1px 4px rgba(0, 0, 0, 0.48)',
            transition:
              'opacity 160ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 160ms cubic-bezier(0.32, 0.72, 0, 1)',
            willChange: 'transform, opacity',
          }}
        />
      </div>
    </div>
  );
};
