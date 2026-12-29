import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Clock,
  Disc3,
  Heart,
  Layers,
  Mic2,
  Music,
  Orbit,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Sun,
  X,
  BookOpen,
  Flame,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import {
  extractReleaseYear,
  formatReleaseDate,
  getProxiedArtworkUrl,
  hexToRgb,
  isRtlText,
} from '../lib/format';
import {
  computeLineWords,
  findActiveLineIndex,
  getWordFillStyle,
} from '../lib/lyricsHelper';
import { usePlayerStore } from '../store/playerStore';
import type { CinemaStyle } from '../types/aether';
import { AmbientBackground } from './AmbientBackground';
import { LoopySeekbar } from './LoopySeekbar';

const STYLE_OPTIONS: { id: CinemaStyle; label: string; icon: React.ReactNode }[] = [
  { id: 'lyric-focus', label: 'Lyric Focus', icon: <Mic2 className="h-3.5 w-3.5" /> },
  { id: 'ambient', label: 'Ambient', icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: 'stage', label: 'Stage', icon: <Flame className="h-3.5 w-3.5" /> },
  { id: 'disc', label: 'Vinyl Disc', icon: <Disc3 className="h-3.5 w-3.5" /> },
  { id: 'magazine', label: 'Magazine', icon: <BookOpen className="h-3.5 w-3.5" /> },
  { id: 'big-clock', label: 'Big Clock', icon: <Clock className="h-3.5 w-3.5" /> },
  { id: 'spotlight', label: 'Spotlight', icon: <Sun className="h-3.5 w-3.5" /> },
  { id: 'orbit', label: 'Orbit', icon: <Orbit className="h-3.5 w-3.5" /> },
];

const StageVisualizerCanvas: React.FC<{
  accent: string;
  secondary: string;
  active: boolean;
}> = ({ accent, secondary, active }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    const smoothed = new Float32Array(48);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(300, Math.floor(rect.width * dpr));
      canvas.height = Math.max(120, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      const w = canvas.clientWidth || 800;
      const h = canvas.clientHeight || 220;
      ctx.clearRect(0, 0, w, h);

      const spec = active ? audioEngine.getSpectrum(48) : new Array<number>(48).fill(0);
      const barCount = spec.length;
      const gap = 5;
      const barW = Math.max(3, (w - gap * (barCount - 1)) / barCount);

      const grad = ctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, accent);
      grad.addColorStop(0.65, secondary);
      grad.addColorStop(1, '#ffffff');

      for (let i = 0; i < barCount; i++) {
        const distFromCenter = Math.abs(i - (barCount - 1) / 2) / ((barCount - 1) / 2);
        const specIdx = Math.min(
          barCount - 1,
          Math.floor(distFromCenter * (barCount - 1))
        );
        const target = spec[specIdx] ?? 0;
        smoothed[i] = active ? smoothed[i] + (target - smoothed[i]) * 0.24 : 0;

        const barH = Math.max(4, smoothed[i] * (h * 0.88));
        const x = i * (barW + gap);
        const y = h - barH;

        ctx.fillStyle = grad;
        ctx.shadowColor = accent;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, [barW / 2, barW / 2, 2, 2]);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    };

    const render = () => {
      rafId = null;
      if (!active || document.hidden) return;
      drawFrame();
      rafId = window.requestAnimationFrame(render);
    };

    drawFrame();
    if (active && !document.hidden) {
      rafId = window.requestAnimationFrame(render);
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (active && rafId === null) {
        rafId = window.requestAnimationFrame(render);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [accent, secondary, active]);

  return <canvas ref={canvasRef} className="h-44 w-full max-w-4xl" />;
};

const OrbitVisualizerCanvas: React.FC<{
  accent: string;
  secondary: string;
  active: boolean;
}> = ({ accent, secondary, active }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    const start = performance.now();
    const smoothSpec = new Float32Array(64);
    const [ar, ag, ab] = hexToRgb(accent);
    const [sr, sg, sb] = hexToRgb(secondary);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(400, Math.floor(rect.width * dpr));
      canvas.height = Math.max(400, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = (now: number) => {
      const t = (now - start) * 0.001;
      const w = canvas.clientWidth || 700;
      const h = canvas.clientHeight || 500;
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const baseR = Math.min(w, h) * 0.23;
      const bass = active ? audioEngine.getBassEnergy() : 0;
      const spec = active ? audioEngine.getSpectrum(64) : new Array<number>(64).fill(0);

      for (let i = 0; i < 64; i++) {
        smoothSpec[i] = active
          ? smoothSpec[i] + ((spec[i] ?? 0) - smoothSpec[i]) * 0.22
          : 0;
      }

      for (let rIdx = 0; rIdx < 4; rIdx++) {
        const radius = baseR + 36 + rIdx * 36 + bass * (16 + rIdx * 8);
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle =
          rIdx % 2 === 0
            ? `rgba(${ar}, ${ag}, ${ab}, ${0.28 - rIdx * 0.05})`
            : `rgba(${sr}, ${sg}, ${sb}, ${0.26 - rIdx * 0.04})`;
        ctx.lineWidth = 1.4;
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();

        const speed = (rIdx % 2 === 0 ? 1 : -1) * (0.35 + rIdx * 0.14);
        const angle = t * speed + rIdx * 1.7;
        const px = cx + Math.cos(angle) * radius;
        const py = cy + Math.sin(angle) * radius;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = rIdx % 2 === 0 ? accent : secondary;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(px, py, 3.2 + bass * 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      for (let i = 0; i < 64; i++) {
        const angle = (i / 64) * Math.PI * 2 + t * 0.18;
        const amp = smoothSpec[i];
        const inner = baseR + 10;
        const outer = inner + 8 + amp * 62;
        const x1 = cx + Math.cos(angle) * inner;
        const y1 = cy + Math.sin(angle) * inner;
        const x2 = cx + Math.cos(angle) * outer;
        const y2 = cy + Math.sin(angle) * outer;

        const mix = i / 64;
        const cr = Math.round(ar * (1 - mix) + sr * mix);
        const cg = Math.round(ag * (1 - mix) + sg * mix);
        const cb = Math.round(ab * (1 - mix) + sb * mix);

        ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, ${0.45 + amp * 0.55})`;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();
    };

    const render = (now: number) => {
      rafId = null;
      if (!active || document.hidden) return;
      drawFrame(now);
      rafId = window.requestAnimationFrame(render);
    };

    drawFrame(performance.now());
    if (active && !document.hidden) {
      rafId = window.requestAnimationFrame(render);
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (active && rafId === null) {
        rafId = window.requestAnimationFrame(render);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [accent, secondary, active]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
};

export const CinemaMode: React.FC = () => {
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);
  const cinemaStyle = usePlayerStore((s) => s.cinemaStyle);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const favorites = usePlayerStore((s) => s.favorites);
  const storePositionMs = usePlayerStore((s) => s.positionMs);

  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const setCinemaStyle = usePlayerStore((s) => s.setCinemaStyle);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [livePosMs, setLivePosMs] = useState(storePositionMs);
  const [bassEnergy, setBassEnergy] = useState(0);
  const [nowDate, setNowDate] = useState(() => new Date());

  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setLivePosMs(storePositionMs);
  }, [storePositionMs]);

  // Subscribe time while open; sample bass energy ONLY while playing & visible (~20Hz)
  useEffect(() => {
    if (!cinemaOpen) return;
    const unsub = audioEngine.subscribeTime((ms) => setLivePosMs(ms));
    if (!isPlaying) {
      setBassEnergy(0);
      return unsub;
    }

    let rafId: number | null = null;
    let smooth = 0;
    let lastEmit = 0;

    const loop = (now: number) => {
      rafId = null;
      if (document.hidden) return;
      if (now - lastEmit >= 50) {
        lastEmit = now;
        const target = audioEngine.getBassEnergy();
        smooth += (target - smooth) * 0.2;
        setBassEnergy(smooth);
      }
      rafId = window.requestAnimationFrame(loop);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (rafId === null) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) {
      rafId = window.requestAnimationFrame(loop);
    }

    return () => {
      unsub();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [cinemaOpen, isPlaying]);

  // Live clock ticker for Big Clock style
  useEffect(() => {
    if (!cinemaOpen || cinemaStyle !== 'big-clock') return;
    setNowDate(new Date());
    const id = window.setInterval(() => setNowDate(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [cinemaOpen, cinemaStyle]);

  // Auto-hide controls after 3.2s of mouse inactivity
  const bumpControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 3200);
  };

  useEffect(() => {
    if (!cinemaOpen) return;
    bumpControls();
    return () => {
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [cinemaOpen]);

  if (!cinemaOpen || !currentTrack) return null;

  const artUrl = getProxiedArtworkUrl(currentTrack.artwork_url, proxyPort);
  const releaseLabel = formatReleaseDate(currentTrack.release_date);
  const releaseYear = extractReleaseYear(currentTrack.release_date) || 'NOW';
  const isFav = favorites.some((f) => f.id === currentTrack.id);

  const isSynced =
    lyrics != null &&
    (lyrics.sync_type === 'word' || lyrics.sync_type === 'line') &&
    lyrics.lines.length > 0;
  const effectiveMs = livePosMs + (lyrics?.offset_ms ?? 0);
  const activeIdx = isSynced ? findActiveLineIndex(lyrics.lines, effectiveMs) : -1;
  const activeLine = activeIdx >= 0 && lyrics ? lyrics.lines[activeIdx] : null;
  const prevLine = activeIdx > 0 && lyrics ? lyrics.lines[activeIdx - 1] : null;
  const nextLine =
    activeIdx >= 0 && lyrics && activeIdx + 1 < lyrics.lines.length
      ? lyrics.lines[activeIdx + 1]
      : null;

  const renderKaraokeLine = (
    line: typeof activeLine,
    next: typeof nextLine,
    isCurrent: boolean,
    sizeClass: string
  ) => {
    if (!line) return null;
    const rtl = isRtlText(line.text);
    const words = computeLineWords(line, next ?? undefined, effectiveMs, isCurrent, false);
    return (
      <div
        dir={rtl ? 'rtl' : 'ltr'}
        className={`font-extrabold tracking-tight leading-tight text-center ${
          rtl ? 'lyric-rtl' : ''
        } ${sizeClass}`}
      >
        {words.map((w, idx) => (
          <React.Fragment key={idx}>
            <span
              className={
                isCurrent
                  ? w.isActive
                    ? 'lyric-word lyric-word-active'
                    : w.isSung
                      ? 'lyric-word lyric-word-sung'
                      : 'lyric-word'
                  : 'text-white/35'
              }
              style={
                isCurrent && w.isActive ? getWordFillStyle(w.progress, rtl) : undefined
              }
            >
              {w.text}
            </span>
            {idx < words.length - 1 ? ' ' : ''}
          </React.Fragment>
        ))}
      </div>
    );
  };

  const hoursStr = String(nowDate.getHours()).padStart(2, '0');
  const minsStr = String(nowDate.getMinutes()).padStart(2, '0');
  const secsStr = String(nowDate.getSeconds()).padStart(2, '0');
  const dateReadable = nowDate.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  return (
    <div
      onMouseMove={bumpControls}
      onClick={bumpControls}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#05060b] text-white animate-fade-up"
    >
      {/* High-intensity live FFT Ambient Background */}
      <AmbientBackground
        accentOverride={accentColor}
        secondaryOverride={secondaryColor}
        themeOverride="liquid-glass"
        intensity={1.35}
        className="z-0"
      />

      {/* TOP BAR: Cinema Header & 8-Style Switcher */}
      <div
        className={`relative z-30 flex items-center justify-between gap-4 px-6 pt-5 transition-all duration-300 ${
          controlsVisible
            ? 'opacity-100 translate-y-0'
            : 'pointer-events-none opacity-0 -translate-y-3'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <div className="glass-pill flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold tracking-wide">
            <Layers className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
            <span>Aether Cinema</span>
          </div>
          {releaseLabel && (
            <div className="glass-pill hidden md:flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-white/80">
              <Calendar className="h-3 w-3 text-[var(--aether-secondary)]" />
              <span>Released {releaseLabel}</span>
            </div>
          )}
        </div>

        {/* 8-Style Glass Pill Switcher */}
        <div className="glass-panel flex items-center gap-1 overflow-x-auto no-scrollbar rounded-full p-1 max-w-full">
          {STYLE_OPTIONS.map((opt) => {
            const active = cinemaStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCinemaStyle(opt.id);
                }}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? 'bg-white text-black shadow-md'
                    : 'text-white/70 hover:bg-white/10 hover:text-white'
                }`}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setCinemaOpen(false)}
          title="Exit Cinema Mode (Esc)"
          className="glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/80 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* CENTER STAGE: 8 Distinct Visual Modes */}
      <div className="relative z-10 flex flex-1 min-h-0 items-center justify-center px-8 py-6">
        {/* 1. LYRIC FOCUS */}
        {cinemaStyle === 'lyric-focus' && (
          <div className="flex w-full max-w-5xl flex-col items-center justify-center gap-8 text-center">
            <div className="flex items-center gap-3.5 rounded-full border border-white/15 bg-black/30 px-4 py-2 backdrop-blur-xl">
              {artUrl && (
                <img
                  src={artUrl}
                  alt={currentTrack.title}
                  className="h-10 w-10 rounded-full object-cover border border-white/20"
                />
              )}
              <div className="text-left">
                <div className="text-sm font-bold text-white">
                  {currentTrack.title}
                </div>
                <div className="flex items-center gap-2 text-xs text-white/65">
                  <span>{currentTrack.artist}</span>
                  {releaseLabel && (
                    <span className="text-white/45">· {releaseLabel}</span>
                  )}
                </div>
              </div>
            </div>

            {isSynced && activeLine ? (
              <div className="space-y-6 w-full px-4">
                <div className="min-h-[2.2rem] transition-all duration-300 opacity-60">
                  {renderKaraokeLine(prevLine, activeLine, false, 'text-xl md:text-2xl')}
                </div>
                <div
                  className="transition-transform duration-200"
                  style={{ transform: `scale(${1 + bassEnergy * 0.04})` }}
                >
                  {renderKaraokeLine(
                    activeLine,
                    nextLine,
                    true,
                    'text-4xl sm:text-5xl md:text-6xl'
                  )}
                </div>
                <div className="min-h-[2.2rem] transition-all duration-300 opacity-55">
                  {renderKaraokeLine(nextLine, null, false, 'text-xl md:text-2xl')}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <h2 className="text-4xl md:text-5xl font-black tracking-tight text-white">
                  {currentTrack.title}
                </h2>
                <p className="text-xl text-white/65">{currentTrack.artist}</p>
              </div>
            )}
          </div>
        )}

        {/* 2. AMBIENT */}
        {cinemaStyle === 'ambient' && (
          <div className="flex flex-col items-center justify-center gap-7 text-center max-w-3xl">
            <div className="relative flex items-center justify-center">
              <div
                className="pointer-events-none absolute rounded-[44px] transition-transform duration-150"
                style={{
                  inset: '-28px',
                  background: `radial-gradient(circle, ${accentColor}66, ${secondaryColor}22 60%, transparent 80%)`,
                  filter: 'blur(32px)',
                  transform: `scale(${1 + bassEnergy * 0.22})`,
                }}
              />
              <div
                className="relative h-72 w-72 sm:h-80 sm:w-80 overflow-hidden rounded-[32px] border border-white/20 shadow-[0_30px_90px_rgba(0,0,0,0.75)] transition-transform duration-200"
                style={{ transform: `scale(${1 + bassEnergy * 0.045})` }}
              >
                {artUrl ? (
                  <img
                    src={artUrl}
                    alt={currentTrack.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-white/10">
                    <Music className="h-16 w-16 text-white/30" />
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
                {currentTrack.title}
              </h2>
              <p className="text-base text-white/70">
                {currentTrack.artist}
                {currentTrack.album ? ` · ${currentTrack.album}` : ''}
              </p>
              {releaseLabel && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3 py-1 text-xs font-semibold text-white/85">
                  <Calendar className="h-3 w-3 text-[var(--aether-secondary)]" />
                  {releaseLabel}
                </div>
              )}
            </div>

            {activeLine && (
              <div className="max-w-2xl px-4">
                {renderKaraokeLine(activeLine, nextLine, true, 'text-2xl sm:text-3xl')}
              </div>
            )}
          </div>
        )}

        {/* 3. STAGE (Concert FFT Floor Visualizer) */}
        {cinemaStyle === 'stage' && (
          <div className="flex h-full w-full flex-col items-center justify-between py-4">
            <div className="flex flex-col items-center gap-5 text-center mt-2">
              <div className="flex items-center gap-5 glass-panel rounded-3xl p-4 pr-6">
                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-white/20 shadow-xl">
                  {artUrl ? (
                    <img
                      src={artUrl}
                      alt={currentTrack.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-white/10">
                      <Music className="h-8 w-8 text-white/30" />
                    </div>
                  )}
                </div>
                <div className="text-left">
                  <h2 className="text-2xl font-extrabold text-white">
                    {currentTrack.title}
                  </h2>
                  <p className="text-sm text-white/70">{currentTrack.artist}</p>
                  {releaseLabel && (
                    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-white/80">
                      <Calendar className="h-3 w-3 text-[var(--aether-secondary)]" />
                      {releaseLabel}
                    </span>
                  )}
                </div>
              </div>

              {activeLine && (
                <div className="max-w-4xl px-4">
                  {renderKaraokeLine(activeLine, nextLine, true, 'text-3xl sm:text-4xl')}
                </div>
              )}
            </div>

            <div className="w-full flex justify-center">
              <StageVisualizerCanvas
                accent={accentColor}
                secondary={secondaryColor}
                active={cinemaOpen && isPlaying}
              />
            </div>
          </div>
        )}

        {/* 4. VINYL DISC */}
        {cinemaStyle === 'disc' && (
          <div className="flex flex-col lg:flex-row items-center justify-center gap-12 max-w-5xl w-full">
            {/* Glossy Spinning Vinyl Record */}
            <div className="relative flex items-center justify-center shrink-0">
              <div
                className="pointer-events-none absolute -inset-6 rounded-full opacity-60 blur-3xl transition-transform duration-150"
                style={{
                  background: `radial-gradient(circle, ${accentColor}, transparent 70%)`,
                  transform: `scale(${1 + bassEnergy * 0.16})`,
                }}
              />
              <div
                className={`relative flex h-80 w-80 sm:h-96 sm:w-96 items-center justify-center rounded-full border border-white/15 shadow-[0_30px_80px_rgba(0,0,0,0.85)] ${
                  isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                }`}
                style={{
                  background:
                    'repeating-radial-gradient(circle at center, #11131a 0px, #11131a 2px, #1a1d28 3px, #0d0f16 5px)',
                }}
              >
                {/* Specular Vinyl Light Sweep */}
                <div
                  className="pointer-events-none absolute inset-0 rounded-full opacity-35"
                  style={{
                    background:
                      'conic-gradient(from 35deg, transparent 0deg, rgba(255,255,255,0.28) 28deg, transparent 70deg, transparent 180deg, rgba(255,255,255,0.22) 215deg, transparent 260deg)',
                  }}
                />
                {/* Center Album Art Label */}
                <div className="relative h-36 w-36 sm:h-44 sm:w-44 overflow-hidden rounded-full border-4 border-black/70 shadow-2xl">
                  {artUrl ? (
                    <img
                      src={artUrl}
                      alt={currentTrack.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-zinc-900">
                      <Disc3 className="h-12 w-12 text-white/30" />
                    </div>
                  )}
                  {/* Spindle Hole */}
                  <div className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30 bg-[#08090f] shadow-inner" />
                </div>
              </div>
            </div>

            {/* Side Metadata & Active Lyric */}
            <div className="flex flex-col items-center lg:items-start text-center lg:text-left space-y-4 max-w-lg">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3 py-1 text-xs font-semibold text-white/85">
                <Disc3 className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                <span>33⅓ RPM · High-Fidelity</span>
                {releaseLabel && <span className="text-white/50">· {releaseLabel}</span>}
              </div>
              <h2 className="text-3xl sm:text-5xl font-black tracking-tight text-white">
                {currentTrack.title}
              </h2>
              <p className="text-lg font-medium text-white/70">
                {currentTrack.artist}
                {currentTrack.album ? ` — ${currentTrack.album}` : ''}
              </p>
              {activeLine && (
                <div className="pt-4 w-full">
                  {renderKaraokeLine(activeLine, nextLine, true, 'text-2xl sm:text-3xl lg:text-left')}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 5. MAGAZINE (Editorial Typography Poster) */}
        {cinemaStyle === 'magazine' && (
          <div className="relative flex w-full max-w-6xl flex-col lg:flex-row items-center justify-between gap-10 px-4">
            {/* Giant Release Year Watermark */}
            <div className="pointer-events-none absolute -top-10 left-0 select-none text-[160px] sm:text-[220px] font-black leading-none tracking-tighter text-white/[0.045]">
              {releaseYear}
            </div>

            <div className="relative z-10 flex-1 space-y-5 text-left">
              <div className="flex items-center gap-3 text-xs font-bold uppercase tracking-[0.26em] text-white/60">
                <span>Aether Editorial</span>
                <span className="h-px w-10 bg-white/30" />
                <span>{releaseLabel || 'Featured Release'}</span>
              </div>

              <h1 className="text-5xl sm:text-7xl font-black tracking-tight leading-[0.98] text-white">
                {currentTrack.title}
              </h1>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-white/45">
                    Artist
                  </div>
                  <div className="text-lg font-bold text-white/90">
                    {currentTrack.artist}
                  </div>
                </div>
                {currentTrack.album && (
                  <div className="border-l border-white/15 pl-4">
                    <div className="text-[10px] uppercase tracking-widest text-white/45">
                      Album
                    </div>
                    <div className="text-lg font-semibold text-white/80">
                      {currentTrack.album}
                    </div>
                  </div>
                )}
                {releaseLabel && (
                  <div className="border-l border-white/15 pl-4">
                    <div className="text-[10px] uppercase tracking-widest text-white/45">
                      Release Date
                    </div>
                    <div className="text-lg font-semibold text-[var(--aether-secondary)]">
                      {releaseLabel}
                    </div>
                  </div>
                )}
              </div>

              {activeLine && (
                <div className="mt-6 border-l-2 border-white/30 pl-4 py-1">
                  {renderKaraokeLine(activeLine, nextLine, true, 'text-xl sm:text-2xl text-left')}
                </div>
              )}
            </div>

            <div className="relative z-10 shrink-0">
              <div className="glass-panel rounded-3xl p-3">
                <div className="h-72 w-72 sm:h-96 sm:w-96 overflow-hidden rounded-2xl">
                  {artUrl ? (
                    <img
                      src={artUrl}
                      alt={currentTrack.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-white/10">
                      <Music className="h-16 w-16 text-white/30" />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 6. BIG CLOCK */}
        {cinemaStyle === 'big-clock' && (
          <div className="flex flex-col items-center justify-center gap-6 text-center">
            <div className="text-sm font-semibold uppercase tracking-[0.28em] text-white/55">
              {dateReadable}
            </div>

            <div
              className="flex items-baseline gap-3 font-black tracking-tight tabular-nums select-none transition-transform duration-150"
              style={{
                transform: `scale(${1 + bassEnergy * 0.035})`,
                textShadow: `0 0 60px ${accentColor}88`,
              }}
            >
              <span className="text-[92px] sm:text-[148px] leading-none bg-gradient-to-b from-white via-white to-white/60 bg-clip-text text-transparent">
                {hoursStr}:{minsStr}
              </span>
              <span className="text-3xl sm:text-4xl font-bold text-white/45">
                {secsStr}
              </span>
            </div>

            <div className="glass-panel flex items-center gap-4 rounded-full px-5 py-2.5">
              {artUrl && (
                <img
                  src={artUrl}
                  alt={currentTrack.title}
                  className="h-11 w-11 rounded-full object-cover border border-white/20"
                />
              )}
              <div className="text-left">
                <div className="text-sm font-bold text-white">
                  {currentTrack.title}
                </div>
                <div className="text-xs text-white/65">
                  {currentTrack.artist}
                  {releaseLabel ? ` · ${releaseLabel}` : ''}
                </div>
              </div>
            </div>

            {activeLine && (
              <div className="max-w-3xl px-4 pt-2">
                {renderKaraokeLine(activeLine, nextLine, true, 'text-2xl sm:text-3xl')}
              </div>
            )}
          </div>
        )}

        {/* 7. SPOTLIGHT */}
        {cinemaStyle === 'spotlight' && (
          <div className="relative flex flex-col items-center justify-center gap-7 text-center max-w-4xl">
            {/* Overhead Cone Spotlight */}
            <div
              className="pointer-events-none fixed inset-x-0 top-0 h-[75vh] opacity-55"
              style={{
                background: `conic-gradient(from 180deg at 50% -10%, transparent 145deg, ${accentColor}44 175deg, rgba(255,255,255,0.22) 180deg, ${secondaryColor}44 185deg, transparent 215deg)`,
                filter: 'blur(26px)',
              }}
            />

            <div
              className="relative h-64 w-64 sm:h-76 sm:w-76 overflow-hidden rounded-full border-2 border-white/25 shadow-[0_0_90px_rgba(255,255,255,0.18)] transition-transform duration-150"
              style={{
                transform: `scale(${1 + bassEnergy * 0.06})`,
                boxShadow: `0 0 80px -10px ${accentColor}99`,
              }}
            >
              {artUrl ? (
                <img
                  src={artUrl}
                  alt={currentTrack.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-white/10">
                  <Music className="h-14 w-14 text-white/30" />
                </div>
              )}
            </div>

            <div className="space-y-1">
              <h2 className="text-3xl font-extrabold text-white">
                {currentTrack.title}
              </h2>
              <p className="text-sm text-white/65">
                {currentTrack.artist}
                {releaseLabel ? ` · Released ${releaseLabel}` : ''}
              </p>
            </div>

            {activeLine && (
              <div className="space-y-3 max-w-3xl">
                {renderKaraokeLine(activeLine, nextLine, true, 'text-3xl sm:text-4xl')}
                {nextLine && (
                  <div className="opacity-50">
                    {renderKaraokeLine(nextLine, null, false, 'text-lg sm:text-xl')}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 8. ORBIT (Audio-Reactive Canvas Rings + Radial FFT) */}
        {cinemaStyle === 'orbit' && (
          <div className="relative flex h-full w-full flex-col items-center justify-center">
            <OrbitVisualizerCanvas
              accent={accentColor}
              secondary={secondaryColor}
              active={cinemaOpen && isPlaying}
            />

            <div className="relative z-10 flex flex-col items-center gap-6 text-center">
              <div
                className="h-52 w-52 sm:h-60 sm:w-60 overflow-hidden rounded-full border-2 border-white/25 shadow-2xl transition-transform duration-150"
                style={{ transform: `scale(${1 + bassEnergy * 0.06})` }}
              >
                {artUrl ? (
                  <img
                    src={artUrl}
                    alt={currentTrack.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-white/10">
                    <Orbit className="h-14 w-14 text-white/35" />
                  </div>
                )}
              </div>

              <div className="glass-panel rounded-2xl px-6 py-3">
                <div className="text-xl font-bold text-white">
                  {currentTrack.title}
                </div>
                <div className="text-xs text-white/65">
                  {currentTrack.artist}
                  {releaseLabel ? ` · ${releaseLabel}` : ''}
                </div>
              </div>

              {activeLine && (
                <div className="max-w-3xl px-4">
                  {renderKaraokeLine(activeLine, nextLine, true, 'text-2xl sm:text-3xl')}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM AUTO-HIDING TRANSPORT + LOOPY SEEKBAR */}
      <div
        className={`relative z-30 mx-auto mb-6 w-full max-w-3xl px-6 transition-all duration-300 ${
          controlsVisible
            ? 'opacity-100 translate-y-0'
            : 'pointer-events-none opacity-0 translate-y-4'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="glass-dock rounded-3xl px-6 py-3.5 space-y-2.5">
          <LoopySeekbar showLoopyControls compact />

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleFavorite(currentTrack)}
                className={`flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 ${
                  isFav ? 'text-rose-400' : 'text-white/60 hover:text-white'
                }`}
              >
                <Heart className={`h-4 w-4 ${isFav ? 'fill-rose-400' : ''}`} />
              </button>
              <button
                type="button"
                onClick={toggleShuffle}
                className={`flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 ${
                  shuffle ? 'text-[var(--aether-secondary)]' : 'text-white/60 hover:text-white'
                }`}
              >
                <Shuffle className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => void prevTrack()}
                className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/10"
              >
                <SkipBack className="h-4.5 w-4.5 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => void togglePlay()}
                className="accent-glow-btn flex h-11 w-11 items-center justify-center rounded-full text-white"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void nextTrack()}
                className="flex h-9 w-9 items-center justify-center rounded-full text-white/85 hover:bg-white/10"
              >
                <SkipForward className="h-4.5 w-4.5 fill-current" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cycleRepeatMode}
                className={`flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/10 ${
                  repeatMode !== 'off'
                    ? 'text-[var(--aether-secondary)]'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="h-4 w-4" />
                ) : (
                  <Repeat className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void toggleMiniplayer()}
                title="Floating Lyric Miniplayer"
                className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
