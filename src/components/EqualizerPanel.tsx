import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import {
  audioEngine,
  BASIC_EQ_INDICES,
  EQ_LABELS,
  EQ_PRESETS,
  type AudioFxMode,
} from '../lib/audioEngine';
import { powerManager } from '../lib/powerManager';
import { usePlayerStore } from '../store/playerStore';
import { FluidSelect } from './ui/FluidSelect';

const FX_OPTIONS: { id: AudioFxMode; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'underwater', label: 'Underwater' },
  { id: 'underwater_wave', label: 'Underwater Wave' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'telephone', label: 'Telephone' },
  { id: 'echo', label: 'Echo' },
  { id: 'chorus', label: 'Chorus' },
  { id: 'reverb', label: 'Reverb' },
  { id: '8d', label: '8D sound' },
];

const SVG_W = 600;
const SVG_H = 168;
const PAD_X = 24;
const PAD_Y = 18;

function dbToY(db: number): number {
  const clamped = Math.max(-12, Math.min(12, db));
  const t = (12 - clamped) / 24;
  return PAD_Y + t * (SVG_H - PAD_Y * 2);
}

function yToDb(y: number): number {
  const t = (y - PAD_Y) / (SVG_H - PAD_Y * 2);
  const raw = 12 - t * 24;
  const clamped = Math.max(-12, Math.min(12, raw));
  return Math.round(clamped * 2) / 2;
}

function buildCatmullRomPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = Math.max(
      PAD_Y - 6,
      Math.min(SVG_H - PAD_Y + 6, p1.y + (p2.y - p0.y) / 6)
    );
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.max(
      PAD_Y - 6,
      Math.min(SVG_H - PAD_Y + 6, p2.y - (p3.y - p1.y) / 6)
    );

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export interface EqualizerPanelProps {
  compact?: boolean;
  onClose?: () => void;
}

export const EqualizerPanel: React.FC<EqualizerPanelProps> = ({
  compact = false,
  onClose,
}) => {
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqPreset = usePlayerStore((s) => s.eqPreset);
  const eqBands = usePlayerStore((s) => s.eqBands);
  const eqMode = usePlayerStore((s) => s.eqMode);
  const eqHistory = usePlayerStore((s) => s.eqHistory);
  const eqResponseView = usePlayerStore((s) => s.eqResponseView);
  const autoPreamp = usePlayerStore((s) => s.autoPreamp);
  const audioFx = usePlayerStore((s) => s.audioFx);
  const auto8dSpeed = usePlayerStore((s) => s.auto8dSpeed);
  const customEqPresets = usePlayerStore((s) => s.customEqPresets);
  const audioOutputDeviceId = usePlayerStore((s) => s.audioOutputDeviceId);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const setEqEnabled = usePlayerStore((s) => s.setEqEnabled);
  const setEqBand = usePlayerStore((s) => s.setEqBand);
  const setEqMode = usePlayerStore((s) => s.setEqMode);
  const beginEqEdit = usePlayerStore((s) => s.beginEqEdit);
  const undoEq = usePlayerStore((s) => s.undoEq);
  const setEqResponseView = usePlayerStore((s) => s.setEqResponseView);
  const setAutoPreamp = usePlayerStore((s) => s.setAutoPreamp);
  const setAudioFx = usePlayerStore((s) => s.setAudioFx);
  const setAuto8dSpeed = usePlayerStore((s) => s.setAuto8dSpeed);
  const applyEqPreset = usePlayerStore((s) => s.applyEqPreset);
  const saveCustomEqPreset = usePlayerStore((s) => s.saveCustomEqPreset);
  const deleteCustomEqPreset = usePlayerStore((s) => s.deleteCustomEqPreset);
  const applyCustomEqPreset = usePlayerStore((s) => s.applyCustomEqPreset);
  const showToast = usePlayerStore((s) => s.showToast);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragBandIdx, setDragBandIdx] = useState<number | null>(null);
  const [focusedBandIdx, setFocusedBandIdx] = useState<number | null>(null);
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [presetNameInput, setPresetNameInput] = useState('');
  const [outputDevices, setOutputDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    const refreshDevices = () => {
      void navigator.mediaDevices
        .enumerateDevices()
        .then((devs) => setOutputDevices(devs.filter((d) => d.kind === 'audiooutput')))
        .catch(() => {});
    };
    refreshDevices();
    navigator.mediaDevices.addEventListener?.('devicechange', refreshDevices);
    return () => {
      navigator.mediaDevices.removeEventListener?.('devicechange', refreshDevices);
    };
  }, []);

  const activeDeviceLabel = useMemo(() => {
    if (!audioOutputDeviceId || audioOutputDeviceId === 'default') {
      const def = outputDevices.find((d) => d.deviceId === 'default');
      return def?.label || 'Default Output';
    }
    const found = outputDevices.find((d) => d.deviceId === audioOutputDeviceId);
    return found?.label || 'Default Output';
  }, [audioOutputDeviceId, outputDevices]);

  const activeIndices = useMemo<number[]>(() => {
    if (eqMode === 'basic') return [...BASIC_EQ_INDICES];
    return EQ_LABELS.map((_, i) => i);
  }, [eqMode]);

  const splinePoints = useMemo(() => {
    const count = activeIndices.length;
    return activeIndices.map((bandIdx, i) => {
      const x =
        count === 1 ? SVG_W / 2 : PAD_X + (i / (count - 1)) * (SVG_W - PAD_X * 2);
      const y = dbToY(eqBands[bandIdx] ?? 0);
      return { bandIdx, x, y, db: eqBands[bandIdx] ?? 0 };
    });
  }, [activeIndices, eqBands]);

  const splinePath = useMemo(() => buildCatmullRomPath(splinePoints), [splinePoints]);

  const areaPath = useMemo(() => {
    if (!splinePath || splinePoints.length < 2) return '';
    const first = splinePoints[0];
    const last = splinePoints[splinePoints.length - 1];
    const zeroY = dbToY(0);
    return `${splinePath} L ${last.x.toFixed(1)} ${zeroY.toFixed(1)} L ${first.x.toFixed(1)} ${zeroY.toFixed(1)} Z`;
  }, [splinePath, splinePoints]);

  const preampCutDb = useMemo(() => {
    if (!eqEnabled || !autoPreamp) return 0;
    return Math.max(0, ...eqBands);
  }, [eqEnabled, autoPreamp, eqBands]);

  const isCustomPresetSelected = useMemo(
    () => customEqPresets.some((p) => p.name === eqPreset),
    [customEqPresets, eqPreset]
  );

  // Live Canvas FFT Spectrum (renders actively when eqResponseView === 'spectrum')
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let wakeMeasureRaf: number | null = null;
    const barCount = 44;
    const smooth = new Float32Array(barCount);

    const resize = () => {
      if (powerManager.isSleeping()) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      canvas.width = Math.max(240, Math.floor(rect.width * dpr));
      canvas.height = Math.max(100, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    if (!powerManager.isSleeping()) {
      resize();
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      if (powerManager.isSleeping() || canvas.width === 0 || canvas.height === 0) return;
      const w = canvas.clientWidth || 560;
      const h = canvas.clientHeight || 168;
      ctx.clearRect(0, 0, w, h);

      if (eqResponseView !== 'spectrum') return;

      const spec = isPlaying
        ? audioEngine.getSpectrum(barCount)
        : new Array<number>(barCount).fill(0);
      const gap = 3;
      const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

      const grad = ctx.createLinearGradient(0, h, w, 0);
      grad.addColorStop(0, `${accentColor}aa`);
      grad.addColorStop(1, `${secondaryColor}aa`);

      for (let i = 0; i < barCount; i++) {
        const target = isPlaying ? Math.max(0.03, spec[i] ?? 0) : 0.04;
        smooth[i] = isPlaying ? smooth[i] + (target - smooth[i]) * 0.3 : 0.04;
        const barH = Math.max(3, smooth[i] * (h - 14));
        const x = i * (barW + gap);
        const y = h - barH;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, [3, 3, 1, 1]);
        ctx.fill();
      }
    };

    const render = () => {
      rafId = null;
      if (eqResponseView !== 'spectrum' || !isPlaying || powerManager.isSleeping()) return;
      drawFrame();
      rafId = window.requestAnimationFrame(render);
    };

    if (!powerManager.isSleeping()) {
      drawFrame();
      if (eqResponseView === 'spectrum' && isPlaying) {
        rafId = window.requestAnimationFrame(render);
      }
    }

    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (wakeMeasureRaf !== null) {
          window.cancelAnimationFrame(wakeMeasureRaf);
          wakeMeasureRaf = null;
        }
        canvas.width = 0;
        canvas.height = 0;
      } else {
        if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
        wakeMeasureRaf = window.requestAnimationFrame(() => {
          wakeMeasureRaf = null;
          if (powerManager.isSleeping()) return;
          resize();
          drawFrame();
          if (eqResponseView === 'spectrum' && isPlaying && rafId === null) {
            rafId = window.requestAnimationFrame(render);
          }
        });
      }
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
      window.removeEventListener('resize', resize);
      unsubPower();
    };
  }, [eqResponseView, isPlaying, accentColor, secondaryColor]);

  const updateBandFromPointer = (clientY: number, bandIdx: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.height <= 0) return;
    const svgY = ((clientY - rect.top) / rect.height) * SVG_H;
    const nextDb = yToDb(svgY);
    if (!eqEnabled) setEqEnabled(true);
    setEqBand(bandIdx, nextDb);
  };

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * SVG_W;
    let nearest = splinePoints[0];
    let bestDist = Infinity;
    for (const pt of splinePoints) {
      const d = Math.abs(pt.x - svgX);
      if (d < bestDist) {
        bestDist = d;
        nearest = pt;
      }
    }
    if (!nearest) return;

    // Push undo snapshot ONCE on pointerdown — never per pointermove
    beginEqEdit();
    svg.setPointerCapture(e.pointerId);
    setDragBandIdx(nearest.bandIdx);
    updateBandFromPointer(e.clientY, nearest.bandIdx);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragBandIdx === null) return;
    updateBandFromPointer(e.clientY, dragBandIdx);
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragBandIdx === null) return;
    try {
      svgRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if capture already released
    }
    setDragBandIdx(null);
  };

  const handleNodeKeyDown = (
    e: React.KeyboardEvent<SVGGElement>,
    bandIdx: number,
    currentDb: number
  ) => {
    const step = e.shiftKey ? 1 : 0.5;
    let nextDb: number | null = null;

    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      nextDb = Math.min(12, Math.round((currentDb + step) * 2) / 2);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      nextDb = Math.max(-12, Math.round((currentDb - step) * 2) / 2);
    } else if (e.key === '0' || e.key === 'Backspace' || e.key === 'Delete') {
      nextDb = 0;
    }

    if (nextDb !== null) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) {
        beginEqEdit();
      }
      if (!eqEnabled) setEqEnabled(true);
      setEqBand(bandIdx, nextDb);
    }
  };

  const handlePresetSelect = (value: string) => {
    if (value in EQ_PRESETS) {
      applyEqPreset(value);
      return;
    }
    const custom = customEqPresets.find((p) => p.name === value);
    if (custom) {
      applyCustomEqPreset(custom);
    }
  };

  const handleSaveCustomPreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetNameInput.trim();
    if (!trimmed) return;
    await saveCustomEqPreset(trimmed);
    setPresetNameInput('');
    setShowSaveInput(false);
  };

  const handleReset = () => {
    beginEqEdit();
    applyEqPreset('Flat');
  };

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {/* Top Bar: Title + Active Output Device Badge + Basic/Pro + On/Off */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-500/20 text-orange-300 border border-orange-400/25">
            <Sliders className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-white">
                {eqMode === 'basic' ? '6-Band Basic' : '12-Band Pro'} Equalizer
              </h2>
              <span
                className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-white/75 max-w-[220px]"
                title={activeDeviceLabel}
              >
                <Volume2 className="h-3 w-3 shrink-0 text-[var(--aether-accent)]" />
                <span className="truncate">{activeDeviceLabel}</span>
              </span>
            </div>
            {!compact && (
              <p className="text-[11px] text-white/50">
                Catmull-Rom parametric EQ · Arrow keys fine-adjust focused nodes
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Basic | Pro Segmented Toggle */}
          <div className="flex items-center rounded-full border border-white/10 bg-white/[0.05] p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setEqMode('basic')}
              className={`rounded-full px-2.5 py-1 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                eqMode === 'basic'
                  ? 'bg-white text-black shadow'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              Basic
            </button>
            <button
              type="button"
              onClick={() => setEqMode('pro')}
              className={`rounded-full px-2.5 py-1 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                eqMode === 'pro'
                  ? 'bg-white text-black shadow'
                  : 'text-white/65 hover:text-white'
              }`}
            >
              Pro
            </button>
          </div>

          {/* On / Off Toggle */}
          <button
            type="button"
            onClick={() => setEqEnabled(!eqEnabled)}
            className={`flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              eqEnabled
                ? 'border-[var(--aether-accent)]/50 bg-[var(--aether-accent)]/20 text-white'
                : 'border-white/12 bg-white/[0.05] text-white/60 hover:text-white'
            }`}
            aria-label="Toggle Equalizer"
          >
            <span>{eqEnabled ? 'On' : 'Off'}</span>
            <span
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                eqEnabled ? 'bg-[var(--aether-accent)]' : 'bg-white/20'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full bg-white shadow transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  eqEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-white/55 hover:bg-white/10 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
              aria-label="Close Equalizer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Controls Toolbar: Preset Dropdown + Save + Delete + Undo + Reset + Response/Spectrum */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <FluidSelect
            value={eqPreset}
            options={[
              ...(eqPreset === 'Custom' ? [{ value: 'Custom', label: 'Custom' }] : []),
              ...Object.keys(EQ_PRESETS).map((name) => ({
                value: name,
                label: name,
                group: 'Built-in Presets',
              })),
              ...customEqPresets.map((p) => ({
                value: p.name,
                label: p.name,
                group: 'Custom Presets',
              })),
            ]}
            onChange={handlePresetSelect}
            ariaLabel="Equalizer Preset"
            size="sm"
            className="max-w-[170px] font-semibold"
          />

          <button
            type="button"
            onClick={() => setShowSaveInput((v) => !v)}
            title="Save custom EQ preset"
            className="glass-pill flex h-7 w-7 items-center justify-center rounded-lg text-white/80 hover:text-white"
            aria-label="Save custom preset"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          {isCustomPresetSelected && (
            <button
              type="button"
              onClick={() => void deleteCustomEqPreset(eqPreset)}
              title={`Delete "${eqPreset}"`}
              className="glass-pill flex h-7 w-7 items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/20 hover:text-rose-200"
              aria-label={`Delete custom preset ${eqPreset}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          {showSaveInput && (
            <form onSubmit={handleSaveCustomPreset} className="flex items-center gap-1">
              <input
                type="text"
                autoFocus
                value={presetNameInput}
                onChange={(e) => setPresetNameInput(e.target.value)}
                placeholder="Preset name..."
                maxLength={32}
                className="glass-input w-32 rounded-lg px-2 py-1 text-xs text-white placeholder:text-white/35"
              />
              <button
                type="submit"
                disabled={!presetNameInput.trim()}
                className="rounded-lg bg-[var(--aether-accent)] px-2 py-1 text-xs font-bold text-[#0e0c16] disabled:opacity-40"
                aria-label="Confirm save preset"
              >
                <Check className="h-3.5 w-3.5" />
              </button>
            </form>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Undo */}
          <button
            type="button"
            disabled={eqHistory.length === 0}
            onClick={undoEq}
            title="Undo last EQ edit"
            className="glass-pill flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white/80 hover:text-white disabled:opacity-35 disabled:pointer-events-none"
          >
            <Undo2 className="h-3 w-3" />
            Undo
          </button>

          {/* Reset */}
          <button
            type="button"
            onClick={handleReset}
            title="Reset all bands to Flat (0 dB)"
            className="glass-pill flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white/80 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>

          {/* Response | Spectrum Toggle */}
          <div className="flex items-center rounded-full border border-white/10 bg-black/25 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setEqResponseView('response')}
              className={`rounded-full px-2.5 py-0.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                eqResponseView === 'response'
                  ? 'bg-white text-black shadow'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              Response
            </button>
            <button
              type="button"
              onClick={() => setEqResponseView('spectrum')}
              className={`rounded-full px-2.5 py-0.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                eqResponseView === 'spectrum'
                  ? 'bg-white text-black shadow'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              Spectrum
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Catmull-Rom Spline + Live Spectrum Canvas */}
      <div className="relative h-44 w-full overflow-hidden rounded-2xl border border-white/10 bg-black/40 select-none">
        <canvas
          ref={canvasRef}
          className={`pointer-events-none absolute inset-0 block h-full w-full transition-opacity duration-200 ${
            eqResponseView === 'spectrum' ? 'opacity-90' : 'opacity-0'
          }`}
        />

        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          preserveAspectRatio="none"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
          className={`absolute inset-0 h-full w-full cursor-crosshair touch-none transition-opacity ${
            eqEnabled ? 'opacity-100' : 'opacity-45'
          }`}
        >
          <defs>
            <linearGradient id="aether-eq-panel-stroke" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={accentColor} />
              <stop offset="100%" stopColor={secondaryColor} />
            </linearGradient>
            <linearGradient id="aether-eq-panel-fill" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={secondaryColor} stopOpacity="0.03" />
            </linearGradient>
          </defs>

          {/* Horizontal dB Grid Lines */}
          {[-12, -6, 0, 6, 12].map((db) => {
            const y = dbToY(db);
            return (
              <line
                key={db}
                x1={0}
                y1={y}
                x2={SVG_W}
                y2={y}
                stroke={db === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)'}
                strokeWidth={db === 0 ? 1.2 : 1}
                strokeDasharray={db === 0 ? undefined : '4 4'}
              />
            );
          })}

          {/* Spline Fill & Curve */}
          {areaPath && (
            <path
              d={areaPath}
              fill="url(#aether-eq-panel-fill)"
              opacity={eqResponseView === 'spectrum' ? 0.35 : 1}
            />
          )}
          {splinePath && (
            <path
              d={splinePath}
              fill="none"
              stroke="url(#aether-eq-panel-stroke)"
              strokeWidth={eqResponseView === 'spectrum' ? 2 : 2.75}
              strokeOpacity={eqResponseView === 'spectrum' ? 0.72 : 1}
              strokeLinecap="round"
            />
          )}

          {/* Focusable & Draggable Control Nodes */}
          {splinePoints.map((pt) => {
            const isDragging = dragBandIdx === pt.bandIdx;
            const isFocused = focusedBandIdx === pt.bandIdx;
            const freqLabel = EQ_LABELS[pt.bandIdx];
            return (
              <g
                key={pt.bandIdx}
                data-eq-node="true"
                role="slider"
                tabIndex={0}
                aria-label={`${freqLabel}${freqLabel.includes('k') ? '' : 'Hz'} equalizer band`}
                aria-valuemin={-12}
                aria-valuemax={12}
                aria-valuenow={pt.db}
                onFocus={() => setFocusedBandIdx(pt.bandIdx)}
                onBlur={() =>
                  setFocusedBandIdx((prev) => (prev === pt.bandIdx ? null : prev))
                }
                onKeyDown={(e) => handleNodeKeyDown(e, pt.bandIdx, pt.db)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  beginEqEdit();
                  setEqBand(pt.bandIdx, 0);
                }}
                className="cursor-grab outline-none focus:outline-none"
              >
                {/* Invisible wider hit target */}
                <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
                {isFocused && (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={11}
                    fill="none"
                    stroke="#ffffff"
                    strokeOpacity={0.6}
                    strokeWidth={1.5}
                  />
                )}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isDragging ? 8 : isFocused ? 7 : 5.5}
                  fill="#ffffff"
                  stroke={accentColor}
                  strokeWidth={isDragging || isFocused ? 3 : 2}
                />
              </g>
            );
          })}
        </svg>

        <div className="pointer-events-none absolute left-2 top-1.5 font-mono text-[9px] text-white/40">
          +12 dB
        </div>
        <div className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-mono text-[9px] text-white/45">
          0 dB
        </div>
        <div className="pointer-events-none absolute left-2 bottom-1.5 font-mono text-[9px] text-white/40">
          -12 dB
        </div>
        <div className="pointer-events-none absolute right-2.5 top-1.5 text-[10px] text-white/45">
          Drag or focus &amp; arrow keys · Double-click to zero
        </div>
      </div>

      {/* Vertical Band Sliders */}
      <div
        className={`grid gap-1 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3 py-3.5 transition-opacity ${
          eqMode === 'basic' ? 'grid-cols-6' : 'grid-cols-6 sm:grid-cols-12'
        } ${eqEnabled ? 'opacity-100' : 'opacity-45'}`}
      >
        {activeIndices.map((idx) => {
          const label = EQ_LABELS[idx];
          const val = eqBands[idx] ?? 0;
          return (
            <div key={label} className="flex flex-col items-center gap-1 select-none">
              <span className="font-mono text-[10px] font-semibold text-white/75">
                {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
              </span>

              <div className="relative flex h-24 w-7 items-center justify-center">
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={val}
                  onPointerDown={() => beginEqEdit()}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'ArrowUp' ||
                      e.key === 'ArrowDown' ||
                      e.key === 'ArrowLeft' ||
                      e.key === 'ArrowRight'
                    ) {
                      e.stopPropagation();
                      if (!e.repeat) beginEqEdit();
                    }
                  }}
                  onDoubleClick={() => {
                    beginEqEdit();
                    setEqBand(idx, 0);
                  }}
                  onChange={(e) => setEqBand(idx, parseFloat(e.target.value))}
                  aria-label={`${label}${label.includes('k') ? '' : 'Hz'} band`}
                  className="glass-range w-20 -rotate-90"
                />
              </div>

              <span className="text-[10px] font-semibold text-white/55">
                {label}
                {label.includes('k') ? '' : 'Hz'}
              </span>
            </div>
          );
        })}
      </div>

      {/* Bottom DSP Row: Auto Preamp + Effect Dropdown */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Auto Preamp */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck
              className={`h-4 w-4 shrink-0 ${
                autoPreamp ? 'text-emerald-300' : 'text-white/45'
              }`}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-white">Auto preamp</span>
                <span className="font-mono text-[11px] font-semibold text-emerald-300">
                  {autoPreamp ? `-${preampCutDb.toFixed(1)} dB` : '0.0 dB'}
                </span>
              </div>
              <div className="text-[11px] text-white/50 truncate">
                Prevents digital clipping on boosted bands
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setAutoPreamp(!autoPreamp)}
            aria-label="Toggle Auto preamp"
            className={`h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              autoPreamp ? 'bg-emerald-500' : 'bg-white/15'
            }`}
          >
            <div
              className={`h-5 w-5 rounded-full bg-white transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                autoPreamp ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Effect Dropdown */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--aether-secondary)]" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-white">Effect</div>
              <div className="text-[11px] text-white/50 truncate">
                Real-time Web Audio spatial &amp; filter DSP
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {audioFx === '8d' && (
              <button
                type="button"
                onClick={() => setAuto8dSpeed(!auto8dSpeed)}
                title="Modulate 8D pan speed with bass energy"
                className={`rounded-full border px-2 py-1 text-[10px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  auto8dSpeed
                    ? 'border-[var(--aether-accent)]/60 bg-[var(--aether-accent)]/20 text-white'
                    : 'border-white/12 bg-white/[0.05] text-white/60 hover:text-white'
                }`}
              >
                Auto 8D
              </button>
            )}
            <FluidSelect<AudioFxMode>
              value={audioFx}
              options={FX_OPTIONS.map((fx) => ({ value: fx.id, label: fx.label }))}
              onChange={(mode) => {
                setAudioFx(mode);
                const opt = FX_OPTIONS.find((o) => o.id === mode);
                showToast(
                  mode === 'none'
                    ? 'Audio FX disabled'
                    : `Audio FX: ${opt?.label || mode}`,
                  'info'
                );
              }}
              ariaLabel="Audio Effect"
              size="sm"
              placement="top"
              align="right"
              className="font-semibold"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
