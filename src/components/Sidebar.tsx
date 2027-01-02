import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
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
import { useT } from '../lib/i18n';
import { SPRING_SNAPPY } from '../lib/motion';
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
  onToggleCompact?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  width,
  compact,
  isResizing = false,
  onToggleCompact,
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
  const reduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const { t } = useT();
  const playlistFolders = usePlayerStore((s) => s.playlistFolders);
  const createPlaylistFolder = usePlayerStore((s) => s.createPlaylistFolder);
  const deletePlaylistFolder = usePlayerStore((s) => s.deletePlaylistFolder);
  const togglePlaylistFolder = usePlayerStore((s) => s.togglePlaylistFolder);
  const assignPlaylistToFolder = usePlayerStore((s) => s.assignPlaylistToFolder);
  const updateAvailable = usePlayerStore((s) => Boolean(s.updateInfo?.available));

  const resolvedWidth = width ?? storeSidebarWidth;
  const isCompact =
    compact !== undefined
      ? compact || appearanceSettings.libraryCoversOnly
      : appearanceSettings.libraryCoversOnly || resolvedWidth <= 80;
  const artworkQuality = appearanceSettings.artworkQuality;
  const instant = isResizing || reduceMotion;

  const labelTransitionStyle: React.CSSProperties = {
    transitionProperty: 'opacity, max-width, margin-inline-start',
    transitionDuration: instant ? '0ms' : '280ms',
    transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
    opacity: isCompact ? 0 : 1,
    maxWidth: isCompact ? 0 : 220,
    marginInlineStart: isCompact ? 0 : 8,
  };

  const coverLabelTransitionStyle: React.CSSProperties = {
    transitionProperty: 'opacity, max-width, margin-inline-start',
    transitionDuration: instant ? '0ms' : '280ms',
    transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
    opacity: isCompact ? 0 : 1,
    maxWidth: isCompact ? 0 : 220,
    marginInlineStart: isCompact ? 0 : 10,
  };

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
    { id: 'search', label: t('nav.search'), icon: <Search className="h-[18px] w-[18px]" /> },
    {
      id: 'liked',
      label: t('nav.liked'),
      icon: <Heart className="h-[18px] w-[18px] fill-rose-400 text-rose-400" />,
      accentIcon: true,
    },
    { id: 'recents', label: t('nav.recents'), icon: <Clock className="h-[18px] w-[18px]" /> },
    { id: 'local', label: t('nav.local'), icon: <Folder className="h-[18px] w-[18px]" /> },
    { id: 'themes', label: t('nav.themes'), icon: <Palette className="h-[18px] w-[18px]" /> },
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
    <aside className="glass-panel relative flex h-full w-full shrink-0 flex-col rounded-[var(--radius,26px)] overflow-hidden select-none">
      {/* Brand Title - anchored at consistent left offset */}
      <div className="px-2 pt-3.5 pb-2">
        <button
          type="button"
          onClick={() => setActiveView('home')}
          title={t('nav.home')}
          className="flex h-7 w-full items-center ps-2.5 text-start font-bold tracking-tight text-white hover:opacity-90 transition-opacity duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
        >
          <span
            className="whitespace-nowrap font-extrabold tracking-tight"
            style={{
              fontSize: isCompact ? '12px' : '15px',
              transition: instant ? 'none' : 'font-size 280ms cubic-bezier(0.32, 0.72, 0, 1)',
            }}
          >
            Aether
          </span>
        </button>
      </div>

      {/* Primary Navigation - fixed 36px left icon slot so icons never shift horizontally */}
      <nav className="px-2 space-y-1">
        {onToggleCompact && (
          <button
            type="button"
            onClick={onToggleCompact}
            title={isCompact ? t('sidebar.expand') : t('sidebar.collapse')}
            className="group relative flex h-9 w-full items-center overflow-hidden rounded-xl ps-2.5 pe-2.5 text-white/60 hover:bg-white/[0.08] hover:text-white transition-[background-color,color,transform] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center">
              <ChevronRight
                className={`h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isCompact ? 'rotate-0' : 'rotate-180'
                }`}
              />
            </span>
            <span
              aria-hidden={isCompact}
              style={labelTransitionStyle}
              className="overflow-hidden truncate whitespace-nowrap text-[12.5px] font-semibold"
            >
              {isCompact ? t('sidebar.expand') : t('sidebar.collapse')}
            </span>
          </button>
        )}
        {navItems.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={isCompact ? item.label : undefined}
              onClick={() => setActiveView(item.id)}
              className={`relative group flex h-9 w-full items-center overflow-hidden rounded-xl pl-2.5 pr-2.5 text-[13px] font-medium transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                isActive
                  ? 'text-white'
                  : 'text-white/75 hover:bg-white/[0.07] hover:text-white'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-nav-pill"
                  transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
                  className="absolute inset-0 rounded-[12px] bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_12px_rgba(255,255,255,0.06)]"
                />
              )}
              <span
                className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center ${
                  item.accentIcon
                    ? ''
                    : isActive
                    ? 'text-white'
                    : 'text-white/60 group-hover:text-white'
                }`}
              >
                {item.icon}
              </span>
              <span
                aria-hidden={isCompact}
                style={labelTransitionStyle}
                className="relative z-10 overflow-hidden whitespace-nowrap"
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Library Header - icon stays anchored in the exact same 36px slot */}
      <div className="mt-3 px-2 flex items-center justify-between overflow-hidden">
          <button
          type="button"
          onClick={() => setActiveView('library')}
          title={t('nav.library')}
          className={`relative flex h-9 flex-1 min-w-0 items-center overflow-hidden rounded-xl ps-2.5 pe-2 text-[13px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
            activeView === 'library'
              ? 'text-white'
              : 'text-white/90 hover:text-white hover:bg-white/[0.07]'
          }`}
        >
          {activeView === 'library' && (
            <motion.span
              layoutId="sidebar-nav-pill"
              transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
              className="absolute inset-0 rounded-[12px] bg-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_12px_rgba(255,255,255,0.06)]"
            />
          )}
          <span className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center text-white/65">
            <Library className="h-4 w-4" />
          </span>
          <span
            aria-hidden={isCompact}
            style={labelTransitionStyle}
            className="relative z-10 overflow-hidden whitespace-nowrap"
          >
            {t('nav.libraryShort')}
          </span>
        </button>

        <div
          aria-hidden={isCompact}
          style={{
            transitionProperty: 'opacity, max-width',
            transitionDuration: instant ? '0ms' : '280ms',
            transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
            opacity: isCompact ? 0 : 1,
            maxWidth: isCompact ? 0 : 96,
            pointerEvents: isCompact ? 'none' : 'auto',
          }}
          className="flex shrink-0 items-center gap-1 overflow-hidden pe-1"
        >
          <button
            type="button"
            tabIndex={isCompact ? -1 : 0}
            onClick={() => setFilterOpen((v) => !v)}
            title={t('sidebar.filterPlaceholder')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.12] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            tabIndex={isCompact ? -1 : 0}
            onClick={() => {
              setFolderCreateOpen((v) => !v);
              setCreateOpen(false);
            }}
            title={t('sidebar.newFolder')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.12] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            tabIndex={isCompact ? -1 : 0}
            onClick={() => {
              setCreateOpen((v) => !v);
              setFolderCreateOpen(false);
            }}
            title={t('sidebar.newPlaylist')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.12] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Expanded-only Filter Pills & Inline Forms - smooth pure-CSS grid collapse (0fr <-> 1fr) */}
      <div
        aria-hidden={isCompact}
        style={{
          display: 'grid',
          gridTemplateRows: isCompact ? '0fr' : '1fr',
          opacity: isCompact ? 0 : 1,
          pointerEvents: isCompact ? 'none' : 'auto',
          transition: instant
            ? 'none'
            : 'grid-template-rows 280ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms cubic-bezier(0.32, 0.72, 0, 1)',
        }}
      >
        <div className="min-h-0 overflow-hidden">
        {/* Working Filter Pills: Playlists / Albums / Artists */}
        <div className="no-scrollbar aether-scroll-x mt-2 px-3 flex flex-nowrap items-center gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'playlists', label: t('sidebar.playlists') },
              { id: 'albums', label: t('sidebar.albums') },
              { id: 'artists', label: t('sidebar.artists') },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              tabIndex={isCompact ? -1 : 0}
              onClick={() => setLibTab(tab.id)}
              className={`relative shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                libTab === tab.id
                  ? 'text-[#14111b]'
                  : 'bg-white/[0.06] border border-white/[0.08] text-white/70 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              {libTab === tab.id && (
                <motion.span
                  layoutId="sidebar-lib-tab-pill"
                  transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
                  className="absolute inset-0 rounded-full bg-white shadow-sm"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Source Filter Pills: All / Spotify / YouTube / SoundCloud */}
        {libTab === 'playlists' && (
          <div className="no-scrollbar aether-scroll-x mt-1.5 px-3 flex flex-nowrap items-center gap-1 overflow-x-auto">
            {SIDEBAR_SOURCE_TABS.map((s) => (
              <button
                key={s.id}
                type="button"
                tabIndex={isCompact ? -1 : 0}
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
                    transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
                    className="absolute inset-0 rounded-full bg-[var(--aether-accent)] shadow-sm"
                  />
                )}
                <span className="relative z-10">
                  {s.id === 'all' ? t('sidebar.all') : s.label}
                </span>
              </button>
            ))}
          </div>
        )}

        <div
          aria-hidden={!filterOpen || isCompact}
          style={{
            display: 'grid',
            gridTemplateRows: filterOpen && !isCompact ? '1fr' : '0fr',
            opacity: filterOpen && !isCompact ? 1 : 0,
            pointerEvents: filterOpen && !isCompact ? 'auto' : 'none',
            transition: reduceMotion
              ? 'none'
              : 'grid-template-rows 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms cubic-bezier(0.32, 0.72, 0, 1)',
          }}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="mt-2 px-3">
              <input
                type="text"
                tabIndex={filterOpen && !isCompact ? 0 : -1}
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                placeholder={t('sidebar.filterPlaceholder')}
                className="glass-input w-full rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/40"
              />
            </div>
          </div>
        </div>

        <div
          aria-hidden={!createOpen || isCompact}
          style={{
            display: 'grid',
            gridTemplateRows: createOpen && !isCompact ? '1fr' : '0fr',
            opacity: createOpen && !isCompact ? 1 : 0,
            pointerEvents: createOpen && !isCompact ? 'auto' : 'none',
            transition: reduceMotion
              ? 'none'
              : 'grid-template-rows 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms cubic-bezier(0.32, 0.72, 0, 1)',
          }}
        >
          <div className="min-h-0 overflow-hidden">
            <form onSubmit={(e) => void handleCreatePlaylist(e)} className="mt-2 px-3 flex gap-1.5">
              <input
                type="text"
                tabIndex={createOpen && !isCompact ? 0 : -1}
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
                placeholder="New playlist name..."
                className="glass-input flex-1 min-w-0 rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/40"
              />
              <button
                type="submit"
                tabIndex={createOpen && !isCompact ? 0 : -1}
                className="rounded-lg bg-white/15 border border-white/[0.12] px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/25 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
              >
                Add
              </button>
            </form>
          </div>
        </div>

        <div
          aria-hidden={!folderCreateOpen || isCompact}
          style={{
            display: 'grid',
            gridTemplateRows: folderCreateOpen && !isCompact ? '1fr' : '0fr',
            opacity: folderCreateOpen && !isCompact ? 1 : 0,
            pointerEvents: folderCreateOpen && !isCompact ? 'auto' : 'none',
            transition: reduceMotion
              ? 'none'
              : 'grid-template-rows 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms cubic-bezier(0.32, 0.72, 0, 1)',
          }}
        >
          <div className="min-h-0 overflow-hidden">
            <form onSubmit={handleCreateFolder} className="mt-2 px-3 flex gap-1.5">
              <input
                type="text"
                tabIndex={folderCreateOpen && !isCompact ? 0 : -1}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name..."
                className="glass-input flex-1 min-w-0 rounded-lg px-2.5 py-1 text-xs text-white placeholder:text-white/40"
              />
              <button
                type="submit"
                tabIndex={folderCreateOpen && !isCompact ? 0 : -1}
                className="rounded-lg bg-white/15 border border-white/[0.12] px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/25 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
              >
                Add
              </button>
            </form>
          </div>
        </div>
        </div>
      </div>

      {/* Subtle divider in compact mode */}
      <div
        className="mx-auto bg-white/10"
        style={{
          height: isCompact ? 1 : 0,
          width: isCompact ? 32 : 0,
          marginTop: isCompact ? 6 : 0,
          marginBottom: isCompact ? 4 : 0,
          opacity: isCompact ? 1 : 0,
          transition: instant ? 'none' : 'all 280ms cubic-bezier(0.32, 0.72, 0, 1)',
        }}
      />

      {/* Scrollable Library List - cover art anchored at exact 16px left offset (px-2 + px-2) */}
      <div className={`aether-scroll ${isCompact ? 'no-scrollbar' : ''} mt-1.5 flex-1 overflow-y-auto px-2 py-1.5 pb-2 space-y-0.5`}>
        {libTab === 'playlists' && (
          <>
            {/* Playlist folders (only shown when expanded; playlists remain accessible) */}
            {!isCompact && playlistFolders.map((folder) => {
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

                  <div
                    aria-hidden={folder.collapsed}
                    style={{
                      display: 'grid',
                      gridTemplateRows: folder.collapsed ? '0fr' : '1fr',
                      opacity: folder.collapsed ? 0 : 1,
                      pointerEvents: folder.collapsed ? 'none' : 'auto',
                      transition: reduceMotion
                        ? 'none'
                        : 'grid-template-rows 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms cubic-bezier(0.32, 0.72, 0, 1)',
                    }}
                  >
                    <div className="min-h-0 overflow-hidden pl-4 space-y-0.5">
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
                                  className={`relative flex w-full items-center gap-2 rounded-xl px-2 py-1.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                                    isSelected
                                      ? 'text-white'
                                      : 'text-white/80 hover:bg-white/[0.07] hover:text-white'
                                  }`}
                                >
                                  {isSelected && (
                                    <motion.span
                                      layoutId="sidebar-playlist-pill"
                                      transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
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
                                          loading="lazy"
                                          decoding="async"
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
                    </div>
                  </div>
                </div>
              );
            })}

            {(isCompact ? filteredPlaylists : ungroupedPlaylists).length === 0 &&
              playlistFolders.length === 0 &&
              !isCompact && (
                <div className="py-6 text-center text-xs text-white/40">
                  {playlists.length === 0
                    ? t('sidebar.emptyLibrary')
                    : t('sidebar.emptyFiltered')}
                </div>
              )}
            {(isCompact ? filteredPlaylists : ungroupedPlaylists).map((pl) => {
              const isSelected = activeView === 'playlist' && selectedPlaylistId === pl.id;
              const art = getThumbnailUrl(pl.artwork_url, proxyPort, 'card', artworkQuality);
              const menuOpen = assignMenuPlaylistId === pl.id;
              return (
                <div key={pl.id} className="relative group/pl">
                  <div
                    className={`relative flex w-full items-center overflow-hidden rounded-xl px-2 py-1.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                      isSelected
                        ? 'text-white'
                        : 'text-white/80 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="sidebar-playlist-pill"
                        transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
                        className="absolute inset-0 rounded-xl bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                      />
                    )}
                    <button
                      type="button"
                      title={isCompact ? pl.name : undefined}
                      onClick={() => openPlaylist(pl.id)}
                      className="relative z-10 flex flex-1 min-w-0 items-center text-left active:scale-[0.97] transition-transform"
                    >
                      <div
                        className={`h-10 w-10 shrink-0 overflow-hidden rounded-[var(--cover-radius,10px)] bg-white/10 ${
                          isCompact && isSelected ? 'ring-2 ring-[var(--aether-accent)]' : ''
                        }`}
                      >
                        {art ? (
                          <img src={art} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-white/40">
                            <ListMusic className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div
                        aria-hidden={isCompact}
                        style={coverLabelTransitionStyle}
                        className="min-w-0 flex-1 overflow-hidden whitespace-nowrap"
                      >
                        <div className="truncate text-[13px] font-semibold leading-tight text-white/95">
                          {pl.name}
                        </div>
                        <div className="truncate text-[11.5px] text-white/45">
                          {PLAYLIST_SOURCE_LABEL[pl.source] ?? 'Playlist'}
                        </div>
                      </div>
                    </button>
                    {!isCompact && playlistFolders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAssignMenuPlaylistId(menuOpen ? null : pl.id)}
                        title="Assign to folder"
                        className="relative z-10 ml-1 opacity-0 group-hover/pl:opacity-100 rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white transition-opacity active:scale-[0.97]"
                      >
                        <FolderInput className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <FluidPopover
                    open={!isCompact && menuOpen && playlistFolders.length > 0}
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
            !isCompact && (
              <div className="py-6 text-center text-xs text-white/40">
                {filterText.trim() ? t('sidebar.emptyFiltered') : t('sidebar.emptyLibrary')}
              </div>
            )
          ) : (
            derivedAlbums.map((alb) => {
              const art = getThumbnailUrl(alb.artwork_url, proxyPort, 'card', artworkQuality);
              return (
                <button
                  key={`${alb.name}-${alb.artist}`}
                  type="button"
                  title={isCompact ? `${alb.name} — ${alb.artist}` : undefined}
                  onClick={() => void playTrack(alb.tracks[0], alb.tracks, 0)}
                  className="flex w-full items-center overflow-hidden rounded-xl px-2 py-1.5 text-left text-white/80 hover:bg-white/[0.07] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                >
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/10">
                    {art ? (
                      <img src={art} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-white/40">
                        <Disc3 className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div
                    aria-hidden={isCompact}
                    style={coverLabelTransitionStyle}
                    className="min-w-0 flex-1 overflow-hidden whitespace-nowrap"
                  >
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
            !isCompact && (
              <div className="py-6 text-center text-xs text-white/40">
                {filterText.trim() ? t('sidebar.emptyFiltered') : t('sidebar.emptyLibrary')}
              </div>
            )
          ) : (
            derivedArtists.map((ar) => {
              const art = getThumbnailUrl(ar.artwork_url, proxyPort, 'card', artworkQuality);
              return (
                <button
                  key={ar.name}
                  type="button"
                  title={isCompact ? ar.name : undefined}
                  onClick={() => navigateToSearch(ar.name)}
                  className="flex w-full items-center overflow-hidden rounded-xl px-2 py-1.5 text-left text-white/80 hover:bg-white/[0.07] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                >
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white/10">
                    {art ? (
                      <img src={art} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-white/40">
                        <User className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div
                    aria-hidden={isCompact}
                    style={coverLabelTransitionStyle}
                    className="min-w-0 flex-1 overflow-hidden whitespace-nowrap"
                  >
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

      {/* Bottom Settings Link - anchored in the exact same 36px left slot */}
      <div className="border-t border-white/[0.07] p-2">
        <button
          type="button"
          title={isCompact ? t('nav.settings') : undefined}
          onClick={() => setActiveView('settings')}
          className={`relative flex h-9 w-full items-center overflow-hidden rounded-xl ps-2.5 pe-2.5 text-[13px] font-medium transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
            activeView === 'settings'
              ? 'text-white'
              : 'text-white/75 hover:bg-white/[0.07] hover:text-white'
          }`}
        >
          {activeView === 'settings' && (
            <motion.span
              layoutId="sidebar-nav-pill"
              transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
              className="absolute inset-0 rounded-[12px] bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_0_12px_rgba(255,255,255,0.06)]"
            />
          )}
          <span className="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center text-white/60">
            <Settings className="h-4 w-4" />
            {updateAvailable && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--aether-accent)] ring-2 ring-[#0c0a14] shadow-[0_0_6px_var(--aether-accent)]"
              />
            )}
          </span>
          <span
            aria-hidden={isCompact}
            style={labelTransitionStyle}
            className="relative z-10 overflow-hidden whitespace-nowrap"
          >
            {t('nav.settings')}
          </span>
        </button>
      </div>
    </aside>
  );
});
