import React, { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  ChevronLeft,
  ChevronRight,
  Home,
  Minimize2,
  Minus,
  PanelLeft,
  PanelRight,
  Search,
  Square,
  User,
  X,
} from 'lucide-react';
import { isTauriEnv } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';

interface TitleBarProps {
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
  rightOpen?: boolean;
  onToggleRightPanel?: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  sidebarOpen = true,
  onToggleSidebar,
  rightOpen = false,
  onToggleRightPanel,
}) => {
  const activeView = usePlayerStore((s) => s.activeView);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const canGoBack = usePlayerStore((s) => s.canGoBack);
  const canGoForward = usePlayerStore((s) => s.canGoForward);
  const goBack = usePlayerStore((s) => s.goBack);
  const goForward = usePlayerStore((s) => s.goForward);
  const setQuickSearchOpen = usePlayerStore((s) => s.setQuickSearchOpen);
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);
  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const closeToTray = usePlayerStore((s) => s.generalSettings.closeToTray);

  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlisten: (() => void) | undefined;
    const win = getCurrentWindow();
    void win.isMaximized().then(setMaximized).catch(() => {});
    void win
      .onResized(() => {
        void win.isMaximized().then(setMaximized).catch(() => {});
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
    const win = getCurrentWindow();
    if (closeToTray) {
      void win.hide().catch(() => {
        void win.close().catch(() => {});
      });
    } else {
      void win.close().catch(() => {});
    }
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={() => void handleToggleMaximize()}
      className="relative z-30 flex min-h-10 py-0.5 min-w-0 shrink-0 items-center justify-between gap-2 overflow-visible select-none"
    >
      {/* Invisible full-width top-edge drag strip so dragging works from anywhere along the very top */}
      <div
        data-tauri-drag-region
        onDoubleClick={() => void handleToggleMaximize()}
        className="fixed top-0 left-0 right-0 z-50 h-2.5"
      />
      {/* Left: Individual Overglow Floating Glass Pills */}
      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-2 overflow-visible">
        <button
          type="button"
          onClick={() => (onToggleSidebar ? onToggleSidebar() : setActiveView('library'))}
          title={sidebarOpen ? 'Hide Sidebar' : 'Show Sidebar'}
          className={`glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
            sidebarOpen
              ? 'bg-white/[0.14] text-white/95 border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
              : 'text-white/55 hover:text-white'
          }`}
        >
          <PanelLeft className="h-[18px] w-[18px]" />
        </button>

        <div className="glass-pill flex h-9 shrink-0 items-center rounded-full px-1">
          <button
            type="button"
            disabled={!canGoBack}
            onClick={goBack}
            title="Back (Alt+Left)"
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              canGoBack
                ? 'text-white/75 hover:bg-white/[0.12] hover:text-white active:scale-[0.97]'
                : 'text-white/25 cursor-not-allowed'
            }`}
          >
            <ChevronLeft className="h-[18px] w-[18px]" />
          </button>
          <div className="h-3.5 w-px bg-white/10" />
          <button
            type="button"
            disabled={!canGoForward}
            onClick={goForward}
            title="Forward (Alt+Right)"
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              canGoForward
                ? 'text-white/75 hover:bg-white/[0.12] hover:text-white active:scale-[0.97]'
                : 'text-white/25 cursor-not-allowed'
            }`}
          >
            <ChevronRight className="h-[18px] w-[18px]" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setActiveView('home')}
          title="Home"
          className={`glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
            activeView === 'home'
              ? 'bg-white/[0.16] text-white border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
              : 'text-white/75 hover:text-white'
          }`}
        >
          <Home className="h-[18px] w-[18px]" />
        </button>

        {/* Responsive Floating Search Pill */}
        <button
          type="button"
          onClick={() => setQuickSearchOpen(true)}
          className="glass-pill group flex h-9 flex-1 min-w-[140px] max-w-[440px] items-center gap-2.5 rounded-full px-4 text-left text-[13px] text-white/55 hover:text-white/90 transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
        >
          <Search className="h-4 w-4 shrink-0 text-white/50 group-hover:text-white/85 transition-colors duration-200" />
          <span className="truncate">
            Search songs, artists, podcasts or paste a link
          </span>
        </button>

        {/* Invisible Draggable Spacer */}
        <div
          data-tauri-drag-region
          className="h-9 min-w-8 flex-1"
        />
      </div>

      {/* Right: RightPanel Toggle + Profile Pill + Floating Window Controls Capsule */}
      <div className="flex shrink-0 items-center gap-2 overflow-visible">

        {onToggleRightPanel && (
          <button
            type="button"
            onClick={onToggleRightPanel}
            title={rightOpen ? 'Close Queue / Lyrics / Details Panel' : 'Open Queue / Lyrics / Details Panel'}
            className={`glass-pill flex h-9 w-9 items-center justify-center rounded-full transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
              rightOpen
                ? 'bg-white/[0.16] text-white border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                : 'text-white/75 hover:text-white'
            }`}
          >
            <PanelRight className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            spotifyStatus?.connected ? void syncAllAccounts() : void loginSpotify()
          }
          title={
            spotifyStatus?.connected
              ? `Signed in as ${spotifyStatus.display_name || 'Spotify'} — click to sync`
              : 'Sign in with Spotify'
          }
          className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
        >
          <User className="h-4 w-4" />
        </button>

        <div className="glass-pill flex h-8 items-center rounded-full px-1">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimize"
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/[0.12] hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleMaximize()}
            aria-label={maximized ? 'Restore' : 'Maximize'}
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/[0.12] hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            {maximized ? (
              <Minimize2 className="h-3 w-3" />
            ) : (
              <Square className="h-2.5 w-2.5" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-rose-500/80 hover:text-white transition-[transform,color,background-color,border-color,opacity] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
