import React, { useState } from 'react';
import {
  Calendar,
  Clock,
  Link2,
  Loader2,
  Music,
  Play,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  detectImportUrl,
  formatReleaseDate,
  getProxiedArtworkUrl,
  getTimeGreeting,
} from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { Track } from '../types/aether';

export const HomeView: React.FC = () => {
  const homeSections = usePlayerStore((s) => s.homeSections);
  const homeLoading = usePlayerStore((s) => s.homeLoading);
  const stats = usePlayerStore((s) => s.stats);
  const favorites = usePlayerStore((s) => s.favorites);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const isImporting = usePlayerStore((s) => s.isImporting);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const refreshHome = usePlayerStore((s) => s.refreshHome);
  const importSpotifyUrl = usePlayerStore((s) => s.importSpotifyUrl);
  const importYtmPlaylist = usePlayerStore((s) => s.importYtmPlaylist);
  const showToast = usePlayerStore((s) => s.showToast);

  const [heroUrl, setHeroUrl] = useState('');

  const recentTracks: Track[] =
    stats?.recent_plays && stats.recent_plays.length > 0
      ? stats.recent_plays.slice(0, 10)
      : favorites.slice(0, 10);

  const handleHeroImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = heroUrl.trim();
    if (!trimmed) return;
    const kind = detectImportUrl(trimmed);
    if (kind === 'spotify') {
      const pl = await importSpotifyUrl(trimmed);
      if (pl) setHeroUrl('');
    } else if (kind === 'ytm') {
      const pl = await importYtmPlaylist(trimmed);
      if (pl) setHeroUrl('');
    } else {
      showToast(
        'Paste a valid Spotify playlist/album/track or YouTube Music playlist URL',
        'error'
      );
    }
  };

  const detectedKind = detectImportUrl(heroUrl);

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-8">
      {/* Greeting & Zero-Login Spotify / YT Music Hero */}
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6 sm:p-7">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-35 blur-3xl"
          style={{
            background:
              'radial-gradient(circle, var(--aether-accent), var(--aether-secondary), transparent 70%)',
          }}
        />
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-white/80">
              <Sparkles className="h-3 w-3 text-[var(--aether-secondary)]" />
              <span>Ad-Free Lossless-Feel Playback · Overglow Engine</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              {getTimeGreeting()}
            </h1>
            <p className="max-w-xl text-sm text-white/60">
              Paste any Spotify or YouTube Music playlist URL below for instant zero-login import — complete with word-synced Spicy Lyrics & exact release dates.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshHome()}
            disabled={homeLoading}
            className="glass-pill self-start lg:self-auto flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${homeLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Feed</span>
          </button>
        </div>

        {/* Hero Instant Import Bar */}
        <form
          onSubmit={(e) => void handleHeroImport(e)}
          className="relative z-10 mt-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
            <input
              type="text"
              value={heroUrl}
              onChange={(e) => setHeroUrl(e.target.value)}
              placeholder="Paste Spotify playlist/album URL or YouTube Music playlist URL…"
              className="glass-input w-full rounded-2xl py-3 pl-10 pr-28 text-sm text-white placeholder:text-white/40"
            />
            {detectedKind && (
              <span
                className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  detectedKind === 'spotify'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-400/35'
                }`}
              >
                {detectedKind === 'spotify' ? 'Spotify' : 'YT Music'}
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={isImporting || !heroUrl.trim()}
            className="accent-glow-btn flex items-center justify-center gap-2 rounded-2xl px-6 py-3 text-sm font-bold text-white disabled:opacity-45 shrink-0"
          >
            {isImporting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Importing…</span>
              </>
            ) : (
              <span>Import Instant</span>
            )}
          </button>
        </form>
      </section>

      {/* Recently Played Strip */}
      {recentTracks.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--aether-secondary)]" />
              <h2 className="text-lg font-bold tracking-tight text-white">
                {stats?.recent_plays?.length ? 'Recently Played' : 'Quick Picks from Liked'}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {recentTracks.slice(0, 6).map((track, idx) => {
              const art = getProxiedArtworkUrl(track.artwork_url, proxyPort);
              const isCurrent = currentTrack?.id === track.id;
              const rel = formatReleaseDate(track.release_date);
              return (
                <button
                  key={`${track.id}-${idx}`}
                  type="button"
                  onClick={() => void playTrack(track, recentTracks, idx)}
                  className={`glass-card group flex items-center gap-3 rounded-2xl p-2.5 text-left ${
                    isCurrent ? 'border-white/30 bg-white/[0.11]' : ''
                  }`}
                >
                  <div className="relative h-13 w-13 shrink-0 overflow-hidden rounded-xl bg-white/[0.06]">
                    {art ? (
                      <img
                        src={art}
                        alt={track.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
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
                    <span className="mr-1.5 h-2 w-2 rounded-full bg-[var(--aether-secondary)] animate-pulse shadow-[0_0_8px_var(--aether-secondary)]" />
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* YouTube Music Home Carousels */}
      {homeLoading && homeSections.length === 0 ? (
        <div className="space-y-6">
          {[0, 1].map((row) => (
            <div key={row} className="space-y-3">
              <div className="h-6 w-44 rounded-lg animate-shimmer" />
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="glass-card rounded-2xl p-3 space-y-2.5">
                    <div className="aspect-square w-full rounded-xl animate-shimmer" />
                    <div className="h-4 w-3/4 rounded animate-shimmer" />
                    <div className="h-3 w-1/2 rounded animate-shimmer" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : homeSections.length > 0 ? (
        homeSections.map((section, sIdx) => (
          <section key={`${section.title}-${sIdx}`} className="space-y-3.5">
            <h2 className="text-xl font-bold tracking-tight text-white">
              {section.title}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {section.items.map((track, tIdx) => {
                const art = getProxiedArtworkUrl(track.artwork_url, proxyPort);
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
                    className={`glass-card group cursor-pointer rounded-2xl p-3 flex flex-col transition-all hover:-translate-y-1 ${
                      isCurrent ? 'border-white/30 bg-white/[0.11]' : ''
                    }`}
                  >
                    <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-xl bg-white/[0.06] border border-white/[0.08]">
                      {art ? (
                        <img
                          src={art}
                          alt={track.title}
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                          loading="lazy"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <Music className="h-9 w-9 text-white/25" />
                        </div>
                      )}
                      <div className="absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full accent-glow-btn opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 shadow-xl">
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
          </section>
        ))
      ) : (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
          <Music className="mx-auto h-10 w-10 text-white/30" />
          <div className="text-base font-semibold text-white/80">
            Explore YouTube Music & Spotify
          </div>
          <p className="text-xs text-white/50 max-w-md mx-auto">
            Use the Search tab, hit Ctrl+K, or paste any Spotify / YouTube Music playlist link above to start streaming ad-free.
          </p>
        </div>
      )}
    </div>
  );
};
