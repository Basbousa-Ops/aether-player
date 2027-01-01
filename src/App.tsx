import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AlertCircle, CheckCircle2, FileCode2, Info, X } from 'lucide-react';
import { OVERGLOW_EASE } from './lib/motion';
import { api, isTauriEnv } from './lib/tauri';
import { applyDocumentLanguage } from './lib/i18n';
import { audioEngine } from './lib/audioEngine';
import { usePlayerStore } from './store/playerStore';
import { AmbientBackground } from './components/AmbientBackground';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { RightPanel } from './components/RightPanel';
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
import { ExpandedPlayer } from './components/ExpandedPlayer';
import { CinemaMode } from './components/CinemaMode';
import { EqualizerModal } from './components/EqualizerModal';
import { QuickSearchModal } from './components/QuickSearchModal';
import { QueueDrawer } from './components/QueueDrawer';
import { SwapSourceModal } from './components/SwapSourceModal';
import { TrackCreditsModal } from './components/TrackCreditsModal';
import { BrowserConnectModal } from './components/BrowserConnectModal';
import { MiniplayerApp } from './components/MiniplayerApp';

const MainDesktopApp: React.FC = () => {
  const init = usePlayerStore((s) => s.init);
  const activeView = usePlayerStore((s) => s.activeView);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const toastMessage = usePlayerStore((s) => s.toastMessage);
  const toastType = usePlayerStore((s) => s.toastType);
  const clearToast = usePlayerStore((s) => s.clearToast);
  const sidebarOpen = usePlayerStore((s) => s.sidebarOpen);
  const sidebarWidth = usePlayerStore((s) => s.sidebarWidth);
  const setSidebarOpen = usePlayerStore((s) => s.setSidebarOpen);
  const setSidebarWidth = usePlayerStore((s) => s.setSidebarWidth);
  const rightOpen = usePlayerStore((s) => s.rightOpen);
  const setRightOpen = usePlayerStore((s) => s.setRightOpen);
  const language = usePlayerStore((s) => s.generalSettings.language);
  const libraryCoversOnly = usePlayerStore((s) => s.appearanceSettings.libraryCoversOnly);
  const reduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const currentTrackId = usePlayerStore((s) => s.currentTrack?.id ?? null);
  const trackAnalysis = usePlayerStore((s) => s.trackAnalysis);

  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [cssDropActive, setCssDropActive] = useState(false);
  const dragDepthRef = useRef(0);

  const rawSidebarWidth = dragWidth ?? sidebarWidth;
  const effectiveSidebarWidth = libraryCoversOnly ? Math.min(rawSidebarWidth, 72) : rawSidebarWidth;
  const sidebarTransition = isResizingSidebar || reduceMotion
    ? { duration: 0 }
    : { duration: 0.36, ease: OVERGLOW_EASE };
  const rightPanelTransition = reduceMotion
    ? { duration: 0 }
    : { duration: 0.36, ease: OVERGLOW_EASE };

  // Window-level .css Overglow theme drag-and-drop importer
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Boolean(e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files'));

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setCssDropActive(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0 || e.relatedTarget === null) {
        dragDepthRef.current = 0;
        setCssDropActive(false);
      }
    };

    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setCssDropActive(false);
      if (!hasFiles(e)) return;
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      if (!file.name.toLowerCase().endsWith('.css') && file.type !== 'text/css') {
        usePlayerStore
          .getState()
          .showToast('Please drop a .css Overglow theme file', 'error');
        return;
      }
      void file.text().then((cssText) => {
        usePlayerStore
          .getState()
          .importThemeCss(cssText, file.name.replace(/\.css$/i, ''));
      });
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // Drag-to-resize sidebar (snaps to 72px covers-only rail when dragged narrow!)
  useEffect(() => {
    if (!isResizingSidebar) return;
    let latest = dragWidth ?? sidebarWidth;
    const onMove = (e: PointerEvent) => {
      const raw = e.clientX - 12;
      const next = raw < 135 ? 72 : Math.min(340, Math.max(200, raw));
      latest = next;
      setDragWidth(next);
    };
    const onUp = () => {
      setIsResizingSidebar(false);
      setDragWidth(null);
      setSidebarWidth(latest);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isResizingSidebar, dragWidth, sidebarWidth, setSidebarWidth]);

  useEffect(() => {
    if (isTauriEnv()) {
      void getCurrentWindow().show().catch(() => {});
    }
    void init();
  }, [init]);

  useEffect(() => {
    applyDocumentLanguage(language);
  }, [language]);

  useEffect(() => {
    audioEngine.setCallbacks({
      onTrackAnalysis: (analysis) => {
        usePlayerStore.getState().setTrackAnalysis(analysis);
      },
    });
  }, []);

  useEffect(() => {
    if (!currentTrackId || !isPlaying) return;
    if (trackAnalysis[currentTrackId]) return;
    audioEngine.analyzeCurrentTrack(currentTrackId);
    return () => {
      audioEngine.cancelTrackAnalysis();
    };
  }, [currentTrackId, isPlaying, trackAnalysis]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    void api.setTaskbarPlaying(isPlaying).catch(() => {});
  }, [isPlaying]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    let cancelled = false;
    const unsubs: Array<() => void> = [];
    void Promise.all([
      listen('aether://media-prev', () => {
        const st = usePlayerStore.getState();
        if (!st.keyboardSettings.mediaKeysEnabled) return;
        void st.prevTrack();
      }),
      listen('aether://media-toggle', () => {
        const st = usePlayerStore.getState();
        if (!st.keyboardSettings.mediaKeysEnabled) return;
        void st.togglePlay();
      }),
      listen('aether://media-next', () => {
        const st = usePlayerStore.getState();
        if (!st.keyboardSettings.mediaKeysEnabled) return;
        void st.nextTrack();
      }),
    ]).then((fns) => {
      if (cancelled) {
        for (const fn of fns) fn();
        return;
      }
      unsubs.push(...fns);
    });
    return () => {
      cancelled = true;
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
      case 'expanded':
        return <ExpandedPlayer />;
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Live Fluid Overglow Background */}
      <AmbientBackground />

      {/* Main Split Workspace: Full-height Resizable Sidebar + Right Column (TitleBar + [Main, RightPanel] + PlayerBar) */}
      <div className="relative z-10 flex flex-1 min-h-0 min-w-0 overflow-hidden p-[var(--gap,12px)]">
        <AnimatePresence initial={false}>
          {sidebarOpen && (
            <motion.div
              key="sidebar-shell"
              initial={{ width: 0, marginRight: 0, opacity: 0 }}
              animate={{ width: effectiveSidebarWidth, marginRight: 12, opacity: 1 }}
              exit={{ width: 0, marginRight: 0, opacity: 0 }}
              transition={sidebarTransition}
              style={{ willChange: 'width, opacity' }}
              className="relative flex min-h-0 shrink-0 overflow-hidden"
            >
              <motion.div
                initial={{ x: -12, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: -12, opacity: 0 }}
                transition={sidebarTransition}
                className="flex h-full w-full min-h-0 overflow-hidden rounded-[var(--radius,26px)]"
              >
                <Sidebar
                  width={effectiveSidebarWidth}
                  compact={effectiveSidebarWidth <= 80}
                  isResizing={isResizingSidebar}
                />
              </motion.div>
              {/* Draggable Resize Handle */}
              <div
                role="separator"
                aria-orientation="vertical"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setDragWidth(sidebarWidth);
                  setIsResizingSidebar(true);
                }}
                onDoubleClick={() => {
                  const next = sidebarWidth <= 80 ? 304 : 72;
                  setDragWidth(null);
                  setSidebarWidth(next);
                }}
                title="Drag to resize sidebar (double-click for compact rail)"
                className={`group absolute right-0 inset-y-0 z-20 flex w-2.5 cursor-col-resize items-center justify-center ${
                  isResizingSidebar ? 'opacity-100' : 'opacity-0 hover:opacity-100'
                } transition-opacity`}
              >
                <div className="h-16 w-1 rounded-full bg-white/30 group-hover:bg-[var(--aether-accent)] transition-colors" />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Right Side: Top Floating Pills -> [Main + RightPanel] -> Full-width Floating Capsule PlayerBar */}
        <div className="relative flex flex-1 min-h-0 min-w-0 flex-col gap-[var(--gap,12px)] overflow-visible">
          <TitleBar
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
            rightOpen={rightOpen}
            onToggleRightPanel={() => setRightOpen(!rightOpen)}
          />
          <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.main
                key={activeView}
                initial={reduceMotion ? { opacity: 0 } : activeView === 'home' ? { opacity: 0 } : { opacity: 0, y: 8 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  transition: reduceMotion
                    ? { duration: 0 }
                    : { duration: activeView === 'home' ? 0.2 : 0.26, ease: OVERGLOW_EASE },
                }}
                exit={{
                  opacity: 0,
                  y: reduceMotion ? 0 : -6,
                  transition: reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.16, ease: OVERGLOW_EASE },
                }}
                className="flex-1 min-w-0 overflow-hidden"
              >
                {renderView()}
              </motion.main>
            </AnimatePresence>
            <AnimatePresence initial={false}>
              {rightOpen && (
                <motion.div
                  key="right-panel-shell"
                  initial={{ width: 0, marginLeft: 0, opacity: 0, x: 16 }}
                  animate={{ width: 'auto', marginLeft: 12, opacity: 1, x: 0 }}
                  exit={{ width: 0, marginLeft: 0, opacity: 0, x: 16 }}
                  transition={rightPanelTransition}
                  style={{ willChange: 'width, opacity, transform' }}
                  className="flex h-full min-h-0 shrink-0 overflow-hidden"
                >
                  <RightPanel open />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <PlayerBar />
        </div>
      </div>

      {/* Overlays & Modals */}
      <QueueDrawer />
      <EqualizerModal />
      <QuickSearchModal />
      <SwapSourceModal />
      <TrackCreditsModal />
      <BrowserConnectModal />
      <CinemaMode />

      {/* Drag-and-Drop .css Theme Overlay */}
      <AnimatePresence>
        {cssDropActive && (
          <motion.div
            key="css-drop-overlay"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.24, ease: OVERGLOW_EASE }}
            className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-md"
          >
            <div className="glass-panel flex flex-col items-center gap-3 rounded-3xl border border-[var(--accent)]/60 px-10 py-8 text-center shadow-2xl">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent)]/20 text-[var(--accent)]">
                <FileCode2 className="h-7 w-7" />
              </div>
              <div className="text-lg font-bold text-white">
                Drop .css theme to import
              </div>
              <div className="text-xs text-white/65">
                Applies immediately to Overglow Themes Studio
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Glass Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            key="app-toast"
            initial={{ opacity: 0, y: -8, scale: 0.96, filter: 'blur(2px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -8, scale: 0.96, filter: 'blur(2px)' }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.24, ease: OVERGLOW_EASE }}
            className="pointer-events-auto fixed right-5 top-15 z-[60] max-w-sm"
          >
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
                className="rounded-full p-0.5 text-white/45 hover:bg-white/10 hover:text-white transition-colors active:scale-[0.97]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export function App() {
  const reduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const isMiniplayer =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('window') === 'miniplayer';

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'never'}>
      {isMiniplayer ? <MiniplayerApp /> : <MainDesktopApp />}
    </MotionConfig>
  );
}

export default App;
