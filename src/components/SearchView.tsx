import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  Check,
  Disc3,
  Heart,
  Link2,
  ListMusic,
  ListPlus,
  Loader2,
  Music,
  Play,
  Search,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import {
  detectImportUrl,
  formatReleaseDate,
  formatTime,
  getThumbnailUrl,
} from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type {
  SpotifySearchEntity,
  SpotifySearchResults,
  Track,
} from '../types/aether';

type SearchTab = 'all' | 'songs' | 'playlists' | 'albums' | 'artists';

const DISCOVER_CHIPS = [
  'Phonk',
  'Chill Vibes',
  'Late Night Drive',
  'Top Hits',
  'Arabic Pop',
  'Workout',
  'Lo-Fi Beats',
  'Hip-Hop',
];

const EMPTY_RESULTS: SpotifySearchResults = {
  top_result: null,
  tracks: [],
  playlists: [],
  albums: [],
  artists: [],
};

export const SearchView: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const isImporting = usePlayerStore((s) => s.isImporting);
  const openingEntityUri = usePlayerStore((s) => s.openingEntityUri);
  const storeSearchQuery = usePlayerStore((s) => s.searchQuery);
  const setStoreSearchQuery = usePlayerStore((s) => s.setSearchQuery);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const addTrackToPlaylist = usePlayerStore((s) => s.addTrackToPlaylist);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const importSpotifyUrl = usePlayerStore((s) => s.importSpotifyUrl);
  const importYtmPlaylist = usePlayerStore((s) => s.importYtmPlaylist);
  const previewSpotifyEntity = usePlayerStore((s) => s.previewSpotifyEntity);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);

  const [query, setQuery] = useState(storeSearchQuery);
  const [tab, setTab] = useState<SearchTab>('all');
  const [results, setResults] = useState<SpotifySearchResults>(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(
    null
  );

  useEffect(() => {
    if (storeSearchQuery && storeSearchQuery !== query) {
      setQuery(storeSearchQuery);
    }
  }, [storeSearchQuery]);

  const detectedUrl = detectImportUrl(query);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || detectedUrl) {
      if (!trimmed) {
        setResults(EMPTY_RESULTS);
        setSearched(false);
      }
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (!isTauriEnv()) return;
      setLoading(true);
      try {
        const res = await api.spotifySearchAll(trimmed, tab);
        if (!cancelled) {
          setResults(res);
          setSearched(true);
        }
      } catch {
        if (!cancelled) {
          setResults(EMPTY_RESULTS);
          setSearched(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, tab, detectedUrl]);

  const handleInstantSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    setStoreSearchQuery(trimmed);
    if (detectedUrl === 'spotify') {
      await importSpotifyUrl(trimmed);
      return;
    }
    if (detectedUrl === 'ytm') {
      await importYtmPlaylist(trimmed);
      return;
    }
    if (!isTauriEnv()) return;
    setLoading(true);
    try {
      const res = await api.spotifySearchAll(trimmed, tab);
      setResults(res);
      setSearched(true);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenEntity = (ent: SpotifySearchEntity) => {
    if (ent.kind === 'track' && ent.track) {
      void playTrack(ent.track, results.tracks.length > 0 ? results.tracks : [ent.track]);
      return;
    }
    if (ent.kind === 'artist') {
      void openSpotifyArtist(ent.uri);
      return;
    }
    void previewSpotifyEntity(ent.uri);
  };

  const hasAnyResults =
    Boolean(results.top_result) ||
    results.tracks.length > 0 ||
    results.playlists.length > 0 ||
    results.albums.length > 0 ||
    results.artists.length > 0;

  const renderEntityCard = (ent: SpotifySearchEntity, idx: number) => {
    const isArtist = ent.kind === 'artist';
    const isSaved = playlists.some((p) => p.id === ent.uri);
    const isOpening = openingEntityUri === ent.uri;
    const art = getThumbnailUrl(ent.artwork_url, proxyPort, 'card');

    return (
      <div
        key={`${ent.uri}-${idx}`}
        onClick={() => handleOpenEntity(ent)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpenEntity(ent);
          }
        }}
        className="glass-card group cursor-pointer rounded-2xl p-3 flex flex-col transition-all hover:-translate-y-1"
      >
        <div
          className={`relative mb-3 aspect-square w-full overflow-hidden bg-white/[0.06] border border-white/[0.09] ${
            isArtist ? 'rounded-full' : 'rounded-xl'
          }`}
        >
          {art ? (
            <img
              src={art}
              alt={ent.title}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              loading="lazy"
              decoding="async"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              {isArtist ? (
                <User className="h-10 w-10 text-white/25" />
              ) : ent.kind === 'album' ? (
                <Disc3 className="h-10 w-10 text-white/25" />
              ) : (
                <ListMusic className="h-10 w-10 text-white/25" />
              )}
            </div>
          )}

          {!isArtist && (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/65 px-2 py-0.5 text-[9.5px] font-bold text-white/90 backdrop-blur-md">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {ent.kind === 'album' ? 'Album' : 'Playlist'}
            </span>
          )}

          {isSaved && !isArtist && (
            <span
              title="Saved in your Library"
              className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border border-emerald-400/45 bg-emerald-500/85 text-black shadow-lg"
            >
              <Check className="h-3.5 w-3.5 stroke-[3]" />
            </span>
          )}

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

        <div
          className={`truncate text-[13.5px] font-semibold text-white ${
            isArtist ? 'text-center' : ''
          }`}
        >
          {ent.title}
        </div>
        <div
          className={`mt-0.5 line-clamp-2 text-xs text-white/55 ${
            isArtist ? 'text-center' : ''
          }`}
        >
          {ent.subtitle}
        </div>
      </div>
    );
  };

  const renderTrackRows = (tracks: Track[], compact = false) => (
    <div className="glass-panel rounded-3xl overflow-hidden">
      {!compact && (
        <div className="grid grid-cols-[44px_minmax(200px,2fr)_minmax(120px,1.1fr)_110px_64px_110px] items-center gap-3 border-b border-white/[0.07] px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-white/40">
          <span className="text-center">#</span>
          <span>Title</span>
          <span className="hidden md:block">Album</span>
          <span className="hidden sm:block">Released</span>
          <span className="text-right">Time</span>
          <span className="text-right">Actions</span>
        </div>
      )}

      <div className="divide-y divide-white/[0.05]">
        {tracks.map((track, idx) => {
          const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
          const isCurrent = currentTrack?.id === track.id;
          const isFav = favorites.some((f) => f.id === track.id);
          const rel = formatReleaseDate(track.release_date);

          return (
            <div
              key={`${track.id}-${idx}`}
              onClick={() => void playTrack(track, tracks, idx)}
              className={`group relative grid items-center gap-3 px-4 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.07] ${
                compact
                  ? 'grid-cols-[minmax(160px,1fr)_52px_96px]'
                  : 'grid-cols-[44px_minmax(200px,2fr)_minmax(120px,1.1fr)_110px_64px_110px]'
              } ${isCurrent ? 'bg-white/[0.10]' : ''}`}
            >
              {!compact && (
                <div className="flex items-center justify-center text-xs text-white/45">
                  <span className="group-hover:hidden">
                    {isCurrent ? (
                      <span className="inline-block h-2 w-2 rounded-full bg-[var(--aether-secondary)] animate-pulse" />
                    ) : (
                      idx + 1
                    )}
                  </span>
                  <Play className="hidden h-4 w-4 fill-white text-white group-hover:block" />
                </div>
              )}

              <div className="flex items-center gap-3 min-w-0">
                <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.07] border border-white/[0.08]">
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
                  {compact && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="h-4 w-4 fill-white text-white" />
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

              {!compact && (
                <div className="hidden md:block truncate text-xs text-white/50">
                  {track.album || '—'}
                </div>
              )}

              {!compact && (
                <div className="hidden sm:flex items-center gap-1 text-xs text-white/60">
                  {rel ? (
                    <>
                      <Calendar className="h-3 w-3 shrink-0 text-[var(--aether-secondary)]/80" />
                      <span className="truncate">{rel}</span>
                    </>
                  ) : (
                    <span className="text-white/25">—</span>
                  )}
                </div>
              )}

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
                  title={isFav ? 'Remove from Liked' : 'Like Song'}
                  className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10 ${
                    isFav ? 'text-rose-400' : 'text-white/45 hover:text-white'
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
                    title="Add to Playlist or Queue"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-white"
                  >
                    <ListPlus className="h-3.5 w-3.5" />
                  </button>

                  {playlistMenuTrackId === track.id && (
                    <div className="glass-modal absolute right-0 top-8 z-40 w-48 rounded-2xl p-1.5 text-xs animate-fade-up">
                      <button
                        type="button"
                        onClick={() => {
                          addToQueue(track);
                          setPlaylistMenuTrackId(null);
                        }}
                        className="w-full rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/10"
                      >
                        Add to Up Next Queue
                      </button>
                      <div className="my-1 h-px bg-white/10" />
                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/40">
                        Add to Playlist
                      </div>
                      {playlists.length === 0 ? (
                        <div className="px-2.5 py-1.5 text-[11px] text-white/40">
                          No playlists yet
                        </div>
                      ) : (
                        playlists.slice(0, 14).map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              void addTrackToPlaylist(pl.id, track);
                              setPlaylistMenuTrackId(null);
                            }}
                            className="block w-full truncate rounded-xl px-2.5 py-1.5 text-left text-white/80 hover:bg-white/10"
                          >
                            {pl.name}
                          </button>
                        ))
                      )}
                    </div>
                  )}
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
  );

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-6">
      {/* Search Bar & Tabs */}
      <div className="space-y-4">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          <form
            onSubmit={(e) => void handleInstantSearch(e)}
            className="relative flex-1"
          >
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-white/50" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setStoreSearchQuery(e.target.value);
              }}
              placeholder="Search Spotify songs, playlists, albums, artists, or paste a Spotify URL…"
              autoFocus
              className="glass-input w-full rounded-2xl py-3.5 pl-12 pr-12 text-[15px] text-white placeholder:text-white/40"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setStoreSearchQuery('');
                  setResults(EMPTY_RESULTS);
                  setSearched(false);
                }}
                className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full p-1 text-white/45 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </form>
        </div>

        {/* Auto-detected Spotify / YTM URL Import Banner */}
        {detectedUrl && (
          <div className="glass-panel flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-2xl border-white/20 p-4 animate-fade-up">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  detectedUrl === 'spotify'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-400/35'
                }`}
              >
                <Link2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">
                  {detectedUrl === 'spotify'
                    ? 'Spotify Link Detected!'
                    : 'YouTube Music Playlist Detected!'}
                </div>
                <div className="text-xs text-white/60">
                  Import all tracks straight into your Aether Library with 1 click.
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={isImporting}
              onClick={() =>
                void (detectedUrl === 'spotify'
                  ? importSpotifyUrl(query)
                  : importYtmPlaylist(query))
              }
              className="accent-glow-btn flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white shrink-0 disabled:opacity-50"
            >
              {isImporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importing…
                </>
              ) : (
                'Import to Library'
              )}
            </button>
          </div>
        )}

        {/* Spotify Category Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'songs', label: 'Songs' },
              { id: 'playlists', label: 'Playlists' },
              { id: 'albums', label: 'Albums' },
              { id: 'artists', label: 'Artists' },
            ] as { id: SearchTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                tab === t.id
                  ? 'bg-white text-black shadow-md'
                  : 'glass-pill text-white/70 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Results Content */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-white/60">
          <Loader2 className="h-7 w-7 animate-spin text-[var(--aether-secondary)]" />
          <span className="text-sm">Searching Spotify…</span>
        </div>
      ) : hasAnyResults ? (
        <div className="space-y-7">
          {/* ALL TAB: Top Result + Top Songs + Playlists + Albums + Artists */}
          {tab === 'all' && (
            <>
              {(results.top_result || results.tracks.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(280px,380px)_1fr] gap-5">
                  {/* Top Result Spotlight */}
                  {results.top_result && (
                    <div className="space-y-3">
                      <h2 className="text-lg font-bold tracking-tight text-white">
                        Top Result
                      </h2>
                      {(() => {
                        const top = results.top_result;
                        const topArt = getThumbnailUrl(
                          top.artwork_url,
                          proxyPort,
                          'card'
                        );
                        const isTopOpening = openingEntityUri === top.uri;
                        return (
                          <div
                            onClick={() => handleOpenEntity(top)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleOpenEntity(top);
                            }}
                            className="glass-card group relative cursor-pointer rounded-3xl p-5 space-y-4 hover:bg-white/[0.09] transition-all"
                          >
                            <div
                              className={`h-24 w-24 overflow-hidden border border-white/15 bg-white/[0.06] shadow-2xl ${
                                top.kind === 'artist'
                                  ? 'rounded-full'
                                  : 'rounded-2xl'
                              }`}
                            >
                              {topArt ? (
                                <img
                                  src={topArt}
                                  alt={top.title}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center">
                                  <Music className="h-9 w-9 text-white/30" />
                                </div>
                              )}
                            </div>

                            <div className="space-y-1 pr-12">
                              <div className="truncate text-2xl font-extrabold text-white">
                                {top.title}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-white/60">
                                <span className="rounded-full border border-emerald-400/35 bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                                  {top.kind === 'track' ? 'Song' : top.kind}
                                </span>
                                <span className="truncate">{top.subtitle}</span>
                              </div>
                            </div>

                            <div
                              className={`absolute bottom-5 right-5 flex h-12 w-12 items-center justify-center rounded-full accent-glow-btn shadow-xl transition-all ${
                                isTopOpening
                                  ? 'opacity-100 scale-100'
                                  : 'opacity-90 group-hover:opacity-100 group-hover:scale-105'
                              }`}
                            >
                              {isTopOpening ? (
                                <Loader2 className="h-5 w-5 animate-spin text-white" />
                              ) : (
                                <Play className="h-5 w-5 fill-white text-white translate-x-[1px]" />
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* Top Songs */}
                  {results.tracks.length > 0 && (
                    <div className="space-y-3 min-w-0">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold tracking-tight text-white">
                          Songs
                        </h2>
                        <button
                          type="button"
                          onClick={() => setTab('songs')}
                          className="text-xs font-semibold text-white/55 hover:text-white transition-colors"
                        >
                          Show all
                        </button>
                      </div>
                      {renderTrackRows(results.tracks.slice(0, 5), true)}
                    </div>
                  )}
                </div>
              )}

              {/* Playlists Section */}
              {results.playlists.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold tracking-tight text-white">
                      Playlists
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('playlists')}
                      className="text-xs font-semibold text-white/55 hover:text-white transition-colors"
                    >
                      Show all
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                    {results.playlists.slice(0, 6).map(renderEntityCard)}
                  </div>
                </section>
              )}

              {/* Albums Section */}
              {results.albums.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold tracking-tight text-white">
                      Albums
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('albums')}
                      className="text-xs font-semibold text-white/55 hover:text-white transition-colors"
                    >
                      Show all
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                    {results.albums.slice(0, 6).map(renderEntityCard)}
                  </div>
                </section>
              )}

              {/* Artists Section */}
              {results.artists.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold tracking-tight text-white">
                      Artists
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('artists')}
                      className="text-xs font-semibold text-white/55 hover:text-white transition-colors"
                    >
                      Show all
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                    {results.artists.slice(0, 6).map(renderEntityCard)}
                  </div>
                </section>
              )}
            </>
          )}

          {/* SONGS TAB */}
          {tab === 'songs' && results.tracks.length > 0 && renderTrackRows(results.tracks, false)}

          {/* PLAYLISTS TAB */}
          {tab === 'playlists' && results.playlists.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {results.playlists.map(renderEntityCard)}
            </div>
          )}

          {/* ALBUMS TAB */}
          {tab === 'albums' && results.albums.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {results.albums.map(renderEntityCard)}
            </div>
          )}

          {/* ARTISTS TAB */}
          {tab === 'artists' && results.artists.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
              {results.artists.map(renderEntityCard)}
            </div>
          )}
        </div>
      ) : searched ? (
        <div className="glass-panel rounded-3xl py-16 text-center text-sm text-white/50">
          No {tab === 'all' ? 'results' : tab} found for “{query}”.
        </div>
      ) : (
        <div className="glass-panel rounded-3xl py-14 px-6 text-center space-y-5">
          <div className="space-y-2">
            <Sparkles className="mx-auto h-9 w-9 text-[var(--aether-secondary)]/70" />
            <div className="text-base font-bold text-white/90">
              Search All of Spotify
            </div>
            <p className="text-xs text-white/50 max-w-md mx-auto">
              Find songs, Spotify playlists, albums, and artists — click any playlist or album to play it or save it to your Library, or paste any Spotify URL above.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 max-w-xl mx-auto">
            {DISCOVER_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setQuery(chip);
                  setStoreSearchQuery(chip);
                }}
                className="glass-pill rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/75 hover:text-white hover:bg-white/15 transition-all"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
