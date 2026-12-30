import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, RotateCcw, ShieldCheck, Sliders, Sparkles, Trash2, X } from 'lucide-react';
import {
  audioEngine,
  BASIC_EQ_INDICES,
  EQ_LABELS,
  EQ_PRESETS,
  type AudioFxMode,
} from '../lib/audioEngine';
import { usePlayerStore } from '../store/playerStore';

const FX_OPTIONS: { id: AudioFxMode; label: string }[] = [
  { id: 'none', label: 'Off' },
  { id: '8d', label: '8D Audio' },
  { id: 'underwater', label: 'Underwater' },
  { id: 'underwater_wave', label: 'Underwater Wave' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'telephone', label: 'Telephone' },
  { id: 'echo', label: 'Echo' },
  { id: 'chorus', label: 'Chorus' },
  { id: 'reverb', label: 'Reverb' },
];

const SVG_W = 600;
const SVG_H = 160;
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
    const cp1y = Math.max(PAD_Y - 6, Math.min(SVG_H - PAD_Y + 6, p1.y + (p2.y - p0.y) / 6));
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = Math.max(PAD_Y - 6, Math.min(SVG_H - PAD_Y + 6, p2.y - (p3.y - p1.y) / 6));

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const EqualizerModal: React.FC = () => {
  const eqOpen = usePlayerStore((s) => s.eqOpen);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqPreset = usePlayerStore((s) => s.eqPreset);
  const eqBands = usePlayerStore((s) => s.eqBands);
  const eqMode = usePlayerStore((s) => s.eqMode);
  const autoPreamp = usePlayerStore((s) => s.autoPreamp);
  const audioFx = usePlayerStore((s) => s.audioFx);
  const auto8dSpeed = usePlayerStore((s) => s.auto8dSpeed);
  const customEqPresets = usePlayerStore((s) => s.customEqPresets);
  const crossfadeSec = usePlayerStore((s) => s.crossfadeSec);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const setEqEnabled = usePlayerStore((s) => s.setEqEnabled);
  const setEqBand = usePlayerStore((s) => s.setEqBand);
  const setEqMode = usePlayerStore((s) => s.setEqMode);
  const setAutoPreamp = usePlayerStore((s) => s.setAutoPreamp);
  const setAudioFx = usePlayerStore((s) => s.setAudioFx);
  const setAuto8dSpeed = usePlayerStore((s) => s.setAuto8dSpeed);
  const applyEqPreset = usePlayerStore((s) => s.applyEqPreset);
  const saveCustomEqPreset = usePlayerStore((s) => s.saveCustomEqPreset);
  const deleteCustomEqPreset = usePlayerStore((s) => s.deleteCustomEqPreset);
  const applyCustomEqPreset = usePlayerStore((s) => s.applyCustomEqPreset);
  const setCrossfadeSec = usePlayerStore((s) => s.setCrossfadeSec);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragBandIdx, setDragBandIdx] = useState<number | null>(null);
  const [presetNameInput, setPresetNameInput] = useState('');

  const activeIndices = useMemo<number[]>(() => {
    if (eqMode === 'basic') return [...BASIC_EQ_INDICES];
    return EQ_LABELS.map((_, i) => i);
  }, [eqMode]);

  const splinePoints = useMemo(() => {
    const count = activeIndices.length;
    return activeIndices.map((bandIdx, i) => {
      const x = count === 1 ? SVG_W / 2 : PAD_X + (i / (count - 1)) * (SVG_W - PAD_X * 2);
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

  // Live Canvas FFT Spectrum Underlay (ONLY runs while modal is open AND audio is playing)
  useEffect(() => {
    if (!eqOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    const barCount = 40;
    const smooth = new Float32Array(barCount);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(240, Math.floor(rect.width * dpr));
      canvas.height = Math.max(100, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      const w = canvas.clientWidth || 560;
      const h = canvas.clientHeight || 160;
      ctx.clearRect(0, 0, w, h);

      const spec = isPlaying
        ? audioEngine.getSpectrum(barCount)
        : new Array<number>(barCount).fill(0);
      const gap = 4;
      const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

      const grad = ctx.createLinearGradient(0, h, w, 0);
      grad.addColorStop(0, `${accentColor}66`);
      grad.addColorStop(1, `${secondaryColor}66`);

      for (let i = 0; i < barCount; i++) {
        smooth[i] = isPlaying ? smooth[i] + ((spec[i] ?? 0) - smooth[i]) * 0.25 : 0;
        const barH = Math.max(2, smooth[i] * (h - 14));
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
      if (!isPlaying || document.hidden) return;
      drawFrame();
      rafId = window.requestAnimationFrame(render);
    };

    drawFrame();
    if (isPlaying && !document.hidden) {
      rafId = window.requestAnimationFrame(render);
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (isPlaying && rafId === null) {
        rafId = window.requestAnimationFrame(render);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [eqOpen, isPlaying, accentColor, secondaryColor]);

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

  const handleSaveCustomPreset = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = presetNameInput.trim();
    if (!trimmed) return;
    await saveCustomEqPreset(trimmed);
    setPresetNameInput('');
  };

  if (!eqOpen) return null;

  return (
    <div
      onClick={() => setEqOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-modal w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl p-6 space-y-4 animate-fade-up"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-[var(--aether-secondary)]">
              <Sliders className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {eqMode === 'basic' ? '6-Band Basic' : '12-Band Pro'} Parametric Equalizer
              </h2>
              <p className="text-xs text-white/50">
                Interactive Spline Curve · Live 40-Bar FFT · 8 DSP Audio FX
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* 6-Band Basic / 12-Band Pro Toggle */}
            <div className="flex items-center rounded-full border border-white/10 bg-white/[0.05] p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setEqMode('basic')}
                className={`rounded-full px-2.5 py-1 transition-all ${
                  eqMode === 'basic'
                    ? 'bg-white text-black shadow'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                6-Band
              </button>
              <button
                type="button"
                onClick={() => setEqMode('pro')}
                className={`rounded-full px-2.5 py-1 transition-all ${
                  eqMode === 'pro'
                    ? 'bg-white text-black shadow'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                12-Band
              </button>
            </div>

            {/* Auto Preamp Toggle */}
            <button
              type="button"
              onClick={() => setAutoPreamp(!autoPreamp)}
              title="Automatically attenuate preamp to prevent clipping on boosted bands"
              className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-all ${
                autoPreamp
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 bg-white/[0.04] text-white/55 hover:text-white'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Auto Preamp</span>
              {autoPreamp && preampCutDb > 0 && (
                <span className="font-mono text-[10px] text-emerald-200">
                  -{preampCutDb.toFixed(1)}dB
                </span>
              )}
            </button>

            {/* EQ Master Power */}
            <button
              type="button"
              onClick={() => setEqEnabled(!eqEnabled)}
              className={`relative h-6 w-11 rounded-full transition-colors ${
                eqEnabled ? 'bg-[var(--aether-accent)]' : 'bg-white/15'
              }`}
              aria-label="Toggle Equalizer"
            >
              <span
                className={`block h-4.5 w-4.5 rounded-full bg-white shadow transition-transform ${
                  eqEnabled ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => setEqOpen(false)}
              className="rounded-full p-1.5 text-white/55 hover:bg-white/10 hover:text-white"
              aria-label="Close Equalizer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Interactive Draggable Spline + Live 40-Bar FFT Spectrum Underlay */}
        <div className="relative h-40 w-full overflow-hidden rounded-2xl border border-white/10 bg-black/40 select-none">
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 block h-full w-full"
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
              <linearGradient id="aether-eq-stroke" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor={accentColor} />
                <stop offset="100%" stopColor={secondaryColor} />
              </linearGradient>
              <linearGradient id="aether-eq-fill" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
                <stop offset="100%" stopColor={secondaryColor} stopOpacity="0.03" />
              </linearGradient>
            </defs>

            {/* Horizontal dB Grid Lines */}
            {[-12, -6, 0, 6, 12].map((db) => {
              const y = dbToY(db);
              return (
                <g key={db}>
                  <line
                    x1={0}
                    y1={y}
                    x2={SVG_W}
                    y2={y}
                    stroke={db === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.07)'}
                    strokeWidth={db === 0 ? 1.2 : 1}
                    strokeDasharray={db === 0 ? undefined : '4 4'}
                  />
                </g>
              );
            })}

            {/* Spline Fill & Curve */}
            {areaPath && <path d={areaPath} fill="url(#aether-eq-fill)" />}
            {splinePath && (
              <path
                d={splinePath}
                fill="none"
                stroke="url(#aether-eq-stroke)"
                strokeWidth={2.75}
                strokeLinecap="round"
              />
            )}

            {/* Draggable Control Nodes */}
            {splinePoints.map((pt) => {
              const isDragging = dragBandIdx === pt.bandIdx;
              return (
                <g
                  key={pt.bandIdx}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEqBand(pt.bandIdx, 0);
                  }}
                >
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isDragging ? 8 : 5.5}
                    fill="#ffffff"
                    stroke={accentColor}
                    strokeWidth={isDragging ? 3 : 2}
                  />
                </g>
              );
            })}
          </svg>

          {/* Subtle dB scale labels */}
          <div className="pointer-events-none absolute left-2 top-1.5 font-mono text-[9px] text-white/35">
            +12 dB
          </div>
          <div className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 font-mono text-[9px] text-white/40">
            0 dB
          </div>
          <div className="pointer-events-none absolute left-2 bottom-1.5 font-mono text-[9px] text-white/35">
            -12 dB
          </div>
          <div className="pointer-events-none absolute right-2.5 top-1.5 text-[10px] text-white/40">
            Drag nodes to shape · Double-click to zero
          </div>
        </div>

        {/* Built-in Presets Row */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {Object.keys(EQ_PRESETS).map((preset) => {
              const active = eqPreset === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyEqPreset(preset)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all ${
                    active
                      ? 'bg-white text-black shadow'
                      : 'glass-pill text-white/70 hover:text-white'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => applyEqPreset('Flat')}
              title="Reset to Flat"
              className="glass-pill ml-auto flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-white/65 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          {/* Custom Presets Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-3 py-2">
            <form onSubmit={handleSaveCustomPreset} className="flex items-center gap-1.5">
              <input
                type="text"
                value={presetNameInput}
                onChange={(e) => setPresetNameInput(e.target.value)}
                placeholder="Save custom preset..."
                maxLength={32}
                className="w-40 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-xs text-white placeholder-white/35 outline-none focus:border-white/30"
              />
              <button
                type="submit"
                disabled={!presetNameInput.trim()}
                className="flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-white/25 disabled:opacity-40"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save
              </button>
            </form>

            {customEqPresets.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {customEqPresets.map((preset) => {
                  const active = eqPreset === preset.name;
                  return (
                    <div
                      key={preset.name}
                      className={`flex items-center gap-1 rounded-full pl-2.5 pr-1 py-0.5 text-[11px] font-semibold transition-all ${
                        active
                          ? 'bg-[var(--aether-accent)] text-white shadow'
                          : 'border border-white/15 bg-white/[0.06] text-white/80 hover:bg-white/10'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => applyCustomEqPreset(preset)}
                        className="py-0.5"
                      >
                        {preset.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteCustomEqPreset(preset.name)}
                        title={`Delete ${preset.name}`}
                        className="rounded-full p-0.5 text-white/60 hover:bg-black/25 hover:text-white"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Vertical Frequency Sliders (6-Band Basic or 12-Band Pro) */}
        <div
          className={`grid gap-1.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3 py-4 transition-opacity ${
            eqMode === 'basic' ? 'grid-cols-6' : 'grid-cols-12'
          } ${eqEnabled ? 'opacity-100' : 'opacity-45'}`}
        >
          {activeIndices.map((idx) => {
            const label = EQ_LABELS[idx];
            const val = eqBands[idx] ?? 0;
            return (
              <div
                key={label}
                className="flex flex-col items-center gap-1.5 select-none"
              >
                <span className="font-mono text-[10px] font-semibold text-white/75">
                  {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                </span>

                <div className="relative flex h-28 w-7 items-center justify-center">
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={val}
                    onChange={(e) => setEqBand(idx, parseFloat(e.target.value))}
                    aria-label={`${label}Hz band`}
                    className="glass-range w-24 -rotate-90"
                  />
                </div>

                <span className="text-[10px] font-semibold text-white/50">
                  {label}
                  {label.includes('k') ? '' : 'Hz'}
                </span>
              </div>
            );
          })}
        </div>

        {/* Audio FX (8 DSP FX) + Auto 8D Speed */}
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
              <span className="text-xs font-bold text-white">Spatial & DSP Audio FX</span>
            </div>

            <button
              type="button"
              onClick={() => setAuto8dSpeed(!auto8dSpeed)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-all ${
                auto8dSpeed
                  ? 'border-[var(--aether-accent)]/60 bg-[var(--aether-accent)]/20 text-white'
                  : 'border-white/10 bg-white/[0.04] text-white/55 hover:text-white'
              }`}
            >
              Auto 8D Speed: {auto8dSpeed ? 'On' : 'Off'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {FX_OPTIONS.map((fx) => {
              const active = audioFx === fx.id;
              return (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => setAudioFx(fx.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all ${
                    active
                      ? 'bg-[var(--aether-accent)] text-white shadow'
                      : 'glass-pill text-white/70 hover:text-white'
                  }`}
                >
                  {fx.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Crossfade Slider */}
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
          <div>
            <div className="text-xs font-bold text-white">Smooth Crossfade</div>
            <div className="text-[11px] text-white/50">
              Fade transitions between tracks smoothly
            </div>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={crossfadeSec}
              onChange={(e) => setCrossfadeSec(parseInt(e.target.value, 10))}
              className="glass-range w-32"
            />
            <span className="w-9 text-right font-mono text-xs font-bold text-[var(--aether-secondary)]">
              {crossfadeSec === 0 ? 'Off' : `${crossfadeSec}s`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
