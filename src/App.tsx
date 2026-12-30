import React, { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { api, isTauriEnv } from './lib/tauri';
import { usePlayerStore } from './store/playerStore';
import { AmbientBackground } from './components/AmbientBackground';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { PlayerBar } from './components/PlayerBar';
import { HomeView } from './components/HomeView';
import { SearchView } from './components/SearchView';
import { LyricsView } from './components/LyricsView';
import { LibraryView } from './components/LibraryView';
import { ArtistView } from './components/ArtistView';
import { StatsView } from './components/StatsView';
import { SettingsView } from './components/SettingsView';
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
      case 'library':
      case 'playlist':
        return <LibraryView />;
      case 'artist':
        return <ArtistView />;
      case 'stats':
        return <StatsView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#07080f] text-white">
      {/* Live Web Audio FFT Fluid Overglow Background */}
      <AmbientBackground />

      {/* Custom Frameless Glass Titlebar */}
      <TitleBar />

      {/* Main Split Workspace */}
      <div className="relative z-10 flex flex-1 min-h-0 overflow-hidden">
        <Sidebar />
        <main className="glass-panel mx-3 mt-3 mb-2 flex-1 min-w-0 overflow-hidden rounded-2xl">
          {renderView()}
        </main>
      </div>

      {/* Floating Liquid Glass Playback Dock */}
      <PlayerBar />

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
