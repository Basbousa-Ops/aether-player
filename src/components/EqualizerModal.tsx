import React, { useEffect, useRef } from 'react';
import { RotateCcw, Sliders, X } from 'lucide-react';
import { audioEngine, EQ_LABELS, EQ_PRESETS } from '../lib/audioEngine';
import { usePlayerStore } from '../store/playerStore';

export const EqualizerModal: React.FC = () => {
  const eqOpen = usePlayerStore((s) => s.eqOpen);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqPreset = usePlayerStore((s) => s.eqPreset);
  const eqBands = usePlayerStore((s) => s.eqBands);
  const crossfadeSec = usePlayerStore((s) => s.crossfadeSec);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const setEqEnabled = usePlayerStore((s) => s.setEqEnabled);
  const setEqBand = usePlayerStore((s) => s.setEqBand);
  const applyEqPreset = usePlayerStore((s) => s.applyEqPreset);
  const setCrossfadeSec = usePlayerStore((s) => s.setCrossfadeSec);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Live Canvas FFT Spectrum Visualizer (ONLY runs while modal is open AND audio is playing!)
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
      canvas.height = Math.max(80, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      const w = canvas.clientWidth || 500;
      const h = canvas.clientHeight || 96;
      ctx.clearRect(0, 0, w, h);

      const spec = isPlaying
        ? audioEngine.getSpectrum(barCount)
        : new Array<number>(barCount).fill(0);
      const gap = 4;
      const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

      const grad = ctx.createLinearGradient(0, h, w, 0);
      grad.addColorStop(0, accentColor);
      grad.addColorStop(1, secondaryColor);

      for (let i = 0; i < barCount; i++) {
        smooth[i] = isPlaying ? smooth[i] + ((spec[i] ?? 0) - smooth[i]) * 0.25 : 0;
        const barH = Math.max(3, smooth[i] * (h - 8));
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

  if (!eqOpen) return null;

  return (
    <div
      onClick={() => setEqOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-modal w-full max-w-2xl rounded-3xl p-6 space-y-5 animate-fade-up"
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-[var(--aether-secondary)]">
              <Sliders className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                10-Band Parametric Equalizer
              </h2>
              <p className="text-xs text-white/50">
                Real-time Web Audio DSP · Live FFT Spectrum
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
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
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live FFT Spectrum Canvas */}
        <div className="rounded-2xl border border-white/10 bg-black/35 p-3">
          <canvas ref={canvasRef} className="h-24 w-full block" />
        </div>

        {/* Presets Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          {Object.keys(EQ_PRESETS).map((preset) => {
            const active = eqPreset === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => applyEqPreset(preset)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${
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
            className="glass-pill ml-auto flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-white/65 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>

        {/* 10 Vertical Frequency Sliders */}
        <div
          className={`grid grid-cols-10 gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3 py-5 transition-opacity ${
            eqEnabled ? 'opacity-100' : 'opacity-45'
          }`}
        >
          {EQ_LABELS.map((label, idx) => {
            const val = eqBands[idx] ?? 0;
            return (
              <div
                key={label}
                className="flex flex-col items-center gap-2 select-none"
              >
                <span className="font-mono text-[10px] font-semibold text-white/75">
                  {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                </span>

                <div className="relative flex h-36 w-8 items-center justify-center">
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={val}
                    onChange={(e) => setEqBand(idx, parseFloat(e.target.value))}
                    aria-label={`${label}Hz band`}
                    className="glass-range w-32 -rotate-90"
                  />
                </div>

                <span className="text-[10.5px] font-semibold text-white/50">
                  {label}
                  {label.includes('k') ? '' : 'Hz'}
                </span>
              </div>
            );
          })}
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
