import React, { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  Maximize2,
  Minimize2,
  Minus,
  PictureInPicture2,
  Search,
  Sparkles,
  Square,
  Sun,
  X,
  Command,
  Clapperboard,
} from 'lucide-react';
import { isTauriEnv } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';

export const TitleBar: React.FC = () => {
  const interfaceTheme = usePlayerStore((s) => s.interfaceTheme);
  const toggleInterfaceTheme = usePlayerStore((s) => s.toggleInterfaceTheme);
  const setQuickSearchOpen = usePlayerStore((s) => s.setQuickSearchOpen);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const miniplayerOpen = usePlayerStore((s) => s.miniplayerOpen);

  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlisten: (() => void) | undefined;
    const win = getCurrentWindow();
    void win
      .isMaximized()
      .then(setMaximized)
      .catch(() => {});

    void win
      .onResized(() => {
        void win
          .isMaximized()
          .then(setMaximized)
          .catch(() => {});
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, []);

  const handleMinimize = () => {
    if (!isTauriEnv()) return;
    void getCurrentWindow().minimize().catch(() => {});
  };

  const handleToggleMaximize = async () => {
    if (!isTauriEnv()) return;
    try {
      const win = getCurrentWindow();
      await win.toggleMaximize();
      setMaximized(await win.isMaximized());
    } catch {
      // ignore
    }
  };

  const handleClose = () => {
    if (!isTauriEnv()) return;
    void getCurrentWindow().close().catch(() => {});
  };

  return (
    <header
      data-tauri-drag-region
      className="relative z-30 flex h-12 shrink-0 items-center justify-between px-4 border-b border-white/[0.07] bg-black/15 backdrop-blur-xl select-none"
    >
      {/* Left: Brand Emblem */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-2.5 min-w-[160px]"
      >
        <div
          className="relative flex h-7 w-7 items-center justify-center rounded-xl shadow-lg"
          style={{
            background:
              'linear-gradient(135deg, var(--aether-accent), var(--aether-secondary))',
            boxShadow:
              '0 0 18px color-mix(in srgb, var(--aether-accent) 60%, transparent)',
          }}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4 text-white drop-shadow"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3L4.5 19.5h3.2l1.6-3.8h5.4l1.6 3.8h3.2L12 3z" />
            <circle cx="12" cy="11.5" r="1.4" fill="currentColor" stroke="none" />
          </svg>
        </div>
        <div data-tauri-drag-region className="flex items-baseline gap-2">
          <span
            data-tauri-drag-region
            className="text-[15px] font-bold tracking-tight text-white"
          >
            Aether
          </span>
          <span
            data-tauri-drag-region
            className="hidden sm:inline-block rounded-full border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-widest text-white/55"
          >
            Overglow
          </span>
        </div>
      </div>

      {/* Center: Command Search Pill */}
      <div className="flex-1 flex justify-center max-w-md mx-4">
        <button
          type="button"
          onClick={() => setQuickSearchOpen(true)}
          className="glass-pill group flex w-full max-w-[380px] items-center justify-between gap-2 rounded-full px-3.5 py-1.5 text-left text-xs text-white/60 hover:text-white/90"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0 text-white/50 group-hover:text-white/80" />
            <span className="truncate">
              Search songs, playlists, or commands…
            </span>
          </span>
          <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-white/55">
            <Command className="h-2.5 w-2.5" />K
          </kbd>
        </button>
      </div>

      {/* Right: Quick Mode Actions + Native Window Controls */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={toggleInterfaceTheme}
          title={
            interfaceTheme === 'liquid-glass'
              ? 'Switch to Classic theme'
              : 'Switch to Liquid Glass theme'
          }
          className="glass-pill flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium text-white/75 hover:text-white"
        >
          {interfaceTheme === 'liquid-glass' ? (
            <>
              <Sparkles className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
              <span className="hidden md:inline">Liquid Glass</span>
            </>
          ) : (
            <>
              <Sun className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden md:inline">Classic</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => void toggleMiniplayer()}
          title="Floating Lyric Miniplayer (Always-on-Top PiP)"
          className={`flex h-7 w-7 items-center justify-center rounded-full border transition-all ${
            miniplayerOpen
              ? 'border-white/25 bg-white/15 text-white'
              : 'border-transparent text-white/65 hover:bg-white/10 hover:text-white'
          }`}
        >
          <PictureInPicture2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setCinemaOpen(true)}
          disabled={!currentTrack}
          title="Cinema Mode (C)"
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/65 transition-all hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
        >
          <Clapperboard className="h-3.5 w-3.5" />
        </button>

        <div className="mx-1 h-4 w-px bg-white/10" />

        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize"
          className="flex h-7 w-8 items-center justify-center rounded-lg text-white/65 transition-colors hover:bg-white/10 hover:text-white"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void handleToggleMaximize()}
          aria-label={maximized ? 'Restore' : 'Maximize'}
          className="flex h-7 w-8 items-center justify-center rounded-lg text-white/65 transition-colors hover:bg-white/10 hover:text-white"
        >
          {maximized ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Square className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close"
          className="flex h-7 w-8 items-center justify-center rounded-lg text-white/65 transition-colors hover:bg-rose-500/80 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
};
