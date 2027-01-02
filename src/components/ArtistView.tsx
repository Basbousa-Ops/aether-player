import React, { useState } from 'react';
import { FluidPopover } from './ui/FluidPopover';
import {
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  Disc3,
  Heart,
  ListPlus,
  Loader2,
  Music,
  Play,
  Shuffle,
  User,
  Users,
} from 'lucide-react';
import { formatTime, getThumbnailUrl } from '../lib/format';
import { api, isTauriEnv } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';
import type { TrackSource } from '../types/aether';

const ARTIST_SOURCE_BADGE: Record<
  TrackSource,
  { label: string; badgeClass: string; dotClass: string }
> = {
  spotify: {
    label: 'Spotify Artist',
    badgeClass: 'border-emerald-400/35 bg-emerald-500/20 text-emerald-200',
    dotClass: 'bg-emerald-400',
  },
  ytm: {
    label: 'YouTube Music Artist',
    badgeClass: 'border-rose-400/35 bg-rose-500/20 text-rose-200',
    dotClass: 'bg-rose-400',
  },
  soundcloud: {
    label: 'SoundCloud Artist',
    badgeClass: 'border-orange-400/35 bg-orange-500/20 text-orange-200',
    dotClass: 'bg-orange-400',
  },
  local: {
    label: 'Local Artist',
    badgeClass: 'border-sky-400/35 bg-sky-500/20 text-sky-200',
    dotClass: 'bg-sky-400',
  },
};

function formatCompactCount(n: number | null | undefined): string {
  if (!n || !Number.isFinite(n)) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString();
}

function formatPlayCount(raw?: string | null): string {
  if (!raw) return '';
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return raw;
  return n.toLocaleString();
}

export const ArtistView: React.FC = () => {
  const artist = usePlayerStore((s) => s.activeArtist);
  const artistLoading = usePlayerStore((s) => s.artistLoading);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const openingEntityUri = usePlayerStore((s) => s.openingEntityUri);
  const blockedArtists = usePlayerStore((s) => s.blockedArtists);
  const isArtistBlocked = usePlayerStore((s) => s.isArtistBlocked);
  const toggleBlockArtist = usePlayerStore((s) => s.toggleBlockArtist);

  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const addTrackToPlaylist = usePlayerStore((s) => s.addTrackToPlaylist);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const previewEntity = usePlayerStore((s) => s.previewEntity);
  const showToast = usePlayerStore((s) => s.showToast);

  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(null);
  const [playingEntityUri, setPlayingEntityUri] = useState<string | null>(null);

  if (artistLoading) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-white/60">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--aether-secondary)]" />
        <span className="text-sm font-medium">Loading artist profile…</span>
      </div>
    );
  }

  if (!artist) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-white/55">
        <User className="h-10 w-10 text-white/30" />
        <div className="text-sm">No artist selected.</div>
        <button
          type="button"
          onClick={() => setActiveView('search')}
          className="glass-pill rounded-full px-4 py-1.5 text-xs font-semibold text-white/80 hover:text-white"
        >
          Back to Search
        </button>
      </div>
    );
  }

  const artistSource: TrackSource =
    artist.source ??
    (artist.uri.startsWith('ytm:')
      ? 'ytm'
      : artist.uri.startsWith('soundcloud:')
        ? 'soundcloud'
        : 'spotify');
  const sourceMeta = ARTIST_SOURCE_BADGE[artistSource] ?? ARTIST_SOURCE_BADGE.spotify;
  const artistBlocked = Boolean(blockedArtists) && isArtistBlocked(artist.name);
  const avatarUrl = getThumbnailUrl(artist.artwork_url, proxyPort, 'hero');
  const headerUrl = artist.header_url
    ? getThumbnailUrl(artist.header_url, proxyPort, 'hero')
    : '';

  const handleShuffle = () => {
    if (artist.top_tracks.length === 0) return;
    const shuffled = [...artist.top_tracks].sort(() => Math.random() - 0.5);
    void playTrack(shuffled[0], shuffled, 0);
  };

  const handlePlayAlbum = async (uri: string, source: TrackSource) => {
    if (!uri) return;
    const existing = playlists.find((p) => p.id === uri);
    if (existing && existing.tracks.length > 0) {
      await playTrack(existing.tracks[0], existing.tracks, 0);
      return;
    }
    if (!isTauriEnv()) return;
    setPlayingEntityUri(uri);
    try {
      const resolvedSource: TrackSource = uri.startsWith('ytm:')
        ? 'ytm'
        : uri.startsWith('soundcloud:')
          ? 'soundcloud'
          : uri.startsWith('spotify:')
            ? 'spotify'
            : source;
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
        `Could not play album: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setPlayingEntityUri((curr) => (curr === uri ? null : curr));
    }
  };

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-7">
      <div>
        <button
          type="button"
          onClick={() => setActiveView('search')}
          className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white/75 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Search
        </button>
      </div>

      {/* Hero Banner */}
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6 sm:p-8">
        {headerUrl && (
          <img
            src={headerUrl}
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090a14] via-[#090a14]/70 to-transparent" />

        <div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-end gap-6">
          <div
            onClick={() => {
              if (avatarUrl) {
                usePlayerStore.getState().openLightbox({
                  url: avatarUrl,
                  title: artist.name,
                });
              }
            }}
            title={avatarUrl ? 'Click to view full artwork' : undefined}
            className={`h-36 w-36 sm:h-40 sm:w-40 shrink-0 overflow-hidden rounded-full border-2 border-white/20 bg-white/[0.06] shadow-2xl ${avatarUrl ? 'cursor-zoom-in group' : ''}`}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={artist.name}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <User className="h-14 w-14 text-white/30" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider ${sourceMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${sourceMeta.dotClass}`} />
              {sourceMeta.label}
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white truncate">
              {artist.name}
            </h1>
            <div className="flex flex-wrap items-center gap-3 text-xs text-white/65">
              {artist.monthly_listeners ? (
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                  <strong className="text-white">
                    {formatCompactCount(artist.monthly_listeners)}
                  </strong>{' '}
                  monthly listeners
                </span>
              ) : null}
              {artist.followers ? (
                <span>
                  <strong className="text-white">
                    {formatCompactCount(artist.followers)}
                  </strong>{' '}
                  followers
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={artist.top_tracks.length === 0}
                onClick={() =>
                  void playTrack(artist.top_tracks[0], artist.top_tracks, 0)
                }
                className="accent-glow-btn flex items-center gap-2 rounded-full px-6 py-2.5 text-xs font-bold text-white disabled:opacity-40"
              >
                <Play className="h-4 w-4 fill-white" />
                Play Popular
              </button>
              <button
                type="button"
                disabled={artist.top_tracks.length === 0}
                onClick={handleShuffle}
                className="glass-pill flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold text-white/85 disabled:opacity-40"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={() => void toggleBlockArtist(artist.name)}
                className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  artistBlocked
                    ? 'border border-rose-400/50 bg-rose-500/25 text-rose-200 hover:bg-rose-500/35'
                    : 'glass-pill text-white/75 hover:text-rose-200 hover:border-rose-400/35'
                }`}
              >
                <Ban className="h-3.5 w-3.5" />
                {artistBlocked ? 'Blocked' : "Don't play this artist"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Popular Tracks */}
      {artist.top_tracks.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xl font-bold tracking-tight text-white">Popular</h2>
          <div className="glass-panel rounded-3xl overflow-hidden">
            <div className="divide-y divide-white/[0.05]">
              {artist.top_tracks.map((track, idx) => {
                const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
                const isCurrent = currentTrack?.id === track.id;
                const isFav = favorites.some((f) => f.id === track.id);
                const plays = formatPlayCount(track.play_count_text);

                return (
                  <div
                    key={`${track.id}-${idx}`}
                    onClick={() => void playTrack(track, artist.top_tracks, idx)}
                    className={`group relative grid grid-cols-[40px_minmax(180px,2fr)_minmax(90px,0.8fr)_60px_104px] items-center gap-3 px-4 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.07] ${
                      isCurrent ? 'bg-white/[0.10]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-center text-xs text-white/45">
                      <span className="group-hover:hidden">{idx + 1}</span>
                      <Play className="hidden h-4 w-4 fill-white text-white group-hover:block" />
                    </div>

                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.06] border border-white/[0.08]">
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
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate text-[13.5px] font-semibold ${
                              isCurrent
                                ? 'text-[var(--aether-secondary)]'
                                : 'text-white'
                            }`}
                          >
                            {track.title}
                          </span>
                          {track.is_explicit && (
                            <span className="shrink-0 rounded bg-white/15 px-1 text-[9px] font-bold text-white/75">
                              E
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-white/55">
                          {track.artist}
                        </div>
                      </div>
                    </div>

                    <div className="hidden sm:block text-right font-mono text-xs text-white/45 tabular-nums">
                      {plays || '—'}
                    </div>

                    <div className="text-right font-mono text-xs tabular-nums text-white/50">
                      {formatTime(track.duration_ms)}
                    </div>

                    <div
                      className="flex items-center justify-end gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(track)}
                        className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10 ${
                          isFav
                            ? 'text-rose-400'
                            : 'text-white/45 hover:text-white'
                        }`}
                      >
                        <Heart
                          className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-400' : ''}`}
                        />
                      </button>

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() =>
                            setPlaylistMenuTrackId((prev) =>
                              prev === track.id ? null : track.id
                            )
                          }
                          title="Add to Queue or Playlist"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-white transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                        >
                          <ListPlus className="h-3.5 w-3.5" />
                        </button>
                        <FluidPopover
                          open={playlistMenuTrackId === track.id}
                          origin="top right"
                          offset={{ y: -4 }}
                          className="glass-modal absolute right-0 top-8 z-40 w-48 rounded-2xl p-1.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              addToQueue(track);
                              setPlaylistMenuTrackId(null);
                            }}
                            className="w-full rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/10 transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                          >
                            Add to Up Next Queue
                          </button>
                          <div className="my-1 h-px bg-white/10" />
                          <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/40">
                            Add to Playlist
                          </div>
                          {playlists.slice(0, 12).map((pl) => (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => {
                                void addTrackToPlaylist(pl.id, track);
                                setPlaylistMenuTrackId(null);
                              }}
                              className="block w-full truncate rounded-xl px-2.5 py-1.5 text-left text-white/80 hover:bg-white/10 transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                            >
                              {pl.name}
                            </button>
                          ))}
                        </FluidPopover>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSwapSourceTrack(track)}
                        title="Swap Audio Source"
                        className="flex h-7 w-7 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-white"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Discography / Popular Releases */}
      {artist.albums.length > 0 && (
        <section className="space-y-3.5">
          <h2 className="text-xl font-bold tracking-tight text-white">
            Discography
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            {artist.albums.map((al, idx) => {
              const art = getThumbnailUrl(al.artwork_url, proxyPort, 'card');
              const isOpening = openingEntityUri === al.uri || playingEntityUri === al.uri;
              return (
                <div
                  key={`${al.uri}-${idx}`}
                  onClick={() => void previewEntity(al.uri, al.source ?? artistSource)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void previewEntity(al.uri, al.source ?? artistSource);
                  }}
                  className="glass-card group cursor-pointer rounded-2xl p-3 flex flex-col hover:-translate-y-1 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98]"
                >
                  <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-xl bg-white/[0.06] border border-white/[0.08]">
                    {art ? (
                      <img
                        src={art}
                        alt={al.title}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Disc3 className="h-9 w-9 text-white/25" />
                      </div>
                    )}
                    <button
                      type="button"
                      aria-label={`Play ${al.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handlePlayAlbum(al.uri, al.source ?? artistSource);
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
                    {al.title}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-white/55">
                    {al.subtitle}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* About Bio */}
      {artist.bio && (
        <section className="glass-panel rounded-3xl p-6 space-y-2">
          <h2 className="text-lg font-bold text-white">About</h2>
          <p className="text-xs sm:text-sm leading-relaxed text-white/65 line-clamp-5">
            {artist.bio}
          </p>
        </section>
      )}
    </div>
  );
};
