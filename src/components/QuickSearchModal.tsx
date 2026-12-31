import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Chrome,
  Clapperboard,
  Disc3,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Music,
  PictureInPicture2,
  Play,
  Search,
  Sliders,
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
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);

  const setQuickSearchOpen = usePlayerStore((s) => s.setQuickSearchOpen);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const previewSpotifyEntity = usePlayerStore((s) => s.previewSpotifyEntity);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);
  const openBrowserConnectModal = usePlayerStore((s) => s.openBrowserConnectModal);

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
        if (sourceFilter === 'spotify') {
          const res = await api.spotifySearchAll(trimmed, 'all');
          if (reqId === reqIdRef.current) {
            setLiveTracks(res.tracks.slice(0, 6));
            setLivePlaylists(res.playlists.slice(0, 3));
            setLiveAlbums(res.albums.slice(0, 2));
            setLiveArtists(res.artists.slice(0, 2));
          }
        } else if (sourceFilter === 'all') {
          const [spRes, unifiedTracks] = await Promise.all([
            api.spotifySearchAll(trimmed, 'all').catch(() => null),
            api.unifiedSearch(trimmed, 'all', 'songs').catch(() => [] as Track[]),
          ]);
          if (reqId === reqIdRef.current) {
            const seen = new Set<string>();
            const merged: Track[] = [];
            for (const tr of [...unifiedTracks, ...(spRes?.tracks ?? [])]) {
              if (!seen.has(tr.id)) {
                seen.add(tr.id);
                merged.push(tr);
              }
            }
            setLiveTracks(merged.slice(0, 8));
            setLivePlaylists(spRes?.playlists.slice(0, 3) ?? []);
            setLiveAlbums(spRes?.albums.slice(0, 2) ?? []);
            setLiveArtists(spRes?.artists.slice(0, 2) ?? []);
          }
        } else {
          const tracks = await api.unifiedSearch(trimmed, sourceFilter, 'songs');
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

    // Live Spotify Playlists
    if (livePlaylists.length > 0) {
      livePlaylists.forEach((pl, idx) => {
        out.push({
          id: `sp-pl-${pl.uri}-${idx}`,
          section: 'Playlists',
          title: pl.title,
          subtitle: pl.subtitle,
          source: 'spotify',
          artworkUrl: pl.artwork_url,
          icon: <ListMusic className="h-4 w-4 text-emerald-300" />,
          onSelect: () => {
            void previewSpotifyEntity(pl.uri);
            close();
          },
        });
      });
    }

    // Live Spotify Albums
    if (liveAlbums.length > 0) {
      liveAlbums.forEach((al, idx) => {
        out.push({
          id: `sp-al-${al.uri}-${idx}`,
          section: 'Albums',
          title: al.title,
          subtitle: al.subtitle,
          source: 'spotify',
          artworkUrl: al.artwork_url,
          icon: <Disc3 className="h-4 w-4 text-emerald-300" />,
          onSelect: () => {
            void previewSpotifyEntity(al.uri);
            close();
          },
        });
      });
    }

    // Live Spotify Artists
    if (liveArtists.length > 0) {
      liveArtists.forEach((ar, idx) => {
        out.push({
          id: `sp-ar-${ar.uri}-${idx}`,
          section: 'Artists',
          title: ar.title,
          subtitle: 'Artist',
          source: 'spotify',
          artworkUrl: ar.artwork_url,
          icon: <User className="h-4 w-4 text-emerald-300" />,
          onSelect: () => {
            void openSpotifyArtist(ar.uri);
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

    // Quick Commands
    const commands: PaletteItem[] = [
      {
        id: 'cmd-connect',
        section: 'Commands',
        title: 'Connect Chrome Accounts (Google & Spotify)',
        subtitle: 'Sync your existing Chrome Spotify & YouTube Music sessions',
        icon: <Chrome className="h-4 w-4 text-emerald-300" />,
        onSelect: () => {
          close();
          openBrowserConnectModal();
        },
      },
      {
        id: 'cmd-lyrics',
        section: 'Commands',
        title: 'Open Spicy Lyrics',
        subtitle: 'Word-by-word synced karaoke view (L)',
        icon: <Mic2 className="h-4 w-4 text-[var(--aether-secondary)]" />,
        onSelect: () => {
          setActiveView('lyrics');
          close();
        },
      },
      {
        id: 'cmd-cinema',
        section: 'Commands',
        title: 'Launch Cinema Mode',
        subtitle: '8 full-screen audio-reactive visual styles (C)',
        icon: <Clapperboard className="h-4 w-4 text-violet-300" />,
        onSelect: () => {
          if (currentTrack) setCinemaOpen(true);
          close();
        },
      },
      {
        id: 'cmd-miniplayer',
        section: 'Commands',
        title: 'Toggle Floating Lyric Miniplayer',
        subtitle: 'Always-on-top translucent PiP lyric window',
        icon: <PictureInPicture2 className="h-4 w-4 text-cyan-300" />,
        onSelect: () => {
          void toggleMiniplayer();
          close();
        },
      },
      {
        id: 'cmd-eq',
        section: 'Commands',
        title: 'Open 10-Band Equalizer & Crossfade',
        subtitle: 'Real-time Web Audio DSP + FFT spectrum',
        icon: <Sliders className="h-4 w-4 text-amber-300" />,
        onSelect: () => {
          setEqOpen(true);
          close();
        },
      },
      {
        id: 'cmd-stats',
        section: 'Commands',
        title: 'Open Afterglow Listening Stats',
        subtitle: 'Top tracks, artists & total listening time',
        icon: <BarChart3 className="h-4 w-4 text-emerald-300" />,
        onSelect: () => {
          setActiveView('stats');
          close();
        },
      },
    ];

    commands
      .filter(
        (c) =>
          !q ||
          c.title.toLowerCase().includes(q) ||
          c.subtitle.toLowerCase().includes(q)
      )
      .slice(0, q ? 2 : 7)
      .forEach((c) => out.push(c));

    return out;
  }, [
    query,
    playlists,
    favorites,
    liveTracks,
    livePlaylists,
    liveAlbums,
    liveArtists,
    currentTrack,
    setQuickSearchOpen,
    setActiveView,
    setCinemaOpen,
    toggleMiniplayer,
    setEqOpen,
    openBrowserConnectModal,
    openPlaylist,
    previewSpotifyEntity,
    openSpotifyArtist,
    playTrack,
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [items.length, query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (query.trim().length > 0) {
        navigateToSearch(query.trim());
      } else if (items[selectedIdx]) {
        items[selectedIdx].onSelect();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setQuickSearchOpen(false);
    }
  };

  return (
    <div
      onClick={() => setQuickSearchOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[6%] px-4 pb-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="glass-modal flex max-h-[85%] w-full max-w-2xl flex-col overflow-hidden rounded-3xl animate-fade-up"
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
            className="rounded-full p-1 text-white/45 hover:bg-white/10 hover:text-white"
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
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-all ${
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
                    className={`flex w-full min-h-[var(--row-height,48px)] items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors ${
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
      </div>
    </div>
  );
};
