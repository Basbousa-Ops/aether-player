import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AlertCircle, CheckCircle2, FileCode2, Info, X } from 'lucide-react';
import { OVERGLOW_EASE } from './lib/motion';
import { api, isTauriEnv } from './lib/tauri';
import { applyDocumentLanguage } from './lib/i18n';
import { audioEngine } from './lib/audioEngine';
import { beginPanelTransition, powerManager } from './lib/powerManager';
import { initGlobalScrollFade } from './lib/scrollFade';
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
import { TrackRadioView } from './components/TrackRadioView';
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
import { SpotifyPairModal } from './components/SpotifyPairModal';
import { YtmPairModal } from './components/YtmPairModal';
import { TrackCreditsModal } from './components/TrackCreditsModal';
import { ArtworkLightbox } from './components/ArtworkLightbox';
import { MiniplayerApp } from './components/MiniplayerApp';
import { MobileBottomNav } from './components/MobileBottomNav';
import { MobileMiniPlayer } from './components/MobileMiniPlayer';
import { MobileNowPlayingSheet } from './components/MobileNowPlayingSheet';
import { useIsMobile } from './hooks/useIsMobile';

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

  const isMobile = useIsMobile();
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [cssDropActive, setCssDropActive] = useState(false);
  const dragDepthRef = useRef(0);

  const rawSidebarWidth = dragWidth ?? sidebarWidth;
  const effectiveSidebarWidth = libraryCoversOnly ? Math.min(rawSidebarWidth, 72) : rawSidebarWidth;

  const [sidebarHidden, setSidebarHidden] = useState(!sidebarOpen);
  const sidebarHideTimerRef = useRef<number | null>(null);

  const [rightPanelMounted, setRightPanelMounted] = useState(rightOpen);
  const rightMountedRef = useRef(rightOpen);
  const [rightActive, setRightActive] = useState(rightOpen);
  const [rightHidden, setRightHidden] = useState(!rightOpen);
  const rightHideTimerRef = useRef<number | null>(null);

  const prevPanelDepsRef = useRef({
    sidebarOpen,
    rightOpen,
    effectiveSidebarWidth,
  });

  useEffect(() => {
    const prev = prevPanelDepsRef.current;
    if (
      prev.sidebarOpen === sidebarOpen &&
      prev.rightOpen === rightOpen &&
      prev.effectiveSidebarWidth === effectiveSidebarWidth
    ) {
      return;
    }
    prevPanelDepsRef.current = {
      sidebarOpen,
      rightOpen,
      effectiveSidebarWidth,
    };
    beginPanelTransition(reduceMotion ? 0 : 300);
  }, [sidebarOpen, rightOpen, effectiveSidebarWidth, reduceMotion]);

  useEffect(() => {
    if (sidebarHideTimerRef.current !== null) {
      window.clearTimeout(sidebarHideTimerRef.current);
      sidebarHideTimerRef.current = null;
    }
    if (sidebarOpen) {
      setSidebarHidden(false);
    } else if (reduceMotion) {
      setSidebarHidden(true);
    } else {
      sidebarHideTimerRef.current = window.setTimeout(() => {
        sidebarHideTimerRef.current = null;
        setSidebarHidden(true);
      }, 290);
    }
  }, [sidebarOpen, reduceMotion]);

  useEffect(() => {
    if (rightHideTimerRef.current !== null) {
      window.clearTimeout(rightHideTimerRef.current);
      rightHideTimerRef.current = null;
    }
    if (rightOpen) {
      setRightHidden(false);
      if (!rightMountedRef.current) {
        rightMountedRef.current = true;
        setRightPanelMounted(true);
        if (reduceMotion) {
          setRightActive(true);
        } else {
          let raf2 = 0;
          const raf1 = window.requestAnimationFrame(() => {
            raf2 = window.requestAnimationFrame(() => {
              setRightActive(true);
            });
          });
          return () => {
            window.cancelAnimationFrame(raf1);
            if (raf2) window.cancelAnimationFrame(raf2);
          };
        }
      } else {
        setRightActive(true);
      }
    } else {
      setRightActive(false);
      if (reduceMotion) {
        setRightHidden(true);
      } else {
        rightHideTimerRef.current = window.setTimeout(() => {
          rightHideTimerRef.current = null;
          setRightHidden(true);
        }, 290);
      }
    }
  }, [rightOpen, reduceMotion]);

  useEffect(() => {
    return () => {
      if (sidebarHideTimerRef.current !== null) {
        window.clearTimeout(sidebarHideTimerRef.current);
        sidebarHideTimerRef.current = null;
      }
      if (rightHideTimerRef.current !== null) {
        window.clearTimeout(rightHideTimerRef.current);
        rightHideTimerRef.current = null;
      }
    };
  }, []);

  const handleToggleCompact = useCallback(() => {
    const curWidth = usePlayerStore.getState().sidebarWidth;
    setSidebarWidth(curWidth <= 80 ? 280 : 72);
  }, [setSidebarWidth]);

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

  // Background auto-sync every 15 minutes and on window focus (after 10m stale or 15s startup grace)
  useEffect(() => {
    const startupGraceUntil = Date.now() + 15_000;
    const hasConnectedAccount = (st: ReturnType<typeof usePlayerStore.getState>) =>
      Boolean(
        st.spotifyStatus?.connected ||
          st.ytmStatus?.connected ||
          st.soundcloudStatus?.connected
      );

    const intervalId = window.setInterval(() => {
      if (powerManager.isSleeping()) return;
      const st = usePlayerStore.getState();
      if (!st.initialized || !hasConnectedAccount(st)) return;
      void st.syncAllAccounts(true);
    }, 15 * 60 * 1000);

    const onFocus = () => {
      if (powerManager.isSleeping()) return;
      const st = usePlayerStore.getState();
      if (!st.initialized || !hasConnectedAccount(st)) return;
      const now = Date.now();
      const isStale =
        st.lastSyncedAt !== null
          ? now - st.lastSyncedAt > 10 * 60 * 1000
          : now > startupGraceUntil;
      if (isStale) {
        void st.syncAllAccounts(true);
      }
    };

    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Accept hardware mouse Back / Forward side buttons (XButton1 = 3, XButton2 = 4)
  // and BrowserBack / BrowserForward app-command keys for in-app view navigation.
  useEffect(() => {
    let lastNavAt = 0;

    const triggerNav = (dir: 'back' | 'forward') => {
      const now = performance.now();
      if (now - lastNavAt < 80) return;
      lastNavAt = now;

      const st = usePlayerStore.getState();
      if (dir === 'back') {
        if (st.cinemaOpen) {
          st.setCinemaOpen(false);
        } else {
          st.goBack();
        }
      } else if (!st.cinemaOpen) {
        st.goForward();
      }
    };

    const onMouseDownOrAux = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        e.stopPropagation();
        triggerNav('back');
      } else if (e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
        triggerNav('forward');
      }
    };

    const onBrowserNavKey = (e: KeyboardEvent) => {
      if (e.key === 'BrowserBack') {
        e.preventDefault();
        e.stopPropagation();
        triggerNav('back');
      } else if (e.key === 'BrowserForward') {
        e.preventDefault();
        e.stopPropagation();
        triggerNav('forward');
      }
    };

    window.addEventListener('mousedown', onMouseDownOrAux, true);
    window.addEventListener('auxclick', onMouseDownOrAux, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('keydown', onBrowserNavKey, true);
    return () => {
      window.removeEventListener('mousedown', onMouseDownOrAux, true);
      window.removeEventListener('auxclick', onMouseDownOrAux, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('keydown', onBrowserNavKey, true);
    };
  }, []);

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
      case 'radio':
        return <TrackRadioView />;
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
    <div className="aether-visual-shell relative flex h-full w-full flex-col overflow-hidden bg-transparent text-[var(--text)]">
      {/* Live Fluid Overglow Background */}
      <AmbientBackground />

      {isMobile ? (
        <div className="relative z-10 flex flex-1 min-h-0 min-w-0 flex-col overflow-hidden safe-area-top safe-area-x">
          <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden px-2 pt-2">
            <AnimatePresence mode="wait" initial={false}>
              <motion.main
                key={activeView}
                initial={{ opacity: 0 }}
                animate={{
                  opacity: 1,
                  transition: reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.18, ease: OVERGLOW_EASE },
                }}
                exit={{
                  opacity: 0,
                  transition: reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.12, ease: OVERGLOW_EASE },
                }}
                className="flex-1 min-w-0 overflow-hidden rounded-2xl"
              >
                {renderView()}
              </motion.main>
            </AnimatePresence>
          </div>

          <MobileMiniPlayer onOpenSheet={() => setMobileSheetOpen(true)} />
          <MobileBottomNav />
          <MobileNowPlayingSheet
            open={mobileSheetOpen}
            onClose={() => setMobileSheetOpen(false)}
          />
        </div>
      ) : (
      /* Main Split Workspace: Full-height Resizable Sidebar + Right Column (TitleBar + [Main, RightPanel] + PlayerBar) */
      <div className="relative z-10 flex flex-1 min-h-0 min-w-0 overflow-hidden p-[var(--gap,12px)]">
        <div
          aria-hidden={!sidebarOpen}
          style={{
            width: sidebarOpen ? effectiveSidebarWidth : 0,
            marginRight: sidebarOpen ? 12 : 0,
            visibility: sidebarHidden ? 'hidden' : 'visible',
            pointerEvents: sidebarHidden ? 'none' : 'auto',
            transition: reduceMotion ? 'none' : undefined,
          }}
          className="aether-left-slot relative flex min-h-0 shrink-0 overflow-hidden"
        >
          <div
            style={{
              width: effectiveSidebarWidth,
              transform: sidebarOpen
                ? 'translate3d(0, 0, 0)'
                : 'translate3d(-24px, 0, 0)',
              opacity: sidebarOpen ? 1 : 0,
              transition: reduceMotion ? 'none' : undefined,
            }}
            className="aether-panel-gpu flex h-full min-h-0 overflow-hidden rounded-[var(--radius,26px)]"
          >
            <Sidebar
              width={effectiveSidebarWidth}
              compact={effectiveSidebarWidth <= 80}
              isResizing={false}
              onToggleCompact={handleToggleCompact}
            />
          </div>
        </div>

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
                className="flex-1 min-w-0 overflow-hidden rounded-[var(--radius,26px)]"
              >
                {renderView()}
              </motion.main>
            </AnimatePresence>
            {rightPanelMounted && (
              <div
                aria-hidden={!rightOpen}
                data-open={rightActive ? 'true' : 'false'}
                style={{
                  visibility: rightHidden ? 'hidden' : 'visible',
                  pointerEvents: rightHidden ? 'none' : 'auto',
                  transition: reduceMotion ? 'none' : undefined,
                }}
                className="aether-right-slot flex h-full min-h-0 shrink-0 overflow-hidden"
              >
                <div
                  style={{
                    transform: rightActive
                      ? 'translate3d(0, 0, 0)'
                      : 'translate3d(24px, 0, 0)',
                    opacity: rightActive ? 1 : 0,
                    transition: reduceMotion ? 'none' : undefined,
                  }}
                  className="aether-panel-gpu flex h-full w-[280px] xl:w-[320px] min-h-0 shrink-0 overflow-hidden"
                >
                  <RightPanel open={rightOpen} />
                </div>
              </div>
            )}
          </div>

          <PlayerBar />
        </div>
      </div>
      )}

      {/* Overlays & Modals */}
      <QueueDrawer />
      <EqualizerModal />
      <QuickSearchModal />
      <SwapSourceModal />
      <SpotifyPairModal />
      <YtmPairModal />
      <TrackCreditsModal />
      <CinemaMode />
      <ArtworkLightbox />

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

  useEffect(() => initGlobalScrollFade(), []);

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'never'}>
      {isMiniplayer ? <MiniplayerApp /> : <MainDesktopApp />}
    </MotionConfig>
  );
}

export default App;
