import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { APPLE_EASE } from '../lib/motion';
import {
  Calendar,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Music,
  Play,
  Search,
  User,
  X,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import { formatReleaseDate, getThumbnailUrl } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type {
  SearchSourceFilter,
  SpotifySearchEntity,
  Track,
  TrackSource,
} from '../types/aether';

const QUICK_SOURCE_TABS: { id: SearchSourceFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'ytm', label: 'YouTube' },
  { id: 'soundcloud', label: 'SoundCloud' },
  { id: 'local', label: 'Local' },
];

const QUICK_SOURCE_BADGE: Record<TrackSource, { label: string; className: string }> = {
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

interface PaletteItem {
  id: string;
  section: string;
  title: string;
  subtitle: string;
  source?: TrackSource;
  releaseDate?: string;
  artworkUrl?: string;
  icon?: React.ReactNode;
  onSelect: () => void;
}

export const QuickSearchModal: React.FC = () => {
  const open = usePlayerStore((s) => s.quickSearchOpen);
  const favorites = usePlayerStore((s) => s.favorites);
  const playlists = usePlayerStore((s) => s.playlists);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);

  const setQuickSearchOpen = usePlayerStore((s) => s.setQuickSearchOpen);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const previewEntity = usePlayerStore((s) => s.previewEntity);
  const openArtist = usePlayerStore((s) => s.openArtist);

  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SearchSourceFilter>('all');
  const [liveTracks, setLiveTracks] = useState<Track[]>([]);
  const [livePlaylists, setLivePlaylists] = useState<SpotifySearchEntity[]>([]);
  const [liveAlbums, setLiveAlbums] = useState<SpotifySearchEntity[]>([]);
  const [liveArtists, setLiveArtists] = useState<SpotifySearchEntity[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const reqIdRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setLiveTracks([]);
      setLivePlaylists([]);
      setLiveAlbums([]);
      setLiveArtists([]);
      setSelectedIdx(0);
    }
  }, [open]);

  // Debounced Multi-Platform Search (300ms + monotonic request-ID guard)
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      reqIdRef.current += 1;
      setLiveTracks([]);
      setLivePlaylists([]);
      setLiveAlbums([]);
      setLiveArtists([]);
      setLoading(false);
      return;
    }

    const reqId = ++reqIdRef.current;
    const timer = window.setTimeout(async () => {
      if (!isTauriEnv()) return;
      setLoading(true);
      try {
        if (sourceFilter === 'spotify' || sourceFilter === 'ytm' || sourceFilter === 'soundcloud') {
          const res =
            sourceFilter === 'spotify'
              ? await api.spotifySearchAll(trimmed, 'all')
              : sourceFilter === 'ytm'
                ? await api.ytmSearchAll(trimmed, 'all')
                : await api.soundcloudSearchAll(trimmed, 'all');
          if (reqId === reqIdRef.current) {
            setLiveTracks(res.tracks.slice(0, 6));
            setLivePlaylists(res.playlists.slice(0, 3));
            setLiveAlbums(res.albums.slice(0, 2));
            setLiveArtists(res.artists.slice(0, 2));
          }
        } else if (sourceFilter === 'all') {
          const [spRes, ytmRes, scRes, localTracks] = await Promise.all([
            api.spotifySearchAll(trimmed, 'all').catch(() => null),
            api.ytmSearchAll(trimmed, 'all').catch(() => null),
            api.soundcloudSearchAll(trimmed, 'all').catch(() => null),
            api.unifiedSearch(trimmed, 'local', 'songs').catch(() => [] as Track[]),
          ]);
          if (reqId === reqIdRef.current) {
            setLiveTracks(
              interleaveUnique(
                [
                  spRes?.tracks ?? [],
                  ytmRes?.tracks ?? [],
                  scRes?.tracks ?? [],
                  localTracks,
                ],
                (t) => t.id
              ).slice(0, 8)
            );
            setLivePlaylists(
              interleaveUnique(
                [
                  spRes?.playlists ?? [],
                  ytmRes?.playlists ?? [],
                  scRes?.playlists ?? [],
                ],
                (e) => e.uri
              ).slice(0, 4)
            );
            setLiveAlbums(
              interleaveUnique(
                [
                  spRes?.albums ?? [],
                  ytmRes?.albums ?? [],
                  scRes?.albums ?? [],
                ],
                (e) => e.uri
              ).slice(0, 3)
            );
            setLiveArtists(
              interleaveUnique(
                [
                  spRes?.artists ?? [],
                  ytmRes?.artists ?? [],
                  scRes?.artists ?? [],
                ],
                (e) => e.uri
              ).slice(0, 3)
            );
          }
        } else {
          const tracks = await api.unifiedSearch(trimmed, 'local', 'songs');
          if (reqId === reqIdRef.current) {
            setLiveTracks(tracks.slice(0, 8));
            setLivePlaylists([]);
            setLiveAlbums([]);
            setLiveArtists([]);
          }
        }
      } catch {
        if (reqId === reqIdRef.current) {
          setLiveTracks([]);
          setLivePlaylists([]);
          setLiveAlbums([]);
          setLiveArtists([]);
        }
      } finally {
        if (reqId === reqIdRef.current) setLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [query, sourceFilter, open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteItem[] = [];
    const close = () => setQuickSearchOpen(false);

    // Live Unified Tracks FIRST when typing a query so song/lyric matches are instant #1!
    if (liveTracks.length > 0) {
      liveTracks.forEach((t, idx) => {
        out.push({
          id: `live-${t.id}-${idx}`,
          section: 'Tracks',
          title: t.title,
          subtitle: t.artist + (t.album ? ` · ${t.album}` : ''),
          source: t.source,
          releaseDate: formatReleaseDate(t.release_date),
          artworkUrl: t.artwork_url,
          icon: <Music className="h-4 w-4 text-white/55" />,
          onSelect: () => {
            void playTrack(t, liveTracks, idx);
            close();
          },
        });
      });
    }

    // Live Playlists
    if (livePlaylists.length > 0) {
      livePlaylists.forEach((pl, idx) => {
        const src = resolveEntitySource(pl);
        out.push({
          id: `ent-pl-${pl.uri}-${idx}`,
          section: 'Playlists',
          title: pl.title,
          subtitle: pl.subtitle,
          source: src,
          artworkUrl: pl.artwork_url,
          icon: <ListMusic className="h-4 w-4 text-white/65" />,
          onSelect: () => {
            void previewEntity(pl.uri, src);
            close();
          },
        });
      });
    }

    // Live Albums
    if (liveAlbums.length > 0) {
      liveAlbums.forEach((al, idx) => {
        const src = resolveEntitySource(al);
        out.push({
          id: `ent-al-${al.uri}-${idx}`,
          section: 'Albums',
          title: al.title,
          subtitle: al.subtitle,
          source: src,
          artworkUrl: al.artwork_url,
          icon: <Disc3 className="h-4 w-4 text-white/65" />,
          onSelect: () => {
            void previewEntity(al.uri, src);
            close();
          },
        });
      });
    }

    // Live Artists
    if (liveArtists.length > 0) {
      liveArtists.forEach((ar, idx) => {
        const src = resolveEntitySource(ar);
        out.push({
          id: `ent-ar-${ar.uri}-${idx}`,
          section: 'Artists',
          title: ar.title,
          subtitle: ar.subtitle || 'Artist',
          source: src,
          artworkUrl: ar.artwork_url,
          icon: <User className="h-4 w-4 text-white/65" />,
          onSelect: () => {
            void openArtist(ar.uri, src);
            close();
          },
        });
      });
    }

    // Matching Liked Songs
    if (q) {
      favorites
        .filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q)
        )
        .slice(0, 4)
        .forEach((t) => {
          out.push({
            id: `fav-${t.id}`,
            section: 'Liked Songs',
            title: t.title,
            subtitle: t.artist,
            source: t.source,
            releaseDate: formatReleaseDate(t.release_date),
            artworkUrl: t.artwork_url,
            icon: <Heart className="h-4 w-4 text-rose-400" />,
            onSelect: () => {
              void playTrack(t, favorites);
              close();
            },
          });
        });
    }

    // Matching Playlists
    playlists
      .filter((pl) => !q || pl.name.toLowerCase().includes(q))
      .slice(0, q ? 3 : 4)
      .forEach((pl) => {
        out.push({
          id: `pl-${pl.id}`,
          section: 'Playlists',
          title: pl.name,
          subtitle: `${pl.track_count || pl.tracks.length} tracks`,
          source: pl.source,
          artworkUrl: pl.artwork_url || pl.tracks[0]?.artwork_url,
          icon: <ListMusic className="h-4 w-4 text-white/55" />,
          onSelect: () => {
            openPlaylist(pl.id);
            close();
          },
        });
      });

    return out;
  }, [
    query,
    playlists,
    favorites,
    liveTracks,
    livePlaylists,
    liveAlbums,
    liveArtists,
    setQuickSearchOpen,
    openPlaylist,
    previewEntity,
    openArtist,
    playTrack,
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [items.length, query]);


  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      setSelectedIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (query.trim().length > 0) {
        navigateToSearch(query.trim());
      } else if (items[selectedIdx]) {
        items[selectedIdx].onSelect();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setQuickSearchOpen(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          onClick={() => setQuickSearchOpen(false)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: APPLE_EASE }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[6%] px-4 pb-4"
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            initial={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="glass-modal flex max-h-[85%] w-full max-w-2xl flex-col overflow-hidden rounded-3xl"
          >
        {/* Spotlight Input */}
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-[var(--aether-secondary)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs, lyrics, artists, playlists, or commands…"
            autoFocus
            className="w-full bg-transparent text-[15px] text-white placeholder:text-white/40 focus:outline-none"
          />
          {loading && (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white/55" />
          )}
          <button
            type="button"
            onClick={() => setQuickSearchOpen(false)}
            className="rounded-full p-1 text-white/45 hover:bg-white/10 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Source Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.07] px-4 py-2">
          {QUICK_SOURCE_TABS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSourceFilter(s.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                sourceFilter === s.id
                  ? 'bg-[var(--aether-accent)] text-[#0d0b14] shadow-sm'
                  : 'bg-white/[0.06] text-white/65 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Results */}
        <div className="aether-scroll min-h-0 flex-1 max-h-[min(430px,78%)] overflow-y-auto p-2 space-y-1">
          {items.length === 0 ? (
            <div className="py-12 text-center text-xs text-white/45">
              {loading ? 'Searching platforms…' : 'No matches found.'}
            </div>
          ) : (
            items.map((item, idx) => {
              const prevSection = idx > 0 ? items[idx - 1].section : null;
              const showHeading = item.section !== prevSection;
              const art = getThumbnailUrl(item.artworkUrl, proxyPort, 'card');
              const isSelected = idx === selectedIdx;

              return (
                <React.Fragment key={item.id}>
                  {showHeading && (
                    <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-white/40">
                      {item.section}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={item.onSelect}
                    className={`flex w-full min-h-[var(--row-height,48px)] items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                      isSelected
                        ? 'bg-white/[0.14] text-white'
                        : 'text-white/80 hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.06]">
                      {art ? (
                        <img
                          src={art}
                          alt={item.title}
                          className="h-full w-full object-cover"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        item.icon
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-sm font-semibold text-white">
                          {item.title}
                        </span>
                        {item.source && QUICK_SOURCE_BADGE[item.source] && (
                          <span
                            className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-bold leading-none ${QUICK_SOURCE_BADGE[item.source].className}`}
                          >
                            {QUICK_SOURCE_BADGE[item.source].label}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 min-w-0">
                        <span className="truncate text-xs text-white/55">
                          {item.subtitle}
                        </span>
                        {item.releaseDate && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-medium text-white/70">
                            <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                            {item.releaseDate}
                          </span>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <Play className="h-3.5 w-3.5 shrink-0 fill-white text-white/80" />
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-black/25 px-4 py-2 text-[10.5px] text-white/45">
          <span>↑↓ Navigate · Enter Full Search Results</span>
          <span>Esc Close</span>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
