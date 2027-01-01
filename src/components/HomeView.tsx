import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  APPLE_EASE,
  HOME_HERO_VARIANTS,
  HOME_SECTION_VARIANTS,
  HOME_STAGGER_CONTAINER,
  HOME_STATS_VARIANTS,
  SPRING_SNAPPY,
} from '../lib/motion';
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
import { usePlayerStore } from '../store/playerStore';
import type { HomeCard, ListeningStats, Track } from '../types/aether';

const DAILY_LISTENING_STORAGE_KEY = 'aether_daily_listening_v1';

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

export const HomeView: React.FC = () => {
  const homeSections = usePlayerStore((s) => s.homeSections);
  const homeLoading = usePlayerStore((s) => s.homeLoading);
  const stats = usePlayerStore((s) => s.stats);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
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

  const systemReducedMotion = useReducedMotion();
  const prefReduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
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
  const [greeting, setGreeting] = useState(() => getTimeGreeting());
  const [artFallbackStage, setArtFallbackStage] = useState<0 | 1 | 2>(0);
  const [dailyBars, setDailyBars] = useState<DailyListeningBar[]>(() =>
    build7DayBars(readDailyListeningLedger())
  );
  const heroRafRef = useRef<number | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      const next = getTimeGreeting();
      setGreeting((prev) => (prev === next ? prev : next));
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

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

  const displayName = spotifyStatus?.display_name || null;
  const firstName = displayName ? displayName.trim().split(/\s+/)[0] : null;
  const anyConnected = Boolean(spotifyStatus?.connected);

  const heroTrack = currentTrack || favorites[0] || null;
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
      variants={shouldReduceMotion ? reducedContainer : HOME_STAGGER_CONTAINER}
      initial="hidden"
      animate="visible"
      className="aether-scroll h-full overflow-y-auto px-2 pt-1 pb-6 space-y-5 min-w-0"
    >
      {/* 1. Overglow Cinematic Hero Banner (Theme-Adaptive + Subtle Specular Sheen) */}
      <motion.section
        variants={shouldReduceMotion ? reducedItem : HOME_HERO_VARIANTS}
        onPointerMove={handleHeroPointerMove}
        onPointerLeave={handleHeroPointerLeave}
        className="hero-banner @container group relative overflow-hidden rounded-[var(--radius,26px)] border border-white/[0.11] px-7 py-6 min-h-[224px] flex flex-col justify-between transition-[border-color,box-shadow] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
        style={{
          background:
            'radial-gradient(ellipse 68% 85% at 88% 18%, color-mix(in srgb, var(--accent, var(--aether-accent)) 30%, transparent) 0%, transparent 64%), radial-gradient(ellipse 56% 78% at 14% 92%, color-mix(in srgb, var(--aether-secondary) 24%, transparent) 0%, transparent 62%), linear-gradient(125deg, rgba(16,15,24,0.86) 0%, color-mix(in srgb, var(--accent, var(--aether-accent)) 20%, rgba(18,16,28,0.88)) 100%)',
          boxShadow:
            'inset 0 1px 0 rgba(255,255,255,0.14), inset 0 1px 16px rgba(255,255,255,0.05), inset 0 -1px 0 rgba(0,0,0,0.34), 0 14px 36px -12px rgba(0,0,0,0.56), 0 28px 64px -20px rgba(0,0,0,0.68)',
        }}
      >

        {/* Glowing Ribbon Wave SVG (Sweeps out horizontally on Home return) */}
        <motion.svg
          initial={shouldReduceMotion ? false : { opacity: 0, scaleX: 0.72 }}
          animate={{ opacity: 0.65, scaleX: 1 }}
          transition={{ duration: 0.52, ease: APPLE_EASE }}
          style={{ transformOrigin: 'left center' }}
          className="hero-wave pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-500 group-hover:opacity-85"
          viewBox="0 0 900 220"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="ogWave" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(249,168,184,0)" />
              <stop offset="45%" stopColor="var(--accent, var(--aether-accent))" stopOpacity="0.7" />
              <stop offset="85%" stopColor="var(--aether-secondary)" stopOpacity="0.85" />
              <stop offset="100%" stopColor="var(--accent, var(--aether-accent))" stopOpacity="0.2" />
            </linearGradient>
          </defs>
          <path
            d="M 220 118 Q 340 48, 460 118 T 700 118 T 900 118"
            fill="none"
            stroke="url(#ogWave)"
            strokeWidth="2.5"
          />
          <path
            d="M 250 118 Q 380 175, 510 118 T 750 118 T 900 118"
            fill="none"
            stroke="url(#ogWave)"
            strokeWidth="1.8"
            opacity="0.7"
          />
          <path
            d="M 200 118 Q 320 92, 440 118 T 680 118 T 900 118"
            fill="none"
            stroke="url(#ogWave)"
            strokeWidth="1.2"
            opacity="0.5"
          />
        </motion.svg>

        {/* Tier 1: Main Hero Header (Greeting, Title, Artist, Circular Album Art) */}
        <div className="relative z-10 flex items-center justify-between gap-5 min-w-0">
          <div className="min-w-0 flex-1 space-y-1.5">
            <h1 className="text-2xl sm:text-3xl xl:text-[34px] font-extrabold tracking-tight text-white leading-tight break-words">
              <AnimatePresence mode="wait">
                <motion.span key={fullGreeting} className="inline-block">
                  {greetingWords.map((word, idx) => (
                    <motion.span
                      key={`${fullGreeting}-${idx}`}
                      className="inline-block mr-[0.28em]"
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
                          : { duration: 0.32, delay: idx * 0.045, ease: APPLE_EASE }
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
                {heroTrack ? heroTrack.title : 'Ready to listen'}
              </div>
              <div className="truncate text-sm text-white/65">
                {heroTrack ? heroTrack.artist : 'Pick a song or hit Surprise me'}
              </div>
            </div>
          </div>

          {/* Right Glowing Circular Album Art (3-stage fallback: proxied -> raw -> gradient + Music icon) */}
          {heroTrack && (
            <motion.div
              initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.28, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none relative shrink-0 hidden @[560px]:flex items-center justify-center"
            >
              <div
                className="hero-halo absolute h-40 w-40 lg:h-44 lg:w-44 rounded-full opacity-75 transition-opacity duration-500 group-hover:opacity-100"
                style={{
                  background:
                    'radial-gradient(circle, color-mix(in srgb, var(--accent, var(--aether-accent)) 42%, transparent) 0%, color-mix(in srgb, var(--aether-secondary) 26%, transparent) 48%, transparent 72%)',
                }}
              />
              <div className="relative h-28 w-28 lg:h-36 lg:w-36 rounded-full p-[3px] bg-gradient-to-tr from-cyan-300 via-purple-400 to-rose-400 shadow-2xl transition-transform duration-500 group-hover:scale-[1.03]">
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
            </motion.div>
          )}
        </div>

        {/* Tier 2: Action Row ([ Play ] [ Surprise me ] [ ♥ ] [ ★ Afterglow ]) */}
        <motion.div
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            shouldReduceMotion
              ? { duration: 0.12, ease: APPLE_EASE }
              : { duration: 0.28, delay: 0.055, ease: [0.22, 1, 0.36, 1] }
          }
          className="relative z-10 mt-5 flex flex-wrap items-center gap-2.5"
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
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={handleSurpriseMe}
            className="glass-pill flex items-center gap-2 rounded-[var(--button-radius,24px)] px-4.5 py-2.5 text-[13.5px] font-semibold text-white/90 hover:text-white active:scale-[0.97]"
          >
            <Sparkles className="h-4 w-4 text-white/80" />
            <span>Surprise me</span>
          </button>

          {heroTrack && (
            <button
              type="button"
              onClick={() => void toggleFavorite(heroTrack)}
              title="Like song"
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
            <span>Afterglow</span>
          </button>
        </motion.div>
      </motion.section>

      {/* 2. Full-Width Horizontal Stats Strip */}
      <motion.section
        variants={shouldReduceMotion ? reducedItem : HOME_STATS_VARIANTS}
        onClick={() => setActiveView('stats')}
        className="glass-panel cursor-pointer rounded-[var(--radius,26px)] px-6 py-4 flex items-center justify-between gap-4 hover:border-white/15 transition-colors min-w-0"
      >
        <div className="flex flex-wrap items-center gap-6 sm:gap-12 lg:gap-16 min-w-0">
          <div>
            <div className="text-[15px] font-bold text-white">{totalMins} min</div>
            <div className="text-[11px] text-white/50">Total listened</div>
          </div>
          <div>
            <div className="text-[15px] font-bold text-white">{totalPlays}</div>
            <div className="text-[11px] text-white/50">Tracks played</div>
          </div>
          <div>
            <div className="text-[15px] font-bold text-white">{uniqueTracks}</div>
            <div className="text-[11px] text-white/50">Unique songs</div>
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
        variants={shouldReduceMotion ? reducedItem : HOME_SECTION_VARIANTS}
        className="flex items-center gap-2 pt-1 py-0.5"
      >
        {(
          [
            ['all', 'All'],
            ['music', 'Music'],
            ['podcasts', 'Podcasts'],
            ['audiobooks', 'Audiobooks'],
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
            Sign in with Spotify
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
          variants={shouldReduceMotion ? reducedItem : HOME_SECTION_VARIANTS}
          className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 py-0.5"
        >
          {quickPicks.map((pl) => {
            const art = getThumbnailUrl(pl.artwork_url, proxyPort, 'thumb');
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => openPlaylist(pl.id)}
                className="glass-card group flex items-center gap-3.5 rounded-2xl p-2 text-left"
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
              </button>
            );
          })}
        </motion.div>
      )}

      {/* Spotify Sign-In Invite when disconnected */}
      {!spotifyStatus?.connected && (
        <motion.section
          variants={shouldReduceMotion ? reducedItem : HOME_SECTION_VARIANTS}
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
            <span>Sign in with Spotify</span>
          </button>
        </motion.section>
      )}

      {/* Recently Played Strip */}
      {recentTracks.length > 0 && (
        <motion.section
          variants={shouldReduceMotion ? reducedItem : HOME_SECTION_VARIANTS}
          className="space-y-3 -mx-2 px-2 pb-2"
          style={{ contentVisibility: 'auto', containIntrinsicSize: '0 220px' }}
        >
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[var(--aether-secondary)]" />
            <h2 className="text-lg font-bold tracking-tight text-white">
              {stats?.recent_plays?.length ? 'Jump Back In' : 'Quick Picks from Liked'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 py-0.5">
            {recentTracks.map((track, idx) => {
              const art = getThumbnailUrl(track.artwork_url, proxyPort, 'thumb');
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
              variants={shouldReduceMotion ? reducedItem : HOME_SECTION_VARIANTS}
              className="space-y-3.5 -mx-2 px-2 pb-2"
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
                    const isOpening = openingEntityUri === card.uri;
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
                          <div
                            className={`absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full accent-glow-btn transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] shadow-xl ${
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
                          </div>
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
};
