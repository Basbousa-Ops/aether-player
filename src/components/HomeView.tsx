import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Chrome,
  Clock,
  Disc3,
  ListMusic,
  Loader2,
  LogIn,
  Music,
  Play,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  formatReleaseDate,
  getThumbnailUrl,
  getTimeGreeting,
} from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { HomeCard, Track } from '../types/aether';
import { FeedSourceSwitcher } from './FeedSourceSwitcher';

export const HomeView: React.FC = () => {
  const homeSections = usePlayerStore((s) => s.homeSections);
  const homeLoading = usePlayerStore((s) => s.homeLoading);
  const stats = usePlayerStore((s) => s.stats);
  const favorites = usePlayerStore((s) => s.favorites);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const feedSource = usePlayerStore((s) => s.feedSource);
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);
  const openingEntityUri = usePlayerStore((s) => s.openingEntityUri);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const refreshHome = usePlayerStore((s) => s.refreshHome);
  const openSpotifyEntity = usePlayerStore((s) => s.openSpotifyEntity);
  const openBrowserConnectModal = usePlayerStore((s) => s.openBrowserConnectModal);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);

  const [ytmBannerDismissed, setYtmBannerDismissed] = useState(false);

  const displayName =
    (feedSource === 'spotify'
      ? spotifyStatus?.display_name
      : feedSource === 'ytm'
        ? ytmStatus?.account_name
        : spotifyStatus?.display_name || ytmStatus?.account_name) || null;

  const firstName = displayName ? displayName.trim().split(/\s+/)[0] : null;
  const anyConnected = Boolean(spotifyStatus?.connected || ytmStatus?.connected);
  const bothConnected = Boolean(spotifyStatus?.connected && ytmStatus?.connected);

  const recentTracks = useMemo<Track[]>(() => {
    const base =
      stats?.recent_plays && stats.recent_plays.length > 0
        ? stats.recent_plays
        : favorites;
    const filtered =
      feedSource === 'mixed'
        ? base
        : base.filter((t) => t.source === feedSource || t.source === 'local');
    return filtered.slice(0, 6);
  }, [stats, favorites, feedSource]);

  const visibleSections = useMemo(() => {
    if (feedSource === 'mixed') return homeSections;
    return homeSections.filter((s) => s.source === feedSource);
  }, [homeSections, feedSource]);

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

    // Playlist / Mix / Radio / Album card -> open via spotifyOpenEntity
    if (card.uri) {
      void openSpotifyEntity(card.uri);
    }
  };

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-7">
      {/* Consumer-Grade Personalized Home Header */}
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6 sm:p-7">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-35"
          style={{
            background:
              'radial-gradient(circle, var(--aether-accent), var(--aether-secondary), transparent 70%)',
          }}
        />

        <div className="relative z-10 flex flex-col gap-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-white/85">
                  <Sparkles className="h-3 w-3 text-[var(--aether-secondary)]" />
                  <span>
                    {feedSource === 'mixed'
                      ? 'Unified Spotify & YouTube Music Feed'
                      : feedSource === 'spotify'
                        ? 'Spotify Personalized Feed'
                        : 'YouTube Music Personalized Feed'}
                  </span>
                </div>

                {isSyncingAccounts && (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200 animate-pulse">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Syncing your Spotify library…</span>
                  </div>
                )}
              </div>

              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
                {getTimeGreeting()}
                {firstName ? `, ${firstName}` : ''}
              </h1>
            </div>

            {/* Source Switcher Front & Center */}
            <div className="flex flex-wrap items-center gap-2.5">
              <FeedSourceSwitcher />
              <button
                type="button"
                onClick={() => void refreshHome()}
                disabled={homeLoading}
                title="Refresh Home Feed"
                className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/75 hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${homeLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* 1-Click Chrome Browser Connect & Account Strip */}
          <div className="flex flex-wrap items-center gap-2.5">
            {!bothConnected && (
              <button
                type="button"
                onClick={openBrowserConnectModal}
                className="accent-glow-btn flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-white"
              >
                <Chrome className="h-3.5 w-3.5" />
                <span>Connect with Browser (Chrome)</span>
              </button>
            )}

            {!spotifyStatus?.connected && (
              <button
                type="button"
                onClick={openBrowserConnectModal}
                className="flex items-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/18 px-3.5 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/32 hover:text-white transition-all"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.95)]" />
                <span>Sign in with Spotify</span>
              </button>
            )}

            {!ytmStatus?.connected && (
              <button
                type="button"
                onClick={openBrowserConnectModal}
                className="flex items-center gap-2 rounded-full border border-rose-400/40 bg-rose-500/18 px-3.5 py-2 text-xs font-bold text-rose-100 hover:bg-rose-500/32 hover:text-white transition-all"
              >
                <span className="h-2 w-2 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.95)]" />
                <span>Sign in with Google</span>
              </button>
            )}

            {anyConnected && (
              <button
                type="button"
                disabled={isSyncingAccounts}
                onClick={() => void syncAllAccounts()}
                className="glass-pill flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white/85 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[var(--aether-secondary)] ${
                    isSyncingAccounts ? 'animate-spin' : ''
                  }`}
                />
                <span>{isSyncingAccounts ? 'Syncing Library…' : 'Sync Library'}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Spotify-Only Sign-In Invite when Spotify selected & disconnected */}
      {feedSource === 'spotify' && !spotifyStatus?.connected && (
        <section className="glass-panel rounded-3xl p-8 text-center space-y-4 border-emerald-400/25 animate-fade-up">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/35 bg-emerald-500/15">
            <span className="h-4 w-4 rounded-full bg-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.95)]" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-xl font-bold text-white">
              Sign in to load your Spotify world
            </h2>
            <p className="text-xs text-white/60 leading-relaxed">
              Connect via Chrome in 1 click to pull your Daily Mixes, Made For You, Discover Weekly, Radios, Liked Songs, and Playlists — streamed ad-free with Spicy Lyrics.
            </p>
          </div>
          <button
            type="button"
            onClick={openBrowserConnectModal}
            className="inline-flex items-center gap-2 rounded-full border border-emerald-300/50 bg-emerald-500 px-6 py-2.5 text-xs font-extrabold text-black hover:bg-emerald-400 transition-all shadow-[0_8px_24px_-6px_rgba(16,185,129,0.7)]"
          >
            <LogIn className="h-4 w-4" />
            <span>Connect Spotify via Chrome</span>
          </button>
        </section>
      )}

      {/* Subtle Dismissible Google Sign-In Banner when YouTube Music selected & disconnected */}
      {feedSource === 'ytm' && !ytmStatus?.connected && !ytmBannerDismissed && (
        <section className="glass-panel flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-2xl border-rose-400/25 px-5 py-3.5 animate-fade-up">
          <div className="flex items-center gap-3 min-w-0">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.95)]" />
            <div className="text-xs text-white/75">
              <strong className="text-white">Personalize YouTube Music:</strong> Connect your existing Chrome Google account to load your Quick Picks, Supermix, Liked Songs & Playlists.
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openBrowserConnectModal}
              className="rounded-full border border-rose-400/45 bg-rose-500/25 px-3.5 py-1.5 text-xs font-bold text-rose-100 hover:bg-rose-500/40 hover:text-white transition-colors"
            >
              Connect Google
            </button>
            <button
              type="button"
              onClick={() => setYtmBannerDismissed(true)}
              aria-label="Dismiss banner"
              className="rounded-full p-1 text-white/45 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* Recently Played Strip */}
      {recentTracks.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[var(--aether-secondary)]" />
            <h2 className="text-lg font-bold tracking-tight text-white">
              {stats?.recent_plays?.length ? 'Jump Back In' : 'Quick Picks from Liked'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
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
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[13.5px] font-semibold text-white">
                        {track.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                          track.source === 'spotify'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {track.source === 'spotify' ? 'SP' : 'YTM'}
                      </span>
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

      {/* Personalized Shelves (Both `section.cards` for Spotify Mixes/Albums/Radios AND `section.items`) */}
      {homeLoading && visibleSections.length === 0 ? (
        <div className="space-y-6">
          {[0, 1].map((row) => (
            <div key={row} className="space-y-3">
              <div className="h-6 w-48 rounded-lg animate-shimmer" />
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
      ) : visibleSections.length > 0 ? (
        visibleSections.map((section, sIdx) => {
          const isSpotifyShelf = section.source === 'spotify';
          const hasCards = Boolean(section.cards && section.cards.length > 0);
          const hasItems = Boolean(section.items && section.items.length > 0);
          if (!hasCards && !hasItems) return null;

          return (
            <section
              key={`${section.source}-${section.title}-${sIdx}`}
              className="space-y-3.5"
            >
              <div className="flex items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight text-white">
                  {section.title}
                </h2>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold tracking-wide ${
                    isSpotifyShelf
                      ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                      : 'border-rose-400/35 bg-rose-500/15 text-rose-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isSpotifyShelf ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  {isSpotifyShelf ? 'Spotify' : 'YT Music'}
                </span>
              </div>

              {/* Render Rich Entity Cards (Daily Mixes, Discover Weekly, Albums, Radios, Tracks) */}
              {hasCards && (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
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
                        className={`glass-card group cursor-pointer rounded-2xl p-3 flex flex-col transition-all hover:-translate-y-1 ${
                          isCurrent ? 'border-white/30 bg-white/[0.14]' : ''
                        }`}
                      >
                        <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-xl bg-white/[0.06] border border-white/[0.09]">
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
                              {card.kind === 'album' ? (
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
                            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/60 px-2 py-0.5 text-[9.5px] font-bold text-white/90 backdrop-blur-md">
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  card.source === 'spotify'
                                    ? 'bg-emerald-400'
                                    : 'bg-rose-400'
                                }`}
                              />
                              {card.kind === 'album' ? 'Album' : 'Mix / Playlist'}
                            </span>
                          )}

                          {/* Hover Play / Opening Spinner */}
                          <div
                            className={`absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full accent-glow-btn transition-all duration-200 shadow-xl ${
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
                          {card.subtitle || (card.kind === 'album' ? 'Album' : 'Spotify Mix')}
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
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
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
                        className={`glass-card group cursor-pointer rounded-2xl p-3 flex flex-col transition-all hover:-translate-y-1 ${
                          isCurrent ? 'border-white/30 bg-white/[0.14]' : ''
                        }`}
                      >
                        <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-xl bg-white/[0.06] border border-white/[0.08]">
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
              )}
            </section>
          );
        })
      ) : !(feedSource === 'spotify' && !spotifyStatus?.connected) ? (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
          <Music className="mx-auto h-10 w-10 text-white/30" />
          <div className="text-base font-semibold text-white/80">
            No feed items available yet
          </div>
          <p className="text-xs text-white/50 max-w-md mx-auto">
            Try refreshing the feed, switching sources above, or connecting your Chrome accounts.
          </p>
        </div>
      ) : null}
    </div>
  );
};
