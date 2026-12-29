import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Music,
  Play,
  Search,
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
import type { Track } from '../types/aether';

type SearchTab = 'songs' | 'videos' | 'all';

export const SearchView: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const isImporting = usePlayerStore((s) => s.isImporting);
  const storeSearchQuery = usePlayerStore((s) => s.searchQuery);
  const setStoreSearchQuery = usePlayerStore((s) => s.setSearchQuery);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const addTrackToPlaylist = usePlayerStore((s) => s.addTrackToPlaylist);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const importSpotifyUrl = usePlayerStore((s) => s.importSpotifyUrl);
  const importYtmPlaylist = usePlayerStore((s) => s.importYtmPlaylist);

  const [query, setQuery] = useState(storeSearchQuery);
  const [tab, setTab] = useState<SearchTab>('songs');
  const [results, setResults] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(null);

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
        setResults([]);
        setSearched(false);
      }
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (!isTauriEnv()) return;
      setLoading(true);
      try {
        const tracks = await api.unifiedSearch(trimmed, 'spotify', tab);
        if (!cancelled) {
          setResults(tracks);
          setSearched(true);
        }
      } catch {
        if (!cancelled) setResults([]);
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
      const tracks = await api.unifiedSearch(trimmed, 'spotify', tab);
      setResults(tracks);
      setSearched(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-6">
      {/* Search Bar */}
      <div className="space-y-4">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          <form onSubmit={(e) => void handleInstantSearch(e)} className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-white/50" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setStoreSearchQuery(e.target.value);
              }}
              placeholder="Search Spotify songs, artists, albums, or paste a Spotify URL…"
              autoFocus
              className="glass-input w-full rounded-2xl py-3.5 pl-12 pr-12 text-[15px] text-white placeholder:text-white/40"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setStoreSearchQuery('');
                  setResults([]);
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

        {/* Filter Pills (when YTM or Mixed active) */}
        <div className="flex items-center gap-2">
          {(['songs', 'videos', 'all'] as SearchTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold capitalize transition-all ${
                tab === t
                  ? 'bg-white text-black shadow-md'
                  : 'glass-pill text-white/70 hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Results List */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-white/60">
          <Loader2 className="h-7 w-7 animate-spin text-[var(--aether-secondary)]" />
          <span className="text-sm">Searching Spotify…</span>
        </div>
      ) : results.length > 0 ? (
        <div className="glass-panel rounded-3xl overflow-hidden">
          <div className="grid grid-cols-[44px_minmax(200px,2fr)_minmax(120px,1.1fr)_110px_64px_110px] items-center gap-3 border-b border-white/[0.07] px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-white/40">
            <span className="text-center">#</span>
            <span>Title</span>
            <span className="hidden md:block">Album</span>
            <span className="hidden sm:block">Released</span>
            <span className="text-right">Time</span>
            <span className="text-right">Actions</span>
          </div>

          <div className="divide-y divide-white/[0.05]">
            {results.map((track, idx) => {
              const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
              const isCurrent = currentTrack?.id === track.id;
              const isFav = favorites.some((f) => f.id === track.id);
              const rel = formatReleaseDate(track.release_date);

              return (
                <div
                  key={`${track.id}-${idx}`}
                  onClick={() => void playTrack(track, results, idx)}
                  className={`group relative grid grid-cols-[44px_minmax(200px,2fr)_minmax(120px,1.1fr)_110px_64px_110px] items-center gap-3 px-4 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.07] ${
                    isCurrent ? 'bg-white/[0.10]' : ''
                  }`}
                >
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

                  {/* Artwork + Title + Source Badge + Artist */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.07] border border-white/[0.08]">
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
                            isCurrent ? 'text-[var(--aether-secondary)]' : 'text-white'
                          }`}
                        >
                          {track.title}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                            track.source === 'spotify'
                              ? 'border border-emerald-400/30 bg-emerald-500/20 text-emerald-300'
                              : 'border border-rose-400/30 bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {track.source === 'spotify' ? 'SP' : 'YTM'}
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

                  {/* Album */}
                  <div className="hidden md:block truncate text-xs text-white/50">
                    {track.album || '—'}
                  </div>

                  {/* Exact Release Date */}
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

                  {/* Duration */}
                  <div className="text-right font-mono text-xs tabular-nums text-white/50">
                    {formatTime(track.duration_ms)}
                  </div>

                  {/* Row Actions */}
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
                      <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-400' : ''}`} />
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
                            playlists.map((pl) => (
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
      ) : searched ? (
        <div className="glass-panel rounded-3xl py-16 text-center text-sm text-white/50">
          No tracks found for “{query}”. Try switching between Mixed, Spotify, or YouTube Music.
        </div>
      ) : (
        <div className="glass-panel rounded-3xl py-16 px-6 text-center space-y-2">
          <Search className="mx-auto h-10 w-10 text-white/25" />
          <div className="text-base font-semibold text-white/80">
            Unified Spotify & YouTube Music Search
          </div>
          <p className="text-xs text-white/45 max-w-md mx-auto">
            Search English & Arabic songs across both catalogs simultaneously, or switch to Spotify / YouTube Music with the pill switcher above.
          </p>
        </div>
      )}
    </div>
  );
};
