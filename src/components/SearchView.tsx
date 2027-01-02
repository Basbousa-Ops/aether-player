import React, { useEffect, useRef, useState } from 'react';
import { FluidPopover } from './ui/FluidPopover';
import {
  ArrowLeftRight,
  Calendar,
  Check,
  Clock,
  Disc3,
  Heart,
  Link2,
  ListMusic,
  ListPlus,
  Loader2,
  Music,
  Play,
  Search,
  Trash2,
  User,
  Video,
  X,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import {
  detectImportUrl,
  formatReleaseDate,
  formatTime,
  getThumbnailUrl,
} from '../lib/format';
import { useT } from '../lib/i18n';
import { usePlayerStore } from '../store/playerStore';
import type {
  SearchSourceFilter,
  SpotifySearchEntity,
  SpotifySearchResults,
  Track,
  TrackSource,
} from '../types/aether';

type SearchTab = 'all' | 'songs' | 'videos' | 'playlists' | 'albums' | 'artists';

const PROVIDER_TIMEOUT_MS = 7500;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((value) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(value);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

function trackDedupeKey(t: Track): string {
  return t.ytm_video_id ? `ytm:${t.ytm_video_id}` : t.id;
}

function isRegularYouTubeVideo(t: Track): boolean {
  return t.source === 'ytm' && t.album === 'YouTube';
}

const SOURCE_TABS: { id: SearchSourceFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'ytm', label: 'YouTube' },
  { id: 'soundcloud', label: 'SoundCloud' },
  { id: 'local', label: 'Local' },
];

const SOURCE_BADGE_META: Record<TrackSource, { label: string; className: string }> = {
  spotify: {
    label: 'Spotify',
    className: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300',
  },
  ytm: {
    label: 'YouTube',
    className: 'border-rose-400/30 bg-rose-500/15 text-rose-300',
  },
  soundcloud: {
    label: 'SoundCloud',
    className: 'border-orange-400/30 bg-orange-500/15 text-orange-300',
  },
  local: {
    label: 'Local',
    className: 'border-sky-400/30 bg-sky-500/15 text-sky-300',
  },
};

const BROWSE_CATEGORIES = [
  { label: 'Pop', query: 'Pop', gradient: 'from-pink-500 via-rose-500 to-fuchsia-600' },
  { label: 'Hip-Hop', query: 'Hip-Hop', gradient: 'from-amber-500 via-orange-600 to-red-600' },
  { label: 'Electronic', query: 'Electronic', gradient: 'from-cyan-500 via-blue-600 to-indigo-700' },
  { label: 'Rock', query: 'Rock', gradient: 'from-red-600 via-rose-700 to-stone-800' },
  { label: 'Chill', query: 'Chill Vibes', gradient: 'from-teal-500 via-emerald-600 to-cyan-700' },
  { label: 'Workout', query: 'Workout', gradient: 'from-lime-500 via-emerald-600 to-green-700' },
  { label: 'R&B', query: 'R&B', gradient: 'from-purple-600 via-violet-700 to-fuchsia-800' },
  { label: 'Indie', query: 'Indie', gradient: 'from-orange-400 via-amber-500 to-yellow-600' },
  { label: 'Focus', query: 'Focus Lo-Fi', gradient: 'from-sky-500 via-indigo-600 to-slate-700' },
  { label: 'Latin', query: 'Latin', gradient: 'from-yellow-500 via-orange-500 to-rose-600' },
  { label: 'Jazz', query: 'Jazz', gradient: 'from-indigo-600 via-blue-700 to-slate-800' },
  { label: 'Gaming', query: 'Gaming Phonk', gradient: 'from-violet-600 via-purple-600 to-cyan-600' },
];

const EMPTY_RESULTS: SpotifySearchResults = {
  top_result: null,
  tracks: [],
  playlists: [],
  albums: [],
  artists: [],
};

function resolveEntitySource(ent: SpotifySearchEntity): TrackSource {
  if (ent.source) return ent.source;
  if (ent.uri.startsWith('ytm:')) return 'ytm';
  if (ent.uri.startsWith('soundcloud:')) return 'soundcloud';
  return 'spotify';
}

function interleaveUnique<T>(lists: T[][], getKey: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  const maxLen = lists.reduce((acc, l) => Math.max(acc, l.length), 0);
  for (let i = 0; i < maxLen; i += 1) {
    for (const list of lists) {
      if (i < list.length) {
        const item = list[i];
        const key = getKey(item);
        if (!seen.has(key)) {
          seen.add(key);
          out.push(item);
        }
      }
    }
  }
  return out;
}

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
  const previewEntity = usePlayerStore((s) => s.previewEntity);
  const openArtist = usePlayerStore((s) => s.openArtist);
  const showToast = usePlayerStore((s) => s.showToast);
  const { t, rtl } = useT();

  const [query, setQuery] = useState(storeSearchQuery);
  const [sourceFilter, setSourceFilter] = useState<SearchSourceFilter>('all');
  const [tab, setTab] = useState<SearchTab>('all');
  const [results, setResults] = useState<SpotifySearchResults>(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(
    null
  );
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [playingEntityUri, setPlayingEntityUri] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    void api
      .getSearchHistory()
      .then((hist) => setRecentSearches(hist))
      .catch(() => {});
  }, []);

  const recordHistory = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => [
      trimmed,
      ...prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase()),
    ].slice(0, 15));
    void api.addSearchHistory(trimmed).catch(() => {});
  };

  const handleClearHistory = () => {
    setRecentSearches([]);
    void api.clearSearchHistory().catch(() => {});
  };

  useEffect(() => {
    if (storeSearchQuery && storeSearchQuery !== query) {
      setQuery(storeSearchQuery);
    }
  }, [storeSearchQuery]);

  const detectedUrl = detectImportUrl(query);

  const runSearch = async (
    trimmed: string,
    activeSource: SearchSourceFilter,
    activeTab: SearchTab
  ): Promise<SpotifySearchResults> => {
    if (activeTab === 'videos') {
      const videoTracks = await withTimeout(
        api.youtubeVideoSearch(trimmed, 24),
        PROVIDER_TIMEOUT_MS,
        [] as Track[]
      );
      return {
        ...EMPTY_RESULTS,
        tracks: videoTracks,
      };
    }
    if (activeSource === 'spotify') {
      return await withTimeout(
        api.spotifySearchAll(trimmed, activeTab),
        PROVIDER_TIMEOUT_MS,
        EMPTY_RESULTS
      );
    }
    if (activeSource === 'ytm') {
      return await withTimeout(
        api.ytmSearchAll(trimmed, activeTab),
        PROVIDER_TIMEOUT_MS,
        EMPTY_RESULTS
      );
    }
    if (activeSource === 'soundcloud') {
      return await withTimeout(
        api.soundcloudSearchAll(trimmed, activeTab),
        PROVIDER_TIMEOUT_MS,
        EMPTY_RESULTS
      );
    }
    if (activeSource === 'all') {
      const [spSettled, ytmSettled, scSettled, localSettled] =
        await Promise.allSettled([
          withTimeout(
            api.spotifySearchAll(trimmed, activeTab),
            PROVIDER_TIMEOUT_MS,
            EMPTY_RESULTS
          ),
          withTimeout(
            api.ytmSearchAll(trimmed, activeTab),
            PROVIDER_TIMEOUT_MS,
            EMPTY_RESULTS
          ),
          withTimeout(
            api.soundcloudSearchAll(trimmed, activeTab),
            PROVIDER_TIMEOUT_MS,
            EMPTY_RESULTS
          ),
          withTimeout(
            api.unifiedSearch(trimmed, 'local', 'songs'),
            PROVIDER_TIMEOUT_MS,
            [] as Track[]
          ),
        ]);
      const spRes =
        spSettled.status === 'fulfilled' ? spSettled.value : EMPTY_RESULTS;
      const ytmRes =
        ytmSettled.status === 'fulfilled' ? ytmSettled.value : EMPTY_RESULTS;
      const scRes =
        scSettled.status === 'fulfilled' ? scSettled.value : EMPTY_RESULTS;
      const localTracks =
        localSettled.status === 'fulfilled' ? localSettled.value : ([] as Track[]);
      return {
        top_result:
          spRes.top_result ?? ytmRes.top_result ?? scRes.top_result ?? null,
        tracks: interleaveUnique(
          [spRes.tracks, ytmRes.tracks, scRes.tracks, localTracks],
          trackDedupeKey
        ),
        playlists: interleaveUnique(
          [spRes.playlists, ytmRes.playlists, scRes.playlists],
          (e) => e.uri
        ),
        albums: interleaveUnique(
          [spRes.albums, ytmRes.albums, scRes.albums],
          (e) => e.uri
        ),
        artists: interleaveUnique(
          [spRes.artists, ytmRes.artists, scRes.artists],
          (e) => e.uri
        ),
      };
    }
    const tracks = await withTimeout(
      api.unifiedSearch(trimmed, 'local', 'songs'),
      PROVIDER_TIMEOUT_MS,
      [] as Track[]
    );
    return {
      ...EMPTY_RESULTS,
      tracks,
    };
  };

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || detectedUrl) {
      if (!trimmed) {
        reqIdRef.current += 1;
        setResults(EMPTY_RESULTS);
        setSearched(false);
        setLoading(false);
      }
      return;
    }

    const reqId = ++reqIdRef.current;
    const timer = window.setTimeout(async () => {
      if (!isTauriEnv()) return;
      setLoading(true);
      try {
        const res = await runSearch(trimmed, sourceFilter, tab);
        if (reqId === reqIdRef.current) {
          setResults(res);
          setSearched(true);
          recordHistory(trimmed);
        }
      } catch {
        if (reqId === reqIdRef.current) {
          setResults(EMPTY_RESULTS);
          setSearched(true);
        }
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query, tab, sourceFilter, detectedUrl]);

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
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const res = await runSearch(trimmed, sourceFilter, tab);
      if (reqId === reqIdRef.current) {
        setResults(res);
        setSearched(true);
        recordHistory(trimmed);
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  };

  const handleOpenEntity = (ent: SpotifySearchEntity) => {
    if (ent.kind === 'track' && ent.track) {
      void playTrack(ent.track, results.tracks.length > 0 ? results.tracks : [ent.track]);
      return;
    }
    const src = resolveEntitySource(ent);
    if (ent.kind === 'artist') {
      void openArtist(ent.uri, src);
      return;
    }
    void previewEntity(ent.uri, src);
  };

  const handlePlayEntity = async (ent: SpotifySearchEntity) => {
    if (ent.kind === 'track' && ent.track) {
      await playTrack(ent.track, results.tracks.length > 0 ? results.tracks : [ent.track]);
      return;
    }
    const src = resolveEntitySource(ent);
    if (ent.kind === 'artist') {
      await openArtist(ent.uri, src);
      return;
    }
    const existing = playlists.find((p) => p.id === ent.uri);
    if (existing && existing.tracks.length > 0) {
      await playTrack(existing.tracks[0], existing.tracks, 0);
      return;
    }
    if (!isTauriEnv() || !ent.uri) return;
    setPlayingEntityUri(ent.uri);
    try {
      const pl =
        src === 'ytm'
          ? await api.ytmPreviewEntity(ent.uri)
          : src === 'soundcloud'
            ? await api.soundcloudPreviewEntity(ent.uri)
            : await api.spotifyPreviewEntity(ent.uri);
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
      setPlayingEntityUri((curr) => (curr === ent.uri ? null : curr));
    }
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
    const isOpening = openingEntityUri === ent.uri || playingEntityUri === ent.uri;
    const art = getThumbnailUrl(ent.artwork_url, proxyPort, 'card');
    const srcBadge = SOURCE_BADGE_META[resolveEntitySource(ent)];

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
        className="glass-card group cursor-pointer rounded-2xl p-3 flex flex-col transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:-translate-y-1 active:scale-[0.98]"
      >
        <div
          className={`relative mb-3 aspect-square w-full overflow-hidden bg-white/[0.06] border border-white/[0.09] ${
            isArtist ? 'rounded-full' : 'rounded-[var(--cover-radius,8px)]'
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
            <span className="absolute left-2 top-2 inline-flex items-center rounded-full border border-white/15 bg-black/75 px-2 py-0.5 text-[9.5px] font-bold text-white/90">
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

          <button
            type="button"
            aria-label={`Play ${ent.title}`}
            onClick={(e) => {
              e.stopPropagation();
              void handlePlayEntity(ent);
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
        {srcBadge && (
          <div className={`mt-2 flex ${isArtist ? 'justify-center' : 'justify-start'}`}>
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-bold leading-none ${srcBadge.className}`}
            >
              {srcBadge.label}
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderTrackRows = (tracks: Track[], compact = false) => (
    <div className="glass-panel rounded-3xl overflow-hidden min-w-0">
      {!compact && (
        <div className="grid grid-cols-[36px_minmax(0,1fr)_56px_96px] sm:grid-cols-[36px_minmax(0,1.6fr)_100px_56px_96px] md:grid-cols-[40px_minmax(0,2fr)_minmax(0,1fr)_100px_56px_100px] items-center gap-3 border-b border-white/[0.07] px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-white/40">
          <span className="text-center">#</span>
          <span className="min-w-0">Title</span>
          <span className="hidden md:block min-w-0 truncate">Album</span>
          <span className="hidden sm:block truncate">Released</span>
          <span className="text-right">Time</span>
          <span className="text-right">Actions</span>
        </div>
      )}

      <div className="divide-y divide-white/[0.05]">
        {tracks.map((track, idx) => {
          const art = getThumbnailUrl(track.artwork_url, proxyPort, 'thumb');
          const isCurrent = currentTrack?.id === track.id;
          const isFav = favorites.some((f) => f.id === track.id);
          const rel = formatReleaseDate(track.release_date);

          return (
            <div
              key={`${track.id}-${idx}`}
              onClick={() => void playTrack(track, tracks, idx)}
              className={`group relative grid items-center gap-3 px-4 min-h-[var(--row-height,48px)] py-2 cursor-pointer transition-colors hover:bg-white/[0.07] ${
                compact
                  ? 'grid-cols-[minmax(0,1fr)_52px_92px]'
                  : 'grid-cols-[36px_minmax(0,1fr)_56px_96px] sm:grid-cols-[36px_minmax(0,1.6fr)_100px_56px_96px] md:grid-cols-[40px_minmax(0,2fr)_minmax(0,1fr)_100px_56px_100px]'
              } ${isCurrent ? 'bg-white/[0.10]' : ''}`}
            >
              {!compact && (
                <div className="flex items-center justify-center text-xs text-white/45">
                  <span className="group-hover:hidden">
                    {isCurrent ? (
                      <span className="inline-block h-2 w-2 rounded-full bg-[var(--aether-secondary)] shadow-[0_0_8px_var(--aether-secondary)]" />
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
                    {(() => {
                      const badge = SOURCE_BADGE_META[track.source];
                      const isYtVideo = isRegularYouTubeVideo(track);
                      return badge ? (
                        <span
                          className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-bold leading-none ${badge.className}`}
                        >
                          {isYtVideo ? 'YT Video' : badge.label}
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <div className="truncate text-xs text-white/55">
                    {track.artist}
                    {track.play_count_text ? ` · ${track.play_count_text}` : ''}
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

                  <FluidPopover
                    open={playlistMenuTrackId === track.id}
                    origin={rtl ? 'top left' : 'top right'}
                    offset={{ y: -4 }}
                    className="glass-modal absolute end-0 top-8 z-40 w-48 rounded-2xl p-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        addToQueue(track);
                        setPlaylistMenuTrackId(null);
                      }}
                      className="w-full rounded-xl px-2.5 py-1.5 text-start text-white/85 hover:bg-white/10 transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                    >
                      {t('player.addToQueue')}
                    </button>
                    <div className="my-1 h-px bg-white/10" />
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white/40">
                      {t('player.addToPlaylist')}
                    </div>
                    {playlists.length === 0 ? (
                      <div className="px-2.5 py-1.5 text-[11px] text-white/40">
                        {t('player.noPlaylistsYet')}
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
                          className="block w-full truncate rounded-xl px-2.5 py-1.5 text-left text-white/80 hover:bg-white/10 transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                        >
                          {pl.name}
                        </button>
                      ))
                    )}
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
  );

  const youtubeVideos = results.tracks.filter(isRegularYouTubeVideo);

  const renderVideoGrid = (videos: Track[]) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {videos.map((track, idx) => {
        const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
        const isCurrent = currentTrack?.id === track.id;
        const isFav = favorites.some((f) => f.id === track.id);
        return (
          <div
            key={`ytvid-${track.id}-${idx}`}
            onClick={() => void playTrack(track, videos, idx)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void playTrack(track, videos, idx);
              }
            }}
            className={`glass-card group cursor-pointer rounded-2xl p-3 flex flex-col gap-2.5 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:-translate-y-1 active:scale-[0.98] ${
              isCurrent ? 'ring-1 ring-[var(--aether-secondary)]/60 bg-white/[0.10]' : ''
            }`}
          >
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-white/[0.06] border border-white/[0.09]">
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
                  <Video className="h-9 w-9 text-white/25" />
                </div>
              )}
              <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-white">
                {formatTime(track.duration_ms)}
              </span>
              <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity">
                <span className="flex h-11 w-11 items-center justify-center rounded-full accent-glow-btn shadow-xl">
                  <Play className="h-5 w-5 fill-white text-white translate-x-[1px]" />
                </span>
              </div>
            </div>
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <div
                  className={`line-clamp-2 text-[13.5px] font-semibold leading-snug ${
                    isCurrent ? 'text-[var(--aether-secondary)]' : 'text-white'
                  }`}
                >
                  {track.title}
                </div>
                <div className="mt-1 truncate text-xs text-white/55">
                  {track.artist}
                  {track.play_count_text ? ` · ${track.play_count_text}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleFavorite(track);
                }}
                title={isFav ? 'Remove from Liked' : 'Like Song'}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-white/10 ${
                  isFav ? 'text-rose-400' : 'text-white/45 hover:text-white'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-400' : ''}`} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="aether-scroll animate-view-enter h-full overflow-y-auto px-5 sm:px-7 py-6 space-y-6 min-w-0">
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
              placeholder={t('search.placeholder')}
              aria-label={t('search.title')}
              autoFocus
              className="glass-input w-full rounded-2xl py-3.5 ps-12 pe-12 text-[15px] text-white placeholder:text-white/40"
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
          <div className="glass-panel flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-2xl border-white/20 p-4">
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

        {/* Platform Source Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          {SOURCE_TABS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSourceFilter(s.id);
                if (s.id === 'local') {
                  setTab('songs');
                }
              }}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                sourceFilter === s.id
                  ? 'bg-[var(--aether-accent)] text-[#0d0b14] shadow-md'
                  : 'glass-pill text-white/70 hover:text-white'
              }`}
            >
              {s.id === 'all' ? t('library.all') : s.id === 'local' ? t('library.local') : s.label}
            </button>
          ))}
        </div>

        {/* Category Filter Pills */}
        {sourceFilter !== 'local' && (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: t('library.all') },
                { id: 'songs', label: t('search.songs') },
                { id: 'videos', label: 'Videos' },
                { id: 'playlists', label: t('search.playlists') },
                { id: 'albums', label: t('search.albums') },
                { id: 'artists', label: t('search.artists') },
              ] as { id: SearchTab; label: string }[]
            ).map((tabItem) => (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setTab(tabItem.id)}
                className={`rounded-full px-3.5 py-1 text-[11.5px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  tab === tabItem.id
                    ? 'bg-white text-black shadow-md'
                    : 'glass-pill text-white/65 hover:text-white'
                }`}
              >
                {tabItem.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Content */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-white/60">
          <Loader2 className="h-7 w-7 animate-spin text-[var(--aether-secondary)]" />
          <span className="text-sm">
            {tab === 'videos'
              ? 'Searching YouTube Videos…'
              : sourceFilter === 'all'
                ? 'Searching Spotify, YouTube & SoundCloud…'
                : sourceFilter === 'ytm'
                  ? 'Searching YouTube…'
                  : sourceFilter === 'soundcloud'
                    ? 'Searching SoundCloud…'
                    : sourceFilter === 'local'
                      ? 'Searching Local Files…'
                      : 'Searching Spotify…'}
          </span>
        </div>
      ) : hasAnyResults ? (
        <div className="space-y-7">
          {/* ALL TAB: Top Result + Top Songs + Playlists + Albums + Artists */}
          {tab === 'all' && (
            <>
              {(results.top_result || results.tracks.length > 0) && (
                <div className="grid grid-cols-1 xl:grid-cols-[minmax(260px,340px)_minmax(0,1fr)] gap-5">
                  {/* Top Result Spotlight */}
                  {results.top_result && (
                    <div className="space-y-3">
                      <h2 className="text-lg font-bold tracking-tight text-white">
                        {t('search.topResult')}
                      </h2>
                      {(() => {
                        const top = results.top_result;
                        const topArt = getThumbnailUrl(
                          top.artwork_url,
                          proxyPort,
                          'card'
                        );
                        const isTopOpening = openingEntityUri === top.uri || playingEntityUri === top.uri;
                        return (
                          <div
                            onClick={() => handleOpenEntity(top)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleOpenEntity(top);
                            }}
                            className="glass-card group relative cursor-pointer rounded-3xl p-5 space-y-4 hover:bg-white/[0.09] transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98]"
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
                                  loading="lazy"
                                  decoding="async"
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
                                <span className="rounded-full border border-white/20 bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90">
                                  {top.kind === 'track' ? 'Song' : top.kind}
                                </span>
                                {(() => {
                                  const topBadge = SOURCE_BADGE_META[resolveEntitySource(top)];
                                  return topBadge ? (
                                    <span
                                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold leading-none ${topBadge.className}`}
                                    >
                                      {topBadge.label}
                                    </span>
                                  ) : null;
                                })()}
                                <span className="truncate">{top.subtitle}</span>
                              </div>
                            </div>

                            <button
                              type="button"
                              aria-label={`Play ${top.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handlePlayEntity(top);
                              }}
                              className={`absolute bottom-5 right-5 flex h-12 w-12 items-center justify-center rounded-full accent-glow-btn shadow-xl transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-110 active:scale-95 ${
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
                            </button>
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
                          {t('search.songs')}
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

              {/* YouTube Videos Section */}
              {youtubeVideos.length > 0 && (sourceFilter === 'all' || sourceFilter === 'ytm') && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
                      <Video className="h-5 w-5 text-rose-400" />
                      YouTube Videos
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('videos')}
                      className="text-xs font-semibold text-white/55 hover:text-white transition-colors"
                    >
                      Show all
                    </button>
                  </div>
                  {renderVideoGrid(youtubeVideos.slice(0, 6))}
                </section>
              )}

              {/* Playlists Section */}
              {results.playlists.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold tracking-tight text-white">
                      {t('search.playlists')}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('playlists')}
                      className="text-xs font-semibold text-white/55 hover:text-white transition-colors"
                    >
                      Show all
                    </button>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
                    {results.playlists.slice(0, 6).map(renderEntityCard)}
                  </div>
                </section>
              )}

              {/* Albums Section */}
              {results.albums.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold tracking-tight text-white">
                      {t('search.albums')}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('albums')}
                      className="text-xs font-semibold text-white/55 hover:text-white transition-colors"
                    >
                      Show all
                    </button>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
                    {results.albums.slice(0, 6).map(renderEntityCard)}
                  </div>
                </section>
              )}

              {/* Artists Section */}
              {results.artists.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold tracking-tight text-white">
                      {t('search.artists')}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setTab('artists')}
                      className="text-xs font-semibold text-white/55 hover:text-white transition-colors"
                    >
                      Show all
                    </button>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
                    {results.artists.slice(0, 6).map(renderEntityCard)}
                  </div>
                </section>
              )}
            </>
          )}

          {/* SONGS TAB */}
          {tab === 'songs' && results.tracks.length > 0 && renderTrackRows(results.tracks, false)}

          {/* VIDEOS TAB */}
          {tab === 'videos' && results.tracks.length > 0 && renderVideoGrid(results.tracks)}

          {/* PLAYLISTS TAB */}
          {tab === 'playlists' && results.playlists.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
              {results.playlists.map(renderEntityCard)}
            </div>
          )}

          {/* ALBUMS TAB */}
          {tab === 'albums' && results.albums.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
              {results.albums.map(renderEntityCard)}
            </div>
          )}

          {/* ARTISTS TAB */}
          {tab === 'artists' && results.artists.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
              {results.artists.map(renderEntityCard)}
            </div>
          )}
        </div>
      ) : searched ? (
        <div className="glass-panel rounded-3xl py-16 text-center text-sm text-white/50">
          {t('search.noResults')}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Recent Searches */}
          {recentSearches.length > 0 && (
            <section className="glass-panel rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[var(--aether-secondary)]" />
                  <h2 className="text-sm font-bold text-white">Recent Searches</h2>
                </div>
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-white/50 hover:bg-white/10 hover:text-rose-300 transition-colors"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => {
                      setQuery(item);
                      setStoreSearchQuery(item);
                    }}
                    className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white hover:bg-white/15 transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <Search className="h-3 w-3 text-white/45" />
                    {item}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 12 Colorful Browse Categories */}
          <section className="space-y-3.5">
            <h2 className="text-xl font-bold tracking-tight text-white px-0.5">
              Browse Categories
            </h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
              {BROWSE_CATEGORIES.map((cat) => (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => {
                    setQuery(cat.query);
                    setStoreSearchQuery(cat.query);
                  }}
                  className={`group relative h-28 overflow-hidden rounded-2xl bg-gradient-to-br ${cat.gradient} p-4 text-left shadow-lg border border-white/15 transition-transform duration-200 hover:-translate-y-1 hover:shadow-xl`}
                >
                  <div className="relative z-10 text-lg font-extrabold tracking-tight text-white drop-shadow">
                    {cat.label}
                  </div>
                  <Music className="pointer-events-none absolute -bottom-2 -right-2 h-16 w-16 rotate-12 text-white/20 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-6" />
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
