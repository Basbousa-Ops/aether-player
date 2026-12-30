import React, { useState } from 'react';
import { Check, Code2, Palette, RotateCcw, Sparkles } from 'lucide-react';
import {
  OVERGLOW_SCENES,
  OVERGLOW_THEMES,
  type GlassPrefs,
} from '../lib/themes';
import { usePlayerStore } from '../store/playerStore';

const GLASS_PRESETS: { name: string; alpha: number; blur: number; edge: number; radius: number }[] = [
  { name: 'Clear', alpha: 38, blur: 12, edge: 16, radius: 22 },
  { name: 'Default', alpha: 68, blur: 24, edge: 10, radius: 20 },
  { name: 'Tinted', alpha: 84, blur: 28, edge: 8, radius: 18 },
  { name: 'Obsidian', alpha: 92, blur: 32, edge: 6, radius: 16 },
];

export const ThemesView: React.FC = () => {
  const showToast = usePlayerStore((s) => s.showToast);
  const prefs = usePlayerStore((s) => s.glassPrefs);
  const updateGlassPrefs = usePlayerStore((s) => s.updateGlassPrefs);
  const resetGlassPrefs = usePlayerStore((s) => s.resetGlassPrefs);
  const [cssOpen, setCssOpen] = useState(false);

  const update = (patch: Partial<GlassPrefs>) => {
    updateGlassPrefs(patch);
  };

  return (
    <div className="aether-scroll h-full overflow-y-auto px-2 pb-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
            <Palette className="h-6 w-6 text-[var(--aether-accent)]" />
            Themes Studio
          </h1>
          <p className="text-xs text-white/55 mt-0.5">
            Customize Liquid Glass optics, 17 color palettes, 12 audio-reactive scenes, and live Custom CSS.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetGlassPrefs();
            showToast('Reset theme to defaults', 'info');
          }}
          className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset
        </button>
      </div>

      {/* 1. Liquid Glass Optics */}
      <section className="glass-panel rounded-3xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-white">Liquid Glass Optics</h2>
          <div className="flex items-center gap-1.5">
            {GLASS_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() =>
                  update({
                    glassAlpha: p.alpha,
                    glassBlur: p.blur,
                    edgeHighlight: p.edge,
                    cornerRadius: p.radius,
                  })
                }
                className="glass-pill rounded-full px-3 py-1 text-xs font-semibold text-white/85 hover:text-white"
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/75">Glass Tint / Opacity</span>
              <span className="text-white/55 font-mono">{prefs.glassAlpha}%</span>
            </div>
            <input
              type="range"
              min={20}
              max={95}
              value={prefs.glassAlpha}
              onChange={(e) => update({ glassAlpha: Number(e.target.value) })}
              className="w-full accent-[var(--aether-accent)]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/75">Backdrop Blur</span>
              <span className="text-white/55 font-mono">{prefs.glassBlur}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={40}
              value={prefs.glassBlur}
              onChange={(e) => update({ glassBlur: Number(e.target.value) })}
              className="w-full accent-[var(--aether-accent)]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/75">Edge Rim Highlights</span>
              <span className="text-white/55 font-mono">{prefs.edgeHighlight}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={30}
              value={prefs.edgeHighlight}
              onChange={(e) => update({ edgeHighlight: Number(e.target.value) })}
              className="w-full accent-[var(--aether-accent)]"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/75">Panel Corner Radius</span>
              <span className="text-white/55 font-mono">{prefs.cornerRadius}px</span>
            </div>
            <input
              type="range"
              min={8}
              max={32}
              value={prefs.cornerRadius}
              onChange={(e) => update({ cornerRadius: Number(e.target.value) })}
              className="w-full accent-[var(--aether-accent)]"
            />
          </div>
        </div>
      </section>

      {/* 2. Audio-Reactive Background Scenes */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 px-1">
          <Sparkles className="h-4 w-4 text-[var(--aether-accent)]" />
          <h2 className="text-sm font-bold text-white">Background Scenes</h2>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {OVERGLOW_SCENES.map((s) => {
            const active = prefs.sceneId === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  update({ sceneId: s.id });
                  showToast(`Scene: ${s.name}`, 'info');
                }}
                className={`rounded-2xl p-3.5 text-left border transition-all ${
                  active
                    ? 'border-[var(--aether-accent)] bg-white/[0.10]'
                    : 'border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.07]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">{s.name}</span>
                  {active && <Check className="h-3.5 w-3.5 text-[var(--aether-accent)]" />}
                </div>
                <div className="text-[11px] text-white/50 mt-1 line-clamp-1">{s.sub}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. 17 Curated Color Palettes */}
      <section className="space-y-3">
        <h2 className="text-sm font-bold text-white px-1">Color Palettes</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {OVERGLOW_THEMES.map((t) => {
            const active = prefs.themeId === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  update({ themeId: t.id });
                  showToast(`Theme: ${t.name}`, 'success');
                }}
                className={`rounded-2xl p-4 text-left border transition-all ${
                  active
                    ? 'border-[var(--aether-accent)] bg-white/[0.10]'
                    : 'border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.07]'
                }`}
              >
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="h-4 w-4 rounded-full" style={{ backgroundColor: t.accent }} />
                    <span className="h-4 w-4 rounded-full" style={{ backgroundColor: t.secondary }} />
                    <span className="h-4 w-4 rounded-full border border-white/20" style={{ backgroundColor: t.bg }} />
                  </div>
                  {active && <Check className="h-4 w-4 text-[var(--aether-accent)]" />}
                </div>
                <div className="text-sm font-bold text-white">{t.name}</div>
                <div className="text-[11px] text-white/50 mt-0.5">{t.sub}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Live Custom CSS Hot-Reload */}
      <section className="glass-panel rounded-3xl p-5 space-y-3">
        <button
          type="button"
          onClick={() => setCssOpen((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-[var(--aether-accent)]" />
            <span className="text-sm font-bold text-white">Custom CSS (Live Hot-Reload)</span>
          </div>
          <span className="text-xs text-white/50">{cssOpen ? 'Hide' : 'Edit CSS'}</span>
        </button>
        {cssOpen && (
          <textarea
            value={prefs.customCss}
            onChange={(e) => update({ customCss: e.target.value })}
            rows={6}
            placeholder="/* Paste any custom CSS overrides here — applies live immediately */"
            className="glass-input w-full rounded-xl p-3 font-mono text-xs text-white/90 placeholder:text-white/35"
          />
        )}
      </section>
    </div>
  );
};
