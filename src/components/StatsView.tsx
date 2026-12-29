import React, { useEffect } from 'react';
import {
  Calendar,
  Clock,
  Disc3,
  Headphones,
  Loader2,
  Music,
  Play,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react';
import {
  formatDurationLong,
  formatReleaseDate,
  getThumbnailUrl,
} from '../lib/format';
import { usePlayerStore } from '../store/playerStore';

export const StatsView: React.FC = () => {
  const stats = usePlayerStore((s) => s.stats);
  const statsLoading = usePlayerStore((s) => s.statsLoading);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const refreshStats = usePlayerStore((s) => s.refreshStats);
  const playTrack = usePlayerStore((s) => s.playTrack);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  const maxTrackPlays = Math.max(
    1,
    ...(stats?.top_tracks.map((t) => t.play_count) ?? [1])
  );
  const maxArtistPlays = Math.max(
    1,
    ...(stats?.top_artists.map((a) => a.play_count) ?? [1])
  );

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-7">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-white/80 mb-1.5">
            <Sparkles className="h-3 w-3 text-[var(--aether-secondary)]" />
            <span>Afterglow Listening Insights</span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white">
            Afterglow Stats
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void refreshStats()}
          disabled={statsLoading}
          className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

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
                            className="h-full rounded-full transition-all duration-700"
                            style={{
                              width: `${pct}%`,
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
                            className="h-full rounded-full transition-all duration-700"
                            style={{
                              width: `${pct}%`,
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
    </div>
  );
};
