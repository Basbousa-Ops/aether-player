import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Clapperboard,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import {
  formatReleaseDate,
  getThumbnailUrl,
  hexToRgb,
  isRtlText,
} from '../lib/format';
import { useT } from '../lib/i18n';
import { findActiveLineIndex, isRealSyncedLyrics } from '../lib/lyricsHelper';
import { api, isTauriEnv, type TrackBeatMap } from '../lib/tauri';
import { powerManager } from '../lib/powerManager';
import { getBeatPulseIntensityFactor } from '../lib/themes';
import { usePlayerStore } from '../store/playerStore';
import { LoopySeekbar } from './LoopySeekbar';
import { PlayerMoreMenu } from './PlayerMoreMenu';
import { FluidSlider } from './ui/FluidSlider';

interface BeatSyncState {
  activityFactor: number;
  beatPulse: number;
  smoothBass: number;
  prevBass: number;
  avgBass: number;
  peakBass: number;
}

function createBeatSyncState(): BeatSyncState {
  return {
    activityFactor: 0,
    beatPulse: 0,
    smoothBass: 0,
    prevBass: 0,
    avgBass: 0.15,
    peakBass: 0.22,
  };
}

function stepBeatSync(
  state: BeatSyncState,
  dt: number,
  playing: boolean,
  bm: TrackBeatMap | null,
  trackId: string | null,
  rawSpec: number[] | null
): void {
  if (playing) {
    state.activityFactor += (1 - state.activityFactor) * (1 - Math.exp(-dt * 4.5));
  } else {
    state.activityFactor += (0 - state.activityFactor) * (1 - Math.exp(-dt * 3.0));
  }

  if (playing) {
    const useBeatMap = Boolean(bm && bm.track_id === trackId && bm.envelope.length > 0);

    if (useBeatMap && bm) {
      const timeMs = audioEngine.getSyncedPlaybackTimeMs();
      const rate = Math.max(0.25, audioEngine.getPlaybackRate());
      const step = Math.max(1, bm.step_ms || 20);
      const fIdx = timeMs / step;
      const i0 = Math.max(0, Math.min(bm.envelope.length - 1, Math.floor(fIdx)));
      const i1 = Math.min(bm.envelope.length - 1, i0 + 1);
      const frac = Math.max(0, Math.min(1, fIdx - i0));
      const envVal =
        ((bm.envelope[i0] ?? 0) * (1 - frac) + (bm.envelope[i1] ?? 0) * frac) / 255;
      state.smoothBass += (envVal - state.smoothBass) * (1 - Math.exp(-dt * 28));

      const beats = bm.beats_ms;
      let lo = 0;
      let hi = beats.length - 1;
      let idx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        if (beats[mid] <= timeMs) {
          idx = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (idx >= 0) {
        const realAgeMs = (timeMs - beats[idx]) / rate;
        if (realAgeMs >= 0 && realAgeMs <= 140) {
          const strength = (bm.beat_strengths[idx] ?? 220) / 255;
          const pulse = Math.exp(-realAgeMs / 55) * strength;
          state.beatPulse = Math.max(pulse, envVal * 0.45);
        } else {
          state.beatPulse += (envVal * 0.35 - state.beatPulse) * (1 - Math.exp(-dt * 18));
        }
      } else {
        state.beatPulse += (envVal * 0.35 - state.beatPulse) * (1 - Math.exp(-dt * 18));
      }
      state.prevBass = envVal;
    } else {
      const bass = audioEngine.getBassEnergy();
      const spec = rawSpec ?? audioEngine.getSpectrum(24);
      const lowBinsAvg =
        ((spec[0] ?? 0) + (spec[1] ?? 0) + (spec[2] ?? 0) + (spec[3] ?? 0)) * 0.25;
      const rawBass = bass * 0.65 + lowBinsAvg * 0.55;

      if (rawBass > state.peakBass) {
        state.peakBass += (rawBass - state.peakBass) * (1 - Math.exp(-dt * 18));
      } else {
        state.peakBass = Math.max(0.08, state.peakBass * Math.exp(-dt * 1.1));
      }
      if (rawBass < state.avgBass) {
        state.avgBass += (rawBass - state.avgBass) * (1 - Math.exp(-dt * 6.0));
      } else {
        state.avgBass += (rawBass - state.avgBass) * (1 - Math.exp(-dt * 0.45));
      }
      const dynRange = Math.max(0.06, state.peakBass - state.avgBass * 0.85);
      const targetBass = Math.min(1, Math.max(0, (rawBass - state.avgBass * 0.72) / dynRange));

      const kickDelta = Math.max(0, targetBass - state.prevBass);
      const kickTarget = Math.min(1, Math.pow(targetBass, 0.75) * 0.95 + kickDelta * 5.5);
      const pulseAlpha =
        kickTarget > state.beatPulse ? 1 - Math.exp(-dt * 65) : 1 - Math.exp(-dt * 18);
      state.beatPulse += (kickTarget - state.beatPulse) * pulseAlpha;
      state.smoothBass += (targetBass - state.smoothBass) * (1 - Math.exp(-dt * 28));
      state.prevBass = targetBass;
    }
  } else {
    state.beatPulse += (0 - state.beatPulse) * (1 - Math.exp(-dt * 8));
    state.smoothBass += (0 - state.smoothBass) * (1 - Math.exp(-dt * 6));
    state.prevBass = 0;
  }
}

const WaveRibbonCanvas: React.FC<{
  accent: string;
  secondary: string;
  playing: boolean;
  active: boolean;
  reduceMotion: boolean;
  pulseIntensity: number;
  trackBeatMap: TrackBeatMap | null;
  trackId: string | null;
}> = ({ accent, secondary, playing, active, reduceMotion, pulseIntensity, trackBeatMap, trackId }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const activeRef = useRef(active);
  activeRef.current = active;
  const pulseIntensityRef = useRef(pulseIntensity);
  pulseIntensityRef.current = pulseIntensity;
  const trackBeatMapRef = useRef(trackBeatMap);
  trackBeatMapRef.current = trackBeatMap;
  const trackIdRef = useRef(trackId);
  trackIdRef.current = trackId;
  const accentRef = useRef(accent);
  const secondaryRef = useRef(secondary);
  const accentRgbRef = useRef<[number, number, number]>(hexToRgb(accent));
  const secondaryRgbRef = useRef<[number, number, number]>(hexToRgb(secondary));
  const beatStateRef = useRef<BeatSyncState>(createBeatSyncState());
  const smoothedBinsRef = useRef(new Float32Array(40));
  const phaseRef = useRef(0);
  const wakeRef = useRef<(() => void) | null>(null);
  const drawStaticRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    accentRef.current = accent;
    secondaryRef.current = secondary;
    accentRgbRef.current = hexToRgb(accent);
    secondaryRgbRef.current = hexToRgb(secondary);
    if ((!playingRef.current || reduceMotion) && !powerManager.isSleeping() && activeRef.current) {
      drawStaticRef.current?.();
    }
  }, [accent, secondary, reduceMotion, pulseIntensity]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const state = beatStateRef.current;
    const smoothedBins = smoothedBinsRef.current;
    let rafId: number | null = null;
    let wakeMeasureRaf: number | null = null;
    let lastTime = performance.now();

    const resetRestingBins = () => {
      for (let i = 0; i < 40; i++) {
        smoothedBins[i] = 0.08 + Math.sin(i * 0.35) * 0.04;
      }
    };

    const resize = () => {
      if (powerManager.isSleeping()) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      canvas.width = Math.max(320, Math.floor(rect.width * dpr));
      canvas.height = Math.max(180, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    if (!powerManager.isSleeping()) {
      resize();
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }

    const drawFrame = () => {
      const w = canvas.clientWidth || 900;
      const h = canvas.clientHeight || 480;
      ctx.clearRect(0, 0, w, h);

      const [ar, ag, ab] = accentRgbRef.current;
      const [sr, sg, sb] = secondaryRgbRef.current;
      const curAccent = accentRef.current;
      const curSecondary = secondaryRef.current;
      const act = state.activityFactor;
      const smoothBass = state.smoothBass;
      const beatPulse = state.beatPulse;
      const pInt = pulseIntensityRef.current;
      const phase = phaseRef.current;

      const midY = h * 0.56;
      const step = Math.max(8, Math.floor(w / 72));

      // Draw 3 overlapping glowing ribbon layers
      for (let layer = 0; layer < 3; layer++) {
        ctx.save();
        ctx.beginPath();
        const ampScale = (1 - layer * 0.22) * (24 + (smoothBass * 52 + beatPulse * 48) * pInt * act);
        const freq = 0.0048 + layer * 0.0014;
        const offset = layer * 1.35;

        ctx.moveTo(0, h);
        for (let x = 0; x <= w + step; x += step) {
          const frac = Math.max(0, Math.min(1, x / Math.max(1, w)));
          const binIdx = Math.min(39, Math.floor(frac * 39));
          const env = Math.sin(frac * Math.PI);
          const specBoost = smoothedBins[binIdx] * (38 + (smoothBass * 34 + beatPulse * 28) * pInt * act);
          const y =
            midY +
            Math.sin(x * freq + phase + offset) * ampScale * env +
            Math.cos(x * freq * 0.55 - phase * 0.7 + layer) * (14 + specBoost * 0.55) * env;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();

        const fillGrad = ctx.createLinearGradient(0, midY - 120, 0, h);
        if (layer % 2 === 0) {
          fillGrad.addColorStop(
            0,
            `rgba(${ar}, ${ag}, ${ab}, ${(0.18 + beatPulse * 0.08 * pInt * act - layer * 0.04).toFixed(3)})`
          );
          fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        } else {
          fillGrad.addColorStop(
            0,
            `rgba(${sr}, ${sg}, ${sb}, ${(0.15 + beatPulse * 0.07 * pInt * act - layer * 0.03).toFixed(3)})`
          );
          fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        }
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // Top glowing ribbon stroke
        ctx.beginPath();
        for (let x = 0; x <= w + step; x += step) {
          const frac = Math.max(0, Math.min(1, x / Math.max(1, w)));
          const binIdx = Math.min(39, Math.floor(frac * 39));
          const env = Math.sin(frac * Math.PI);
          const specBoost = smoothedBins[binIdx] * (38 + (smoothBass * 34 + beatPulse * 28) * pInt * act);
          const y =
            midY +
            Math.sin(x * freq + phase + offset) * ampScale * env +
            Math.cos(x * freq * 0.55 - phase * 0.7 + layer) * (14 + specBoost * 0.55) * env;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const strokeAlpha = (0.55 + beatPulse * 0.25 * pInt * act - layer * 0.14).toFixed(3);
        const strokeGrad = ctx.createLinearGradient(0, 0, w, 0);
        strokeGrad.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0)`);
        strokeGrad.addColorStop(0.25, `rgba(${ar}, ${ag}, ${ab}, ${strokeAlpha})`);
        strokeGrad.addColorStop(0.75, `rgba(${sr}, ${sg}, ${sb}, ${strokeAlpha})`);
        strokeGrad.addColorStop(1, `rgba(${sr}, ${sg}, ${sb}, 0)`);
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = layer === 0 ? 2.6 : 1.6;
        ctx.shadowColor = layer % 2 === 0 ? curAccent : curSecondary;
        ctx.shadowBlur = (layer === 0 ? 18 : 10) + beatPulse * 18 * pInt * act;
        ctx.stroke();
        ctx.restore();
      }
    };

    drawStaticRef.current = drawFrame;

    if (reduceMotion) {
      wakeRef.current = null;
      state.activityFactor = 0;
      state.beatPulse = 0;
      state.smoothBass = 0;
      state.prevBass = 0;
      resetRestingBins();
      drawFrame();
      const onResizeStatic = () => {
        resize();
        drawFrame();
      };
      window.addEventListener('resize', onResizeStatic);
      return () => {
        drawStaticRef.current = null;
        window.removeEventListener('resize', onResizeStatic);
      };
    }

    const render = (now: number) => {
      if (powerManager.isSleeping() || !activeRef.current) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const isPlay = playingRef.current;
      const spec = isPlay ? audioEngine.getSpectrum(40) : null;
      stepBeatSync(
        state,
        dt,
        isPlay,
        trackBeatMapRef.current,
        trackIdRef.current,
        spec
      );

      const act = state.activityFactor;
      if (!isPlay && act < 0.005) {
        state.activityFactor = 0;
        state.beatPulse = 0;
        state.smoothBass = 0;
        state.prevBass = 0;
        resetRestingBins();
        drawFrame();
        rafId = null;
        return;
      }

      const binLerp = 1 - Math.exp(-dt * (isPlay ? 14 : 6));
      for (let i = 0; i < 40; i++) {
        const resting = 0.08 + Math.sin(i * 0.35) * 0.04;
        const target = isPlay && spec ? (spec[i] ?? 0.08) : resting;
        smoothedBins[i] += (target - smoothedBins[i]) * binLerp;
      }

      const pInt = pulseIntensityRef.current;
      phaseRef.current +=
        dt *
        (1.2 + state.smoothBass * 1.9 * pInt + state.beatPulse * 1.7 * pInt) *
        Math.max(0.05, act);
      drawFrame();

      if (!powerManager.isSleeping() && activeRef.current) {
        rafId = window.requestAnimationFrame(render);
      } else {
        rafId = null;
      }
    };

    const startLoop = () => {
      if (rafId !== null || powerManager.isSleeping() || !activeRef.current) return;
      if (canvas.width === 0 || canvas.height === 0) resize();
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(render);
    };

    wakeRef.current = startLoop;

    if (!powerManager.isSleeping() && activeRef.current) {
      if (playingRef.current || state.activityFactor >= 0.005) {
        startLoop();
      } else {
        resetRestingBins();
        drawFrame();
      }
    }

    const onResize = () => {
      if (powerManager.isSleeping()) return;
      resize();
      if (rafId === null && activeRef.current) drawFrame();
    };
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
          if (activeRef.current) {
            if (playingRef.current || state.activityFactor >= 0.005) {
              startLoop();
            } else {
              resetRestingBins();
              drawFrame();
            }
          }
        });
      }
    });
    window.addEventListener('resize', onResize);

    return () => {
      wakeRef.current = null;
      drawStaticRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
      window.removeEventListener('resize', onResize);
      unsubPower();
    };
  }, [reduceMotion]);

  useEffect(() => {
    if (active && playing && !reduceMotion && !powerManager.isSleeping()) {
      wakeRef.current?.();
    }
  }, [active, playing, reduceMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-85"
    />
  );
};

export const ExpandedPlayer: React.FC = () => {
  const { t, rtl } = useT();

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const trackBeatMap = usePlayerStore((s) => s.trackBeatMap);
  const playingContextLabel = usePlayerStore((s) => s.playingContextLabel);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLoadingStream = usePlayerStore((s) => s.isLoadingStream);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const favorites = usePlayerStore((s) => s.favorites);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const rightOpen = usePlayerStore((s) => s.rightOpen);
  const rightTab = usePlayerStore((s) => s.rightTab);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const glassPrefs = usePlayerStore((s) => s.glassPrefs);
  const reduceMotion = glassPrefs.reduceMotion;
  const pulseIntensity = getBeatPulseIntensityFactor(glassPrefs);
  const cinemaConfig = usePlayerStore((s) => s.cinemaConfig);
  const canGoBack = usePlayerStore((s) => s.canGoBack);
  const activeView = usePlayerStore((s) => s.activeView);
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);
  const isExpandedVisible = activeView === 'expanded' && !cinemaOpen;

  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const goBack = usePlayerStore((s) => s.goBack);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const toggleRightPanelTab = usePlayerStore((s) => s.toggleRightPanelTab);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);

  const [moreOpen, setMoreOpen] = useState(false);
  const [inlineLyricsOpen, setInlineLyricsOpen] = useState(true);
  const [livePosMs, setLivePosMs] = useState(() => audioEngine.getCurrentTimeMs());
  const [loopyExpanded, setLoopyExpanded] = useState(false);

  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const coverPulseRef = useRef<HTMLDivElement | null>(null);
  const auraGlowRef = useRef<HTMLDivElement | null>(null);
  const hasTrack = Boolean(currentTrack);
  const playingNow = isPlaying && hasTrack;
  const playingRef = useRef(playingNow);
  playingRef.current = playingNow;
  const pulseIntensityRef = useRef(pulseIntensity);
  pulseIntensityRef.current = pulseIntensity;
  const trackBeatMapRef = useRef(trackBeatMap);
  trackBeatMapRef.current = trackBeatMap;
  const trackIdRef = useRef(currentTrack?.id ?? null);
  trackIdRef.current = currentTrack?.id ?? null;
  const accentRgbRef = useRef<[number, number, number]>(hexToRgb(accentColor));
  accentRgbRef.current = hexToRgb(accentColor);
  const coverBeatStateRef = useRef<BeatSyncState>(createBeatSyncState());

  useEffect(() => {
    const beatState = coverBeatStateRef.current;

    const resetCoverPulse = () => {
      if (coverPulseRef.current) {
        coverPulseRef.current.style.transform = 'scale(1)';
        coverPulseRef.current.style.filter = 'none';
        coverPulseRef.current.style.willChange = 'auto';
      }
      if (auraGlowRef.current) {
        auraGlowRef.current.style.transform = 'scale(1)';
        auraGlowRef.current.style.opacity = '0.55';
        auraGlowRef.current.style.willChange = 'auto';
      }
    };

    if (!isExpandedVisible || !hasTrack || pulseIntensity <= 0) {
      beatState.activityFactor = 0;
      beatState.beatPulse = 0;
      beatState.smoothBass = 0;
      beatState.prevBass = 0;
      resetCoverPulse();
      return;
    }

    let rafId: number | null = null;
    let lastTime = performance.now();

    const render = (now: number) => {
      if (powerManager.isSleeping()) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const intensity = pulseIntensityRef.current;
      if (intensity <= 0) {
        beatState.activityFactor = 0;
        beatState.beatPulse = 0;
        beatState.smoothBass = 0;
        beatState.prevBass = 0;
        resetCoverPulse();
        rafId = null;
        return;
      }

      const playing = playingRef.current;
      stepBeatSync(beatState, dt, playing, trackBeatMapRef.current, trackIdRef.current, null);

      const act = beatState.activityFactor;
      if (!playing && act < 0.005) {
        beatState.activityFactor = 0;
        beatState.beatPulse = 0;
        beatState.smoothBass = 0;
        beatState.prevBass = 0;
        resetCoverPulse();
        rafId = null;
        return;
      }

      const beatPulse = beatState.beatPulse;
      const [ar, ag, ab] = accentRgbRef.current;

      if (coverPulseRef.current) {
        const scale = 1 + beatPulse * (0.064 * intensity) * act;
        const glowPx = Math.round((8 + beatPulse * 26 * act) * intensity);
        const glowAlpha = ((0.16 + beatPulse * 0.44 * act) * intensity).toFixed(3);
        coverPulseRef.current.style.willChange = 'transform';
        coverPulseRef.current.style.transform = `scale(${scale.toFixed(4)})`;
        coverPulseRef.current.style.filter = `drop-shadow(0 0 ${glowPx}px rgba(${ar}, ${ag}, ${ab}, ${glowAlpha}))`;
      }

      if (auraGlowRef.current) {
        const auraScale = 1 + beatPulse * (0.22 * intensity) * act;
        const auraOpacity = 0.45 + beatPulse * (0.45 * intensity) * act;
        auraGlowRef.current.style.willChange = 'transform';
        auraGlowRef.current.style.transform = `scale(${auraScale.toFixed(4)})`;
        auraGlowRef.current.style.opacity = auraOpacity.toFixed(3);
      }

      if (!powerManager.isSleeping()) {
        rafId = window.requestAnimationFrame(render);
      } else {
        rafId = null;
      }
    };

    const startLoop = () => {
      if (rafId !== null || powerManager.isSleeping()) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(render);
    };

    if (!powerManager.isSleeping() && (playingRef.current || beatState.activityFactor >= 0.005)) {
      startLoop();
    } else {
      resetCoverPulse();
    }

    const unsubPower = powerManager.subscribe((ps) => {
      if (ps.sleeping) {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        resetCoverPulse();
      } else if (
        rafId === null &&
        pulseIntensityRef.current > 0 &&
        (playingRef.current || beatState.activityFactor >= 0.005)
      ) {
        startLoop();
      }
    });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      unsubPower();
    };
  }, [isExpandedVisible, isPlaying, hasTrack, pulseIntensity, accentColor, cinemaConfig.adjust.coverGlows]);

  useEffect(() => {
    if (!inlineLyricsOpen || !isExpandedVisible) return;
    const initialMs = audioEngine.getCurrentTimeMs();
    setLivePosMs(initialMs);
    const synced = isRealSyncedLyrics(lyrics);
    const lines = lyrics?.lines ?? [];
    const offset = lyrics?.offset_ms ?? 0;
    let lastIdx = synced ? findActiveLineIndex(lines, initialMs + offset) : -1;

    const unsubTime = audioEngine.subscribeTime((ms) => {
      if (powerManager.isSleeping() || !synced) return;
      const nextIdx = findActiveLineIndex(lines, ms + offset);
      if (nextIdx !== lastIdx) {
        lastIdx = nextIdx;
        setLivePosMs(ms);
      }
    });
    const unsubPower = powerManager.subscribe((ps) => {
      if (!ps.sleeping) {
        const curMs = audioEngine.getCurrentTimeMs();
        lastIdx = synced ? findActiveLineIndex(lines, curMs + offset) : -1;
        setLivePosMs(curMs);
      }
    });
    return () => {
      unsubTime();
      unsubPower();
    };
  }, [inlineLyricsOpen, isExpandedVisible, lyrics]);

  const handleOpenArtist = async (artistName: string) => {
    const clean = artistName.trim();
    if (!clean) return;
    if (isTauriEnv()) {
      try {
        const res = await api.spotifySearchAll(clean, 'artists');
        const uri =
          res.artists?.[0]?.uri ||
          (res.top_result?.kind === 'artist' ? res.top_result.uri : null);
        if (uri) {
          await openSpotifyArtist(uri);
          return;
        }
      } catch {
        // fallback to search
      }
    }
    navigateToSearch(clean);
  };

  const artUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'hero', artworkQuality);
  const isFav = currentTrack ? favorites.some((f) => f.id === currentTrack.id) : false;
  const releaseLabel = formatReleaseDate(currentTrack?.release_date);
  const artistsList = currentTrack?.artist
    ? currentTrack.artist
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
    : [];

  const coverShape = cinemaConfig.adjust.coverShape;
  const isSynced = isRealSyncedLyrics(lyrics);
  const effectiveMs = livePosMs + (lyrics?.offset_ms ?? 0);
  const activeIdx = isSynced && lyrics ? findActiveLineIndex(lyrics.lines, effectiveMs) : -1;
  const activeLine = activeIdx >= 0 && lyrics ? lyrics.lines[activeIdx] : null;
  const nextLine =
    activeIdx >= 0 && lyrics && activeIdx + 1 < lyrics.lines.length
      ? lyrics.lines[activeIdx + 1]
      : null;

  const VolumeIcon =
    muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="glass-panel relative flex h-full w-full flex-col overflow-hidden">
      {/* Subtle ambient cover wash & glowing animated audio wave ribbon */}
      {artUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20 blur-3xl saturate-150"
          style={{
            backgroundImage: `url("${artUrl}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 24% 38%, ${accentColor}26, transparent 58%), radial-gradient(circle at 78% 64%, ${secondaryColor}22, transparent 60%)`,
        }}
      />
      <WaveRibbonCanvas
        accent={accentColor}
        secondary={secondaryColor}
        playing={isPlaying && Boolean(currentTrack)}
        active={isExpandedVisible}
        reduceMotion={reduceMotion}
        pulseIntensity={pulseIntensity}
        trackBeatMap={trackBeatMap}
        trackId={currentTrack?.id ?? null}
      />

      {/* Top Header */}
      <header className="relative z-20 flex items-center justify-between gap-3 px-6 pt-5 pb-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => (canGoBack ? goBack() : setActiveView('home'))}
            title={t('titlebar.back')}
            className="glass-pill flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/75 hover:text-white"
          >
            <ArrowLeft className={`h-4 w-4 ${rtl ? 'rotate-180' : ''}`} />
          </button>
          <div className="glass-pill flex items-center gap-2 truncate rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--aether-accent)]" />
            <span className="truncate">
              {!playingContextLabel || playingContextLabel === 'From Home' ? t('player.nowPlaying') : playingContextLabel}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!currentTrack}
            onClick={() => setCinemaOpen(true)}
            title={t('player.openCinemaTooltip')}
            className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/85 hover:text-white disabled:opacity-40"
          >
            <Clapperboard className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
            <span>{t('player.cinema')}</span>
          </button>
        </div>
      </header>

      {/* Main Content Body */}
      <div className="aether-scroll relative z-10 flex flex-1 min-h-0 items-center justify-center overflow-y-auto px-6 py-4 md:px-10">
        {!currentTrack ? (
          <div className="flex flex-col items-center justify-center gap-4 text-center max-w-md">
            <div className="flex h-36 w-36 items-center justify-center rounded-3xl border border-white/15 bg-white/[0.06] shadow-2xl">
              <Music className="h-14 w-14 text-white/30" />
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-white">{t('player.nothingPlaying')}</h2>
              <p className="mt-1 text-sm text-white/60">
                {t('player.nothingPlayingDesc')}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid w-full max-w-5xl grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(260px,380px)_minmax(0,1fr)] lg:gap-12">
            {/* LEFT COLUMN: Large Cover Art */}
            <div className="flex flex-col items-center justify-center">
              <div className="relative flex items-center justify-center">
                {cinemaConfig.adjust.coverGlows && (
                  <div
                    ref={auraGlowRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-6 rounded-[40px] opacity-55 blur-3xl"
                    style={{
                      background: `radial-gradient(circle, ${accentColor}88, ${secondaryColor}33 65%, transparent 80%)`,
                    }}
                  />
                )}

                <div ref={coverPulseRef}>
                  {coverShape === 'vinyl' ? (
                    <div
                      className={`relative flex h-64 w-64 sm:h-76 sm:w-76 xl:h-88 xl:w-88 items-center justify-center rounded-full border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.75)] ${
                        isPlaying ? 'animate-vinyl' : 'animate-vinyl-paused'
                      }`}
                      style={{
                        background:
                          'repeating-radial-gradient(circle at center, #11131a 0px, #11131a 2px, #1a1d28 3px, #0d0f16 5px)',
                      }}
                    >
                      <div
                        onClick={() => {
                          if (artUrl) {
                            usePlayerStore.getState().openLightbox({
                              url: artUrl,
                              title: currentTrack.title,
                              subtitle: currentTrack.artist,
                            });
                          }
                        }}
                        title={artUrl ? 'Click to view full artwork' : undefined}
                        className={`relative h-32 w-32 sm:h-36 sm:w-36 overflow-hidden rounded-full border-4 border-black/75 shadow-2xl ${artUrl ? 'cursor-zoom-in' : ''}`}
                      >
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
                        <div className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30 bg-[#08090f]" />
                      </div>
                    </div>
                  ) : (
                    <div
                      onClick={() => {
                        if (artUrl) {
                          usePlayerStore.getState().openLightbox({
                            url: artUrl,
                            title: currentTrack.title,
                            subtitle: currentTrack.artist,
                          });
                        }
                      }}
                      title={artUrl ? 'Click to view full artwork' : undefined}
                      className={`relative h-64 w-64 sm:h-76 sm:w-76 xl:h-88 xl:w-88 overflow-hidden border border-white/20 bg-white/[0.06] shadow-[0_28px_80px_rgba(0,0,0,0.7)] transition-[border-radius,transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                        artUrl ? 'cursor-zoom-in hover:scale-[1.015]' : ''
                      } ${
                        coverShape === 'circle'
                          ? 'rounded-full'
                          : coverShape === 'square'
                            ? 'rounded-lg'
                            : 'rounded-[28px]'
                      }`}
                    >
                      {artUrl ? (
                        <img
                          src={artUrl}
                          alt={currentTrack.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <Music className="h-16 w-16 text-white/25" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Metadata, Seekbar, Transport, Volume, Actions */}
            <div className="flex min-w-0 flex-col gap-5">
              {/* Title + Artist + Like */}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <h1 className="truncate text-2xl sm:text-3xl xl:text-4xl font-black tracking-tight text-white">
                    {currentTrack.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm sm:text-base font-medium text-white/70">
                    {artistsList.length > 0 ? (
                      artistsList.map((artistName, idx) => (
                        <React.Fragment key={`${artistName}-${idx}`}>
                          <button
                            type="button"
                            onClick={() => void handleOpenArtist(artistName)}
                            className="hover:text-white hover:underline transition-colors text-left"
                          >
                            {artistName}
                          </button>
                          {idx < artistsList.length - 1 && (
                            <span className="text-white/40">,</span>
                          )}
                        </React.Fragment>
                      ))
                    ) : (
                      <span>{currentTrack.artist}</span>
                    )}
                  </div>

                  {(currentTrack.album || releaseLabel) && (
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-white/55">
                      {currentTrack.album && (
                        <span className="truncate max-w-xs">{currentTrack.album}</span>
                      )}
                      {releaseLabel && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium text-white/75">
                          <Calendar className="h-3 w-3 text-[var(--aether-secondary)]" />
                          {releaseLabel}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => void toggleFavorite(currentTrack)}
                  title={isFav ? t('player.likeRemove') : t('player.likeSave')}
                  className={`glass-pill flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                    isFav ? 'text-rose-400' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Heart className={`h-5 w-5 ${isFav ? 'fill-rose-400' : ''}`} />
                </button>
              </div>

              {/* Seekbar + Loopy toggle */}
              <div className="space-y-1.5">
                <LoopySeekbar showLoopyControls={loopyExpanded} />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setLoopyExpanded((v) => !v)}
                    className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition-[transform,color,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                      loopyExpanded
                        ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                        : 'border-white/10 bg-white/[0.05] text-white/55 hover:text-white'
                    }`}
                  >
                    {loopyExpanded ? t('player.hideLoopyAB') : t('player.loopAB')}
                  </button>
                </div>
              </div>

              {/* Main Transport */}
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  title={`${t('player.shuffle')} (S)`}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${
                    shuffle ? 'text-[var(--aether-secondary)]' : 'text-white/60 hover:text-white'
                  }`}
                >
                  <Shuffle className="h-4.5 w-4.5" />
                </button>

                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => void prevTrack()}
                    title={t('player.previous')}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white transition-[transform,color,background-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <SkipBack className="h-5 w-5 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void togglePlay()}
                    title={isPlaying ? `${t('player.pause')} (Space)` : `${t('player.play')} (Space)`}
                    className="accent-glow-btn flex h-14 w-14 items-center justify-center rounded-full text-white shadow-xl"
                  >
                    {isLoadingStream ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="h-6 w-6 fill-current" />
                    ) : (
                      <Play className="h-6 w-6 fill-current translate-x-[1px]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void nextTrack()}
                    title={t('player.next')}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white transition-[transform,color,background-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <SkipForward className="h-5 w-5 fill-current" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={cycleRepeatMode}
                  title={`${t('player.repeat')}: ${repeatMode} (R)`}
                  className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${
                    repeatMode !== 'off'
                      ? 'text-[var(--aether-secondary)]'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  {repeatMode === 'one' ? (
                    <Repeat1 className="h-4.5 w-4.5" />
                  ) : (
                    <Repeat className="h-4.5 w-4.5" />
                  )}
                  {repeatMode !== 'off' && (
                    <span className="absolute bottom-1.5 h-1 w-1 rounded-full bg-[var(--aether-secondary)]" />
                  )}
                </button>
              </div>

              {/* Bottom Utility Bar: Volume + Lyrics + Queue + ... */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {/* Mute & Volume */}
                <div className="glass-pill flex items-center gap-2 rounded-full px-3 py-1.5">
                  <button
                    type="button"
                    onClick={toggleMute}
                    title={muted ? `${t('player.unmute')} (M)` : `${t('player.mute')} (M)`}
                    className="text-white/75 hover:text-white transition-colors"
                  >
                    <VolumeIcon className="h-4 w-4" />
                  </button>
                  <FluidSlider
                    value={muted ? 0 : volume}
                    min={0}
                    max={1}
                    step={0.01}
                    onChange={(v) => setVolume(Math.round(v * 100) / 100)}
                    ariaLabel={t('player.volume')}
                    className="w-24 sm:w-28"
                  />
                </div>

                {/* Lyrics, Queue, More (...) */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInlineLyricsOpen((v) => !v)}
                    title={t('player.inlineLyricsTooltip')}
                    className={`glass-pill flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      inlineLyricsOpen
                        ? 'border-[var(--aether-accent)]/55 text-[var(--aether-accent)]'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <Mic2 className="h-3.5 w-3.5" />
                    <span>{t('player.lyrics')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleRightPanelTab('queue')}
                    title={t('player.inlineQueueTooltip')}
                    className={`glass-pill flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                      rightOpen && rightTab === 'queue'
                        ? 'border-[var(--aether-accent)]/55 text-[var(--aether-accent)]'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    <ListMusic className="h-3.5 w-3.5" />
                    <span>{t('player.queue')}</span>
                  </button>

                  {/* Shared Frosted-Glass Overglow Portal Menu (...) */}
                  <div className="relative">
                    <button
                      ref={moreBtnRef}
                      type="button"
                      onClick={() => setMoreOpen((v) => !v)}
                      title={t('player.moreControls')}
                      aria-label={t('player.moreControls')}
                      className={`glass-pill flex h-8 w-8 items-center justify-center rounded-full ${
                        moreOpen ? 'text-white bg-white/15' : 'text-white/75 hover:text-white'
                      }`}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>

                    <PlayerMoreMenu
                      open={moreOpen}
                      anchorEl={moreBtnRef.current}
                      onClose={() => setMoreOpen(false)}
                    />
                  </div>
                </div>
              </div>

              {/* Inline Lyrics Preview Card */}
              {inlineLyricsOpen && (
                <div className="glass-card rounded-2xl px-4 py-3 text-start">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-white/50">
                      {t('player.liveLyricsPreview')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveView('lyrics')}
                      className="text-[11px] font-semibold text-[var(--aether-accent)] hover:underline"
                    >
                      {t('player.fullLyrics')}
                    </button>
                  </div>
                  {activeLine ? (
                    <div className="space-y-1.5 overflow-hidden">
                      <p
                        key={`active-${activeIdx}`}
                        dir={isRtlText(activeLine.text) ? 'rtl' : 'ltr'}
                        className="origin-left text-sm sm:text-base font-bold text-white leading-snug transition-[transform,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] scale-[1.02] opacity-100"
                        style={{
                          textShadow: '0 0 18px rgba(255, 255, 255, 0.35)',
                        }}
                      >
                        {activeLine.text}
                      </p>
                      {nextLine && (
                        <p
                          key={`next-${activeIdx + 1}`}
                          dir={isRtlText(nextLine.text) ? 'rtl' : 'ltr'}
                          className="origin-left text-xs text-white/45 truncate transition-[transform,opacity] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] scale-[0.98] opacity-65"
                        >
                          {nextLine.text}
                        </p>
                      )}
                    </div>
                  ) : lyrics?.plain_text ? (
                    <p className="line-clamp-2 text-xs text-white/65 leading-relaxed">
                      {lyrics.plain_text}
                    </p>
                  ) : (
                    <p className="text-xs text-white/45">
                      {t('player.lyricsFallback')}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
