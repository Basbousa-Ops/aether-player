import React, { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { api, isTauriEnv } from './lib/tauri';
import { usePlayerStore } from './store/playerStore';
import { AmbientBackground } from './components/AmbientBackground';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { RightPanel, type RightPanelTab } from './components/RightPanel';
import { PlayerBar } from './components/PlayerBar';
import { HomeView } from './components/HomeView';
import { SearchView } from './components/SearchView';
import { LyricsView } from './components/LyricsView';
import { LibraryView } from './components/LibraryView';
import { LocalFilesView } from './components/LocalFilesView';
import { ArtistView } from './components/ArtistView';
import { StatsView } from './components/StatsView';
import { SettingsView } from './components/SettingsView';
import { ThemesView } from './components/ThemesView';
import { RecentsView } from './components/RecentsView';
import { CinemaMode } from './components/CinemaMode';
import { EqualizerModal } from './components/EqualizerModal';
import { QuickSearchModal } from './components/QuickSearchModal';
import { QueueDrawer } from './components/QueueDrawer';
import { SwapSourceModal } from './components/SwapSourceModal';
import { MiniplayerApp } from './components/MiniplayerApp';

const MainDesktopApp: React.FC = () => {
  const init = usePlayerStore((s) => s.init);
  const activeView = usePlayerStore((s) => s.activeView);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const toastMessage = usePlayerStore((s) => s.toastMessage);
  const toastType = usePlayerStore((s) => s.toastType);
  const clearToast = usePlayerStore((s) => s.clearToast);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem('aether_sidebar_w'));
    return Number.isFinite(saved) && saved >= 64 ? saved : 244;
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const [rightTab, setRightTab] = useState<RightPanelTab>('lyrics');

  // Mouse-following specular glass lighting across all .glass-* surfaces
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const glass = target.closest('.glass-panel, .glass-pill, .glass-card, .glass-dock') as HTMLElement | null;
      if (!glass) return;
      const r = glass.getBoundingClientRect();
      glass.style.setProperty('--mx', `${(e.clientX - r.left).toFixed(1)}px`);
      glass.style.setProperty('--my', `${(e.clientY - r.top).toFixed(1)}px`);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  // Drag-to-resize sidebar (snaps to 68px covers-only rail when dragged narrow!)
  useEffect(() => {
    if (!isResizingSidebar) return;
    const onMove = (e: PointerEvent) => {
      const raw = e.clientX - 12;
      const next = raw < 135 ? 68 : Math.min(360, Math.max(195, raw));
      setSidebarWidth(next);
    };
    const onUp = () => {
      setIsResizingSidebar(false);
      localStorage.setItem('aether_sidebar_w', String(sidebarWidth));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isResizingSidebar, sidebarWidth]);

  useEffect(() => {
    if (isTauriEnv()) {
      void getCurrentWindow().show().catch(() => {});
    }
    void init();
  }, [init]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    void api.setTaskbarPlaying(isPlaying).catch(() => {});
  }, [isPlaying]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    const unsubs: Array<() => void> = [];
    void Promise.all([
      listen('aether://media-prev', () => {
        void usePlayerStore.getState().prevTrack();
      }),
      listen('aether://media-toggle', () => {
        void usePlayerStore.getState().togglePlay();
      }),
      listen('aether://media-next', () => {
        void usePlayerStore.getState().nextTrack();
      }),
    ]).then((fns) => {
      unsubs.push(...fns);
    });
    return () => {
      for (const fn of unsubs) fn();
    };
  }, []);

  const renderView = () => {
    switch (activeView) {
      case 'home':
        return <HomeView />;
      case 'search':
        return <SearchView />;
      case 'lyrics':
        return <LyricsView />;
      case 'liked':
        return <LibraryView mode="liked" />;
      case 'local':
        return <LocalFilesView />;
      case 'library':
      case 'playlist':
        return <LibraryView mode="library" />;
      case 'artist':
        return <ArtistView />;
      case 'recents':
        return <RecentsView />;
      case 'themes':
        return <ThemesView />;
      case 'stats':
        return <StatsView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#14111b] text-white">
      {/* Live Fluid Overglow Background */}
      <AmbientBackground />

      {/* Main Split Workspace: Full-height Resizable Sidebar + Main Canvas with Floating Capsule Dock */}
      <div className="relative z-10 flex flex-1 min-h-0 overflow-hidden p-3">
        {sidebarOpen && (
          <>
            <Sidebar width={sidebarWidth} compact={sidebarWidth <= 80} />
            {/* Draggable Resize Handle */}
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={(e) => {
                e.preventDefault();
                setIsResizingSidebar(true);
              }}
              onDoubleClick={() => {
                const next = sidebarWidth <= 80 ? 244 : 68;
                setSidebarWidth(next);
                localStorage.setItem('aether_sidebar_w', String(next));
              }}
              title="Drag to resize sidebar (double-click for compact rail)"
              className={`group relative mx-1 flex w-2 shrink-0 cursor-col-resize items-center justify-center ${
                isResizingSidebar ? 'opacity-100' : 'opacity-0 hover:opacity-100'
              } transition-opacity`}
            >
              <div className="h-16 w-1 rounded-full bg-white/30 group-hover:bg-[var(--aether-accent)] transition-colors" />
            </div>
          </>
        )}

        {/* Right Side: Top Floating Pills + Scrollable Main Content + Floating Capsule Player Dock */}
        <div className="relative flex flex-1 min-w-0 flex-col overflow-hidden">
          <TitleBar
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((v) => !v)}
            rightOpen={rightOpen}
            onToggleRightPanel={() => setRightOpen((v) => !v)}
          />
          <div className="relative flex flex-1 min-h-0 gap-3 overflow-hidden">
            <main
              key={activeView}
              className="animate-view-enter flex-1 min-w-0 overflow-hidden pb-[92px]"
            >
              {renderView()}
            </main>
            <RightPanel
              open={rightOpen}
              tab={rightTab}
              onTabChange={setRightTab}
              onClose={() => setRightOpen(false)}
            />
          </div>

          {/* Floating Capsule Player Dock — ONLY under the main area, never under the sidebar! */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30">
            <div className="pointer-events-auto">
              <PlayerBar />
            </div>
          </div>
        </div>
      </div>

      {/* Overlays & Modals */}
      <QueueDrawer />
      <EqualizerModal />
      <QuickSearchModal />
      <SwapSourceModal />
      <CinemaMode />

      {/* Floating Glass Toast Notification */}
      {toastMessage && (
        <div className="pointer-events-auto fixed right-5 top-15 z-[60] max-w-sm animate-fade-up">
          <div className="glass-modal flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-xs font-medium text-white shadow-2xl">
            {toastType === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : toastType === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-[var(--aether-secondary)]" />
            )}
            <span className="flex-1 leading-snug">{toastMessage}</span>
            <button
              type="button"
              onClick={clearToast}
              className="rounded-full p-0.5 text-white/45 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export function App() {
  const isMiniplayer =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('window') === 'miniplayer';

  if (isMiniplayer) {
    return <MiniplayerApp />;
  }

  return <MainDesktopApp />;
}

export default App;
