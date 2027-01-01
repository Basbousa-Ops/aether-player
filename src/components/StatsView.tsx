import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { APPLE_EASE } from '../lib/motion';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Disc3,
  Flame,
  Headphones,
  Heart,
  Layers,
  Loader2,
  Music,
  Play,
  RefreshCw,
  Sparkles,
  Trophy,
  User,
  X,
} from 'lucide-react';
import {
  formatDurationLong,
  formatReleaseDate,
  getThumbnailUrl,
} from '../lib/format';
import { usePlayerStore } from '../store/playerStore';

const STORY_SLIDE_TITLES = [
  'Total Listening',
  '#1 Anthem',
  'Top Artist',
  'Listening Streak',
  'Top Rotation',
  'Library Pulse',
] as const;

const STORY_SLIDE_GRADIENTS = [
  'radial-gradient(circle at 22% 20%, rgba(168, 85, 247, 0.42), transparent 55%), radial-gradient(circle at 80% 78%, rgba(56, 189, 248, 0.34), transparent 55%)',
  'radial-gradient(circle at 75% 22%, rgba(244, 114, 182, 0.42), transparent 55%), radial-gradient(circle at 20% 80%, rgba(168, 85, 247, 0.34), transparent 55%)',
  'radial-gradient(circle at 25% 25%, rgba(52, 211, 153, 0.38), transparent 55%), radial-gradient(circle at 78% 75%, rgba(56, 189, 248, 0.34), transparent 55%)',
  'radial-gradient(circle at 70% 25%, rgba(251, 146, 60, 0.42), transparent 55%), radial-gradient(circle at 24% 78%, rgba(244, 63, 94, 0.34), transparent 55%)',
  'radial-gradient(circle at 20% 28%, rgba(99, 102, 241, 0.42), transparent 55%), radial-gradient(circle at 80% 72%, rgba(236, 72, 153, 0.34), transparent 55%)',
  'radial-gradient(circle at 50% 18%, rgba(45, 212, 191, 0.38), transparent 55%), radial-gradient(circle at 50% 85%, rgba(139, 92, 246, 0.38), transparent 55%)',
];

const STAR_POINTS = [
  { left: '8%', top: '14%', size: 2, delay: '0s' },
  { left: '19%', top: '76%', size: 3, delay: '0.6s' },
  { left: '31%', top: '24%', size: 2, delay: '1.1s' },
  { left: '44%', top: '86%', size: 2.5, delay: '0.3s' },
  { left: '57%', top: '12%', size: 3, delay: '1.5s' },
  { left: '68%', top: '66%', size: 2, delay: '0.8s' },
  { left: '79%', top: '22%', size: 2.5, delay: '1.9s' },
  { left: '88%', top: '78%', size: 3, delay: '0.4s' },
  { left: '92%', top: '40%', size: 2, delay: '1.3s' },
  { left: '14%', top: '46%', size: 2, delay: '1.7s' },
];

export const StatsView: React.FC = () => {
  const stats = usePlayerStore((s) => s.stats);
  const statsLoading = usePlayerStore((s) => s.statsLoading);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const refreshStats = usePlayerStore((s) => s.refreshStats);
  const playTrack = usePlayerStore((s) => s.playTrack);

  const [storyOpen, setStoryOpen] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  const totalSlides = STORY_SLIDE_TITLES.length;

  const goPrevSlide = useCallback(() => {
    setSlideIndex((i) => Math.max(0, i - 1));
  }, []);

  const goNextSlide = useCallback(() => {
    setSlideIndex((i) => (i + 1 < totalSlides ? i + 1 : i));
  }, [totalSlides]);

  useEffect(() => {
    if (!storyOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setStoryOpen(false);
      } else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        setSlideIndex((i) => (i + 1 < totalSlides ? i + 1 : 0));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setSlideIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [storyOpen, totalSlides]);

  const maxTrackPlays = Math.max(
    1,
    ...(stats?.top_tracks.map((t) => t.play_count) ?? [1])
  );
  const maxArtistPlays = Math.max(
    1,
    ...(stats?.top_artists.map((a) => a.play_count) ?? [1])
  );

  const storyData = useMemo(() => {
    const totalPlays = stats?.total_plays ?? 0;
    const totalMs = stats?.total_ms ?? 0;
    const uniqueTracks = stats?.unique_tracks ?? 0;
    const uniqueArtists = stats?.unique_artists ?? 0;
    const topTrack = stats?.top_tracks[0] ?? null;
    const topArtist = stats?.top_artists[0] ?? null;
    const topRotation = stats?.top_tracks.slice(0, 5) ?? [];
    const recentCount = stats?.recent_plays.length ?? 0;
    const avgPlaysPerTrack = uniqueTracks > 0 ? totalPlays / uniqueTracks : 0;
    const topArtistShare = topArtist && totalPlays > 0
      ? Math.round((topArtist.play_count / totalPlays) * 100)
      : 0;
    const estimatedStreakDays = Math.max(
      recentCount > 0 ? 1 : 0,
      Math.min(30, Math.ceil(totalPlays / 4))
    );
    const totalPlaylistTracks = playlists.reduce(
      (acc, pl) => acc + (pl.track_count || pl.tracks.length || 0),
      0
    );
    const auraLabel =
      avgPlaysPerTrack >= 4
        ? 'Obsessive Repeater'
        : uniqueArtists >= 20
        ? 'Genre Explorer'
        : totalMs >= 3_600_000
        ? 'Deep Listener'
        : 'Fresh Signal';

    return {
      totalPlays,
      totalMs,
      uniqueTracks,
      uniqueArtists,
      topTrack,
      topArtist,
      topRotation,
      recentCount,
      avgPlaysPerTrack,
      topArtistShare,
      estimatedStreakDays,
      totalPlaylistTracks,
      auraLabel,
    };
  }, [stats, playlists]);

  const launchStory = () => {
    setSlideIndex(0);
    setStoryOpen(true);
  };

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-7">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-white/80 mb-1.5">
            <Sparkles className="h-3 w-3 text-[var(--aether-secondary)]" />
            <span>Afterglow Listening Insights</span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white">
            Afterglow Stats
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={launchStory}
            className="flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white shadow-lg transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-[1.03] active:scale-[0.97]"
            style={{
              background:
                'linear-gradient(135deg, var(--aether-accent), var(--aether-secondary))',
            }}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Launch Afterglow Story
          </button>
          <button
            type="button"
            onClick={() => void refreshStats()}
            disabled={statsLoading}
            className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Afterglow Story Deck Banner */}
      <button
        type="button"
        onClick={launchStory}
        className="group relative w-full overflow-hidden rounded-3xl border border-white/15 p-5 text-left transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:border-white/25 active:scale-[0.99]"
        style={{
          background:
            'linear-gradient(120deg, rgba(168,85,247,0.22), rgba(56,189,248,0.16), rgba(244,114,182,0.18))',
        }}
      >
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[var(--aether-secondary)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>6-Slide Wrapped Experience</span>
            </div>
            <div className="text-lg font-extrabold text-white">
              Relive your Afterglow Story Deck
            </div>
            <p className="text-xs text-white/70 max-w-xl">
              Step through your listening time, #1 anthem, top artist, streak energy, top rotation, and library pulse.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-xs font-bold text-white group-hover:bg-white/25 transition-colors">
            <span>Open Story Deck</span>
            <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </div>
        </div>
      </button>

      {statsLoading && !stats ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-white/60">
          <Loader2 className="h-7 w-7 animate-spin text-[var(--aether-secondary)]" />
          <span className="text-sm">Calculating your Afterglow…</span>
        </div>
      ) : (
        <>
          {/* 4 KPI Glass Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-panel rounded-3xl p-5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white/55">
                <Clock className="h-4 w-4 text-[var(--aether-secondary)]" />
                <span>Listening Time</span>
              </div>
              <div className="text-3xl font-black tracking-tight text-white">
                {formatDurationLong(stats?.total_ms ?? 0)}
              </div>
            </div>

            <div className="glass-panel rounded-3xl p-5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white/55">
                <Headphones className="h-4 w-4 text-[var(--aether-accent)]" />
                <span>Total Plays</span>
              </div>
              <div className="text-3xl font-black tracking-tight text-white">
                {(stats?.total_plays ?? 0).toLocaleString()}
              </div>
            </div>

            <div className="glass-panel rounded-3xl p-5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white/55">
                <Disc3 className="h-4 w-4 text-fuchsia-400" />
                <span>Unique Tracks</span>
              </div>
              <div className="text-3xl font-black tracking-tight text-white">
                {(stats?.unique_tracks ?? 0).toLocaleString()}
              </div>
            </div>

            <div className="glass-panel rounded-3xl p-5 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white/55">
                <User className="h-4 w-4 text-emerald-400" />
                <span>Unique Artists</span>
              </div>
              <div className="text-3xl font-black tracking-tight text-white">
                {(stats?.unique_artists ?? 0).toLocaleString()}
              </div>
            </div>
          </div>

          {/* Ranked Top Tracks & Top Artists */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {/* Top Tracks */}
            <div className="glass-panel rounded-3xl p-5 space-y-4">
              <h2 className="text-base font-bold text-white">Top Tracks</h2>
              {stats && stats.top_tracks.length > 0 ? (
                <div className="space-y-3">
                  {stats.top_tracks.map((item, idx) => {
                    const art = getThumbnailUrl(item.artwork_url, proxyPort, 'card');
                    const pct = Math.max(8, (item.play_count / maxTrackPlays) * 100);
                    return (
                      <div key={`${item.name}-${idx}`} className="space-y-1.5">
                        <div className="flex items-center gap-3">
                          <span className="w-5 text-center font-mono text-xs font-bold text-white/40">
                            {idx + 1}
                          </span>
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.06] border border-white/10">
                            {art ? (
                              <img
                                src={art}
                                alt={item.name}
                                className="h-full w-full object-cover"
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center">
                                <Music className="h-4 w-4 text-white/30" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-white">
                              {item.name}
                            </div>
                            <div className="truncate text-xs text-white/55">
                              {item.subtitle}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-bold text-white">
                              {item.play_count} plays
                            </div>
                            <div className="text-[10.5px] text-white/45">
                              {formatDurationLong(item.total_ms)}
                            </div>
                          </div>
                        </div>
                        <div className="ml-8 h-1.5 w-[calc(100%-2rem)] overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full w-full origin-left rounded-full transition-transform duration-700 ease-[cubic-bezier(0.32,0.72,0,1)]"
                            style={{
                              transform: `scaleX(${pct / 100})`,
                              background:
                                'linear-gradient(90deg, var(--aether-accent), var(--aether-secondary))',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-10 text-center text-xs text-white/45">
                  Listen to tracks for 20+ seconds to build your Top Tracks chart.
                </div>
              )}
            </div>

            {/* Top Artists */}
            <div className="glass-panel rounded-3xl p-5 space-y-4">
              <h2 className="text-base font-bold text-white">Top Artists</h2>
              {stats && stats.top_artists.length > 0 ? (
                <div className="space-y-3">
                  {stats.top_artists.map((artist, idx) => {
                    const art = getThumbnailUrl(artist.artwork_url, proxyPort, 'card');
                    const pct = Math.max(8, (artist.play_count / maxArtistPlays) * 100);
                    return (
                      <div key={`${artist.name}-${idx}`} className="space-y-1.5">
                        <div className="flex items-center gap-3">
                          <span className="w-5 text-center font-mono text-xs font-bold text-white/40">
                            {idx + 1}
                          </span>
                          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white/[0.06] border border-white/15">
                            {art ? (
                              <img
                                src={art}
                                alt={artist.name}
                                className="h-full w-full object-cover"
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center">
                                <User className="h-4 w-4 text-white/30" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold text-white">
                              {artist.name}
                            </div>
                            <div className="truncate text-xs text-white/50">
                              {formatDurationLong(artist.total_ms)} listened
                            </div>
                          </div>
                          <div className="text-xs font-bold text-white shrink-0">
                            {artist.play_count} plays
                          </div>
                        </div>
                        <div className="ml-8 h-1.5 w-[calc(100%-2rem)] overflow-hidden rounded-full bg-white/[0.08]">
                          <div
                            className="h-full w-full origin-left rounded-full transition-transform duration-700 ease-[cubic-bezier(0.32,0.72,0,1)]"
                            style={{
                              transform: `scaleX(${pct / 100})`,
                              background:
                                'linear-gradient(90deg, var(--aether-secondary), #f472b6)',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-10 text-center text-xs text-white/45">
                  Your top artists will glow here as you listen.
                </div>
              )}
            </div>
          </div>

          {/* Recently Played Strip */}
          {stats && stats.recent_plays.length > 0 && (
            <div className="glass-panel rounded-3xl p-5 space-y-3.5">
              <h2 className="text-base font-bold text-white">Recent Listening History</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {stats.recent_plays.map((track, idx) => {
                  const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
                  const rel = formatReleaseDate(track.release_date);
                  return (
                    <button
                      key={`${track.id}-${idx}`}
                      type="button"
                      onClick={() => void playTrack(track, stats.recent_plays, idx)}
                      className="glass-card group flex items-center gap-3 rounded-2xl p-2.5 text-left"
                    >
                      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/[0.06]">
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
                            <Music className="h-4 w-4 text-white/30" />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity">
                          <Play className="h-4 w-4 fill-white text-white" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-white">
                          {track.title}
                        </div>
                        <div className="truncate text-[11px] text-white/55">
                          {track.artist}
                        </div>
                        {rel && (
                          <div className="mt-0.5 flex items-center gap-1 text-[10px] text-white/40">
                            <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                            <span>{rel}</span>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* 6-Slide Afterglow Story Deck Overlay */}
      <AnimatePresence>
        {storyOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-2xl p-4 sm:p-6 select-none"
            role="dialog"
            aria-modal="true"
            aria-label="Afterglow Story Deck"
          >
            {/* Animated radial glow + starfield backdrop */}
            <div
              className="pointer-events-none absolute inset-0 transition-opacity duration-700 ease-[cubic-bezier(0.32,0.72,0,1)]"
              style={{ background: STORY_SLIDE_GRADIENTS[slideIndex] }}
            />
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {STAR_POINTS.map((star, idx) => (
              <span
                key={idx}
                className="absolute rounded-full bg-white/60 animate-pulse"
                style={{
                  left: star.left,
                  top: star.top,
                  width: `${star.size}px`,
                  height: `${star.size}px`,
                  animationDelay: star.delay,
                  animationDuration: '3.2s',
                }}
              />
            ))}
          </div>

          {/* Story Card Container */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 8, filter: 'blur(2px)' }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.95, y: 8, filter: 'blur(2px)' }}
            transition={{ duration: 0.24, ease: APPLE_EASE }}
            className="relative z-10 flex w-full max-w-2xl flex-col overflow-hidden rounded-[2rem] border border-white/15 bg-black/45 backdrop-blur-2xl shadow-2xl min-h-[520px] max-h-[86vh]"
          >
            {/* Top Progress Bars & Header */}
            <div className="px-6 pt-5 pb-3 space-y-3">
              <div className="grid grid-cols-6 gap-1.5">
                {STORY_SLIDE_TITLES.map((title, idx) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() => setSlideIndex(idx)}
                    title={title}
                    className="h-1.5 w-full overflow-hidden rounded-full bg-white/15 transition-colors hover:bg-white/25"
                  >
                    <div
                      className="h-full w-full origin-left rounded-full transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]"
                      style={{
                        transform: idx <= slideIndex ? 'scaleX(1)' : 'scaleX(0)',
                        background:
                          idx === slideIndex
                            ? 'linear-gradient(90deg, var(--aether-accent), var(--aether-secondary))'
                            : 'rgba(255,255,255,0.75)',
                      }}
                    />
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--aether-secondary)]" />
                  <span className="text-xs font-bold uppercase tracking-widest text-white/75">
                    {slideIndex + 1} / {totalSlides} · {STORY_SLIDE_TITLES[slideIndex]}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setStoryOpen(false)}
                  title="Close Story Deck (Esc)"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/75 hover:bg-white/20 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Slide Content */}
            <div className="flex flex-1 flex-col items-center justify-center px-8 py-6 text-center">
              {slideIndex === 0 && (
                <div className="space-y-5 max-w-lg">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10 border border-white/15">
                    <Clock className="h-7 w-7 text-[var(--aether-secondary)]" />
                  </div>
                  <div className="text-xs font-bold uppercase tracking-[0.2em] text-white/55">
                    Your Sonic Footprint
                  </div>
                  <div className="text-5xl sm:text-6xl font-black tracking-tight text-white">
                    {formatDurationLong(storyData.totalMs)}
                  </div>
                  <p className="text-sm text-white/70">
                    Across <span className="font-bold text-white">{storyData.totalPlays.toLocaleString()}</span> plays,
                    spinning <span className="font-bold text-white">{storyData.uniqueTracks.toLocaleString()}</span> unique tracks
                    from <span className="font-bold text-white">{storyData.uniqueArtists.toLocaleString()}</span> artists.
                  </p>
                </div>
              )}

              {slideIndex === 1 && (
                <div className="space-y-5 max-w-md w-full">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-pink-300">
                    <Trophy className="h-3.5 w-3.5" />
                    <span>Your #1 Anthem</span>
                  </div>
                  {storyData.topTrack ? (
                    <>
                      <div className="mx-auto h-40 w-40 overflow-hidden rounded-3xl border border-white/20 bg-white/10 shadow-2xl">
                        {getThumbnailUrl(storyData.topTrack.artwork_url, proxyPort, 'card') ? (
                          <img
                            src={getThumbnailUrl(storyData.topTrack.artwork_url, proxyPort, 'card')!}
                            alt={storyData.topTrack.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <Music className="h-12 w-12 text-white/30" />
                          </div>
                        )}
                      </div>
                      <div className="space-y-1">
                        <h2 className="text-2xl font-black text-white line-clamp-2">
                          {storyData.topTrack.name}
                        </h2>
                        <p className="text-sm font-medium text-white/65">
                          {storyData.topTrack.subtitle}
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-4 rounded-2xl bg-white/[0.08] border border-white/12 px-5 py-2.5 text-xs">
                        <div>
                          <span className="font-black text-white text-base">{storyData.topTrack.play_count}</span>{' '}
                          <span className="text-white/60">plays</span>
                        </div>
                        <span className="h-4 w-px bg-white/15" />
                        <div>
                          <span className="font-black text-white text-base">
                            {formatDurationLong(storyData.topTrack.total_ms)}
                          </span>{' '}
                          <span className="text-white/60">listened</span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="text-sm text-white/60">
                      Play a few tracks to crown your #1 Anthem.
                    </div>
                  )}
                </div>
              )}

              {slideIndex === 2 && (
                <div className="space-y-5 max-w-md w-full">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    <User className="h-3.5 w-3.5" />
                    <span>Most Played Artist</span>
                  </div>
                  {storyData.topArtist ? (
                    <>
                      <div className="mx-auto h-36 w-36 overflow-hidden rounded-full border-2 border-white/25 bg-white/10 shadow-2xl">
                        {getThumbnailUrl(storyData.topArtist.artwork_url, proxyPort, 'card') ? (
                          <img
                            src={getThumbnailUrl(storyData.topArtist.artwork_url, proxyPort, 'card')!}
                            alt={storyData.topArtist.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <User className="h-12 w-12 text-white/30" />
                          </div>
                        )}
                      </div>
                      <div className="space-y-1">
                        <h2 className="text-3xl font-black text-white">
                          {storyData.topArtist.name}
                        </h2>
                        <p className="text-sm text-white/65">
                          {storyData.topArtistShare > 0
                            ? `Accounted for ${storyData.topArtistShare}% of your total plays`
                            : 'Leading your rotation'}
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-4 rounded-2xl bg-white/[0.08] border border-white/12 px-5 py-2.5 text-xs">
                        <div>
                          <span className="font-black text-white text-base">{storyData.topArtist.play_count}</span>{' '}
                          <span className="text-white/60">plays</span>
                        </div>
                        <span className="h-4 w-px bg-white/15" />
                        <div>
                          <span className="font-black text-white text-base">
                            {formatDurationLong(storyData.topArtist.total_ms)}
                          </span>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="text-sm text-white/60">
                      Keep listening to reveal your Top Artist.
                    </div>
                  )}
                </div>
              )}

              {slideIndex === 3 && (
                <div className="space-y-5 max-w-lg w-full">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-500/20 border border-orange-400/30">
                    <Flame className="h-7 w-7 text-orange-300" />
                  </div>
                  <div className="text-xs font-bold uppercase tracking-[0.2em] text-orange-200/80">
                    Listening Streak & Aura
                  </div>
                  <div className="text-5xl font-black tracking-tight text-white">
                    {storyData.estimatedStreakDays} {storyData.estimatedStreakDays === 1 ? 'Day' : 'Days'}
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-4 py-1.5 text-xs font-bold text-white">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                    <span>Listener Aura: {storyData.auraLabel}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5">
                      <div className="text-xl font-black text-white">
                        {storyData.avgPlaysPerTrack.toFixed(1)}×
                      </div>
                      <div className="text-[11px] text-white/55">Avg Replays / Track</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5">
                      <div className="text-xl font-black text-white">
                        {storyData.recentCount}
                      </div>
                      <div className="text-[11px] text-white/55">Recent Sessions</div>
                    </div>
                  </div>
                </div>
              )}

              {slideIndex === 4 && (
                <div className="space-y-4 max-w-lg w-full text-left">
                  <div className="text-center space-y-1">
                    <div className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-200/80">
                      On Heavy Repeat
                    </div>
                    <h2 className="text-2xl font-black text-white">Your Top Rotation</h2>
                  </div>
                  {storyData.topRotation.length > 0 ? (
                    <div className="space-y-2.5">
                      {storyData.topRotation.map((item, idx) => {
                        const art = getThumbnailUrl(item.artwork_url, proxyPort, 'card');
                        const pct = Math.max(12, (item.play_count / maxTrackPlays) * 100);
                        return (
                          <div
                            key={`${item.name}-${idx}`}
                            className="rounded-2xl bg-white/[0.07] border border-white/10 p-2.5 space-y-1.5"
                          >
                            <div className="flex items-center gap-3">
                              <span className="w-5 text-center font-mono text-xs font-extrabold text-white/50">
                                #{idx + 1}
                              </span>
                              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-white/10">
                                {art ? (
                                  <img src={art} alt={item.name} className="h-full w-full object-cover" />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center">
                                    <Music className="h-4 w-4 text-white/30" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-bold text-white">{item.name}</div>
                                <div className="truncate text-[11px] text-white/55">{item.subtitle}</div>
                              </div>
                              <span className="text-xs font-bold text-white/85 shrink-0">
                                {item.play_count}×
                              </span>
                            </div>
                            <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${pct}%`,
                                  background: 'linear-gradient(90deg, var(--aether-accent), var(--aether-secondary))',
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-8 text-center text-sm text-white/60">
                      Your top 5 tracks will appear here as you listen.
                    </div>
                  )}
                </div>
              )}

              {slideIndex === 5 && (
                <div className="space-y-5 max-w-lg w-full">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-400/20 border border-teal-300/30">
                    <Layers className="h-7 w-7 text-teal-300" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-bold uppercase tracking-[0.2em] text-teal-200/80">
                      Library Pulse
                    </div>
                    <h2 className="text-2xl font-black text-white">Your Curated Universe</h2>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-4 space-y-1">
                      <Heart className="h-4 w-4 mx-auto text-pink-400" />
                      <div className="text-2xl font-black text-white">
                        {favorites.length.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-white/60">Liked Songs</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-4 space-y-1">
                      <Disc3 className="h-4 w-4 mx-auto text-[var(--aether-secondary)]" />
                      <div className="text-2xl font-black text-white">
                        {playlists.length.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-white/60">Playlists</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-4 space-y-1">
                      <Music className="h-4 w-4 mx-auto text-violet-300" />
                      <div className="text-2xl font-black text-white">
                        {storyData.totalPlaylistTracks.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-white/60">Playlist Tracks</div>
                    </div>
                    <div className="rounded-2xl bg-white/[0.07] border border-white/12 p-4 space-y-1">
                      <Headphones className="h-4 w-4 mx-auto text-emerald-300" />
                      <div className="text-2xl font-black text-white">
                        {storyData.uniqueArtists.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-white/60">Artists Heard</div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Navigation */}
            <div className="flex items-center justify-between border-t border-white/10 px-6 py-4">
              <button
                type="button"
                onClick={goPrevSlide}
                disabled={slideIndex === 0}
                className="glass-pill flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" />
                Prev
              </button>
              <div className="text-[11px] text-white/45 hidden sm:block">
                Use ← / → keys or Esc to close
              </div>
              {slideIndex < totalSlides - 1 ? (
                <button
                  type="button"
                  onClick={goNextSlide}
                  className="flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-white transition-transform duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  style={{
                    background:
                      'linear-gradient(135deg, var(--aether-accent), var(--aether-secondary))',
                  }}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStoryOpen(false)}
                  className="flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-2 text-xs font-bold text-white hover:bg-white/25 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                >
                  Done
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
