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
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);
  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const loginYtm = usePlayerStore((s) => s.loginYtm);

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
    void getCurrentWindow().close().catch(() => {});
  };

  return (
    <header
      data-tauri-drag-region
      className="relative z-30 flex h-12 shrink-0 items-center justify-between gap-2.5 pb-2 select-none"
    >
      {/* Left: Individual Overglow Floating Glass Pills */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => (onToggleSidebar ? onToggleSidebar() : setActiveView('library'))}
          title={sidebarOpen ? 'Hide Sidebar' : 'Show Sidebar'}
          className={`glass-pill flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
            sidebarOpen ? 'text-white/85' : 'text-white/50 hover:text-white'
          }`}
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <div className="glass-pill flex h-9 items-center rounded-full px-1">
          <button
            type="button"
            disabled={!canGoBack}
            onClick={goBack}
            title="Back (Alt+Left)"
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
              canGoBack
                ? 'text-white/75 hover:bg-white/10 hover:text-white'
                : 'text-white/25 cursor-not-allowed'
            }`}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="h-3.5 w-px bg-white/10" />
          <button
            type="button"
            disabled={!canGoForward}
            onClick={goForward}
            title="Forward (Alt+Right)"
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
              canGoForward
                ? 'text-white/75 hover:bg-white/10 hover:text-white'
                : 'text-white/25 cursor-not-allowed'
            }`}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setActiveView('home')}
          title="Home"
          className={`glass-pill flex h-9 w-9 items-center justify-center rounded-full transition-all ${
            activeView === 'home'
              ? 'bg-white/[0.16] text-white border-white/25'
              : 'text-white/75 hover:text-white'
          }`}
        >
          <Home className="h-4 w-4" />
        </button>

        {/* Floating Search Pill */}
        <button
          type="button"
          onClick={() => setQuickSearchOpen(true)}
          className="glass-pill group flex h-9 w-[280px] sm:w-[360px] lg:w-[440px] items-center gap-2.5 rounded-full px-4 text-left text-[13px] text-white/55 hover:text-white/85"
        >
          <Search className="h-4 w-4 shrink-0 text-white/50 group-hover:text-white/80" />
          <span className="truncate">
            Search songs, artists, podcasts or paste a link
          </span>
        </button>
      </div>

      {/* Draggable Spacer */}
      <div data-tauri-drag-region className="flex-1 h-full" />

      {/* Right: YouTube Sign-In + Profile Pill + Floating Window Controls Capsule */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() =>
            ytmStatus?.connected ? setActiveView('settings') : void loginYtm()
          }
          title={
            ytmStatus?.connected
              ? `YouTube connected (${ytmStatus.account_name || 'Google'})`
              : 'Sign in with YouTube to unlock VPN playback'
          }
          className={`glass-pill flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-semibold transition-colors ${
            ytmStatus?.connected
              ? 'text-emerald-300 border-emerald-400/30'
              : 'text-white/85 hover:text-white'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              ytmStatus?.connected ? 'bg-emerald-400' : 'bg-rose-500'
            }`}
          />
          <span>{ytmStatus?.connected ? 'YT' : 'Sign in YT'}</span>
        </button>

        {onToggleRightPanel && (
          <button
            type="button"
            onClick={onToggleRightPanel}
            title={rightOpen ? 'Close Queue / Lyrics / Details Panel' : 'Open Queue / Lyrics / Details Panel'}
            className={`glass-pill flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              rightOpen
                ? 'bg-white/[0.16] text-white border-white/25'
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
          className="glass-pill flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:text-white"
        >
          <User className="h-4 w-4" />
        </button>

        <div className="glass-pill flex h-8 items-center rounded-full px-1">
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimize"
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/10 hover:text-white transition-colors"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleMaximize()}
            aria-label={maximized ? 'Restore' : 'Maximize'}
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/10 hover:text-white transition-colors"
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
            className="flex h-6 w-7 items-center justify-center rounded-full text-white/65 hover:bg-rose-500/80 hover:text-white transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
