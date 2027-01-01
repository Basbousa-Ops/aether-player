import React, { useEffect, useMemo, useState } from 'react';
import {
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heart,
  Music,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { formatDurationLong, formatTime } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { Track } from '../types/aether';

export const LocalFilesView: React.FC = () => {
  const localFolders = usePlayerStore((s) => s.localFolders);
  const localTracks = usePlayerStore((s) => s.localTracks);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const favorites = usePlayerStore((s) => s.favorites);

  const refreshLocalFiles = usePlayerStore((s) => s.refreshLocalFiles);
  const addLocalFolder = usePlayerStore((s) => s.addLocalFolder);
  const removeLocalFolder = usePlayerStore((s) => s.removeLocalFolder);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);

  const [folderInput, setFolderInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (localTracks.length === 0 && localFolders.length > 0) {
      void handleRescan();
    }
  }, []);

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = folderInput.trim();
    if (!trimmed) return;
    setAdding(true);
    try {
      await addLocalFolder(trimmed);
      setFolderInput('');
    } finally {
      setAdding(false);
    }
  };

  const handleRescan = async () => {
    setScanning(true);
    try {
      await refreshLocalFiles();
    } finally {
      setScanning(false);
    }
  };

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return localTracks;
    return localTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
    );
  }, [localTracks, searchQuery]);

  const totalMs = useMemo(
    () => localTracks.reduce((acc, t) => acc + (t.duration_ms || 0), 0),
    [localTracks]
  );

  const handleShufflePlay = (tracks: Track[]) => {
    if (tracks.length === 0) return;
    const shuffled = [...tracks].sort(() => Math.random() - 0.5);
    void playTrack(shuffled[0], shuffled, 0);
  };

  return (
    <div className="aether-scroll h-full overflow-y-auto px-7 py-6 space-y-6">
      {/* Hero Header */}
      <div className="glass-panel relative overflow-hidden rounded-3xl p-6 flex flex-col sm:flex-row items-start sm:items-end gap-6">
        <div className="h-40 w-40 shrink-0 overflow-hidden rounded-2xl border border-white/15 shadow-2xl bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-700 flex items-center justify-center">
          <HardDrive className="h-16 w-16 text-white drop-shadow-xl" />
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/20 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-emerald-200">
            Local Library
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white truncate">
            Local Files
          </h1>
          <p className="max-w-2xl text-xs sm:text-sm text-white/60">
            Play MP3, FLAC, M4A, AAC, OGG, and WAV audio files directly from your computer.
          </p>
          <div className="text-xs text-white/50">
            {localTracks.length} {localTracks.length === 1 ? 'track' : 'tracks'}
            {localFolders.length > 0
              ? ` · ${localFolders.length} ${localFolders.length === 1 ? 'folder' : 'folders'}`
              : ''}
            {totalMs > 0 ? ` · ${formatDurationLong(totalMs)}` : ''}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={filteredTracks.length === 0}
              onClick={() => void playTrack(filteredTracks[0], filteredTracks, 0)}
              className="accent-glow-btn flex items-center gap-2 rounded-full px-6 py-2.5 text-xs font-bold text-white disabled:opacity-40"
            >
              <Play className="h-4 w-4 fill-white" />
              Play All
            </button>
            <button
              type="button"
              disabled={filteredTracks.length === 0}
              onClick={() => handleShufflePlay(filteredTracks)}
              className="glass-pill flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold text-white/85 disabled:opacity-40"
            >
              <Shuffle className="h-3.5 w-3.5" />
              Shuffle
            </button>
            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleRescan()}
              className="glass-pill flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold text-white/85 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[var(--aether-secondary)] ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? 'Scanning…' : 'Rescan Folders'}
            </button>
          </div>
        </div>
      </div>

      {/* Add Folder Bar & Configured Folders */}
      <div className="glass-panel rounded-3xl p-5 space-y-4">
        <form onSubmit={(e) => void handleAddFolder(e)} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <FolderOpen className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
            <input
              type="text"
              value={folderInput}
              onChange={(e) => setFolderInput(e.target.value)}
              placeholder="Paste a local music folder path (e.g. C:\Users\You\Music)…"
              className="glass-input w-full rounded-xl py-2.5 pl-10 pr-3 text-xs text-white placeholder:text-white/40"
            />
          </div>
          <button
            type="submit"
            disabled={adding || !folderInput.trim()}
            className="accent-glow-btn flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white disabled:opacity-45 shrink-0"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            {adding ? 'Adding…' : 'Add Folder'}
          </button>
        </form>

        {localFolders.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {localFolders.map((folder) => (
              <div
                key={folder}
                className="glass-pill inline-flex items-center gap-2 rounded-full pl-3 pr-2 py-1 text-xs text-white/80"
              >
                <FolderOpen className="h-3 w-3 text-emerald-400 shrink-0" />
                <span className="max-w-[280px] truncate" title={folder}>
                  {folder}
                </span>
                <button
                  type="button"
                  onClick={() => void removeLocalFolder(folder)}
                  title="Remove folder"
                  className="rounded-full p-0.5 text-white/45 hover:bg-rose-500/20 hover:text-rose-300 transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Search Filter */}
      {localTracks.length > 0 && (
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter local tracks…"
            className="glass-input w-full rounded-full py-2 pl-9 pr-8 text-xs text-white placeholder:text-white/40"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-white/50 hover:bg-white/10 hover:text-white transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {/* Track List or Empty State */}
      {localTracks.length === 0 ? (
        <div className="glass-panel rounded-3xl py-16 px-6 text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.06] border border-white/10">
            <FolderOpen className="h-7 w-7 text-emerald-400/80" />
          </div>
          <div className="text-base font-bold text-white/90">
            No local audio files found yet
          </div>
          <p className="text-xs text-white/50 max-w-md mx-auto">
            Add a folder path above (such as your Windows Music folder) and click Rescan Folders. Aether supports MP3, FLAC, M4A, AAC, OGG, and WAV.
          </p>
        </div>
      ) : filteredTracks.length === 0 ? (
        <div className="glass-panel rounded-3xl py-12 text-center text-sm text-white/55">
          No local tracks matching &ldquo;{searchQuery}&rdquo;.
        </div>
      ) : (
        <div className="glass-panel rounded-3xl overflow-hidden">
          <div className="grid grid-cols-[44px_minmax(200px,2fr)_minmax(120px,1fr)_64px_52px] items-center gap-3 border-b border-white/[0.07] px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-white/40">
            <span className="text-center">#</span>
            <span>Track</span>
            <span className="hidden md:block">Album / Folder</span>
            <span className="text-right">Time</span>
            <span className="text-right">Like</span>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {filteredTracks.map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              const isFav = favorites.some((f) => f.id === track.id);
              return (
                <div
                  key={`${track.id}-${idx}`}
                  onClick={() => void playTrack(track, filteredTracks, idx)}
                  className={`group grid grid-cols-[44px_minmax(200px,2fr)_minmax(120px,1fr)_64px_52px] items-center gap-3 px-4 py-2.5 cursor-pointer transition-colors hover:bg-white/[0.07] ${
                    isCurrent ? 'bg-white/[0.10]' : ''
                  }`}
                >
                  <div className="flex items-center justify-center text-xs text-white/45">
                    <span className="group-hover:hidden">{idx + 1}</span>
                    <Play className="hidden h-4 w-4 fill-white text-white group-hover:block" />
                  </div>

                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-400/20">
                      <Music className="h-4 w-4 text-emerald-300" />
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
                        <span className="shrink-0 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                          LOCAL
                        </span>
                      </div>
                      <div className="truncate text-xs text-white/55">
                        {track.artist}
                      </div>
                    </div>
                  </div>

                  <div className="hidden md:block truncate text-xs text-white/50">
                    {track.album || 'Local Files'}
                  </div>

                  <div className="text-right font-mono text-xs tabular-nums text-white/50">
                    {track.duration_ms > 0 ? formatTime(track.duration_ms) : '—'}
                  </div>

                  <div
                    className="flex items-center justify-end"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void toggleFavorite(track)}
                      className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10 transition-colors duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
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
        </div>
      )}
    </div>
  );
};
