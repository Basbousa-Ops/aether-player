import React, { useState } from 'react';
import {
  BarChart3,
  Heart,
  Home,
  Library,
  Link2,
  ListMusic,
  Loader2,
  Mic2,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { detectImportUrl, getProxiedArtworkUrl } from '../lib/format';
import { usePlayerStore, type ActiveView } from '../store/playerStore';

export const Sidebar: React.FC = () => {
  const activeView = usePlayerStore((s) => s.activeView);
  const selectedPlaylistId = usePlayerStore((s) => s.selectedPlaylistId);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const playlists = usePlayerStore((s) => s.playlists);
  const favorites = usePlayerStore((s) => s.favorites);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const isImporting = usePlayerStore((s) => s.isImporting);
  const importSpotifyUrl = usePlayerStore((s) => s.importSpotifyUrl);
  const importYtmPlaylist = usePlayerStore((s) => s.importYtmPlaylist);
  const createPlaylist = usePlayerStore((s) => s.createPlaylist);
  const showToast = usePlayerStore((s) => s.showToast);

  const [importOpen, setImportOpen] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');

  const navItems: { id: ActiveView; label: string; icon: React.ReactNode; badge?: boolean }[] = [
    { id: 'home', label: 'Home', icon: <Home className="h-4 w-4" /> },
    { id: 'search', label: 'Search', icon: <Search className="h-4 w-4" /> },
    {
      id: 'lyrics',
      label: 'Spicy Lyrics',
      icon: <Mic2 className="h-4 w-4" />,
      badge: Boolean(currentTrack && lyrics && lyrics.lines.length > 0),
    },
    { id: 'library', label: 'Library', icon: <Library className="h-4 w-4" /> },
    { id: 'stats', label: 'Afterglow', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4" /> },
  ];

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = importUrl.trim();
    if (!trimmed) return;
    const kind = detectImportUrl(trimmed);
    if (kind === 'spotify') {
      const res = await importSpotifyUrl(trimmed);
      if (res) {
        setImportUrl('');
        setImportOpen(false);
      }
    } else if (kind === 'ytm') {
      const res = await importYtmPlaylist(trimmed);
      if (res) {
        setImportUrl('');
        setImportOpen(false);
      }
    } else {
      showToast('Paste a Spotify or YouTube Music playlist/album URL', 'error');
    }
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlName.trim()) return;
    const pl = await createPlaylist(newPlName.trim());
    if (pl) {
      setNewPlName('');
      setCreateOpen(false);
      openPlaylist(pl.id);
    }
  };

  const sourceDot = (source: 'local' | 'spotify' | 'ytm') => {
    if (source === 'spotify') {
      return (
        <span
          title="Imported from Spotify"
          className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
        />
      );
    }
    if (source === 'ytm') {
      return (
        <span
          title="YouTube Music Playlist"
          className="h-2 w-2 shrink-0 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.8)]"
        />
      );
    }
    return (
      <span
        title="Local Playlist"
        className="h-2 w-2 shrink-0 rounded-full bg-violet-400/80"
      />
    );
  };

  return (
    <aside className="glass-panel ml-3 mt-3 mb-2 flex w-60 shrink-0 flex-col rounded-2xl overflow-hidden">
      {/* Main Navigation */}
      <nav className="p-2.5 space-y-0.5">
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`group relative flex w-full items-center justify-between rounded-xl px-3 py-2 text-[13px] font-medium transition-all duration-200 ${
                isActive
                  ? 'bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                  : 'text-white/65 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {isActive && (
                <span
                  className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full"
                  style={{
                    background:
                      'linear-gradient(180deg, var(--aether-accent), var(--aether-secondary))',
                    boxShadow: '0 0 12px var(--aether-accent)',
                  }}
                />
              )}
              <span className="flex items-center gap-3">
                <span
                  className={
                    isActive
                      ? 'text-white'
                      : 'text-white/55 group-hover:text-white/90'
                  }
                >
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </span>
              {item.badge && (
                <span
                  className="h-2 w-2 rounded-full animate-pulse"
                  style={{
                    backgroundColor: 'var(--aether-secondary)',
                    boxShadow: '0 0 8px var(--aether-secondary)',
                  }}
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Quick Import Spotify / YTM URL CTA */}
      <div className="px-2.5 pb-2">
        {!importOpen ? (
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="glass-pill flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-white/85 hover:text-white"
            style={{
              background:
                'linear-gradient(135deg, color-mix(in srgb, var(--aether-accent) 22%, rgba(255,255,255,0.04)), color-mix(in srgb, var(--aether-secondary) 16%, rgba(255,255,255,0.03)))',
            }}
          >
            <Link2 className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
            <span>Import Spotify / YTM URL</span>
          </button>
        ) : (
          <form
            onSubmit={(e) => void handleImportSubmit(e)}
            className="rounded-xl border border-white/15 bg-white/[0.06] p-2.5 space-y-2 animate-fade-up"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white/80">
                Zero-Login URL Import
              </span>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="text-white/45 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <input
              type="text"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              placeholder="Paste Spotify or YTM URL…"
              autoFocus
              className="glass-input w-full rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-white/40"
            />
            <button
              type="submit"
              disabled={isImporting || !importUrl.trim()}
              className="accent-glow-btn flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {isImporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importing…
                </>
              ) : (
                'Import Playlist'
              )}
            </button>
          </form>
        )}
      </div>

      <div className="mx-3 h-px bg-white/[0.07]" />

      {/* Liked Songs + Playlists */}
      <div className="flex flex-1 flex-col min-h-0 px-2.5 pt-2.5 pb-2">
        <button
          type="button"
          onClick={() => openPlaylist('__favorites__')}
          className={`mb-2 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-all ${
            activeView === 'playlist' && selectedPlaylistId === '__favorites__'
              ? 'bg-white/[0.12] text-white'
              : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500 via-fuchsia-500 to-violet-600 shadow-md">
            <Heart className="h-4 w-4 fill-white text-white" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-semibold">Liked Songs</div>
            <div className="text-[11px] text-white/45">
              {favorites.length} {favorites.length === 1 ? 'track' : 'tracks'}
            </div>
          </div>
        </button>

        {/* Playlists Header */}
        <div className="flex items-center justify-between px-2 py-1">
          <span className="text-[10px] font-bold uppercase tracking-widest text-white/40">
            Playlists
          </span>
          <button
            type="button"
            onClick={() => setCreateOpen((v) => !v)}
            title="New Playlist"
            className="flex h-5 w-5 items-center justify-center rounded-md text-white/50 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {createOpen && (
          <form
            onSubmit={(e) => void handleCreatePlaylist(e)}
            className="mb-2 flex items-center gap-1.5 px-1 animate-fade-up"
          >
            <input
              type="text"
              value={newPlName}
              onChange={(e) => setNewPlName(e.target.value)}
              placeholder="Playlist name…"
              autoFocus
              className="glass-input min-w-0 flex-1 rounded-lg px-2 py-1 text-xs text-white placeholder:text-white/40"
            />
            <button
              type="submit"
              className="accent-glow-btn rounded-lg px-2 py-1 text-[11px] font-semibold text-white"
            >
              Add
            </button>
          </form>
        )}

        {/* Scrollable Playlist List */}
        <div className="aether-scroll flex-1 overflow-y-auto space-y-0.5 pr-0.5">
          {playlists.length === 0 ? (
            <div className="px-2 py-4 text-center text-[11px] text-white/35">
              No playlists yet. Paste a Spotify URL or create one!
            </div>
          ) : (
            playlists.map((pl) => {
              const isSelected =
                activeView === 'playlist' && selectedPlaylistId === pl.id;
              const art = getProxiedArtworkUrl(pl.artwork_url, proxyPort);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => openPlaylist(pl.id)}
                  className={`group flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-all ${
                    isSelected
                      ? 'bg-white/[0.12] text-white'
                      : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-white/[0.07] border border-white/[0.08] flex items-center justify-center">
                    {art ? (
                      <img
                        src={art}
                        alt={pl.name}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <ListMusic className="h-3.5 w-3.5 text-white/40" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[12.5px] font-medium">
                        {pl.name}
                      </span>
                      {sourceDot(pl.source)}
                    </div>
                    <div className="text-[10.5px] text-white/40 truncate">
                      {pl.track_count || pl.tracks.length} tracks ·{' '}
                      {pl.source === 'spotify'
                        ? 'Spotify'
                        : pl.source === 'ytm'
                          ? 'YT Music'
                          : 'Local'}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
};
