import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { APPLE_EASE } from '../lib/motion';
import {
  Check,
  CheckCircle2,
  Chrome,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  LogIn,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';

export const BrowserConnectModal: React.FC = () => {
  const open = usePlayerStore((s) => s.browserConnectOpen);
  const spotifyStatus = usePlayerStore((s) => s.spotifyStatus);
  const ytmStatus = usePlayerStore((s) => s.ytmStatus);
  const extensionPath = usePlayerStore((s) => s.extensionPath);
  const isSyncingAccounts = usePlayerStore((s) => s.isSyncingAccounts);

  const closeBrowserConnectModal = usePlayerStore((s) => s.closeBrowserConnectModal);
  const launchBrowserConnect = usePlayerStore((s) => s.launchBrowserConnect);
  const openExtensionFolder = usePlayerStore((s) => s.openExtensionFolder);
  const loginSpotify = usePlayerStore((s) => s.loginSpotify);
  const loginYtm = usePlayerStore((s) => s.loginYtm);
  const syncAllAccounts = usePlayerStore((s) => s.syncAllAccounts);
  const showToast = usePlayerStore((s) => s.showToast);

  const [launching, setLaunching] = useState(false);
  const [launchingGoogle, setLaunchingGoogle] = useState(false);
  const [copied, setCopied] = useState(false);


  const handleOpenChrome = async () => {
    setLaunching(true);
    try {
      await launchBrowserConnect();
    } finally {
      setLaunching(false);
    }
  };

  const handleGoogleSystemBrowserLogin = async () => {
    setLaunchingGoogle(true);
    try {
      await api.openGoogleSystemBrowserLogin();
      showToast('Opened Google sign-in in your system browser', 'info');
    } catch (err) {
      showToast(
        `Could not open system browser login: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setLaunchingGoogle(false);
    }
  };

  const handleCopyPath = async () => {
    if (!extensionPath) return;
    try {
      await navigator.clipboard.writeText(extensionPath);
      setCopied(true);
      showToast('Copied extension folder path', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('Could not copy path to clipboard', 'error');
    }
  };

  const bothConnected = Boolean(spotifyStatus?.connected && ytmStatus?.connected);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          onClick={closeBrowserConnectModal}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: APPLE_EASE }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="glass-modal w-full max-w-xl rounded-3xl p-6 space-y-5"
          >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/20 shadow-lg"
              style={{
                background:
                  'linear-gradient(135deg, var(--aether-accent), var(--aether-secondary))',
              }}
            >
              <Chrome className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold tracking-tight text-white">
                Connect Your Music Accounts
              </h2>
              <p className="text-xs text-white/60">
                Use your already signed-in Chrome Google & Spotify sessions — no re-typing passwords!
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeBrowserConnectModal}
            className="rounded-full p-1.5 text-white/55 hover:bg-white/10 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Connection Status Pills */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div
            className={`flex items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              spotifyStatus?.connected
                ? 'border-emerald-400/40 bg-emerald-500/15'
                : 'border-white/10 bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  spotifyStatus?.connected
                    ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.95)]'
                    : 'bg-emerald-400/35'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">Spotify</div>
                <div className="truncate text-[11px] text-white/65">
                  {spotifyStatus?.connected
                    ? `Connected as ${spotifyStatus.display_name || 'User'}`
                    : 'Not connected'}
                </div>
              </div>
            </div>
            {spotifyStatus?.connected && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            )}
          </div>

          <div
            className={`flex items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              ytmStatus?.connected
                ? 'border-rose-400/40 bg-rose-500/15'
                : 'border-white/10 bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  ytmStatus?.connected
                    ? 'bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.95)]'
                    : 'bg-rose-400/35'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">
                  YouTube Music (Google)
                </div>
                <div className="truncate text-[11px] text-white/65">
                  {ytmStatus?.connected
                    ? `Connected as ${ytmStatus.account_name || 'Google'}`
                    : 'Not connected'}
                </div>
              </div>
            </div>
            {ytmStatus?.connected && (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            )}
          </div>
        </div>

        {/* Option 1: Recommended Chrome Browser Connect */}
        <div className="rounded-2xl border border-white/14 bg-white/[0.05] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--aether-accent)]/25 border border-[var(--aether-accent)]/45 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                <Sparkles className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                Recommended
              </span>
              <span className="text-sm font-bold text-white">
                Connect via Google Chrome
              </span>
            </div>
          </div>

          <p className="text-xs text-white/65 leading-relaxed">
            Instantly link your existing Chrome <strong>Spotify</strong> and{' '}
            <strong>Google / YouTube Music</strong> accounts with 1 click via the local Aether Connect page. Updates live here as soon as each account connects!
          </p>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={launchingGoogle}
              onClick={() => void handleGoogleSystemBrowserLogin()}
              className="accent-glow-btn flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Sign in with Google (System Browser)</span>
            </button>

            <button
              type="button"
              disabled={launching}
              onClick={() => void handleOpenChrome()}
              className="glass-pill flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white/90 hover:text-white disabled:opacity-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Chrome Connect Page</span>
            </button>

            <button
              type="button"
              onClick={() => void openExtensionFolder()}
              className="glass-pill flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-white/85 hover:text-white"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
              <span>Open Extension Folder</span>
            </button>

            {(spotifyStatus?.connected || ytmStatus?.connected) && (
              <button
                type="button"
                disabled={isSyncingAccounts}
                onClick={() => void syncAllAccounts()}
                className="glass-pill flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-white/85 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncingAccounts ? 'animate-spin' : ''}`}
                />
                <span>Sync</span>
              </button>
            )}
          </div>

          {/* Extension Path Copy Strip (when returned by openBrowserConnect) */}
          {extensionPath && (
            <div className="rounded-xl border border-white/10 bg-black/35 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[10.5px] text-white/55">
                <span>
                  1-time setup: open <code className="text-white/80">chrome://extensions</code> → enable Developer Mode → Load Unpacked:
                </span>
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[11px] text-white/85 font-mono">
                  {extensionPath}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyPath()}
                  className="glass-pill flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white/85 hover:text-white"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy Path
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Option 2: Built-in App Login Window Alternative */}
        <div className="rounded-2xl border border-white/[0.09] bg-black/25 p-4 space-y-3">
          <div>
            <div className="text-xs font-bold text-white/85">
              Quick Alternative — Built-in App Login Window
            </div>
            <p className="text-[11px] text-white/50 mt-0.5">
              Prefer signing in directly inside Aether without Chrome? Launch a dedicated login window below:
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                void loginSpotify();
                closeBrowserConnectModal();
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/15 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/30 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Spotify In-App Login</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void loginYtm();
                closeBrowserConnectModal();
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 py-2 text-xs font-bold text-rose-100 hover:bg-rose-500/30 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Google In-App Login</span>
            </button>
          </div>
        </div>

        {bothConnected && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={closeBrowserConnectModal}
              className="accent-glow-btn rounded-full px-6 py-2 text-xs font-bold text-white"
            >
              Done — Start Listening
            </button>
          </div>
        )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
