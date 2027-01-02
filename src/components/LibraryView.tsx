import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { APPLE_EASE } from '../lib/motion';
import { FluidPopover } from './ui/FluidPopover';
import { FluidSelect } from './ui/FluidSelect';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpDown,
  Calendar,
  Check,
  Clock,
  Heart,
  Link2,
  ListMusic,
  ListPlus,
  Loader2,
  LogIn,
  MoreHorizontal,
  Music,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import {
  detectImportUrl,
  formatDurationLong,
  formatReleaseDate,
  formatTime,
  getThumbnailUrl,
} from '../lib/format';
import { useT } from '../lib/i18n';
import { api, isTauriEnv } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';
import type { LibrarySourceFilter, Playlist, Track } from '../types/aether';

const LIBRARY_SOURCE_TABS: { id: LibrarySourceFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'ytm', label: 'YouTube' },
  { id: 'soundcloud', label: 'SoundCloud' },
];

const PLAYLIST_SOURCE_BADGE: Record<string, { label: string; className: string }> = {
  spotify: {
    label: 'Spotify',
    className: 'border-emerald-400/35 bg-emerald-500/20 text-emerald-200',
  },
  ytm: {
    label: 'YouTube',
    className: 'border-rose-400/35 bg-rose-500/20 text-rose-200',
  },
  soundcloud: {
    label: 'SoundCloud',
    className: 'border-orange-400/35 bg-orange-500/20 text-orange-200',
  },
};

export interface LibraryViewProps {
  mode?: 'library' | 'liked';
}

const VIRTUAL_THRESHOLD = 80;
const VIRTUAL_ROW_HEIGHT = 60;
const VIRTUAL_OVERSCAN = 12;

function formatPlayCount(raw?: string | null): string {
  if (!raw) return '';
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return raw;
  return n.toLocaleString();
}

export const LibraryView: React.FC<LibraryViewProps> = ({ mode = 'library' }) => {
  const activeView = usePlayerStore((s) => s.activeView);
  const selectedPlaylistId = usePlayerStore((s) => s.selectedPlaylistId);
  const previewPlaylist = usePlayerStore((s) => s.previewPlaylist);
  const savingPlaylistId = usePlayerStore((s) => s.savingPlaylistId);
  const playlists = usePlayerStore((s) => s.playlists);
  const favorites = usePlayerStore((s) => s.favorites);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const soundcloudStatus = usePlayerStore((s) => s.soundcloudStatus);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);
  const isImporting = usePlayerStore((s) => s.isImporting);

  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const openPlaylist = usePlayerStore((s) => s.openPlaylist);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playNext = usePlayerStore((s) => s.playNext);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const createPlaylist = usePlayerStore((s) => s.createPlaylist);
  const deletePlaylist = usePlayerStore((s) => s.deletePlaylist);
  const savePlaylistToLibrary = usePlayerStore((s) => s.savePlaylistToLibrary);
  const removeTrackFromPlaylist = usePlayerStore((s) => s.removeTrackFromPlaylist);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const importSpotifyUrl = usePlayerStore((s) => s.importSpotifyUrl);
  const importYtmPlaylist = usePlayerStore((s) => s.importYtmPlaylist);
  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);
  const showToast = usePlayerStore((s) => s.showToast);
  const { t, rtl } = useT();

  const [sourceFilter, setSourceFilter] = useState<LibrarySourceFilter>('all');
  const [playingPlaylistId, setPlayingPlaylistId] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [importPopoverOpen, setImportPopoverOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [playlistSearch, setPlaylistSearch] = useState('');
  const [trackMenu, setTrackMenu] = useState<{
    track: Track;
    list: Track[];
    index: number;
    left: number;
    top: number;
    alignRight: boolean;
  } | null>(null);
  const trackMenuRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const tableBodyRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(720);
  const [sortBy, setSortBy] = useState<
    | 'default'
    | 'added-desc'
    | 'added-asc'
    | 'title-asc'
    | 'artist-asc'
    | 'released-desc'
    | 'released-asc'
    | 'duration-desc'
  >('default');

  useEffect(() => {
    setPlaylistSearch('');
    setSortBy('default');
    setScrollTop(0);
    setTrackMenu(null);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [selectedPlaylistId, activeView, mode]);

  useEffect(() => {
    if (!trackMenu) return;
    const onDocDown = (e: MouseEvent) => {
      if (trackMenuRef.current && e.target instanceof Node && !trackMenuRef.current.contains(e.target)) {
        setTrackMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTrackMenu(null);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [trackMenu]);

  const openTrackMenu = (
    e: React.MouseEvent,
    track: Track,
    list: Track[],
    index: number
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 216;
    const menuHeight = 250;
    const margin = 12;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const alignRight = e.clientX + menuWidth + margin > vw;
    const rawLeft = alignRight ? e.clientX - menuWidth : e.clientX;
    const left = Math.max(margin, Math.min(vw - menuWidth - margin, rawLeft));
    const rawTop = e.clientY + menuHeight + margin > vh ? e.clientY - menuHeight : e.clientY;
    const top = Math.max(margin, Math.min(vh - menuHeight - margin, rawTop));
    setTrackMenu({ track, list, index, left, top, alignRight });
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    setViewportHeight(el.clientHeight || 720);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setViewportHeight(el.clientHeight || 720);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [selectedPlaylistId, activeView, mode]);

  const filteredPlaylists = useMemo(() => {
    if (sourceFilter === 'all') return playlists;
    return playlists.filter((p) => p.source === sourceFilter);
  }, [playlists, sourceFilter]);

  const anyConnected = Boolean(
    spotifyStatus?.connected || ytmStatus?.connected || soundcloudStatus?.connected
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const pl = await createPlaylist(newName, newDesc);
    if (pl) {
      setNewName('');
      setNewDesc('');
      setCreateModalOpen(false);
      openPlaylist(pl.id);
    }
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const kind = detectImportUrl(urlInput);
    if (kind === 'spotify') {
      const pl = await importSpotifyUrl(urlInput);
      if (pl) {
        setUrlInput('');
        setImportPopoverOpen(false);
      }
    } else if (kind === 'ytm') {
      const pl = await importYtmPlaylist(urlInput);
      if (pl) {
        setUrlInput('');
        setImportPopoverOpen(false);
      }
    } else {
      showToast('Paste a Spotify or YouTube Music playlist URL', 'error');
    }
  };

  const handleShufflePlay = (tracks: Track[]) => {
    if (tracks.length === 0) return;
    const shuffled = [...tracks].sort(() => Math.random() - 0.5);
    void playTrack(shuffled[0], shuffled, 0);
  };

  const handlePlayPlaylistCard = async (pl: Playlist) => {
    if (pl.tracks.length > 0) {
      await playTrack(pl.tracks[0], pl.tracks, 0);
      return;
    }
    if (!isTauriEnv() || !pl.id) {
      showToast('No tracks in this playlist yet', 'error');
      return;
    }
    const isRemote =
      pl.id.startsWith('spotify:') ||
      pl.id.startsWith('ytm:') ||
      pl.id.startsWith('soundcloud:') ||
      pl.source === 'spotify' ||
      pl.source === 'ytm' ||
      pl.source === 'soundcloud';
    if (!isRemote) {
      showToast('No tracks in this playlist yet', 'error');
      return;
    }
    setPlayingPlaylistId(pl.id);
    try {
      const resolvedSource = pl.id.startsWith('ytm:')
        ? 'ytm'
        : pl.id.startsWith('soundcloud:')
          ? 'soundcloud'
          : pl.id.startsWith('spotify:')
            ? 'spotify'
            : pl.source;
      const fetched =
        resolvedSource === 'ytm'
          ? await api.ytmPreviewEntity(pl.id)
          : resolvedSource === 'soundcloud'
            ? await api.soundcloudPreviewEntity(pl.id)
            : await api.spotifyPreviewEntity(pl.id);
      if (fetched && fetched.tracks.length > 0) {
        await playTrack(fetched.tracks[0], fetched.tracks, 0);
      } else {
        showToast('No playable tracks found', 'error');
      }
    } catch (err) {
      showToast(
        `Could not play playlist: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setPlayingPlaylistId((curr) => (curr === pl.id ? null : curr));
    }
  };

  // ========================
  // DETAIL PLAYLIST / LIKED SONGS VIEW
  // ========================
  const isLikedRoute = mode === 'liked' || activeView === 'liked';
  if (isLikedRoute || (activeView === 'playlist' && selectedPlaylistId)) {
    const isFavoritesView = isLikedRoute || selectedPlaylistId === '__favorites__';
    const savedPlaylist = isFavoritesView
      ? null
      : playlists.find((p) => p.id === selectedPlaylistId) ?? null;
    const playlist = isFavoritesView
      ? null
      : savedPlaylist ??
        (previewPlaylist?.id === selectedPlaylistId ? previewPlaylist : null);
    const isSavedInLibrary = Boolean(savedPlaylist);
    const isSaving = Boolean(playlist && savingPlaylistId === playlist.id);
    const isAlbum = Boolean(playlist?.id.startsWith('spotify:album:'));

    const title = isFavoritesView ? t('library.liked') : playlist?.name || t('library.playlists');
    const description = isFavoritesView
      ? 'Your personal collection of Liked Songs'
      : playlist?.description || '';
    const tracks: Track[] = isFavoritesView ? favorites : playlist?.tracks ?? [];
    const totalMs = tracks.reduce((acc, t) => acc + (t.duration_ms || 0), 0);
    const coverArt = isFavoritesView
      ? ''
      : getThumbnailUrl(
          playlist?.artwork_url || tracks[0]?.artwork_url,
          proxyPort,
          'hero'
        );

    return (
      <div
        ref={scrollContainerRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="aether-scroll animate-view-enter h-full overflow-y-auto px-5 sm:px-7 py-6 space-y-6 min-w-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveView(isSavedInLibrary || isFavoritesView ? 'library' : 'search')}
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white/75 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {isSavedInLibrary || isFavoritesView ? 'Back to Library' : 'Back to Search'}
          </button>
        </div>

        {/* Playlist Hero Banner */}
        <div className="glass-panel relative overflow-hidden rounded-3xl p-6 flex flex-col sm:flex-row items-start sm:items-end gap-6">
          <div
            onClick={() => {
              if (!isFavoritesView && coverArt) {
                usePlayerStore.getState().openLightbox({
                  url: coverArt,
                  title,
                  subtitle: isAlbum ? 'Album' : 'Playlist',
                });
              }
            }}
            title={!isFavoritesView && coverArt ? 'Click to view full artwork' : undefined}
            className={`h-44 w-44 shrink-0 overflow-hidden rounded-2xl border border-white/15 shadow-2xl ${!isFavoritesView && coverArt ? 'cursor-zoom-in group' : ''}`}
          >
            {isFavoritesView ? (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-rose-500 via-fuchsia-500 to-violet-600">
                <Heart className="h-16 w-16 fill-white text-white drop-shadow-xl" />
              </div>
            ) : coverArt ? (
              <img
                src={coverArt}
                alt={title}
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                loading="lazy"
                decoding="async"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-white/[0.06]">
                <ListMusic className="h-14 w-14 text-white/30" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white/80">
                {isFavoritesView
                  ? 'Collection'
                  : isAlbum
                    ? 'Album'
                    : 'Playlist'}
              </span>
              {!isFavoritesView && isSavedInLibrary && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  <Check className="h-3 w-3" />
                  In Library
                </span>
              )}
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white truncate">
              {title}
            </h1>
            {description && (
              <p className="max-w-2xl text-xs sm:text-sm text-white/60 line-clamp-2">
                {description}
              </p>
            )}
            <div className="text-xs text-white/50">
              {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
              {totalMs > 0 ? ` · ${formatDurationLong(totalMs)}` : ''}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => void playTrack(tracks[0], tracks, 0)}
                className="accent-glow-btn flex items-center gap-2 rounded-full px-6 py-2.5 text-xs font-bold text-white disabled:opacity-40"
              >
                <Play className="h-4 w-4 fill-white" />
                {t('library.playAll')}
              </button>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => handleShufflePlay(tracks)}
                className="glass-pill flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold text-white/85 disabled:opacity-40"
              >
                <Shuffle className="h-3.5 w-3.5" />
                {t('library.shuffle')}
              </button>
              {!isFavoritesView && playlist && !isSavedInLibrary && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void savePlaylistToLibrary(playlist)}
                  className="flex items-center gap-1.5 rounded-full border border-emerald-400/45 bg-emerald-500/20 px-4 py-2.5 text-xs font-bold text-emerald-100 hover:bg-emerald-500/35 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  {isSaving ? 'Saving…' : 'Save to Library'}
                </button>
              )}
              {!isFavoritesView && playlist && isSavedInLibrary && (
                <button
                  type="button"
                  onClick={() => void deletePlaylist(playlist.id)}
                  className="glass-pill ml-auto flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 hover:border-rose-400/35"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Playlist Search & Sort Bar */}
        {tracks.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
              <input
                type="text"
                value={playlistSearch}
                onChange={(e) => {
                  setPlaylistSearch(e.target.value);
                }}
                placeholder="Search in this playlist…"
                className="glass-input w-full rounded-full py-2 pl-9 pr-8 text-xs text-white placeholder:text-white/40"
              />
              {playlistSearch && (
                <button
                  type="button"
                  onClick={() => setPlaylistSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <FluidSelect<typeof sortBy>
                value={sortBy}
                options={[
                  { value: 'default', label: 'Custom / Default' },
                  { value: 'added-desc', label: 'Date Added (Newest)' },
                  { value: 'added-asc', label: 'Date Added (Oldest)' },
                  { value: 'title-asc', label: 'Title (A–Z)' },
                  { value: 'artist-asc', label: 'Artist (A–Z)' },
                  { value: 'released-desc', label: 'Release Date (Newest)' },
                  { value: 'released-asc', label: 'Release Date (Oldest)' },
                  { value: 'duration-desc', label: 'Duration (Longest)' },
                ]}
                onChange={(val) => setSortBy(val)}
                ariaLabel="Sort tracks"
                align="right"
                size="sm"
                prefixIcon={<ArrowUpDown className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />}
                className="rounded-full px-3 py-1.5 font-semibold"
              />
            </div>
          </div>
        )}

        {/* Track Table with Date Added & Release Date Columns */}
        {(() => {
          const q = playlistSearch.trim().toLowerCase();
          const indexed = tracks.map((t, i) => ({ track: t, origIdx: i }));
          const filtered = q
            ? indexed.filter(
                ({ track }) =>
                  track.title.toLowerCase().includes(q) ||
                  track.artist.toLowerCase().includes(q) ||
                  (track.album || '').toLowerCase().includes(q)
              )
            : indexed;

          const sorted = [...filtered].sort((a, b) => {
            switch (sortBy) {
              case 'added-desc': {
                const da = a.track.added_at || '';
                const db = b.track.added_at || '';
                if (da && db && da !== db) return db.localeCompare(da);
                return a.origIdx - b.origIdx;
              }
              case 'added-asc': {
                const da = a.track.added_at || '';
                const db = b.track.added_at || '';
                if (da && db && da !== db) return da.localeCompare(db);
                return b.origIdx - a.origIdx;
              }
              case 'title-asc':
                return a.track.title.localeCompare(b.track.title);
              case 'artist-asc':
                return a.track.artist.localeCompare(b.track.artist);
              case 'released-desc': {
                const da = a.track.release_date || '';
                const db = b.track.release_date || '';
                if (!da && !db) return a.origIdx - b.origIdx;
                if (!da) return 1;
                if (!db) return -1;
                return db.localeCompare(da);
              }
              case 'released-asc': {
                const da = a.track.release_date || '';
                const db = b.track.release_date || '';
                if (!da && !db) return a.origIdx - b.origIdx;
                if (!da) return 1;
                if (!db) return -1;
                return da.localeCompare(db);
              }
              case 'duration-desc':
                return (b.track.duration_ms || 0) - (a.track.duration_ms || 0);
              default:
                return a.origIdx - b.origIdx;
            }
          });

          const displayTracks = sorted.map((x) => x.track);

          if (tracks.length === 0) {
            return (
              <div className="glass-panel rounded-3xl py-14 text-center text-sm text-white/50">
                No tracks here yet. Sign in to Spotify or add songs from Search!
              </div>
            );
          }

          if (displayTracks.length === 0) {
            return (
              <div className="glass-panel rounded-3xl py-12 text-center text-sm text-white/55">
                No songs matching &ldquo;{playlistSearch}&rdquo; in this playlist.
              </div>
            );
          }

          const isVirtualized = displayTracks.length > VIRTUAL_THRESHOLD;
          const listOffsetTop = tableBodyRef.current?.offsetTop ?? 340;
          const relScroll = Math.max(0, scrollTop - listOffsetTop);
          const startIdx = isVirtualized
            ? Math.max(0, Math.floor(relScroll / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN)
            : 0;
          const endIdx = isVirtualized
            ? Math.min(
                displayTracks.length,
                Math.ceil((relScroll + viewportHeight) / VIRTUAL_ROW_HEIGHT) + VIRTUAL_OVERSCAN
              )
            : displayTracks.length;
          const topSpacer = isVirtualized ? startIdx * VIRTUAL_ROW_HEIGHT : 0;
          const bottomSpacer = isVirtualized
            ? Math.max(0, (displayTracks.length - endIdx) * VIRTUAL_ROW_HEIGHT)
            : 0;
          const visibleSlice = displayTracks.slice(startIdx, endIdx);

          return (
          <div className="@container glass-panel rounded-3xl overflow-hidden min-w-0">
            <div className="grid grid-cols-[36px_minmax(0,1fr)_52px_88px] @[640px]:grid-cols-[36px_minmax(0,1fr)_96px_52px_88px] @[780px]:grid-cols-[36px_minmax(0,1.6fr)_96px_96px_52px_88px] @[920px]:grid-cols-[40px_minmax(0,2fr)_minmax(0,1fr)_96px_96px_56px_92px] @[1060px]:grid-cols-[40px_minmax(0,2fr)_minmax(0,1fr)_84px_96px_96px_56px_92px] items-center gap-3 border-b border-white/[0.07] px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-white/40">
              <span className="text-center">#</span>
              <span className="min-w-0">Track</span>
              <span className="hidden @[920px]:block min-w-0 truncate">Album</span>
              <span className="hidden @[1060px]:block text-right">Plays</span>
              <span className="hidden @[640px]:block truncate">Date Added</span>
              <span className="hidden @[780px]:block truncate">Released</span>
              <span className="text-right">Time</span>
              <span className="text-right">Actions</span>
            </div>

            <div ref={tableBodyRef} className="divide-y divide-white/[0.05]">
              {topSpacer > 0 && <div style={{ height: topSpacer }} aria-hidden="true" />}
              {visibleSlice.map((track, sliceIdx) => {
                const idx = startIdx + sliceIdx;
                const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
                const isCurrent = currentTrack?.id === track.id;
                const isFav = favorites.some((f) => f.id === track.id);
                const rel = formatReleaseDate(track.release_date);
                const rawAdded =
                  track.added_at && !track.added_at.startsWith('1970-01-01')
                    ? track.added_at
                    : null;
                const addedLabel = rawAdded
                  ? formatReleaseDate(rawAdded) || rawAdded.slice(0, 10)
                  : '';
                const playsLabel = formatPlayCount(track.play_count_text);

                return (
                  <div
                    key={`${track.id}-${idx}`}
                    onClick={() => void playTrack(track, displayTracks, idx)}
                    onContextMenu={(e) => openTrackMenu(e, track, displayTracks, idx)}
                    className={`group grid grid-cols-[36px_minmax(0,1fr)_52px_88px] @[640px]:grid-cols-[36px_minmax(0,1fr)_96px_52px_88px] @[780px]:grid-cols-[36px_minmax(0,1.6fr)_96px_96px_52px_88px] @[920px]:grid-cols-[40px_minmax(0,2fr)_minmax(0,1fr)_96px_96px_56px_92px] @[1060px]:grid-cols-[40px_minmax(0,2fr)_minmax(0,1fr)_84px_96px_96px_56px_92px] items-center gap-3 px-4 ${isVirtualized ? 'h-[60px]' : 'min-h-[var(--row-height,48px)] py-2'} cursor-pointer transition-colors hover:bg-white/[0.07] ${
                      isCurrent ? 'bg-white/[0.10]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-center text-xs text-white/45">
                      <span className="group-hover:hidden">{idx + 1}</span>
                      <Play className="hidden h-4 w-4 fill-white text-white group-hover:block" />
                    </div>

                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.06] border border-white/[0.08]">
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
                        <div
                          className={`truncate text-[13.5px] font-semibold ${
                            isCurrent ? 'text-[var(--aether-secondary)]' : 'text-white'
                          }`}
                        >
                          {track.title}
                        </div>
                        <div className="truncate text-xs text-white/55">
                          {track.artist}
                        </div>
                      </div>
                    </div>

                    <div className="hidden @[920px]:block truncate text-xs text-white/50">
                      {track.album || '—'}
                    </div>

                    <div className="hidden @[1060px]:block text-right font-mono text-xs tabular-nums text-white/50">
                      {playsLabel || '—'}
                    </div>

                    <div className="hidden @[640px]:flex items-center gap-1 text-xs text-white/60">
                      {addedLabel ? (
                        <>
                          <Clock className="h-3 w-3 shrink-0 text-white/40" />
                          <span className="truncate">{addedLabel}</span>
                        </>
                      ) : (
                        <span className="text-white/25">—</span>
                      )}
                    </div>

                    <div className="hidden @[780px]:flex items-center gap-1 text-xs text-white/65">
                      {rel ? (
                        <>
                          <Calendar className="h-3 w-3 shrink-0 text-[var(--aether-secondary)]" />
                          <span className="truncate">{rel}</span>
                        </>
                      ) : (
                        <span className="text-white/25">—</span>
                      )}
                    </div>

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
                        className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10 ${
                          isFav ? 'text-rose-400' : 'text-white/45 hover:text-white'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-400' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setSwapSourceTrack(track)}
                        title="Swap Audio Source"
                        className="flex h-7 w-7 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-white"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => openTrackMenu(e, track, displayTracks, idx)}
                        title="Track options"
                        aria-label="Track options"
                        className="flex h-7 w-7 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-white"
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </button>

                      {!isFavoritesView && playlist && isSavedInLibrary && (
                        <button
                          type="button"
                          onClick={() =>
                            void removeTrackFromPlaylist(playlist.id, track.id)
                          }
                          title="Remove from playlist"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-white/40 hover:bg-rose-500/20 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {bottomSpacer > 0 && <div style={{ height: bottomSpacer }} aria-hidden="true" />}
            </div>

            <FluidPopover
              open={Boolean(trackMenu)}
              origin={trackMenu?.alignRight ? 'top right' : 'top left'}
              offset={{ y: -4 }}
              style={trackMenu ? { left: trackMenu.left, top: trackMenu.top } : undefined}
              className="glass-menu fixed z-50 w-[216px] rounded-2xl p-1.5 text-xs text-white"
            >
              {trackMenu && (
                <div ref={trackMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      void playTrack(trackMenu.track, trackMenu.list, trackMenu.index);
                      setTrackMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <Play className="h-3.5 w-3.5 text-white/65" />
                    <span>Play now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playNext(trackMenu.track);
                      setTrackMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <ListPlus className="h-3.5 w-3.5 text-white/65" />
                    <span>{t('player.playNext')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addToQueue(trackMenu.track);
                      setTrackMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <ListMusic className="h-3.5 w-3.5 text-white/65" />
                    <span>{t('player.addToQueue')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void toggleFavorite(trackMenu.track);
                      setTrackMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${
                        favorites.some((f) => f.id === trackMenu.track.id)
                          ? 'fill-rose-400 text-rose-400'
                          : 'text-white/65'
                      }`}
                    />
                    <span>
                      {favorites.some((f) => f.id === trackMenu.track.id)
                        ? 'Remove from Liked'
                        : 'Save to Liked'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSwapSourceTrack(trackMenu.track);
                      setTrackMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-white/85 hover:bg-white/[0.12] hover:text-white transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-white/65" />
                    <span>{t('player.swapAudioSource')}</span>
                  </button>
                  {!isFavoritesView && playlist && isSavedInLibrary && (
                    <>
                      <div className="my-1 h-px bg-white/10" />
                      <button
                        type="button"
                        onClick={() => {
                          void removeTrackFromPlaylist(playlist.id, trackMenu.track.id);
                          setTrackMenu(null);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove from playlist</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </FluidPopover>
          </div>
          );
        })()}
      </div>
    );
  }

  // ========================
  // MAIN LIBRARY HUB
  // ========================
  return (
    <div className="aether-scroll animate-view-enter h-full overflow-y-auto px-5 sm:px-7 py-6 space-y-6 min-w-0">
      {/* Header + Source Switcher + Account Login / Sync + Secondary URL Importer */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-white">
              {t('library.title')}
            </h1>
            <p className="text-xs text-white/55 mt-0.5">
              {t('settings.playlistsCount', { playlists: filteredPlaylists.length })}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {LIBRARY_SOURCE_TABS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSourceFilter(s.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  sourceFilter === s.id
                    ? 'bg-[var(--aether-accent)] text-[#0d0b14] shadow-md'
                    : 'glass-pill text-white/70 hover:text-white'
                }`}
              >
                {s.id === 'all' ? t('library.all') : s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5">
          {!spotifyStatus?.connected && (
            <button
              type="button"
              onClick={() => void loginSpotify()}
              className="flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-4 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/35 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{t('settings.signInSpotify')}</span>
            </button>
          )}

          {anyConnected && (
            <button
              type="button"
              disabled={isSyncingAccounts}
              onClick={() => void syncAllAccounts()}
              className="glass-pill flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white/90 hover:text-white disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-[var(--aether-secondary)] ${
                  isSyncingAccounts ? 'animate-spin' : ''
                }`}
              />
              <span>{isSyncingAccounts ? t('titlebar.syncing') : t('settings.syncNow')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="accent-glow-btn flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" />
            {t('sidebar.newPlaylist')}
          </button>

          {/* Secondary Import URL Popover Button */}
          <div className="relative ms-auto">
            <button
              type="button"
              onClick={() => setImportPopoverOpen((v) => !v)}
              className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-white/70 hover:text-white"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Import URL</span>
            </button>

            <FluidPopover
              open={importPopoverOpen}
              origin={rtl ? 'top left' : 'top right'}
              offset={{ y: -4 }}
              className="glass-menu absolute end-0 top-11 z-40 w-80 rounded-2xl p-4"
            >
              <form
                onSubmit={(e) => void handleImportUrl(e)}
                className="space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">
                    Import Playlist by URL
                  </span>
                  <button
                    type="button"
                    onClick={() => setImportPopoverOpen(false)}
                    className="rounded-md p-0.5 text-white/50 hover:bg-white/10 hover:text-white transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-white/50">
                  Paste any public Spotify or YouTube Music playlist/album URL.
                </p>
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://open.spotify.com/playlist/…"
                  autoFocus
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white placeholder:text-white/35"
                />
                <button
                  type="submit"
                  disabled={isImporting || !urlInput.trim()}
                  className="accent-glow-btn flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold text-white disabled:opacity-45"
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
            </FluidPopover>
          </div>
        </div>
      </div>

      {/* Playlists Grid */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(var(--cover-size,155px),1fr))] gap-[var(--cover-space,18px)]">
        {/* User & Synced Playlists */}
        {filteredPlaylists.map((pl) => {
          const art = getThumbnailUrl(
            pl.artwork_url || pl.tracks[0]?.artwork_url,
            proxyPort,
            'card'
          );
          return (
            <div
              key={pl.id}
              onClick={() => openPlaylist(pl.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') openPlaylist(pl.id);
              }}
              className="glass-card group cursor-pointer rounded-2xl p-3.5 flex flex-col hover:-translate-y-1"
            >
              <div className="relative mb-3 aspect-square w-full overflow-hidden rounded-[var(--cover-radius,8px)] bg-white/[0.06] border border-white/[0.08]">
                {art ? (
                  <img
                    src={art}
                    alt={pl.name}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <ListMusic className="h-10 w-10 text-white/25" />
                  </div>
                )}
                {PLAYLIST_SOURCE_BADGE[pl.source] && (
                  <span
                    className={`absolute left-2 top-2 inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-bold bg-[#100e1a]/85 ${PLAYLIST_SOURCE_BADGE[pl.source].className}`}
                  >
                    {PLAYLIST_SOURCE_BADGE[pl.source].label}
                  </span>
                )}
                <button
                  type="button"
                  aria-label={`Play ${pl.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handlePlayPlaylistCard(pl);
                  }}
                  className={`absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full accent-glow-btn transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] hover:scale-105 active:scale-95 shadow-xl ${
                    playingPlaylistId === pl.id
                      ? 'opacity-100 translate-y-0'
                      : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                  }`}
                >
                  {playingPlaylistId === pl.id ? (
                    <Loader2 className="h-4.5 w-4.5 animate-spin text-white" />
                  ) : (
                    <Play className="h-4.5 w-4.5 fill-white text-white translate-x-[1px]" />
                  )}
                </button>
              </div>
              <div className="truncate text-sm font-bold text-white">{pl.name}</div>
              <div className="mt-0.5 text-xs text-white/50">
                {t('settings.tracksCount', { tracks: pl.track_count || pl.tracks.length })}
              </div>
            </div>
          );
        })}
      </div>

      {filteredPlaylists.length === 0 && (
        <div className="glass-panel rounded-3xl py-12 text-center text-sm text-white/50">
          {t('library.empty')}
        </div>
      )}

      {/* Create Playlist Modal */}
      <AnimatePresence>
        {createModalOpen && (
          <motion.div
            onClick={() => setCreateModalOpen(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          >
            <motion.form
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => void handleCreate(e)}
              initial={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
              animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
              transition={{ duration: 0.22, ease: APPLE_EASE }}
              className="glass-modal w-full max-w-md rounded-3xl p-6 space-y-4"
            >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Create Playlist</h2>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="rounded-full p-1 text-white/55 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-white/60 mb-1">Name</label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Midnight Drive…"
                  autoFocus
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-white/35"
                />
              </div>
              <div>
                <label className="block text-xs text-white/60 mb-1">
                  Description (optional)
                </label>
                <textarea
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  rows={2}
                  placeholder="Mood, genre, or notes…"
                  className="glass-input w-full rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-white/35 resize-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="glass-pill rounded-xl px-4 py-2 text-xs font-semibold text-white/75"
              >
                {t('settings.cancel')}
              </button>
              <button
                type="submit"
                disabled={!newName.trim()}
                className="accent-glow-btn rounded-xl px-5 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                Create
              </button>
            </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
