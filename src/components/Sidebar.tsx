import React, { useMemo, useState } from 'react';
import {
  Clock,
  Disc3,
  Folder,
  Heart,
  Library,
  ListMusic,
  Palette,
  Plus,
  Search,
  Settings,
  User,
} from 'lucide-react';
import { getThumbnailUrl } from '../lib/format';
import { usePlayerStore, type ActiveView } from '../store/playerStore';

interface SidebarProps {
  width?: number;
  compact?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  width = 244,
  compact = false,
}) => {
  const activeView = usePlayerStore((s) => s.activeView);
  const selectedPlaylistId = usePlayerStore((s) => s.selectedPlaylistId);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const playlists = usePlayerStore((s) => s.playlists);
  const favorites = usePlayerStore((s) => s.favorites);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const createPlaylist = usePlayerStore((s) => s.createPlaylist);

  const [libTab, setLibTab] = useState<'playlists' | 'albums' | 'artists'>('playlists');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');

  const filteredPlaylists = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return playlists.filter((p) => {
      if (p.source !== 'spotify' && p.source !== 'local') return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [playlists, filterText]);

  const derivedAlbums = useMemo(() => {
    const map = new Map<
      string,
      { name: string; artist: string; artwork_url: string; tracks: typeof favorites }
    >();
    const q = filterText.trim().toLowerCase();
    for (const tr of favorites) {
      if (!tr.album) continue;
      const key = `${tr.album.toLowerCase()}::${tr.artist.toLowerCase()}`;
      if (q && !tr.album.toLowerCase().includes(q) && !tr.artist.toLowerCase().includes(q)) {
        continue;
      }
      const existing = map.get(key);
      if (existing) {
        existing.tracks.push(tr);
      } else {
        map.set(key, {
          name: tr.album,
          artist: tr.artist,
          artwork_url: tr.artwork_url,
          tracks: [tr],
        });
      }
    }
    return Array.from(map.values()).slice(0, 60);
  }, [favorites, filterText]);

  const derivedArtists = useMemo(() => {
    const map = new Map<
      string,
      { name: string; artwork_url: string; count: number; tracks: typeof favorites }
    >();
    const q = filterText.trim().toLowerCase();
    for (const tr of favorites) {
      if (!tr.artist) continue;
      const primary = tr.artist.split(',')[0].trim();
      const key = primary.toLowerCase();
      if (q && !key.includes(q)) continue;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        existing.tracks.push(tr);
      } else {
        map.set(key, {
          name: primary,
          artwork_url: tr.artwork_url,
          count: 1,
          tracks: [tr],
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 60);
  }, [favorites, filterText]);

  const navItems: {
    id: ActiveView;
    label: string;
    icon: React.ReactNode;
    accentIcon?: boolean;
  }[] = [
    { id: 'search', label: 'Search', icon: <Search className="h-4 w-4" /> },
    {
      id: 'liked',
      label: 'Liked Songs',
      icon: <Heart className="h-4 w-4 fill-rose-400 text-rose-400" />,
      accentIcon: true,
    },
    { id: 'recents', label: 'Recents', icon: <Clock className="h-4 w-4" /> },
    { id: 'local', label: 'Local files', icon: <Folder className="h-4 w-4" /> },
    { id: 'themes', label: 'Themes', icon: <Palette className="h-4 w-4" /> },
  ];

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

  // Compact Covers-Only Rail Mode (Overglow style when dragged narrow)
  if (compact) {
    return (
      <aside
        style={{ width: `${width}px` }}
        className="glass-panel flex shrink-0 flex-col items-center rounded-[22px] py-3 overflow-hidden select-none transition-[width] duration-150"
      >
        <button
          type="button"
          onClick={() => setActiveView('home')}
          title="Aether Home"
          className="mb-2 text-[12px] font-extrabold tracking-tight text-white hover:opacity-90"
        >
          Aether
        </button>

        <nav className="flex flex-col items-center gap-1.5">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.label}
                type="button"
                title={item.label}
                onClick={() => setActiveView(item.id)}
                className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all ${
                  isActive
                    ? 'bg-white/[0.14] text-white'
                    : 'text-white/65 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {item.icon}
              </button>
            );
          })}
          <button
            type="button"
            title="Open Library"
            onClick={() => setActiveView('library')}
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all ${
              activeView === 'library'
                ? 'bg-white/[0.14] text-white'
                : 'text-white/65 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Library className="h-4 w-4" />
          </button>
        </nav>

        <div className="my-2 h-px w-8 bg-white/10" />

        <div className="aether-scroll flex-1 w-full overflow-y-auto flex flex-col items-center gap-2 px-1.5 py-1">
          {filteredPlaylists.map((pl) => {
            const isSelected = activeView === 'playlist' && selectedPlaylistId === pl.id;
            const art = getThumbnailUrl(pl.artwork_url, proxyPort);
            return (
              <button
                key={pl.id}
                type="button"
                title={pl.name}
                onClick={() => openPlaylist(pl.id)}
                className={`h-11 w-11 shrink-0 overflow-hidden rounded-xl transition-transform hover:scale-105 ${
                  isSelected ? 'ring-2 ring-[var(--aether-accent)]' : 'bg-white/10'
                }`}
              >
                {art ? (
                  <img src={art} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-white/40">
                    <ListMusic className="h-4 w-4" />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-white/[0.07] w-full flex justify-center">
          <button
            type="button"
            title="Settings"
            onClick={() => setActiveView('settings')}
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
              activeView === 'settings'
                ? 'bg-white/[0.14] text-white'
                : 'text-white/65 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside
      style={{ width: `${width}px` }}
      className="glass-panel flex shrink-0 flex-col rounded-[22px] overflow-hidden select-none"
    >
      {/* Brand Title */}
      <div className="px-4 pt-3.5 pb-2">
        <button
          type="button"
          onClick={() => setActiveView('home')}
          className="text-[15px] font-bold tracking-tight text-white hover:opacity-90 transition-opacity"
        >
          Aether
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="px-2 space-y-0.5">
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-all duration-150 ${
                isActive
                  ? 'bg-white/[0.12] text-white'
                  : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span
                className={
                  item.accentIcon
                    ? ''
                    : isActive
                    ? 'text-white'
                    : 'text-white/60 group-hover:text-white'
                }
              >
                {item.icon}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Clickable Library Header -> opens Library in main area */}
      <div className="mt-4 px-3 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setActiveView('library')}
          title="Open Library in main view"
          className={`flex items-center gap-2 rounded-lg px-1.5 py-1 text-[13px] font-semibold transition-colors ${
            activeView === 'library'
              ? 'text-white bg-white/[0.08]'
              : 'text-white/90 hover:text-white hover:bg-white/[0.06]'
          }`}
        >
          <Library className="h-4 w-4 text-white/65" />
          <span>Library</span>
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            title="Filter library"
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen((v) => !v)}
            title="Create local playlist"
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Working Filter Pills: Playlists / Albums / Artists */}
      <div className="mt-2 px-3 flex items-center gap-1.5">
        {(['playlists', 'albums', 'artists'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setLibTab(tab)}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize transition-all ${
              libTab === tab
                ? 'bg-white text-[#14111b] shadow-sm'
                : 'bg-white/[0.06] text-white/70 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {filterOpen && (
        <div className="mt-2 px-3">
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={`Filter ${libTab}...`}
            className="glass-input w-full rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/40"
          />
        </div>
      )}

      {createOpen && (
        <form onSubmit={(e) => void handleCreatePlaylist(e)} className="mt-2 px-3 flex gap-1.5">
          <input
            type="text"
            value={newPlName}
            onChange={(e) => setNewPlName(e.target.value)}
            placeholder="New playlist name..."
            className="glass-input flex-1 min-w-0 rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/40"
            autoFocus
          />
          <button
            type="submit"
            className="rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/25"
          >
            Add
          </button>
        </form>
      )}

      {/* Scrollable Library List (Playlists / Albums / Artists) */}
      <div className="aether-scroll mt-2 flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
        {libTab === 'playlists' &&
          filteredPlaylists.map((pl) => {
            const isSelected = activeView === 'playlist' && selectedPlaylistId === pl.id;
            const art = getThumbnailUrl(pl.artwork_url, proxyPort);
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => openPlaylist(pl.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors ${
                  isSelected
                    ? 'bg-white/[0.12] text-white'
                    : 'text-white/80 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-white/10">
                  {art ? (
                    <img src={art} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/40">
                      <ListMusic className="h-4 w-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold leading-tight text-white/95">
                    {pl.name}
                  </div>
                  <div className="truncate text-[11px] text-white/45">
                    Playlist, {pl.source === 'spotify' ? 'Spotify' : 'Local'}
                  </div>
                </div>
              </button>
            );
          })}

        {libTab === 'albums' &&
          (derivedAlbums.length === 0 ? (
            <div className="py-6 text-center text-xs text-white/40">No albums found</div>
          ) : (
            derivedAlbums.map((alb) => {
              const art = getThumbnailUrl(alb.artwork_url, proxyPort);
              return (
                <button
                  key={`${alb.name}-${alb.artist}`}
                  type="button"
                  onClick={() => void playTrack(alb.tracks[0], alb.tracks, 0)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-white/80 hover:bg-white/[0.06] hover:text-white transition-colors"
                >
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-white/10">
                    {art ? (
                      <img src={art} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-white/40">
                        <Disc3 className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-semibold leading-tight text-white/95">
                      {alb.name}
                    </div>
                    <div className="truncate text-[11px] text-white/45">
                      Album, {alb.artist}
                    </div>
                  </div>
                </button>
              );
            })
          ))}

        {libTab === 'artists' &&
          (derivedArtists.length === 0 ? (
            <div className="py-6 text-center text-xs text-white/40">No artists found</div>
          ) : (
            derivedArtists.map((ar) => {
              const art = getThumbnailUrl(ar.artwork_url, proxyPort);
              return (
                <button
                  key={ar.name}
                  type="button"
                  onClick={() => navigateToSearch(ar.name)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-white/80 hover:bg-white/[0.06] hover:text-white transition-colors"
                >
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-white/10">
                    {art ? (
                      <img src={art} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-white/40">
                        <User className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12.5px] font-semibold leading-tight text-white/95">
                      {ar.name}
                    </div>
                    <div className="truncate text-[11px] text-white/45">
                      Artist • {ar.count} liked
                    </div>
                  </div>
                </button>
              );
            })
          ))}
      </div>

      {/* Bottom Settings Link */}
      <div className="border-t border-white/[0.07] p-2">
        <button
          type="button"
          onClick={() => setActiveView('settings')}
          className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors ${
            activeView === 'settings'
              ? 'bg-white/[0.12] text-white'
              : 'text-white/75 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          <Settings className="h-4 w-4 text-white/60" />
          <span>Settings</span>
        </button>
      </div>
    </aside>
  );
};
