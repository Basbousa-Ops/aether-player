import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Disc3,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Heart,
  Library,
  ListMusic,
  Palette,
  Plus,
  Search,
  Settings,
  Trash2,
  User,
} from 'lucide-react';
import { getThumbnailUrl } from '../lib/format';
import { t } from '../lib/i18n';
import { APPLE_EASE, OVERGLOW_EASE, SIDEBAR_TRANSITION, SPRING_SNAPPY } from '../lib/motion';
import { usePlayerStore, type ActiveView } from '../store/playerStore';
import type { LibrarySourceFilter } from '../types/aether';
import { FluidPopover } from './ui/FluidPopover';

const SIDEBAR_SOURCE_TABS: { id: LibrarySourceFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'ytm', label: 'YouTube' },
  { id: 'soundcloud', label: 'SoundCloud' },
];

const PLAYLIST_SOURCE_LABEL: Record<string, string> = {
  spotify: 'Spotify',
  ytm: 'YouTube',
  soundcloud: 'SoundCloud',
  local: 'Playlist',
};

interface SidebarProps {
  width?: number;
  compact?: boolean;
  isResizing?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  width,
  compact,
  isResizing = false,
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
  const storeSidebarWidth = usePlayerStore((s) => s.sidebarWidth);
  const appearanceSettings = usePlayerStore((s) => s.appearanceSettings);
  const language = usePlayerStore((s) => s.generalSettings.language);
  const playlistFolders = usePlayerStore((s) => s.playlistFolders);
  const createPlaylistFolder = usePlayerStore((s) => s.createPlaylistFolder);
  const deletePlaylistFolder = usePlayerStore((s) => s.deletePlaylistFolder);
  const togglePlaylistFolder = usePlayerStore((s) => s.togglePlaylistFolder);
  const assignPlaylistToFolder = usePlayerStore((s) => s.assignPlaylistToFolder);

  const resolvedWidth = width ?? storeSidebarWidth;
  const isCompact =
    compact !== undefined
      ? compact || appearanceSettings.libraryCoversOnly
      : appearanceSettings.libraryCoversOnly || resolvedWidth <= 80;
  const displayWidth = isCompact ? Math.min(resolvedWidth, 80) : resolvedWidth;
  const artworkQuality = appearanceSettings.artworkQuality;

  const [libTab, setLibTab] = useState<'playlists' | 'albums' | 'artists'>('playlists');
  const [sourceFilter, setSourceFilter] = useState<LibrarySourceFilter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [folderCreateOpen, setFolderCreateOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [assignMenuPlaylistId, setAssignMenuPlaylistId] = useState<string | null>(null);

  const filteredPlaylists = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return playlists.filter((p) => {
      if (sourceFilter !== 'all' && p.source !== sourceFilter) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [playlists, filterText, sourceFilter]);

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
    { id: 'search', label: t(language, 'nav.search'), icon: <Search className="h-[18px] w-[18px]" /> },
    {
      id: 'liked',
      label: t(language, 'nav.liked'),
      icon: <Heart className="h-[18px] w-[18px] fill-rose-400 text-rose-400" />,
      accentIcon: true,
    },
    { id: 'recents', label: t(language, 'nav.recents'), icon: <Clock className="h-[18px] w-[18px]" /> },
    { id: 'local', label: t(language, 'nav.local'), icon: <Folder className="h-[18px] w-[18px]" /> },
    { id: 'themes', label: t(language, 'nav.themes'), icon: <Palette className="h-[18px] w-[18px]" /> },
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

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    createPlaylistFolder(newFolderName.trim());
    setNewFolderName('');
    setFolderCreateOpen(false);
  };

  const assignedPlaylistIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of playlistFolders) {
      for (const id of f.playlistIds) set.add(id);
    }
    return set;
  }, [playlistFolders]);

  const ungroupedPlaylists = useMemo(
    () => filteredPlaylists.filter((pl) => !assignedPlaylistIds.has(pl.id)),
    [filteredPlaylists, assignedPlaylistIds]
  );

  return (
    <motion.aside
      initial={false}
      animate={{ width: displayWidth }}
      transition={isResizing ? { duration: 0 } : SIDEBAR_TRANSITION}
      className="glass-panel relative flex h-full shrink-0 flex-col rounded-[var(--radius,26px)] overflow-hidden select-none"
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {isCompact ? (
          <motion.div
            key="sidebar-compact"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.2, ease: OVERGLOW_EASE }}
            className="flex h-full w-full flex-col items-center py-3"
          >
        <button
          type="button"
          onClick={() => setActiveView('home')}
          title="Aether Home"
          className="mb-2 text-[12px] font-extrabold tracking-tight text-white hover:opacity-90 transition-opacity duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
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
                className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  isActive
                    ? 'text-white'
                    : 'text-white/65 hover:bg-white/[0.09] hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebar-nav-pill"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-0 rounded-[12px] bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_12px_rgba(255,255,255,0.06)]"
                  />
                )}
                <span className="relative z-10">{item.icon}</span>
              </button>
            );
          })}
          <button
            type="button"
            title="Open Library"
            onClick={() => setActiveView('library')}
            className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              activeView === 'library'
                ? 'text-white'
                : 'text-white/65 hover:bg-white/[0.09] hover:text-white'
            }`}
          >
            {activeView === 'library' && (
              <motion.span
                layoutId="sidebar-nav-pill"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-[12px] bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_12px_rgba(255,255,255,0.06)]"
              />
            )}
            <span className="relative z-10">
              <Library className="h-4 w-4" />
            </span>
          </button>
        </nav>

        <div className="my-2 h-px w-8 bg-white/10" />

        <div className="no-scrollbar flex-1 w-full overflow-y-auto flex flex-col items-center gap-2 px-0 py-1">
          {filteredPlaylists.map((pl) => {
            const isSelected = activeView === 'playlist' && selectedPlaylistId === pl.id;
            const art = getThumbnailUrl(pl.artwork_url, proxyPort, 'card', artworkQuality);
            return (
              <button
                key={pl.id}
                type="button"
                title={pl.name}
                onClick={() => openPlaylist(pl.id)}
                className={`h-11 w-11 shrink-0 overflow-hidden rounded-xl transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-105 active:scale-[0.97] ${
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
            className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              activeView === 'settings'
                ? 'text-white'
                : 'text-white/65 hover:bg-white/[0.09] hover:text-white'
            }`}
          >
            {activeView === 'settings' && (
              <motion.span
                layoutId="sidebar-nav-pill"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-[12px] bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_0_12px_rgba(255,255,255,0.06)]"
              />
            )}
            <span className="relative z-10">
              <Settings className="h-4 w-4" />
            </span>
          </button>
        </div>
          </motion.div>
        ) : (
          <motion.div
            key="sidebar-expanded"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.2, ease: OVERGLOW_EASE }}
            className="flex h-full w-full min-w-[200px] flex-col"
          >
      {/* Brand Title */}
      <div className="px-4 pt-3.5 pb-2">
        <button
          type="button"
          onClick={() => setActiveView('home')}
          className="text-[15px] font-bold tracking-tight text-white hover:opacity-90 transition-opacity duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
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
              className={`relative group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                isActive
                  ? 'text-white'
                  : 'text-white/75 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-nav-pill"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-[12px] bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_12px_rgba(255,255,255,0.06)]"
                />
              )}
              <span
                className={`relative z-10 ${
                  item.accentIcon
                    ? ''
                    : isActive
                    ? 'text-white'
                    : 'text-white/60 group-hover:text-white'
                }`}
              >
                {item.icon}
              </span>
              <span className="relative z-10">{item.label}</span>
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
          className={`relative flex items-center gap-2 rounded-lg px-1.5 py-1 text-[13px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
            activeView === 'library'
              ? 'text-white'
              : 'text-white/90 hover:text-white hover:bg-white/[0.07]'
          }`}
        >
          {activeView === 'library' && (
            <motion.span
              layoutId="sidebar-nav-pill"
              transition={SPRING_SNAPPY}
              className="absolute inset-0 rounded-[12px] bg-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_12px_rgba(255,255,255,0.06)]"
            />
          )}
          <Library className="relative z-10 h-4 w-4 text-white/65" />
          <span className="relative z-10">Library</span>
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            title="Filter library"
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.12] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFolderCreateOpen((v) => !v);
              setCreateOpen(false);
            }}
            title={t(language, 'sidebar.newFolder')}
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.12] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateOpen((v) => !v);
              setFolderCreateOpen(false);
            }}
            title={t(language, 'sidebar.newPlaylist')}
            className="flex h-6 w-6 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.12] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Working Filter Pills: Playlists / Albums / Artists */}
      <div className="no-scrollbar mt-2 px-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto">
        {(['playlists', 'albums', 'artists'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setLibTab(tab)}
            className={`relative shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              libTab === tab
                ? 'text-[#14111b]'
                : 'bg-white/[0.06] border border-white/[0.08] text-white/70 hover:bg-white/[0.12] hover:text-white'
            }`}
          >
            {libTab === tab && (
              <motion.span
                layoutId="sidebar-lib-tab-pill"
                transition={SPRING_SNAPPY}
                className="absolute inset-0 rounded-full bg-white shadow-sm"
              />
            )}
            <span className="relative z-10">{tab}</span>
          </button>
        ))}
      </div>

      {/* Source Filter Pills: All / Spotify / YouTube / SoundCloud */}
      {libTab === 'playlists' && (
        <div className="no-scrollbar mt-1.5 px-3 flex flex-nowrap items-center gap-1 overflow-x-auto">
          {SIDEBAR_SOURCE_TABS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSourceFilter(s.id)}
              className={`relative shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                sourceFilter === s.id
                  ? 'text-[#0d0b14]'
                  : 'bg-white/[0.05] text-white/55 hover:bg-white/[0.11] hover:text-white'
              }`}
            >
              {sourceFilter === s.id && (
                <motion.span
                  layoutId="sidebar-source-pill"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-full bg-[var(--aether-accent)] shadow-sm"
                />
              )}
              <span className="relative z-10">{s.label}</span>
            </button>
          ))}
        </div>
      )}

      <AnimatePresence initial={false}>
        {filterOpen && (
          <motion.div
            key="sidebar-filter"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="overflow-hidden"
          >
            <div className="mt-2 px-3">
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder={`Filter ${libTab}...`}
                className="glass-input w-full rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/40"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {createOpen && (
          <motion.div
            key="sidebar-create-playlist"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="overflow-hidden"
          >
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
                className="rounded-lg bg-white/15 border border-white/[0.12] px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/25 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
              >
                Add
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {folderCreateOpen && (
          <motion.div
            key="sidebar-create-folder"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="overflow-hidden"
          >
            <form onSubmit={handleCreateFolder} className="mt-2 px-3 flex gap-1.5">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name..."
                className="glass-input flex-1 min-w-0 rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/40"
                autoFocus
              />
              <button
                type="submit"
                className="rounded-lg bg-white/15 border border-white/[0.12] px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/25 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
              >
                Add
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Scrollable Library List (Playlists / Albums / Artists) */}
      <div className="aether-scroll mt-2 flex-1 overflow-y-auto px-2 pb-2 space-y-0.5">
        {libTab === 'playlists' && (
          <>
            {playlistFolders.map((folder) => {
              const folderPlaylists = filteredPlaylists.filter((pl) =>
                folder.playlistIds.includes(pl.id)
              );
              return (
                <div key={folder.id} className="space-y-0.5">
                  <div className="group flex items-center gap-1 rounded-xl px-2 py-1.5 text-white/80 hover:bg-white/[0.07] hover:text-white transition-colors">
                    <button
                      type="button"
                      onClick={() => togglePlaylistFolder(folder.id)}
                      className="flex flex-1 min-w-0 items-center gap-2 text-left"
                    >
                      {folder.collapsed ? (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/50" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-white/50" />
                      )}
                      {folder.collapsed ? (
                        <Folder className="h-4 w-4 shrink-0 text-[var(--aether-accent)]" />
                      ) : (
                        <FolderOpen className="h-4 w-4 shrink-0 text-[var(--aether-accent)]" />
                      )}
                      <span className="truncate text-[12.5px] font-semibold text-white/95">
                        {folder.name}
                      </span>
                      <span className="text-[10.5px] text-white/45 shrink-0">
                        {folderPlaylists.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePlaylistFolder(folder.id)}
                      title="Delete folder"
                      className="opacity-0 group-hover:opacity-100 rounded-md p-1 text-white/45 hover:bg-rose-500/20 hover:text-rose-300 transition-opacity active:scale-[0.97]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>

                  <AnimatePresence initial={false}>
                  {!folder.collapsed && (
                    <motion.div
                      key={`folder-body-${folder.id}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: APPLE_EASE }}
                      className="overflow-hidden pl-4 space-y-0.5"
                    >
                      {folderPlaylists.length === 0 ? (
                        <div className="px-2.5 py-1 text-[11px] text-white/35 italic">
                          Empty folder
                        </div>
                      ) : (
                        folderPlaylists.map((pl) => {
                          const isSelected =
                            activeView === 'playlist' && selectedPlaylistId === pl.id;
                          const art = getThumbnailUrl(
                            pl.artwork_url,
                            proxyPort,
                            'card',
                            artworkQuality
                          );
                          const menuOpen = assignMenuPlaylistId === pl.id;
                          return (
                            <div key={pl.id} className="relative group/pl">
                              <div
                                className={`relative flex w-full items-center gap-2 rounded-xl px-2 py-1.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${isSelected
                                  ? 'text-white'
                                  : 'text-white/80 hover:bg-white/[0.07] hover:text-white'
                                  }`}
                              >
                                {isSelected && (
                                  <motion.span
                                    layoutId="sidebar-playlist-pill"
                                    transition={SPRING_SNAPPY}
                                    className="absolute inset-0 rounded-xl bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => openPlaylist(pl.id)}
                                  className="relative z-10 flex flex-1 min-w-0 items-center gap-2.5 text-left active:scale-[0.97] transition-transform"
                                >
                                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-[var(--cover-radius,8px)] bg-white/10">
                                    {art ? (
                                      <img
                                        src={art}
                                        alt=""
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <div className="flex h-full w-full items-center justify-center text-white/40">
                                        <ListMusic className="h-3.5 w-3.5" />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-[12.5px] font-semibold leading-tight text-white/95">
                                      {pl.name}
                                    </div>
                                    <div className="truncate text-[11px] text-white/45">
                                      {PLAYLIST_SOURCE_LABEL[pl.source] ?? 'Playlist'}
                                    </div>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAssignMenuPlaylistId(menuOpen ? null : pl.id)
                                  }
                                  title="Move playlist to folder"
                                  className="relative z-10 opacity-0 group-hover/pl:opacity-100 rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white transition-opacity active:scale-[0.97]"
                                >
                                  <FolderInput className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <FluidPopover
                                open={menuOpen}
                                origin="top right"
                                offset={{ x: 0, y: 4 }}
                                className="glass-menu mt-1 mb-1 rounded-xl p-1.5 shadow-xl space-y-0.5"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    assignPlaylistToFolder(pl.id, null);
                                    setAssignMenuPlaylistId(null);
                                  }}
                                  className="w-full rounded-lg px-2 py-1 text-left text-[11px] text-rose-300 hover:bg-white/10 transition-colors active:scale-[0.97]"
                                >
                                  Remove from folder
                                </button>
                                {playlistFolders
                                  .filter((f) => f.id !== folder.id)
                                  .map((target) => (
                                    <button
                                      key={target.id}
                                      type="button"
                                      onClick={() => {
                                        assignPlaylistToFolder(pl.id, target.id);
                                        setAssignMenuPlaylistId(null);
                                      }}
                                      className="w-full truncate rounded-lg px-2 py-1 text-left text-[11px] text-white/80 hover:bg-white/10 hover:text-white transition-colors active:scale-[0.97]"
                                    >
                                      Move to {target.name}
                                    </button>
                                  ))}
                              </FluidPopover>
                            </div>
                          );
                        })
                      )}
                    </motion.div>
                  )}
                  </AnimatePresence>
                </div>
              );
            })}

            {ungroupedPlaylists.map((pl) => {
              const isSelected = activeView === 'playlist' && selectedPlaylistId === pl.id;
              const art = getThumbnailUrl(pl.artwork_url, proxyPort, 'card', artworkQuality);
              const menuOpen = assignMenuPlaylistId === pl.id;
              return (
                <div key={pl.id} className="relative group/pl">
                  <div
                    className={`relative flex w-full items-center gap-2 rounded-xl px-2 py-1.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${isSelected
                      ? 'text-white'
                      : 'text-white/80 hover:bg-white/[0.07] hover:text-white'
                      }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="sidebar-playlist-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-xl bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => openPlaylist(pl.id)}
                      className="relative z-10 flex flex-1 min-w-0 items-center gap-2.5 text-left active:scale-[0.97] transition-transform"
                    >
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-[var(--cover-radius,8px)] bg-white/10">
                        {art ? (
                          <img src={art} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-white/40">
                            <ListMusic className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold leading-tight text-white/95">
                          {pl.name}
                        </div>
                        <div className="truncate text-[11.5px] text-white/45">
                          {PLAYLIST_SOURCE_LABEL[pl.source] ?? 'Playlist'}
                        </div>
                      </div>
                    </button>
                    {playlistFolders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAssignMenuPlaylistId(menuOpen ? null : pl.id)}
                        title="Assign to folder"
                        className="relative z-10 opacity-0 group-hover/pl:opacity-100 rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white transition-opacity active:scale-[0.97]"
                      >
                        <FolderInput className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <FluidPopover
                    open={menuOpen && playlistFolders.length > 0}
                    origin="top right"
                    offset={{ x: 0, y: 4 }}
                    className="glass-menu mt-1 mb-1 rounded-xl p-1.5 shadow-xl space-y-0.5"
                  >
                    {playlistFolders.map((target) => (
                      <button
                        key={target.id}
                        type="button"
                        onClick={() => {
                          assignPlaylistToFolder(pl.id, target.id);
                          setAssignMenuPlaylistId(null);
                        }}
                        className="w-full truncate rounded-lg px-2 py-1 text-left text-[11px] text-white/80 hover:bg-white/10 hover:text-white transition-colors active:scale-[0.97]"
                      >
                        Add to {target.name}
                      </button>
                    ))}
                  </FluidPopover>
                </div>
              );
            })}
          </>
        )}

        {libTab === 'albums' &&
          (derivedAlbums.length === 0 ? (
            <div className="py-6 text-center text-xs text-white/40">No albums found</div>
          ) : (
            derivedAlbums.map((alb) => {
              const art = getThumbnailUrl(alb.artwork_url, proxyPort, 'card', artworkQuality);
              return (
                <button
                  key={`${alb.name}-${alb.artist}`}
                  type="button"
                  onClick={() => void playTrack(alb.tracks[0], alb.tracks, 0)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-white/80 hover:bg-white/[0.07] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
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
              const art = getThumbnailUrl(ar.artwork_url, proxyPort, 'card', artworkQuality);
              return (
                <button
                  key={ar.name}
                  type="button"
                  onClick={() => navigateToSearch(ar.name)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-white/80 hover:bg-white/[0.07] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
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
          className={`relative flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
            activeView === 'settings'
              ? 'text-white'
              : 'text-white/75 hover:bg-white/[0.07] hover:text-white'
          }`}
        >
          {activeView === 'settings' && (
            <motion.span
              layoutId="sidebar-nav-pill"
              transition={SPRING_SNAPPY}
              className="absolute inset-0 rounded-[12px] bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_12px_rgba(255,255,255,0.06)]"
            />
          )}
          <Settings className="relative z-10 h-4 w-4 text-white/60" />
          <span className="relative z-10">Settings</span>
        </button>
      </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.aside>
  );
};
