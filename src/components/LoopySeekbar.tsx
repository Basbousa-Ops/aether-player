import React, { useEffect, useRef, useState } from 'react';
import { Plus, Repeat2, Scissors, Trash2, X } from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { formatSec, formatSecPrecise, formatTime } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { SkipZone } from '../types/aether';

interface LoopySeekbarProps {
  showLoopyControls?: boolean;
  compact?: boolean;
  className?: string;
}

type DragTarget = 'seek' | 'a' | 'b' | null;

export const LoopySeekbar: React.FC<LoopySeekbarProps> = ({
  showLoopyControls = true,
  compact = false,
  className = '',
}) => {
  const storePositionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const loopy = usePlayerStore((s) => s.loopy);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const updateLoopy = usePlayerStore((s) => s.updateLoopy);
  const clearLoopy = usePlayerStore((s) => s.clearLoopy);
  const showToast = usePlayerStore((s) => s.showToast);

  // Ref-driven playback bar glide (0 React re-renders per tick); only integer second updates 1x/sec
  const livePosMsRef = useRef(storePositionMs);
  const durationMsRef = useRef(durationMs);
  durationMsRef.current = durationMs;

  const [displayedSec, setDisplayedSec] = useState(() => Math.floor(storePositionMs / 1000));
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [previewMs, setPreviewMs] = useState<number | null>(null);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const [skipPopoverOpen, setSkipPopoverOpen] = useState(false);

  // Skip zone creation form state
  const [skipStartStr, setSkipStartStr] = useState('0');
  const [skipEndStr, setSkipEndStr] = useState('15');
  const [skipLabel, setSkipLabel] = useState('');

  const trackRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragTarget>(null);
  dragRef.current = dragTarget;

  const applyProgressToDom = (posMs: number, durMs: number) => {
    const frac = durMs > 0 ? Math.max(0, Math.min(1, posMs / durMs)) : 0;
    if (fillRef.current) {
      fillRef.current.style.transform = `scaleX(${frac})`;
    }
    if (thumbRef.current) {
      thumbRef.current.style.left = `${frac * 100}%`;
    }
  };

  useEffect(() => {
    if (dragRef.current === 'seek') return;
    livePosMsRef.current = storePositionMs;
    applyProgressToDom(storePositionMs, durationMs);
    const nextSec = Math.floor(storePositionMs / 1000);
    setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));
  }, [storePositionMs, durationMs]);

  useEffect(() => {
    return audioEngine.subscribeTime((ms) => {
      if (dragRef.current !== 'seek') {
        livePosMsRef.current = ms;
        applyProgressToDom(ms, durationMsRef.current);
        const nextSec = Math.floor(ms / 1000);
        setDisplayedSec((prev) => (prev === nextSec ? prev : nextSec));
      }
    });
  }, []);

  const durationSec = Math.max(0, durationMs / 1000);
  const displayPosMs = previewMs !== null ? previewMs : displayedSec * 1000;
  const activePosForRender = previewMs !== null ? previewMs : livePosMsRef.current;
  const progressFrac =
    durationMs > 0 ? Math.max(0, Math.min(1, activePosForRender / durationMs)) : 0;

  const getFracFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  useEffect(() => {
    if (!dragTarget) return;

    const handleMove = (e: PointerEvent) => {
      const frac = getFracFromClientX(e.clientX);
      if (dragTarget === 'seek') {
        setPreviewMs(frac * durationMs);
      } else if (dragTarget === 'a' && durationSec > 0) {
        const sec = Number((frac * durationSec).toFixed(2));
        void updateLoopy({ start_sec: sec });
      } else if (dragTarget === 'b' && durationSec > 0) {
        const sec = Number((frac * durationSec).toFixed(2));
        void updateLoopy({ end_sec: sec });
      }
    };

    const handleUp = (e: PointerEvent) => {
      const frac = getFracFromClientX(e.clientX);
      if (dragTarget === 'seek') {
        const targetMs = frac * durationMs;
        setPreviewMs(null);
        livePosMsRef.current = targetMs;
        applyProgressToDom(targetMs, durationMs);
        setDisplayedSec(Math.floor(targetMs / 1000));
        seekTo(targetMs);
      }
      setDragTarget(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [dragTarget, durationMs, durationSec, seekTo, updateLoopy]);

  const handleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!currentTrack || durationMs <= 0) return;
    const frac = getFracFromClientX(e.clientX);
    setDragTarget('seek');
    setPreviewMs(frac * durationMs);
  };

  const handleSetA = () => {
    if (!currentTrack) return;
    const sec = Number((livePosMsRef.current / 1000).toFixed(2));
    const hasB = loopy?.end_sec != null && loopy.end_sec > sec + 0.2;
    void updateLoopy({
      start_sec: sec,
      loop_enabled: hasB ? true : loopy?.loop_enabled ?? false,
    });
    showToast(`Loop point A set at ${formatSecPrecise(sec)}`, 'info');
  };

  const handleSetB = () => {
    if (!currentTrack) return;
    const sec = Number((livePosMsRef.current / 1000).toFixed(2));
    const startSec = loopy?.start_sec ?? 0;
    const valid = sec > startSec + 0.2;
    void updateLoopy({
      start_sec: loopy?.start_sec ?? 0,
      end_sec: sec,
      loop_enabled: valid,
    });
    showToast(`Loop point B set at ${formatSecPrecise(sec)}`, 'info');
  };

  const handleToggleLoop = () => {
    if (!currentTrack) return;
    if (loopy?.loop_enabled) {
      void updateLoopy({ loop_enabled: false });
      return;
    }
    const startSec = loopy?.start_sec ?? Math.max(0, livePosMsRef.current / 1000 - 5);
    const endSec =
      loopy?.end_sec ??
      Math.min(durationSec || startSec + 10, startSec + 15);
    if (endSec <= startSec + 0.2) {
      showToast('Set A and B markers at least 0.2s apart first', 'error');
      return;
    }
    void updateLoopy({
      start_sec: Number(startSec.toFixed(2)),
      end_sec: Number(endSec.toFixed(2)),
      loop_enabled: true,
    });
  };

  const openSkipPopover = () => {
    const cur = Math.floor(livePosMsRef.current / 1000);
    setSkipStartStr(String(cur));
    setSkipEndStr(String(Math.min(Math.floor(durationSec || cur + 15), cur + 15)));
    setSkipLabel('');
    setSkipPopoverOpen((v) => !v);
  };

  const handleAddSkipZone = (e: React.FormEvent) => {
    e.preventDefault();
    const s = parseFloat(skipStartStr);
    const en = parseFloat(skipEndStr);
    if (!Number.isFinite(s) || !Number.isFinite(en) || en <= s + 0.2) {
      showToast('Skip zone end must be greater than start', 'error');
      return;
    }
    const zone: SkipZone = {
      id: `sz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      start_sec: Math.max(0, s),
      end_sec: durationSec > 0 ? Math.min(durationSec, en) : en,
      label: skipLabel.trim() || null,
    };
    const existing = loopy?.skip_zones ?? [];
    void updateLoopy({ skip_zones: [...existing, zone] });
    setSkipLabel('');
    showToast(`Added skip zone ${formatSec(zone.start_sec)} – ${formatSec(zone.end_sec)}`, 'success');
  };

  const handleDeleteSkipZone = (id: string) => {
    const next = (loopy?.skip_zones ?? []).filter((z) => z.id !== id);
    void updateLoopy({ skip_zones: next });
  };

  const aPct =
    loopy?.start_sec != null && durationSec > 0
      ? Math.max(0, Math.min(100, (loopy.start_sec / durationSec) * 100))
      : null;
  const bPct =
    loopy?.end_sec != null && durationSec > 0
      ? Math.max(0, Math.min(100, (loopy.end_sec / durationSec) * 100))
      : null;
  const hasLoopBand = aPct !== null && bPct !== null && bPct > aPct;
  const skipZones = loopy?.skip_zones ?? [];

  return (
    <div className={`w-full select-none ${className}`}>
      {/* Timeline Row */}
      <div className="flex items-center gap-2.5">
        <span className="w-10 text-right font-mono text-[11px] tabular-nums text-white/55">
          {formatTime(displayPosMs)}
        </span>

        <div
          ref={trackRef}
          onPointerDown={handleBarPointerDown}
          onPointerMove={(e) => setHoverFrac(getFracFromClientX(e.clientX))}
          onPointerLeave={() => setHoverFrac(null)}
          className="group relative flex h-6 flex-1 cursor-pointer items-center"
        >
          {/* Hover Time Tooltip */}
          {hoverFrac !== null && durationMs > 0 && (
            <div
              className="pointer-events-none absolute -top-7 z-30 -translate-x-1/2 rounded-md border border-white/15 bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-white shadow-lg backdrop-blur-md"
              style={{ left: `${hoverFrac * 100}%` }}
            >
              {formatTime(hoverFrac * durationMs)}
            </div>
          )}

          {/* Base Glass Track */}
          <div className="relative h-1.5 w-full overflow-visible rounded-full bg-white/[0.14] transition-all group-hover:h-2">
            {/* Skip Zone Stripes */}
            {durationSec > 0 &&
              skipZones.map((zone) => {
                const left = Math.max(0, (zone.start_sec / durationSec) * 100);
                const width = Math.max(
                  0.6,
                  ((zone.end_sec - zone.start_sec) / durationSec) * 100
                );
                return (
                  <div
                    key={zone.id}
                    title={`Skip Zone${zone.label ? ` (${zone.label})` : ''}: ${formatSec(zone.start_sec)} – ${formatSec(zone.end_sec)}`}
                    className="skip-zone-stripes pointer-events-none absolute inset-y-0 z-10 rounded-sm border border-rose-400/60"
                    style={{ left: `${left}%`, width: `${width}%` }}
                  />
                );
              })}

            {/* Loopy A-B Region Highlight */}
            {hasLoopBand && (
              <div
                className={`pointer-events-none absolute inset-y-0 z-10 rounded-full transition-opacity ${
                  loopy?.loop_enabled ? 'opacity-100' : 'opacity-45'
                }`}
                style={{
                  left: `${aPct}%`,
                  width: `${bPct - aPct}%`,
                  background:
                    'linear-gradient(90deg, rgba(168,85,247,0.72), rgba(56,189,248,0.72))',
                  boxShadow: loopy?.loop_enabled
                    ? '0 0 12px rgba(139, 92, 246, 0.7)'
                    : 'none',
                }}
              />
            )}

            {/* Playback Fill */}
            <div
              ref={fillRef}
              className="pointer-events-none absolute inset-y-0 left-0 right-0 z-20 rounded-full"
              style={{
                transform: `scaleX(${progressFrac})`,
                transformOrigin: 'left center',
                willChange: 'transform',
                background:
                  'linear-gradient(90deg, var(--aether-accent), var(--aether-secondary))',
                boxShadow:
                  '0 0 10px color-mix(in srgb, var(--aether-accent) 65%, transparent)',
              }}
            />

            {/* Draggable Playhead Thumb */}
            <div
              ref={thumbRef}
              className="pointer-events-none absolute top-1/2 z-30 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.9)] transition-transform duration-150 scale-0 group-hover:scale-100"
              style={{
                left: `${progressFrac * 100}%`,
                transform:
                  dragTarget === 'seek'
                    ? 'translate(-50%, -50%) scale(1.18)'
                    : undefined,
              }}
            />

            {/* Draggable Loopy A Marker */}
            {aPct !== null && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragTarget('a');
                }}
                title={`Drag Loop A (${formatSecPrecise(loopy!.start_sec!)})`}
                className="absolute top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-white/60 bg-violet-500 text-[9px] font-extrabold text-white shadow-[0_0_10px_rgba(139,92,246,0.9)] hover:scale-115 transition-transform cursor-ew-resize"
                style={{ left: `${aPct}%` }}
              >
                A
              </button>
            )}

            {/* Draggable Loopy B Marker */}
            {bPct !== null && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragTarget('b');
                }}
                title={`Drag Loop B (${formatSecPrecise(loopy!.end_sec!)})`}
                className="absolute top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-white/60 bg-cyan-500 text-[9px] font-extrabold text-white shadow-[0_0_10px_rgba(6,182,212,0.9)] hover:scale-115 transition-transform cursor-ew-resize"
                style={{ left: `${bPct}%` }}
              >
                B
              </button>
            )}
          </div>
        </div>

        <span className="w-10 font-mono text-[11px] tabular-nums text-white/55">
          {formatTime(durationMs)}
        </span>
      </div>

      {/* Inline Loopy Loop & Skip Zones Controls */}
      {showLoopyControls && currentTrack && (
        <div className="relative mt-1 flex flex-wrap items-center justify-center gap-1.5 text-[10.5px]">
          <button
            type="button"
            onClick={handleSetA}
            className={`rounded-full border px-2 py-0.5 font-medium transition-all ${
              loopy?.start_sec != null
                ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                : 'border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white'
            }`}
          >
            {loopy?.start_sec != null
              ? `A ${formatSec(loopy.start_sec)}`
              : 'Set A'}
          </button>

          <button
            type="button"
            onClick={handleSetB}
            className={`rounded-full border px-2 py-0.5 font-medium transition-all ${
              loopy?.end_sec != null
                ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                : 'border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white'
            }`}
          >
            {loopy?.end_sec != null ? `B ${formatSec(loopy.end_sec)}` : 'Set B'}
          </button>

          <button
            type="button"
            onClick={handleToggleLoop}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold transition-all ${
              loopy?.loop_enabled
                ? 'border-violet-300/60 bg-gradient-to-r from-violet-500/40 to-cyan-500/40 text-white shadow-[0_0_12px_rgba(139,92,246,0.45)]'
                : 'border-white/10 bg-white/[0.04] text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Repeat2 className="h-3 w-3" />
            <span>{compact ? 'A-B' : 'Loop A-B'}</span>
          </button>

          {(loopy?.start_sec != null || loopy?.end_sec != null) && (
            <button
              type="button"
              onClick={() => void clearLoopy()}
              title="Clear A-B Loop"
              className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-white/50 hover:bg-white/10 hover:text-white transition-all"
            >
              Clear
            </button>
          )}

          {/* Skip Zones Manager Trigger */}
          <button
            type="button"
            onClick={openSkipPopover}
            className={`flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium transition-all ${
              skipZones.length > 0
                ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                : 'border-white/10 bg-white/[0.04] text-white/55 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Scissors className="h-2.5 w-2.5" />
            <span>
              {skipZones.length > 0 ? `Skip (${skipZones.length})` : '+ Skip Zone'}
            </span>
          </button>

          {/* Skip Zones Popover */}
          {skipPopoverOpen && (
            <div className="glass-modal absolute bottom-8 left-1/2 z-50 w-76 -translate-x-1/2 rounded-2xl p-3.5 text-left animate-fade-up">
              <div className="mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                  <Scissors className="h-3.5 w-3.5 text-rose-400" />
                  <span>Skip Zones</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSkipPopoverOpen(false)}
                  className="rounded-md p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Existing skip zones */}
              {skipZones.length > 0 && (
                <div className="mb-3 max-h-28 space-y-1.5 overflow-y-auto aether-scroll">
                  {skipZones.map((zone) => (
                    <div
                      key={zone.id}
                      className="flex items-center justify-between rounded-xl border border-rose-400/25 bg-rose-500/10 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-rose-200">
                          {formatSec(zone.start_sec)} → {formatSec(zone.end_sec)}
                        </span>
                        {zone.label && (
                          <span className="ml-2 text-white/60 truncate">
                            {zone.label}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSkipZone(zone.id)}
                        className="ml-2 text-rose-300/70 hover:text-rose-200"
                        title="Delete skip zone"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Add skip zone form */}
              <form onSubmit={handleAddSkipZone} className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-white/50 mb-0.5">
                      Start (sec)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={skipStartStr}
                      onChange={(e) => setSkipStartStr(e.target.value)}
                      className="glass-input w-full rounded-lg px-2 py-1 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-white/50 mb-0.5">
                      End (sec)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={skipEndStr}
                      onChange={(e) => setSkipEndStr(e.target.value)}
                      className="glass-input w-full rounded-lg px-2 py-1 text-xs text-white"
                    />
                  </div>
                </div>
                <input
                  type="text"
                  value={skipLabel}
                  onChange={(e) => setSkipLabel(e.target.value)}
                  placeholder="Label (e.g. Intro, Skit, Outro)"
                  className="glass-input w-full rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/35"
                />
                <button
                  type="submit"
                  className="accent-glow-btn flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Skip Zone</span>
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
