import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { APPLE_EASE, SPRING_SNAPPY } from '../lib/motion';
import { getBeatPulseIntensityFactor, type HeroCircleStyleId } from '../lib/themes';
import {
  Calendar,
  Clock,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  LogIn,
  Music,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Star,
  User,
} from 'lucide-react';
import {
  formatReleaseDate,
  getThumbnailUrl,
  getTimeGreeting,
} from '../lib/format';
import { useT } from '../lib/i18n';
import { api, isTauriEnv } from '../lib/tauri';
import { audioEngine } from '../lib/audioEngine';
import { powerManager } from '../lib/powerManager';
import { HeroBackgroundCanvas } from './HeroBackgroundCanvas';
import { usePlayerStore } from '../store/playerStore';
import type { HomeCard, ListeningStats, Playlist, Track } from '../types/aether';

const DAILY_LISTENING_STORAGE_KEY = 'aether_daily_listening_v1';

const HOME_RETURN_CONTAINER = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.06,
      delayChildren: 0.04,
    },
  },
} as const;

const HOME_RETURN_HERO = {
  hidden: { opacity: 0, y: 14, scale: 0.99 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.46, ease: APPLE_EASE },
  },
} as const;

const HOME_RETURN_STATS = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.46, ease: APPLE_EASE },
  },
} as const;

const HOME_RETURN_SECTION = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.46, ease: APPLE_EASE },
  },
} as const;

interface DailyListeningEntry {
  ms: number;
  plays: number;
}

interface DailyListeningLedger {
  lastTotalMs: number;
  lastTotalPlays: number;
  days: Record<string, DailyListeningEntry>;
}

interface DailyListeningBar {
  key: string;
  height: number;
  title: string;
  isToday: boolean;
}

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLast7Days(): { key: string; label: string }[] {
  const now = new Date();
  const days: { key: string; label: string }[] = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    days.push({
      key: getLocalDateKey(dt),
      label: dt.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }),
    });
  }
  return days;
}

function readDailyListeningLedger(): DailyListeningLedger {
  try {
    const raw = localStorage.getItem(DAILY_LISTENING_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyListeningLedger>;
      const days: Record<string, DailyListeningEntry> = {};
      if (parsed.days && typeof parsed.days === 'object') {
        for (const [k, v] of Object.entries(parsed.days)) {
          if (v && typeof v === 'object') {
            const ms = Number((v as DailyListeningEntry).ms);
            const plays = Number((v as DailyListeningEntry).plays);
            days[k] = {
              ms: Number.isFinite(ms) && ms > 0 ? ms : 0,
              plays: Number.isFinite(plays) && plays > 0 ? plays : 0,
            };
          }
        }
      }
      return {
        lastTotalMs:
          Number.isFinite(parsed.lastTotalMs) && (parsed.lastTotalMs ?? 0) >= 0
            ? (parsed.lastTotalMs as number)
            : 0,
        lastTotalPlays:
          Number.isFinite(parsed.lastTotalPlays) && (parsed.lastTotalPlays ?? 0) >= 0
            ? (parsed.lastTotalPlays as number)
            : 0,
        days,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { lastTotalMs: 0, lastTotalPlays: 0, days: {} };
}

function build7DayBars(ledger: DailyListeningLedger): DailyListeningBar[] {
  const windowDays = getLast7Days();
  const entries = windowDays.map((d) => ledger.days[d.key] ?? { ms: 0, plays: 0 });
  const maxMs = Math.max(...entries.map((e) => e.ms), 0);
  const maxPlays = Math.max(...entries.map((e) => e.plays), 0);

  return windowDays.map((d, idx) => {
    const entry = entries[idx];
    const mins = Math.round(entry.ms / 60000);
    const playLabel = entry.plays === 1 ? 'play' : 'plays';
    let height = 4;
    if (entry.ms > 0 || entry.plays > 0) {
      const ratio =
        maxMs > 0
          ? entry.ms / maxMs
          : maxPlays > 0
            ? entry.plays / maxPlays
            : 0;
      height = Math.max(6, Math.min(36, Math.round(4 + ratio * 32)));
    }
    return {
      key: d.key,
      height,
      title: `${d.label}: ${mins} min · ${entry.plays} ${playLabel}`,
      isToday: idx === 6,
    };
  });
}

function reconcileDailyListening(stats: ListeningStats | null): DailyListeningBar[] {
  const ledger = readDailyListeningLedger();
  const windowDays = getLast7Days();
  const validKeys = new Set(windowDays.map((d) => d.key));
  const prunedDays: Record<string, DailyListeningEntry> = {};
  for (const key of Object.keys(ledger.days)) {
    if (validKeys.has(key)) {
      prunedDays[key] = ledger.days[key];
    }
  }
  ledger.days = prunedDays;

  if (stats) {
    const todayKey = windowDays[windowDays.length - 1].key;
    const totalMs = Math.max(0, stats.total_ms || 0);
    const totalPlays = Math.max(0, stats.total_plays || 0);
    const hasHistory = Object.keys(ledger.days).length > 0;

    if (!hasHistory && ledger.lastTotalMs === 0 && ledger.lastTotalPlays === 0) {
      if (totalPlays > 0 || totalMs > 0) {
        ledger.days[todayKey] = { ms: totalMs, plays: totalPlays };
      }
    } else {
      const deltaMs =
        totalMs >= ledger.lastTotalMs ? totalMs - ledger.lastTotalMs : totalMs;
      const deltaPlays =
        totalPlays >= ledger.lastTotalPlays
          ? totalPlays - ledger.lastTotalPlays
          : totalPlays;
      if (deltaMs > 0 || deltaPlays > 0) {
        const cur = ledger.days[todayKey] ?? { ms: 0, plays: 0 };
        ledger.days[todayKey] = {
          ms: cur.ms + deltaMs,
          plays: cur.plays + deltaPlays,
        };
      }
    }

    ledger.lastTotalMs = totalMs;
    ledger.lastTotalPlays = totalPlays;

    try {
      localStorage.setItem(DAILY_LISTENING_STORAGE_KEY, JSON.stringify(ledger));
    } catch {
      // ignore storage errors
    }
  }

  return build7DayBars(ledger);
}

export const HomeView: React.FC = React.memo(() => {
  const homeSections = usePlayerStore((s) => s.homeSections);
  const homeLoading = usePlayerStore((s) => s.homeLoading);
  const stats = usePlayerStore((s) => s.stats);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const trackBeatMap = usePlayerStore((s) => s.trackBeatMap);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const activeView = usePlayerStore((s) => s.activeView);
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);
  const glassPrefs = usePlayerStore((s) => s.glassPrefs);
  const heroSceneId = glassPrefs.heroSceneId ?? 'waves';
  const heroCircleStyle = glassPrefs.heroCircleStyle ?? 'bars';
  const pulseIntensity = getBeatPulseIntensityFactor(glassPrefs);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);
  const openingEntityUri = usePlayerStore((s) => s.openingEntityUri);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const refreshHome = usePlayerStore((s) => s.refreshHome);
  const openSpotifyEntity = usePlayerStore((s) => s.openSpotifyEntity);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);
  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);
  const showToast = usePlayerStore((s) => s.showToast);

  const systemReducedMotion = useReducedMotion();
  const prefReduceMotion = glassPrefs.reduceMotion;
  const shouldReduceMotion = Boolean(systemReducedMotion || prefReduceMotion);

  const reducedContainer = {
    hidden: {},
    visible: { transition: { staggerChildren: 0 } },
  } as const;
  const reducedItem = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: 0.12, ease: APPLE_EASE } },
  } as const;

  const [activeChip, setActiveChip] = useState<'all' | 'music' | 'podcasts' | 'audiobooks'>('all');
  const [playingEntityUri, setPlayingEntityUri] = useState<string | null>(null);
  const { t, lang } = useT();
  const [greeting, setGreeting] = useState(() => getTimeGreeting(new Date(), lang));
  const [artFallbackStage, setArtFallbackStage] = useState<0 | 1 | 2>(0);
  const [dailyBars, setDailyBars] = useState<DailyListeningBar[]>(() =>
    build7DayBars(readDailyListeningLedger())
  );
  const heroRafRef = useRef<number | null>(null);
  const heroBannerRef = useRef<HTMLElement | null>(null);
  const circleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const circleRef = useRef<HTMLDivElement | null>(null);
  const heroHaloRef = useRef<HTMLDivElement | null>(null);
  const heroCircleStyleRef = useRef<HeroCircleStyleId>(heroCircleStyle);
  heroCircleStyleRef.current = heroCircleStyle;
  const pulseIntensityRef = useRef(pulseIntensity);
  pulseIntensityRef.current = pulseIntensity;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const isHomeVisible = activeView === 'home' && !cinemaOpen;
  const isHomeVisibleRef = useRef(isHomeVisible);
  isHomeVisibleRef.current = isHomeVisible;
  const trackBeatMapRef = useRef(trackBeatMap);
  trackBeatMapRef.current = trackBeatMap;
  const currentTrackIdRef = useRef<string | null>(currentTrack?.id ?? null);
  currentTrackIdRef.current = currentTrack?.id ?? null;

  const vizStateRef = useRef({
    activityFactor: 0,
    beatPulse: 0,
    smoothBass: 0,
    prevBass: 0,
    avgBass: 0.15,
    peakBass: 0.22,
    peakSpec: 0.22,
    rotPhase: 0,
    rippleCooldown: 0,
    ripples: [] as { radius: number; alpha: number; width: number; useSecondary: boolean }[],
    smoothedBars: new Float32Array(48),
  });
  const wakeVizRef = useRef<(() => void) | null>(null);

  const heroTrack = currentTrack || favorites[0] || null;
  const hasHeroTrack = Boolean(heroTrack);

  useEffect(() => {
    setGreeting(getTimeGreeting(new Date(), lang));
    const id = window.setInterval(() => {
      const next = getTimeGreeting(new Date(), lang);
      setGreeting((prev) => (prev === next ? prev : next));
    }, 30_000);
    return () => window.clearInterval(id);
  }, [lang]);

  useEffect(() => {
    setDailyBars(reconcileDailyListening(stats));
  }, [stats?.total_ms, stats?.total_plays]);

  useEffect(() => {
    return () => {
      if (heroRafRef.current !== null) {
        window.cancelAnimationFrame(heroRafRef.current);
        heroRafRef.current = null;
      }
    };
  }, []);

  // Beat-reactive hero circle visualizer (6 styles) with smooth bloom-in on play, smooth fade-out on pause, and 360-degree uniform symmetry
  useEffect(() => {
    const canvas = circleCanvasRef.current;
    const circleEl = circleRef.current;
    const state = vizStateRef.current;

    if (shouldReduceMotion || !hasHeroTrack || !canvas) {
      wakeVizRef.current = null;
      state.activityFactor = 0;
      state.beatPulse = 0;
      state.smoothBass = 0;
      state.prevBass = 0;
      state.ripples.length = 0;
      state.smoothedBars.fill(0);
      if (circleEl) {
        circleEl.style.transform = 'scale(1)';
        circleEl.style.willChange = 'auto';
        circleEl.style.boxShadow =
          '0 0 6px rgba(0, 0, 0, 0), 0 14px 30px -10px rgba(0,0,0,0.65)';
      }
      if (heroHaloRef.current) {
        heroHaloRef.current.style.transform = 'scale(1)';
        heroHaloRef.current.style.opacity = '0.4';
      }
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const GLOW_PAD = 40;
    let dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
    let circleRadius = 56;
    let maxOuterRadius = 94;
    let canvasSize = Math.ceil((maxOuterRadius + GLOW_PAD) * 2);
    if (canvasSize % 2 !== 0) canvasSize += 1;

    const syncCanvasMetrics = () => {
      if (powerManager.isSleeping() || powerManager.isPanelAnimating()) return;
      const el = circleRef.current;
      const bannerEl = heroBannerRef.current;
      const measuredCircle = el && el.offsetWidth > 0 ? el.offsetWidth / 2 : 56;
      const bannerHeight = bannerEl && bannerEl.clientHeight > 0 ? bannerEl.clientHeight : 224;
      const verticalClear = bannerHeight / 2 - 18;
      let rightClear = verticalClear;
      if (bannerEl && el) {
        const bannerRect = bannerEl.getBoundingClientRect();
        const circleRect = el.getBoundingClientRect();
        if (bannerRect.width > 0 && circleRect.width > 0) {
          rightClear = bannerRect.right - (circleRect.left + circleRect.width / 2) - 18;
        }
      }
      dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 3));
      circleRadius = measuredCircle;
      maxOuterRadius = Math.max(
        circleRadius + 16,
        Math.floor(Math.min(verticalClear, rightClear))
      );
      let rawSize = Math.ceil((maxOuterRadius + GLOW_PAD) * 2);
      if (rawSize % 2 !== 0) rawSize += 1;
      canvasSize = rawSize;
      canvas.style.width = `${canvasSize}px`;
      canvas.style.height = `${canvasSize}px`;
      canvas.width = Math.round(canvasSize * dpr);
      canvas.height = Math.round(canvasSize * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const haloEl = heroHaloRef.current;
      if (haloEl) {
        const haloDia = Math.min(Math.round(maxOuterRadius * 2), Math.round(circleRadius * 2 + 44));
        haloEl.style.width = `${haloDia}px`;
        haloEl.style.height = `${haloDia}px`;
      }
    };

    if (!powerManager.isSleeping()) {
      syncCanvasMetrics();
    } else {
      canvas.width = 0;
      canvas.height = 0;
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        syncCanvasMetrics();
      });
      if (circleEl) resizeObserver.observe(circleEl);
      if (heroBannerRef.current) resizeObserver.observe(heroBannerRef.current);
    }

    const parseRgb = (val: string, fallback: [number, number, number]): [number, number, number] => {
      const c = val.trim();
      if (c.startsWith('#')) {
        const h = c.slice(1);
        if (h.length === 3) {
          return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
        }
        if (h.length >= 6) {
          return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
        }
      }
      const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
      return fallback;
    };

    const readColors = () => {
      const cs = getComputedStyle(document.documentElement);
      return {
        accent: parseRgb(cs.getPropertyValue('--accent') || cs.getPropertyValue('--aether-accent'), [249, 168, 184]),
        secondary: parseRgb(cs.getPropertyValue('--aether-secondary'), [192, 132, 252]),
      };
    };

    let colors = readColors();
    const onThemeChanged = () => {
      colors = readColors();
    };
    window.addEventListener('aether-theme-changed', onThemeChanged);

    const barCount = 48;
    const halfCount = 24;
    const quadCount = barCount / 4; // 12 bars per 90-deg quadrant for uniform 360-deg symmetry
    const halfQuad = quadCount / 2; // 6 mirrored bins per half-quadrant
    const activeBands = new Float32Array(halfQuad);
    const symmetricTarget = new Float32Array(barCount);
    let rafId: number | null = null;
    let wakeMeasureRaf: number | null = null;
    let lastTime = performance.now();

    const render = (now: number) => {
      if (powerManager.isSleeping() || !isHomeVisibleRef.current) {
        rafId = null;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const playing = isPlayingRef.current;
      if (playing) {
        state.activityFactor += (1 - state.activityFactor) * (1 - Math.exp(-dt * 4.5));
      } else {
        state.activityFactor += (0 - state.activityFactor) * (1 - Math.exp(-dt * 3.0));
      }

      const act = state.activityFactor;

      if (!playing && act < 0.005) {
        state.activityFactor = 0;
        state.beatPulse = 0;
        state.smoothBass = 0;
        state.prevBass = 0;
        state.ripples.length = 0;
        state.smoothedBars.fill(0);
        if (circleRef.current) {
          circleRef.current.style.transform = 'scale(1)';
          circleRef.current.style.willChange = 'auto';
          circleRef.current.style.boxShadow = `0 0 6px rgba(${colors.accent[0]}, ${colors.accent[1]}, ${colors.accent[2]}, 0.180), 0 14px 30px -10px rgba(0,0,0,0.65)`;
        }
        if (heroHaloRef.current) {
          heroHaloRef.current.style.transform = 'scale(1)';
          heroHaloRef.current.style.opacity = '0.4';
        }
        ctx.clearRect(0, 0, canvasSize, canvasSize);
        rafId = null;
        return;
      }

      let rawSpec: Float32Array | number[] | null = null;
      let targetBass = 0;
      let bassDelta = 0;
      if (playing) {
        rawSpec = audioEngine.getSpectrum(halfCount);
        const bm = trackBeatMapRef.current;
        const useBeatMap = Boolean(
          bm && bm.track_id === currentTrackIdRef.current && bm.envelope.length > 0
        );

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
          targetBass = envVal;
          state.smoothBass += (envVal - state.smoothBass) * (1 - Math.exp(-dt * 28));

          // O(log N) binary search for largest index where beats_ms[idx] <= timeMs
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
            // Convert track-time age into real wall-clock ms so pulse decay matches active speed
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
          bassDelta = targetBass - state.prevBass;
          state.prevBass = targetBass;
        } else {
          const bass = audioEngine.getBassEnergy();
          const lowBinsAvg =
            ((rawSpec[0] ?? 0) + (rawSpec[1] ?? 0) + (rawSpec[2] ?? 0) + (rawSpec[3] ?? 0)) * 0.25;
          const rawBass = bass * 0.65 + lowBinsAvg * 0.55;

          // Fast-beat dynamic range tracker (never gets accustomed to steady/fast beats)
          if (rawBass > state.peakBass) {
            state.peakBass += (rawBass - state.peakBass) * (1 - Math.exp(-dt * 18));
          } else {
            state.peakBass = Math.max(0.08, state.peakBass * Math.exp(-dt * 1.1));
          }
          // Track the floor/trough between beats slowly so repeating kicks always swing full 0..1
          if (rawBass < state.avgBass) {
            state.avgBass += (rawBass - state.avgBass) * (1 - Math.exp(-dt * 6.0));
          } else {
            state.avgBass += (rawBass - state.avgBass) * (1 - Math.exp(-dt * 0.45));
          }
          const dynRange = Math.max(0.06, state.peakBass - state.avgBass * 0.85);
          targetBass = Math.min(1, Math.max(0, (rawBass - state.avgBass * 0.72) / dynRange));

          bassDelta = targetBass - state.prevBass;
          const kickDelta = Math.max(0, bassDelta);
          // Ultra-snappy transient + swing pulse compatible with rapid 140-180+ BPM beats
          const kickTarget = Math.min(1, Math.pow(targetBass, 0.75) * 0.95 + kickDelta * 5.5);
          const pulseAlpha = kickTarget > state.beatPulse ? 1 - Math.exp(-dt * 65) : 1 - Math.exp(-dt * 18);
          state.beatPulse += (kickTarget - state.beatPulse) * pulseAlpha;
          state.smoothBass += (targetBass - state.smoothBass) * (1 - Math.exp(-dt * 28));
          state.prevBass = targetBass;
        }
      } else {
        state.beatPulse += (0 - state.beatPulse) * (1 - Math.exp(-dt * 8));
        state.smoothBass += (0 - state.smoothBass) * (1 - Math.exp(-dt * 6));
        state.prevBass = 0;
      }

      const smoothBass = state.smoothBass;
      const beatPulse = state.beatPulse;
      state.rotPhase += dt * (0.65 + smoothBass * 1.65) * Math.max(0.15, act);
      const rotPhase = state.rotPhase;

      const pInt = pulseIntensityRef.current;

      // Crisp, rapid, high-visibility beat thump on album circle (snaps up & down on every fast beat)
      if (circleRef.current) {
        const shouldPulseTransform = pInt > 0 && act > 0.005;
        circleRef.current.style.willChange = shouldPulseTransform ? 'transform' : 'auto';
        const scale = pInt > 0 ? 1 + beatPulse * (0.17 * pInt) * act : 1;
        circleRef.current.style.transform = shouldPulseTransform ? `scale(${scale.toFixed(4)})` : 'scale(1)';
        const glowAlpha = (pInt > 0 ? 0.18 + beatPulse * (0.82 * pInt) * act : 0.18).toFixed(3);
        const glowSpread = pInt > 0 ? Math.round(6 + beatPulse * (28 * pInt) * act) : 6;
        circleRef.current.style.boxShadow = `0 0 ${glowSpread}px rgba(${colors.accent[0]}, ${colors.accent[1]}, ${colors.accent[2]}, ${glowAlpha}), 0 14px 30px -10px rgba(0,0,0,0.65)`;
      }
      if (heroHaloRef.current) {
        const haloScale = pInt > 0 ? 1 + beatPulse * (0.34 * pInt) * act : 1;
        heroHaloRef.current.style.transform = `scale(${haloScale.toFixed(4)})`;
        heroHaloRef.current.style.opacity = (
          pInt > 0 ? 0.4 + beatPulse * (0.58 * pInt) * act : 0.4
        ).toFixed(3);
      }

      ctx.clearRect(0, 0, canvasSize, canvasSize);

      const style = heroCircleStyleRef.current;
      if (style !== 'none') {
        // Build 4-fold radially symmetric spectrum from active low/mid FFT bins (uniform 360-deg reactivity)
        if (playing && rawSpec) {
          let frameMax = 0;
          for (let b = 0; b < halfQuad; b++) {
            const binA = b * 2;
            const binB = binA + 1;
            const raw = ((rawSpec[binA] ?? 0) * 0.6 + (rawSpec[binB] ?? 0) * 0.4);
            if (raw > frameMax) frameMax = raw;
          }
          if (frameMax > state.peakSpec) {
            state.peakSpec += (frameMax - state.peakSpec) * (1 - Math.exp(-dt * 12));
          } else {
            state.peakSpec = Math.max(0.14, state.peakSpec * Math.exp(-dt * 0.25));
          }
          const specGain = 1 / Math.max(0.14, state.peakSpec);
          for (let b = 0; b < halfQuad; b++) {
            const binA = b * 2;
            const binB = binA + 1;
            const raw = ((rawSpec[binA] ?? 0) * 0.6 + (rawSpec[binB] ?? 0) * 0.4) * specGain;
            const weight = 0.85 + (b / (halfQuad - 1)) * 0.35;
            activeBands[b] = Math.min(1, Math.max(0, raw * weight));
          }
          for (let i = 0; i < barCount; i++) {
            const qIdx = i % quadCount;
            const bandIdx = qIdx < halfQuad ? qIdx : quadCount - 1 - qIdx;
            symmetricTarget[i] = activeBands[bandIdx];
          }
        } else {
          symmetricTarget.fill(0);
        }

        const barLerp = 1 - Math.exp(-dt * (playing ? 16 : 6));
        const smoothedBars = state.smoothedBars;
        for (let i = 0; i < barCount; i++) {
          const prev = symmetricTarget[(i - 1 + barCount) % barCount];
          const curr = symmetricTarget[i];
          const next = symmetricTarget[(i + 1) % barCount];
          const spatial = prev * 0.25 + curr * 0.5 + next * 0.25;
          smoothedBars[i] += (spatial - smoothedBars[i]) * barLerp;
        }

        const cx = canvasSize / 2;
        const cy = canvasSize / 2;
        const maxDrawR = maxOuterRadius - 6;
        const scaledCircleR = circleRadius * (pInt > 0 ? 1 + beatPulse * (0.17 * pInt) * act : 1);
        const baseR = Math.min(maxDrawR - 10, scaledCircleR + 3);
        const availReach = Math.max(10, maxDrawR - baseR);
        const { accent, secondary } = colors;

        ctx.save();
        ctx.globalAlpha = act;
        ctx.shadowColor = `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, ${(0.35 + beatPulse * 0.55).toFixed(3)})`;
        ctx.shadowBlur = 6 + beatPulse * 10;

        if (style === 'bars') {
          // Subtle 360-degree inner halo bounded strictly inside maxDrawR
          const haloOuterR = Math.min(maxDrawR, baseR + availReach * (0.72 + smoothBass * 0.22));
          const haloGrad = ctx.createRadialGradient(cx, cy, Math.max(1, baseR - 6), cx, cy, haloOuterR);
          haloGrad.addColorStop(0, `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, ${(0.16 + smoothBass * 0.2).toFixed(3)})`);
          haloGrad.addColorStop(0.55, `rgba(${secondary[0]}, ${secondary[1]}, ${secondary[2]}, ${(0.09 + smoothBass * 0.12).toFixed(3)})`);
          haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.beginPath();
          ctx.arc(cx, cy, haloOuterR, 0, Math.PI * 2);
          ctx.fillStyle = haloGrad;
          ctx.fill();

          // 360-degree 4-fold symmetric rotating radial spectrum bars
          ctx.lineCap = 'round';
          ctx.lineWidth = 3.0;
          const maxBarLen = Math.max(8, availReach * 0.9);
          for (let i = 0; i < barCount; i++) {
            const v = Math.pow(smoothedBars[i], 1.35);
            const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2 + rotPhase * 0.45;
            const rippleMod = 0.5 + 0.5 * Math.sin(angle * 6 + rotPhase * 3.2);
            const barLen = Math.min(maxBarLen, (3 + (v * 0.72 + beatPulse * 0.28 * rippleMod) * maxBarLen) * act);
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            const rStart = Math.min(maxDrawR - 2, baseR + 1.5);
            const rEnd = Math.min(maxDrawR, rStart + barLen);
            const x1 = cx + cosA * rStart;
            const y1 = cy + sinA * rStart;
            const x2 = cx + cosA * rEnd;
            const y2 = cy + sinA * rEnd;
            const mix = (Math.sin(angle * 2 + rotPhase) + 1) * 0.5;
            const r = Math.round(accent[0] * (1 - mix) + secondary[0] * mix);
            const g = Math.round(accent[1] * (1 - mix) + secondary[1] * mix);
            const b = Math.round(accent[2] * (1 - mix) + secondary[2] * mix);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(0.3 + v * 0.65).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
        } else if (style === 'halo') {
          // Multi-layered 360-degree luminous beat-reactive plasma/aurora ring
          const outerR = Math.min(maxDrawR, baseR + availReach * (0.75 + smoothBass * 0.25));
          const haloGrad = ctx.createRadialGradient(cx, cy, Math.max(1, baseR - 6), cx, cy, outerR);
          haloGrad.addColorStop(0, `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, ${(0.24 + smoothBass * 0.3).toFixed(3)})`);
          haloGrad.addColorStop(0.45, `rgba(${secondary[0]}, ${secondary[1]}, ${secondary[2]}, ${(0.18 + smoothBass * 0.22).toFixed(3)})`);
          haloGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.beginPath();
          ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
          ctx.fillStyle = haloGrad;
          ctx.fill();

          // Uniform 360-degree luminous base ring
          const baseRingR = Math.min(maxDrawR - 2, baseR + Math.min(6, availReach * 0.22) + smoothBass * 2.5);
          ctx.lineWidth = 2.0 + smoothBass * 1.2;
          ctx.strokeStyle = `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, ${(0.28 + smoothBass * 0.28).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, baseRingR, 0, Math.PI * 2);
          ctx.stroke();

          // 3 evenly-spaced rotating luminous plasma arcs (120-deg symmetry)
          ctx.lineCap = 'round';
          for (let layer = 0; layer < 3; layer++) {
            const start = rotPhase * (layer % 2 === 0 ? 1.15 : -0.85) + (layer * Math.PI * 2) / 3;
            const sweep = Math.PI * (0.72 + smoothBass * 0.32);
            const ringOffset = Math.min(availReach - 2, 4 + layer * (availReach * 0.22) + smoothBass * (3 + layer * 1.2));
            const ringR = Math.min(maxDrawR - 2, baseR + ringOffset);
            const col = layer % 2 === 0 ? accent : secondary;
            ctx.lineWidth = 3.0 - layer * 0.5 + smoothBass * 1.4;
            ctx.strokeStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${(0.42 - layer * 0.06 + smoothBass * 0.35).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(cx, cy, ringR, start, start + sweep);
            ctx.stroke();
          }
        } else if (style === 'wave') {
          // Smooth closed 360-degree dancing circular audio waveform clamped strictly inside maxDrawR
          const points: [number, number][] = [];
          const midOffset = availReach * 0.38;
          const swingRange = availReach * 0.52;
          for (let i = 0; i < barCount; i++) {
            const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
            const v = smoothedBars[i];
            const harmonic1 = Math.sin(angle * 6 + rotPhase * 3.4) * (0.32 + beatPulse * 0.45);
            const harmonic2 = Math.cos(angle * 10 - rotPhase * 2.6) * (0.18 + smoothBass * 0.28);
            const specWave = (v - 0.35) * 0.9;
            const offset = Math.max(2, Math.min(availReach - 2, (midOffset + (specWave + harmonic1 + harmonic2) * swingRange) * act));
            const r = Math.min(maxDrawR, baseR + offset);
            points.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
          }

          const traceSmoothWave = () => {
            ctx.beginPath();
            for (let i = 0; i < barCount; i++) {
              const curr = points[i];
              const next = points[(i + 1) % barCount];
              const midX = (curr[0] + next[0]) * 0.5;
              const midY = (curr[1] + next[1]) * 0.5;
              if (i === 0) {
                const prev = points[barCount - 1];
                ctx.moveTo((prev[0] + curr[0]) * 0.5, (prev[1] + curr[1]) * 0.5);
              }
              ctx.quadraticCurveTo(curr[0], curr[1], midX, midY);
            }
            ctx.closePath();
          };

          // Outer soft glow stroke
          traceSmoothWave();
          ctx.lineWidth = 5.5;
          ctx.strokeStyle = `rgba(${secondary[0]}, ${secondary[1]}, ${secondary[2]}, ${(0.22 + smoothBass * 0.25).toFixed(3)})`;
          ctx.stroke();

          // Crisp inner waveform stroke
          traceSmoothWave();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = `rgba(${accent[0]}, ${accent[1]}, ${accent[2]}, ${(0.62 + smoothBass * 0.32).toFixed(3)})`;
          ctx.stroke();
        } else if (style === 'ripple') {
          // Concentric 360-degree beat-triggered expanding light rings
          state.rippleCooldown = Math.max(0, state.rippleCooldown - dt);
          if (playing) {
            if (
              (targetBass > 0.22 && bassDelta > 0.022 && state.rippleCooldown <= 0) ||
              (state.ripples.length < 2 && state.rippleCooldown <= 0)
            ) {
              state.ripples.push({
                radius: Math.min(maxDrawR - 4, baseR + 2),
                alpha: 0.75 + Math.min(0.25, smoothBass * 0.4),
                width: 3.0 + beatPulse * 2.4,
                useSecondary: state.ripples.length % 2 === 1,
              });
              state.rippleCooldown = 0.2;
            }
          }

          const maxRippleR = maxDrawR;
          for (let i = state.ripples.length - 1; i >= 0; i--) {
            const rp = state.ripples[i];
            rp.radius += dt * (44 + smoothBass * 42);
            rp.alpha -= dt * (playing ? 0.62 : 0.95);
            if (rp.alpha <= 0.01 || rp.radius > maxRippleR) {
              state.ripples.splice(i, 1);
              continue;
            }
            const col = rp.useSecondary ? secondary : accent;
            ctx.beginPath();
            ctx.arc(cx, cy, rp.radius, 0, Math.PI * 2);
            ctx.lineWidth = rp.width;
            ctx.strokeStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${rp.alpha.toFixed(3)})`;
            ctx.stroke();
          }
        } else if (style === 'orbit') {
          // Symmetrical 360-degree orbiting light arcs & reactive particles
          ctx.lineCap = 'round';
          for (let a = 0; a < 2; a++) {
            const arcOffset = Math.min(availReach - 4, 5 + a * (availReach * 0.34) + smoothBass * 3.5);
            const arcR = Math.min(maxDrawR - 2, baseR + arcOffset);
            const start = rotPhase * (a === 0 ? 1.4 : -1.05) + a * Math.PI;
            const sweep = Math.PI * (0.48 + smoothBass * 0.25);
            const col = a === 0 ? accent : secondary;
            ctx.lineWidth = 2.6 - a * 0.5;
            ctx.strokeStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${(0.45 + smoothBass * 0.4).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(cx, cy, arcR, start, start + sweep);
            ctx.stroke();
          }

          const particleCount = 12;
          const maxOrbitR = maxDrawR - 3;
          for (let p = 0; p < particleCount; p++) {
            const v = smoothedBars[(p * 4) % barCount];
            const orbitR = Math.min(maxOrbitR, baseR + 6 + (p % 3) * (availReach * 0.2) + v * (availReach * 0.38) * act);
            const angle = rotPhase * (1.15 + (p % 3) * 0.25) + (p / particleCount) * Math.PI * 2;
            const px = cx + Math.cos(angle) * orbitR;
            const py = cy + Math.sin(angle) * orbitR;
            const dotR = Math.min(3.5, (1.8 + v * 2.2 + smoothBass * 1.0) * Math.max(0.35, act));
            const col = p % 2 === 0 ? accent : secondary;
            ctx.beginPath();
            ctx.arc(px, py, dotR, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${col[0]}, ${col[1]}, ${col[2]}, ${(0.45 + v * 0.5).toFixed(3)})`;
            ctx.fill();
          }
        }

        ctx.restore();
      }

      if (!powerManager.isSleeping() && isHomeVisibleRef.current) {
        rafId = window.requestAnimationFrame(render);
      } else {
        rafId = null;
      }
    };

    const startLoop = () => {
      if (rafId !== null || powerManager.isSleeping() || !isHomeVisibleRef.current) return;
      if (canvas.width === 0 || canvas.height === 0) syncCanvasMetrics();
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(render);
    };

    wakeVizRef.current = startLoop;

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
          syncCanvasMetrics();
          if (isHomeVisibleRef.current && (isPlayingRef.current || state.activityFactor >= 0.005)) {
            startLoop();
          }
        });
      }
    });

    const unsubPanelAnim = powerManager.subscribePanelAnimating((animating) => {
      if (!animating && !powerManager.isSleeping()) {
        syncCanvasMetrics();
      }
    });

    if (!powerManager.isSleeping() && isHomeVisibleRef.current && (isPlayingRef.current || state.activityFactor >= 0.005)) {
      startLoop();
    }

    return () => {
      wakeVizRef.current = null;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (wakeMeasureRaf !== null) window.cancelAnimationFrame(wakeMeasureRaf);
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener('aether-theme-changed', onThemeChanged);
      unsubPower();
      unsubPanelAnim();
      if (circleRef.current) {
        circleRef.current.style.transform = 'scale(1)';
        circleRef.current.style.willChange = 'auto';
        circleRef.current.style.boxShadow = `0 0 6px rgba(${colors.accent[0]}, ${colors.accent[1]}, ${colors.accent[2]}, 0.180), 0 14px 30px -10px rgba(0,0,0,0.65)`;
      }
      if (heroHaloRef.current) {
        heroHaloRef.current.style.transform = 'scale(1)';
        heroHaloRef.current.style.opacity = '0.4';
      }
      if (canvas.width > 0 && canvas.height > 0) {
        ctx.clearRect(0, 0, canvasSize, canvasSize);
      }
    };
  }, [shouldReduceMotion, hasHeroTrack]);

  // Wake or pause the hero visualizer loop when playback/view/cinema state changes
  useEffect(() => {
    if (isHomeVisible && (isPlaying || vizStateRef.current.activityFactor >= 0.005) && !shouldReduceMotion && !powerManager.isSleeping()) {
      wakeVizRef.current?.();
    }
  }, [isPlaying, isHomeVisible, shouldReduceMotion]);

  const displayName = spotifyStatus?.display_name || null;
  const firstName = displayName ? displayName.trim().split(/\s+/)[0] : null;
  const anyConnected = Boolean(spotifyStatus?.connected);
  const proxiedHeroArt = heroTrack ? getThumbnailUrl(heroTrack.artwork_url, proxyPort, 'hero') : null;
  const rawHeroArt = heroTrack?.artwork_url || null;
  const heroArtSrc =
    artFallbackStage === 0
      ? proxiedHeroArt
      : artFallbackStage === 1
        ? rawHeroArt
        : null;
  const isHeroLiked = heroTrack ? favorites.some((f) => f.id === heroTrack.id) : false;

  const fullGreeting = firstName ? `${greeting}, ${firstName}` : greeting;
  const greetingWords = fullGreeting.split(' ');

  useEffect(() => {
    setArtFallbackStage(0);
  }, [heroTrack?.id, heroTrack?.artwork_url, proxyPort]);

  const handleHeroArtError = () => {
    setArtFallbackStage((prev) => {
      if (prev === 0 && rawHeroArt && rawHeroArt !== proxiedHeroArt) {
        return 1;
      }
      return 2;
    });
  };

  const totalMins = Math.round((stats?.total_ms ?? 0) / 60000);
  const totalPlays = stats?.total_plays ?? 0;
  const uniqueTracks = stats?.unique_tracks ?? 0;

  const quickPicks = useMemo(() => {
    return playlists
      .filter((p) => p.source === 'spotify' || p.source === 'local')
      .slice(0, 6);
  }, [playlists]);

  const handleSurpriseMe = () => {
    if (favorites.length === 0) return;
    const pick = favorites[Math.floor(Math.random() * favorites.length)];
    void playTrack(pick, favorites, favorites.indexOf(pick));
  };

  const recentTracks = useMemo<Track[]>(() => {
    const base =
      stats?.recent_plays && stats.recent_plays.length > 0
        ? stats.recent_plays
        : favorites;
    return base
      .filter((t) => t.source === 'spotify' || t.source === 'local')
      .slice(0, 6);
  }, [stats, favorites]);

  const visibleSections = useMemo(() => {
    return homeSections.filter((s) => s.source === 'spotify');
  }, [homeSections]);

  const handleCardClick = (card: HomeCard, sectionCards: HomeCard[]) => {
    if (card.kind === 'track') {
      if (card.track) {
        const trackQueue = sectionCards
          .map((c) => c.track)
          .filter((t): t is Track => Boolean(t));
        const idx = trackQueue.findIndex((t) => t.id === card.track!.id);
        void playTrack(
          card.track,
          trackQueue.length > 0 ? trackQueue : [card.track],
          idx >= 0 ? idx : 0
        );
        return;
      }
      if (card.uri) {
        void openSpotifyEntity(card.uri);
      }
      return;
    }

    if (card.kind === 'artist' && card.uri) {
      void openSpotifyArtist(card.uri);
      return;
    }

    if (card.uri) {
      void openSpotifyEntity(card.uri);
    }
  };

  const handlePlayEntityUri = async (uri: string, source?: string | null) => {
    if (!uri) return;
    const existing = playlists.find((p) => p.id === uri);
    if (existing && existing.tracks.length > 0) {
      await playTrack(existing.tracks[0], existing.tracks, 0);
      return;
    }
    if (!isTauriEnv()) return;
    setPlayingEntityUri(uri);
    try {
      const resolvedSource = uri.startsWith('ytm:')
        ? 'ytm'
        : uri.startsWith('soundcloud:')
          ? 'soundcloud'
          : uri.startsWith('spotify:')
            ? 'spotify'
            : source ?? 'spotify';
      const pl =
        resolvedSource === 'ytm'
          ? await api.ytmPreviewEntity(uri)
          : resolvedSource === 'soundcloud'
            ? await api.soundcloudPreviewEntity(uri)
            : await api.spotifyPreviewEntity(uri);
      if (pl && pl.tracks.length > 0) {
        await playTrack(pl.tracks[0], pl.tracks, 0);
      } else {
        showToast('No playable tracks found', 'error');
      }
    } catch (err) {
      showToast(
        `Could not play item: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setPlayingEntityUri((curr) => (curr === uri ? null : curr));
    }
  };

  const handlePlayQuickPick = async (pl: Playlist) => {
    if (pl.tracks.length > 0) {
      await playTrack(pl.tracks[0], pl.tracks, 0);
      return;
    }
    await handlePlayEntityUri(pl.id, pl.source);
  };

  const handleCardPlayClick = (card: HomeCard, sectionCards: HomeCard[]) => {
    if (card.kind === 'playlist' || card.kind === 'album') {
      if (card.uri) {
        void handlePlayEntityUri(card.uri, card.source);
      }
      return;
    }
    handleCardClick(card, sectionCards);
  };

  const handleHeroPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (heroRafRef.current !== null) {
      window.cancelAnimationFrame(heroRafRef.current);
    }
    heroRafRef.current = window.requestAnimationFrame(() => {
      heroRafRef.current = null;
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${Math.round(clientX - rect.left)}px`);
      el.style.setProperty('--my', `${Math.round(clientY - rect.top)}px`);
    });
  };

  const handleHeroPointerLeave = () => {
    if (heroRafRef.current !== null) {
      window.cancelAnimationFrame(heroRafRef.current);
      heroRafRef.current = null;
    }
  };

  return (
    <motion.div
      variants={shouldReduceMotion ? reducedContainer : HOME_RETURN_CONTAINER}
      initial="hidden"
      animate="visible"
      className="aether-scroll h-full overflow-y-auto px-4 pt-3 pb-8 space-y-5 min-w-0"
    >
      {/* 1. Overglow Cinematic Hero Banner (Theme-Adaptive + Subtle Specular Sheen) */}
      <motion.section
        ref={heroBannerRef}
        variants={shouldReduceMotion ? reducedItem : HOME_RETURN_HERO}
        onPointerMove={handleHeroPointerMove}
        onPointerLeave={handleHeroPointerLeave}
        className="hero-banner @container group relative overflow-hidden rounded-[var(--radius,26px)] border border-white/[0.11] px-7 py-6 min-h-[224px] flex items-center justify-between gap-6 transition-[border-color,box-shadow] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
        style={{
          background:
            'radial-gradient(ellipse 68% 85% at 88% 18%, color-mix(in srgb, var(--accent, var(--aether-accent)) 30%, transparent) 0%, transparent 64%), radial-gradient(ellipse 56% 78% at 14% 92%, color-mix(in srgb, var(--aether-secondary) 24%, transparent) 0%, transparent 62%), linear-gradient(125deg, rgba(16,15,24,0.86) 0%, color-mix(in srgb, var(--accent, var(--aether-accent)) 20%, rgba(18,16,28,0.88)) 100%)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.14), inset 0 1px 16px rgba(255,255,255,0.05), inset 0 -1px 0 rgba(0,0,0,0.34), 0 10px 24px -8px rgba(0,0,0,0.48)',
        }}
      >

        {/* Animated Hero Background Scene (waves, aurora, silk, halo, cosmos, fireflies, lava, bars, none) */}
        <HeroBackgroundCanvas
          sceneId={heroSceneId}
          isPlaying={isPlaying}
          reduceMotion={shouldReduceMotion}
        />

        {/* Left Column: Greeting, Title, Artist + Action Row */}
        <div className="relative z-10 min-w-0 flex-1 flex flex-col justify-between self-stretch">
          <div className="min-w-0 space-y-1.5">
            <h1 className="text-2xl sm:text-3xl xl:text-[34px] font-extrabold tracking-tight text-white leading-tight break-words">
              <AnimatePresence mode="wait">
                <motion.span key={fullGreeting} className="inline-block">
                  {greetingWords.map((word, idx) => (
                    <motion.span
                      key={`${fullGreeting}-${idx}`}
                      className="inline-block me-[0.28em]"
                      initial={
                        shouldReduceMotion
                          ? { opacity: 0 }
                          : { opacity: 0, y: 12, filter: 'blur(4px)' }
                      }
                      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                      exit={
                        shouldReduceMotion
                          ? { opacity: 0 }
                          : { opacity: 0, y: -8, filter: 'blur(3px)' }
                      }
                      transition={
                        shouldReduceMotion
                          ? { duration: 0.12 }
                          : { duration: 0.56, delay: idx * 0.08, ease: APPLE_EASE }
                      }
                    >
                      {word}
                    </motion.span>
                  ))}
                </motion.span>
              </AnimatePresence>
            </h1>
            <div className="pt-1 min-w-0">
              <div className="truncate text-lg sm:text-xl font-bold text-white">
                {heroTrack ? heroTrack.title : t('player.readyToPlay')}
              </div>
              <div className="truncate text-sm text-white/65">
                {heroTrack ? heroTrack.artist : t('player.pickSongPrompt')}
              </div>
            </div>
          </div>

          {/* Tier 2: Action Row ([ Play ] [ Surprise me ] [ ♥ ] [ ★ Afterglow ]) */}
          <motion.div
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              shouldReduceMotion
                ? { duration: 0.12, ease: APPLE_EASE }
                : { duration: 0.46, delay: 0.08, ease: APPLE_EASE }
            }
            className="mt-5 flex flex-wrap items-center gap-2.5"
          >
          <button
            type="button"
            onClick={() => {
              if (currentTrack) {
                void togglePlay();
              } else if (heroTrack) {
                void playTrack(heroTrack, favorites.length ? favorites : [heroTrack], 0);
              }
            }}
            className="flex items-center gap-2 rounded-[var(--button-radius,24px)] bg-[var(--play-bg,var(--accent,var(--aether-accent)))] px-6 py-2.5 text-[13.5px] font-bold text-[var(--play-color,var(--ink,#080c14))] shadow-lg hover:brightness-110 hover:-translate-y-0.5 active:scale-[0.97] transition-[transform,filter] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]"
          >
            {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
            <span>{isPlaying ? t('home.pause') : t('home.play')}</span>
          </button>

          <button
            type="button"
            onClick={handleSurpriseMe}
            className="glass-pill flex items-center gap-2 rounded-[var(--button-radius,24px)] px-4.5 py-2.5 text-[13.5px] font-semibold text-white/90 hover:text-white active:scale-[0.97]"
          >
            <Sparkles className="h-4 w-4 text-white/80" />
            <span>{t('home.surpriseMe')}</span>
          </button>

          {heroTrack && (
            <button
              type="button"
              onClick={() => void toggleFavorite(heroTrack)}
              title={t('player.like')}
              className="flex h-10 w-10 items-center justify-center rounded-full text-rose-400 hover:bg-white/10 active:scale-[0.97] transition-[transform,background-color,color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]"
            >
              <Heart className={`h-4.5 w-4.5 ${isHeroLiked ? 'fill-rose-400' : ''}`} />
            </button>
          )}

            <button
              type="button"
              onClick={() => setActiveView('stats')}
              className="glass-pill flex items-center gap-2 rounded-[var(--button-radius,24px)] px-4.5 py-2.5 text-[13.5px] font-semibold text-white/90 hover:text-white active:scale-[0.97]"
            >
              <Star className="h-4 w-4 fill-white/80 text-white/80" />
              <span>{t('home.afterglow')}</span>
            </button>
          </motion.div>
        </div>

        {/* Right Column: Vertically Centered Full-Height Glowing Circular Album Art */}
        {heroTrack && (
          <div className="relative z-10 shrink-0 hidden @[560px]:flex items-center justify-center self-stretch pe-8 lg:pe-10">
            <motion.button
              type="button"
              onClick={() => setActiveView(activeView === 'expanded' ? 'home' : 'expanded')}
              aria-label="Open expanded player"
              initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.46, delay: 0.06, ease: APPLE_EASE }}
              className="relative flex items-center justify-center cursor-pointer rounded-full bg-transparent border-0 p-0 focus:outline-none"
            >
              <div
                ref={heroHaloRef}
                className="hero-halo pointer-events-none absolute h-40 w-40 lg:h-44 lg:w-44 rounded-full opacity-70"
                style={{
                  background:
                    'radial-gradient(circle closest-side, color-mix(in srgb, var(--accent, var(--aether-accent)) 38%, transparent) 0%, color-mix(in srgb, var(--aether-secondary) 22%, transparent) 46%, transparent 68%)',
                }}
              />
              <canvas
                ref={circleCanvasRef}
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
              />
              <div
                ref={circleRef}
                className="relative h-24 w-24 lg:h-28 lg:w-28 rounded-full p-[3px] bg-gradient-to-tr from-cyan-300 via-purple-400 to-rose-400 shadow-2xl"
              >
                {heroArtSrc && artFallbackStage < 2 ? (
                  <img
                    src={heroArtSrc}
                    alt=""
                    onError={handleHeroArtError}
                    className="h-full w-full rounded-full object-cover"
                    decoding="async"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-br from-white/15 via-white/[0.07] to-black/40">
                    <Music className="h-10 w-10 lg:h-12 lg:w-12 text-white/65" />
                  </div>
                )}
              </div>
            </motion.button>
          </div>
        )}
      </motion.section>

      {/* 2. Full-Width Horizontal Stats Strip */}
      <motion.section
        variants={shouldReduceMotion ? reducedItem : HOME_RETURN_STATS}
        onClick={() => setActiveView('stats')}
        className="glass-panel cursor-pointer rounded-[var(--radius,26px)] px-6 py-4 flex items-center justify-between gap-4 hover:border-white/15 transition-colors min-w-0"
      >
        <div className="flex flex-wrap items-center gap-6 sm:gap-12 lg:gap-16 min-w-0">
          <div>
            <div className="text-[15px] font-bold text-white">{totalMins} min</div>
            <div className="text-[11px] text-white/50">{t('home.totalListened')}</div>
          </div>
          <div>
            <div className="text-[15px] font-bold text-white">{totalPlays}</div>
            <div className="text-[11px] text-white/50">{t('home.tracksPlayed')}</div>
          </div>
          <div>
            <div className="text-[15px] font-bold text-white">{uniqueTracks}</div>
            <div className="text-[11px] text-white/50">{t('home.uniqueSongs')}</div>
          </div>
        </div>

        {/* Right 7-Day Mini Bars */}
        <div className="hidden sm:flex items-end gap-1.5 h-10">
          {dailyBars.map((bar) => (
            <div
              key={bar.key}
              title={bar.title}
              className="w-2 rounded-full transition-[background-color,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
              style={{
                height: `${bar.height}px`,
                backgroundColor: bar.isToday
                  ? 'var(--accent, var(--aether-accent))'
                  : 'rgba(255,255,255,0.22)',
              }}
            />
          ))}
        </div>
      </motion.section>

      {/* 3. Filter Pills (Crisp white active pill like Overglow) */}
      <motion.div
        variants={shouldReduceMotion ? reducedItem : HOME_RETURN_SECTION}
        className="flex items-center gap-2 pt-1 py-0.5"
      >
        {(
          [
            ['all', t('home.all')],
            ['music', t('home.music')],
            ['podcasts', t('home.podcasts')],
            ['audiobooks', t('home.audiobooks')],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveChip(id)}
            className={`relative rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition-[transform,color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              activeChip === id
                ? 'text-[#14111b]'
                : 'glass-pill text-white/80 hover:text-white'
            }`}
          >
            {activeChip === id && (
              <motion.span
                layoutId="home-filter-pill"
                transition={SPRING_SNAPPY}
                className="pointer-events-none absolute inset-0 rounded-full bg-white shadow-sm"
              />
            )}
            <span className="relative z-10">{label}</span>
          </button>
        ))}

        <div className="flex-1" />

        {!spotifyStatus?.connected && (
          <button
            type="button"
            onClick={() => void loginSpotify()}
            className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30"
          >
            {t('settings.signInSpotify')}
          </button>
        )}

        <button
          type="button"
          onClick={() => void refreshHome()}
          disabled={homeLoading}
          title="Refresh Home Feed"
          className="glass-pill flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:text-white active:scale-[0.97] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${homeLoading ? 'animate-spin' : ''}`} />
        </button>
      </motion.div>

      {/* 4. Quick Picks 3-Column Jump-Back-In Grid */}
      {quickPicks.length > 0 && (
        <motion.div
          variants={shouldReduceMotion ? reducedItem : HOME_RETURN_SECTION}
          className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 py-1.5"
        >
          {quickPicks.map((pl) => {
            const art = getThumbnailUrl(pl.artwork_url, proxyPort, 'card');
            const isPlayingThis = playingEntityUri === pl.id;
            return (
              <div
                key={pl.id}
                role="button"
                tabIndex={0}
                onClick={() => openPlaylist(pl.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openPlaylist(pl.id);
                  }
                }}
                className="glass-card group relative flex cursor-pointer items-center gap-3.5 rounded-2xl p-2 pr-3 text-left"
              >
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/10">
                  {art ? (
                    <img src={art} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/40">
                      <ListMusic className="h-5 w-5" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-bold text-white">
                    {pl.name}
                  </div>
                  <div className="truncate text-[11.5px] text-white/50">
                    {pl.source === 'local' ? 'Collection' : 'Playlist'}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Play ${pl.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handlePlayQuickPick(pl);
                  }}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full accent-glow-btn shadow-lg transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-105 active:scale-95 ${
                    isPlayingThis
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  }`}
                >
                  {isPlayingThis ? (
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                  ) : (
                    <Play className="h-4 w-4 fill-white text-white translate-x-[1px]" />
                  )}
                </button>
              </div>
            );
          })}
        </motion.div>
      )}

      {/* Spotify Sign-In Invite when disconnected */}
      {!spotifyStatus?.connected && (
        <motion.section
          variants={shouldReduceMotion ? reducedItem : HOME_RETURN_SECTION}
          className="glass-panel rounded-3xl p-8 text-center space-y-4 border-emerald-400/25"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/35 bg-emerald-500/15">
            <span className="h-4 w-4 rounded-full bg-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.95)]" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-xl font-bold text-white">
              Sign in to load your Spotify world
            </h2>
            <p className="text-xs text-white/60 leading-relaxed">
              Sign in directly inside Aether in 1 click to pull your Daily Mixes, Made For You, Discover Weekly, Radios, Liked Songs, and Playlists — streamed ad-free with Spicy Lyrics.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loginSpotify()}
            className="inline-flex items-center gap-2 rounded-full border border-emerald-300/50 bg-emerald-500 px-6 py-2.5 text-xs font-extrabold text-black hover:bg-emerald-400 transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] shadow-[0_8px_24px_-6px_rgba(16,185,129,0.7)]"
          >
            <LogIn className="h-4 w-4" />
            <span>{t('settings.signInSpotify')}</span>
          </button>
        </motion.section>
      )}

      {/* Recently Played Strip */}
      {recentTracks.length > 0 && (
        <motion.section
          variants={shouldReduceMotion ? reducedItem : HOME_RETURN_SECTION}
          className="space-y-3 -mx-1 px-1 py-2"
          style={{ contentVisibility: 'auto', containIntrinsicSize: '0 220px' }}
        >
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[var(--aether-secondary)]" />
            <h2 className="text-lg font-bold tracking-tight text-white">
              {stats?.recent_plays?.length ? t('home.jumpBackIn') : t('home.quickPicksLiked')}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 py-0.5">
            {recentTracks.map((track, idx) => {
              const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
              const isCurrent = currentTrack?.id === track.id;
              const rel = formatReleaseDate(track.release_date);
              return (
                <button
                  key={`${track.id}-${idx}`}
                  type="button"
                  onClick={() => void playTrack(track, recentTracks, idx)}
                  className={`glass-card group flex items-center gap-3 rounded-2xl p-2.5 text-left ${
                    isCurrent ? 'border-white/30 bg-white/[0.14]' : ''
                  }`}
                >
                  <div className="relative h-13 w-13 shrink-0 overflow-hidden rounded-xl bg-white/[0.06]">
                    {art ? (
                      <img
                        src={art}
                        alt={track.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Music className="h-5 w-5 text-white/30" />
                      </div>
                    )}
                    <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="h-5 w-5 fill-white text-white" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold text-white">
                      {track.title}
                    </div>
                    <div className="truncate text-xs text-white/60">
                      {track.artist}
                    </div>
                    {rel && (
                      <div className="mt-0.5 flex items-center gap-1 text-[10px] text-white/45">
                        <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                        <span>{rel}</span>
                      </div>
                    )}
                  </div>
                  {isCurrent && isPlaying && (
                    <span className="mr-1.5 h-2 w-2 rounded-full bg-[var(--aether-secondary)] shadow-[0_0_8px_var(--aether-secondary)]" />
                  )}
                </button>
              );
            })}
          </div>
        </motion.section>
      )}

      {/* Personalized Shelves (Both `section.cards` for Spotify Mixes/Albums/Radios AND `section.items`) */}
      {homeLoading && visibleSections.length === 0 ? (
        <div className="space-y-6">
          {[0, 1].map((row) => (
            <div key={row} className="space-y-3">
              <div className="h-6 w-48 rounded-lg animate-shimmer" />
              <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="glass-card rounded-2xl p-3 space-y-2.5">
                    <div className="aspect-square w-full rounded-[var(--cover-radius,8px)] animate-shimmer" />
                    <div className="h-4 w-3/4 rounded animate-shimmer" />
                    <div className="h-3 w-1/2 rounded animate-shimmer" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : visibleSections.length > 0 ? (
        visibleSections.map((section, sIdx) => {
          const hasCards = Boolean(section.cards && section.cards.length > 0);
          const hasItems = Boolean(section.items && section.items.length > 0);
          if (!hasCards && !hasItems) return null;

          return (
            <motion.section
              key={`${section.source}-${section.title}-${sIdx}`}
              variants={shouldReduceMotion ? reducedItem : HOME_RETURN_SECTION}
              className="space-y-3.5 -mx-1 px-1 py-2"
              style={{ contentVisibility: 'auto', containIntrinsicSize: '0 260px' }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <h2 className="truncate text-xl font-bold tracking-tight text-white">
                  {section.title}
                </h2>
              </div>

              {/* Render Rich Entity Cards (Daily Mixes, Discover Weekly, Albums, Radios, Tracks) */}
              {hasCards && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
                  {section.cards!.map((card, cIdx) => {
                    const art = getThumbnailUrl(card.artwork_url, proxyPort, 'card');
                    const isOpening = openingEntityUri === card.uri || playingEntityUri === card.uri;
                    const isCurrent =
                      card.kind === 'track' &&
                      card.track &&
                      currentTrack?.id === card.track.id;
                    const rel =
                      card.kind === 'track' && card.track
                        ? formatReleaseDate(card.track.release_date)
                        : '';
                    const isArtist = card.kind === 'artist';
                    const isEntity =
                      card.kind === 'playlist' || card.kind === 'album';

                    return (
                      <div
                        key={`${card.id}-${cIdx}`}
                        onClick={() => handleCardClick(card, section.cards!)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleCardClick(card, section.cards!);
                          }
                        }}
                        className={`glass-card group cursor-pointer rounded-2xl p-3 flex flex-col transition-[transform,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:-translate-y-1 active:scale-[0.97] ${
                          isCurrent ? 'border-white/30 bg-white/[0.14]' : ''
                        }`}
                      >
                        <div
                          className={`relative mb-3 aspect-square w-full overflow-hidden bg-white/[0.06] border border-white/[0.09] ${
                            isArtist ? 'rounded-full' : 'rounded-[var(--cover-radius,8px)]'
                          }`}
                        >
                          {art ? (
                            <img
                              src={art}
                              alt={card.title}
                              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                              loading="lazy"
                              decoding="async"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              {isArtist ? (
                                <User className="h-9 w-9 text-white/25" />
                              ) : card.kind === 'album' ? (
                                <Disc3 className="h-9 w-9 text-white/25" />
                              ) : card.kind === 'playlist' ? (
                                <ListMusic className="h-9 w-9 text-white/25" />
                              ) : (
                                <Music className="h-9 w-9 text-white/25" />
                              )}
                            </div>
                          )}

                          {/* Subtle Kind Pill Badge for Mix/Playlist/Album */}
                          {isEntity && (
                            <span className="absolute left-2 top-2 inline-flex items-center rounded-full border border-white/15 bg-black/75 px-2 py-0.5 text-[9.5px] font-bold text-white/90">
                              {card.kind === 'album' ? 'Album' : 'Playlist'}
                            </span>
                          )}

                          {/* Hover Play / Opening Spinner */}
                          <button
                            type="button"
                            aria-label={`Play ${card.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCardPlayClick(card, section.cards!);
                            }}
                            className={`absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full accent-glow-btn transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-105 active:scale-95 shadow-xl ${
                              isOpening
                                ? 'opacity-100 translate-y-0'
                                : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                            }`}
                          >
                            {isOpening ? (
                              <Loader2 className="h-4.5 w-4.5 animate-spin text-white" />
                            ) : (
                              <Play className="h-4.5 w-4.5 fill-white text-white translate-x-[1px]" />
                            )}
                          </button>
                        </div>

                        <div className="truncate text-[13.5px] font-semibold text-white">
                          {card.title}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-white/55">
                          {card.subtitle || (card.kind === 'album' ? 'Album' : 'Mix')}
                        </div>
                        {rel && (
                          <div className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] text-white/45">
                            <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                            <span className="truncate">{rel}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Render Direct Track Items (when section uses `items[]` instead of `cards[]`, or has additional tracks) */}
              {!hasCards && hasItems && (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
                  {section.items.map((track, tIdx) => {
                    const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
                    const isCurrent = currentTrack?.id === track.id;
                    const rel = formatReleaseDate(track.release_date);
                    return (
                      <div
                        key={`${track.id}-${tIdx}`}
                        onClick={() => void playTrack(track, section.items, tIdx)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            void playTrack(track, section.items, tIdx);
                          }
                        }}
                        className={`glass-card group cursor-pointer rounded-2xl p-3 flex flex-col transition-[transform,background-color,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:-translate-y-1 active:scale-[0.97] ${
                          isCurrent ? 'border-white/30 bg-white/[0.14]' : ''
                        }`}
                      >
                        <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-[var(--cover-radius,8px)] bg-white/[0.06] border border-white/[0.08]">
                          {art ? (
                            <img
                              src={art}
                              alt={track.title}
                              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                              loading="lazy"
                              decoding="async"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <Music className="h-9 w-9 text-white/25" />
                            </div>
                          )}
                          <div className="absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full accent-glow-btn opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] shadow-xl">
                            <Play className="h-4.5 w-4.5 fill-white text-white translate-x-[1px]" />
                          </div>
                        </div>

                        <div className="truncate text-[13.5px] font-semibold text-white">
                          {track.title}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-white/55">
                          {track.artist}
                        </div>
                        {rel && (
                          <div className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] text-white/45">
                            <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                            <span className="truncate">{rel}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.section>
          );
        })
      ) : spotifyStatus?.connected ? (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
          <Music className="mx-auto h-10 w-10 text-white/30" />
          <div className="text-base font-semibold text-white/80">
            No feed items available yet
          </div>
          <p className="text-xs text-white/50 max-w-md mx-auto">
            Try refreshing the feed or syncing your Spotify library.
          </p>
        </div>
      ) : null}
    </motion.div>
  );
});
