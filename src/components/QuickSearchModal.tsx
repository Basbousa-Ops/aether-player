import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Clapperboard,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Music,
  PictureInPicture2,
  Play,
  Search,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import { formatReleaseDate, getProxiedArtworkUrl } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { Track } from '../types/aether';

interface PaletteItem {
  id: string;
  section: string;
  title: string;
  subtitle: string;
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
  const feedSource = usePlayerStore((s) => s.feedSource);

  const setQuickSearchOpen = usePlayerStore((s) => s.setQuickSearchOpen);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const toggleInterfaceTheme = usePlayerStore((s) => s.toggleInterfaceTheme);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);

  const [query, setQuery] = useState('');
  const [liveTracks, setLiveTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setLiveTracks([]);
      setSelectedIdx(0);
    }
  }, [open]);

  // Debounced live YouTube Music search
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setLiveTracks([]);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      if (!isTauriEnv()) return;
      setLoading(true);
      try {
        const res = await api.unifiedSearch(trimmed, feedSource, 'songs');
        setLiveTracks(res.slice(0, 6));
      } catch {
        setLiveTracks([]);
      } finally {
        setLoading(false);
      }
    }, 280);

    return () => window.clearTimeout(timer);
  }, [query, open, feedSource]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const out: PaletteItem[] = [];

    const close = () => setQuickSearchOpen(false);

    // Quick Commands
    const commands: PaletteItem[] = [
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
        id: 'cmd-theme',
        section: 'Commands',
        title: 'Toggle Liquid Glass / Classic Theme',
        subtitle: 'Switch interface translucency style',
        icon: <Sparkles className="h-4 w-4 text-fuchsia-300" />,
        onSelect: () => {
          toggleInterfaceTheme();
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
      .slice(0, q ? 3 : 6)
      .forEach((c) => out.push(c));

    // Matching Playlists
    playlists
      .filter((pl) => !q || pl.name.toLowerCase().includes(q))
      .slice(0, 4)
      .forEach((pl) => {
        out.push({
          id: `pl-${pl.id}`,
          section: 'Playlists',
          title: pl.name,
          subtitle: `${pl.track_count || pl.tracks.length} tracks · ${pl.source.toUpperCase()}`,
          artworkUrl: pl.artwork_url || pl.tracks[0]?.artwork_url,
          icon: <ListMusic className="h-4 w-4 text-white/55" />,
          onSelect: () => {
            openPlaylist(pl.id);
            close();
          },
        });
      });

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
          const rel = formatReleaseDate(t.release_date);
          out.push({
            id: `fav-${t.id}`,
            section: 'Liked Songs',
            title: t.title,
            subtitle: `${t.artist}${rel ? ` · ${rel}` : ''}`,
            artworkUrl: t.artwork_url,
            icon: <Heart className="h-4 w-4 text-rose-400" />,
            onSelect: () => {
              void playTrack(t, favorites);
              close();
            },
          });
        });
    }

    // Live Unified Tracks
    liveTracks.forEach((t, idx) => {
      const rel = formatReleaseDate(t.release_date);
      const srcLabel = t.source === 'spotify' ? 'Spotify' : 'YT Music';
      out.push({
        id: `live-${t.id}-${idx}`,
        section: 'Tracks',
        title: t.title,
        subtitle: `${t.artist} · ${srcLabel}${rel ? ` · ${rel}` : ''}`,
        artworkUrl: t.artwork_url,
        icon: <Music className="h-4 w-4 text-white/55" />,
        onSelect: () => {
          void playTrack(t, liveTracks, idx);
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
    currentTrack,
    setQuickSearchOpen,
    setActiveView,
    setCinemaOpen,
    toggleMiniplayer,
    setEqOpen,
    toggleInterfaceTheme,
    openPlaylist,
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
    } else if (e.key === 'Enter' && items[selectedIdx]) {
      e.preventDefault();
      items[selectedIdx].onSelect();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setQuickSearchOpen(false);
    }
  };

  return (
    <div
      onClick={() => setQuickSearchOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 pt-[11vh] px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="glass-modal w-full max-w-xl overflow-hidden rounded-3xl animate-fade-up"
      >
        {/* Spotlight Input */}
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-[var(--aether-secondary)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tracks, playlists, liked songs, or commands…"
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

        {/* Results */}
        <div className="aether-scroll max-h-[420px] overflow-y-auto p-2 space-y-1">
          {items.length === 0 ? (
            <div className="py-12 text-center text-xs text-white/45">
              No matches found.
            </div>
          ) : (
            items.map((item, idx) => {
              const prevSection = idx > 0 ? items[idx - 1].section : null;
              const showHeading = item.section !== prevSection;
              const art = getProxiedArtworkUrl(item.artworkUrl, proxyPort);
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
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition-colors ${
                      isSelected
                        ? 'bg-white/[0.13] text-white'
                        : 'text-white/80 hover:bg-white/[0.07]'
                    }`}
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-white/[0.06]">
                      {art ? (
                        <img
                          src={art}
                          alt={item.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        item.icon
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-white">
                        {item.title}
                      </div>
                      <div className="truncate text-xs text-white/50">
                        {item.subtitle}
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
          <span>↑↓ Navigate · Enter Select</span>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
};
