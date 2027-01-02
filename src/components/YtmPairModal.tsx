import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
  AlertCircle,
} from 'lucide-react';
import { OVERGLOW_EASE } from '../lib/motion';
import { api } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';
import type { YtmDeviceAuthSession } from '../types/aether';

type PairPhase = 'loading' | 'waiting' | 'authorized' | 'expired' | 'denied' | 'error';

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const YtmPairModal: React.FC = () => {
  const open = usePlayerStore((s) => s.ytmPairModalOpen);
  const setOpen = usePlayerStore((s) => s.setYtmPairModalOpen);
  const reduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);

  const [phase, setPhase] = useState<PairPhase>('loading');
  const [session, setSession] = useState<YtmDeviceAuthSession | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const pollTimeoutRef = useRef<number | null>(null);
  const countdownRef = useRef<number | null>(null);
  const copiedTimeoutRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const sessionRef = useRef<YtmDeviceAuthSession | null>(null);
  const authorizedRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (pollTimeoutRef.current !== null) {
      window.clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
    if (countdownRef.current !== null) {
      window.clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    cancelledRef.current = true;
    clearTimers();
    if (!authorizedRef.current) {
      void api.ytmDevicePairCancel(sessionRef.current?.device_code).catch(() => {});
    }
    setOpen(false);
  }, [clearTimers, setOpen]);

  useEffect(() => {
    if (!open) {
      cancelledRef.current = true;
      clearTimers();
      return;
    }

    cancelledRef.current = false;
    authorizedRef.current = false;
    sessionRef.current = null;
    clearTimers();
    setPhase('loading');
    setSession(null);
    setErrorMsg(null);
    setCopied(false);

    let activeIntervalSec = 5;

    const schedulePoll = (deviceCode: string, delaySec: number) => {
      if (cancelledRef.current) return;
      pollTimeoutRef.current = window.setTimeout(async () => {
        if (cancelledRef.current) return;
        try {
          const res = await api.ytmDevicePairPoll(deviceCode);
          if (cancelledRef.current) return;

          if (res.status === 'authorized') {
            authorizedRef.current = true;
            clearTimers();
            setPhase('authorized');
            const st = usePlayerStore.getState();
            st.showToast(
              res.auth?.account_name
                ? `Connected YouTube Music as ${res.auth.account_name}`
                : 'Connected to YouTube Music!',
              'success'
            );
            void Promise.allSettled([
              st.refreshYtmStatus(),
              st.syncYtmLibrary(),
            ]);
            window.setTimeout(() => {
              if (!cancelledRef.current) {
                setOpen(false);
              }
            }, 550);
            return;
          }

          if (res.status === 'slow_down') {
            activeIntervalSec += 5;
            schedulePoll(deviceCode, activeIntervalSec);
            return;
          }

          if (res.status === 'expired') {
            clearTimers();
            setPhase('expired');
            setErrorMsg(res.error || 'Pairing code expired. Request a new code to continue.');
            return;
          }

          if (res.status === 'denied') {
            clearTimers();
            setPhase('denied');
            setErrorMsg(res.error || 'Authorization was denied in Google.');
            return;
          }

          // status === 'pending'
          schedulePoll(deviceCode, activeIntervalSec);
        } catch (err) {
          if (cancelledRef.current) return;
          // Transient poll error: back off slightly and keep waiting unless cancelled
          schedulePoll(deviceCode, Math.min(activeIntervalSec + 2, 15));
          void err;
        }
      }, Math.max(1, delaySec) * 1000);
    };

    void api
      .ytmDevicePairStart()
      .then((sess) => {
        if (cancelledRef.current) return;
        sessionRef.current = sess;
        setSession(sess);
        let remaining = Math.max(0, Math.floor(sess.expires_in));
        setRemainingSec(remaining);
        setPhase('waiting');
        activeIntervalSec = Math.max(2, sess.interval || 5);

        countdownRef.current = window.setInterval(() => {
          if (cancelledRef.current) return;
          remaining -= 1;
          if (remaining <= 0) {
            cancelledRef.current = true;
            clearTimers();
            setRemainingSec(0);
            setPhase('expired');
            setErrorMsg('Pairing code expired. Request a new code to continue.');
            void api.ytmDevicePairCancel(sess.device_code).catch(() => {});
            return;
          }
          setRemainingSec(remaining);
        }, 1000);

        schedulePoll(sess.device_code, activeIntervalSec);
      })
      .catch((err) => {
        if (cancelledRef.current) return;
        setPhase('error');
        setErrorMsg(
          err instanceof Error
            ? err.message
            : typeof err === 'string'
              ? err
              : 'Failed to start YouTube Music pairing'
        );
      });

    return () => {
      cancelledRef.current = true;
      clearTimers();
    };
  }, [open, attempt, clearTimers, setOpen]);

  useEffect(() => {
    return () => {
      if (copiedTimeoutRef.current !== null) {
        window.clearTimeout(copiedTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleClose]);

  const copyCodeToClipboard = async (silent = false) => {
    if (!session?.user_code) return;
    try {
      await navigator.clipboard.writeText(session.user_code);
      setCopied(true);
      if (copiedTimeoutRef.current !== null) {
        window.clearTimeout(copiedTimeoutRef.current);
      }
      copiedTimeoutRef.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      if (!silent) {
        usePlayerStore.getState().showToast('Could not copy code to clipboard', 'error');
      }
    }
  };

  const handleCopyCode = async () => {
    await copyCodeToClipboard(false);
  };

  const handleOpenBrowser = async () => {
    const url = session?.verification_url || 'https://www.google.com/device';
    await copyCodeToClipboard(true);
    try {
      await api.openExternalUrl(url);
    } catch (err) {
      usePlayerStore
        .getState()
        .showToast(
          `Could not open browser: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
    }
  };

  const codeTokens = (session?.user_code || '').split('');

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="ytm-pair-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: OVERGLOW_EASE }}
          onClick={handleClose}
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
        >
          <motion.div
            key="ytm-pair-card"
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.24, ease: OVERGLOW_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="glass-modal relative w-full max-w-md rounded-3xl border border-white/15 p-6 text-white shadow-2xl"
          >
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close YouTube Music pairing modal"
              className="absolute right-4 top-4 rounded-full p-1.5 text-white/55 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FF0033]/20 text-[#FF0033] ring-1 ring-[#FF0033]/35">
                <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
                  <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm0 16.5a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13zm-2-9.65v6.3L15.5 12 10 8.85z" />
                </svg>
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-white">
                  Pair with YouTube Music
                </h2>
                <p className="text-xs text-white/60">
                  Enter this code at google.com/device in your browser
                </p>
              </div>
            </div>

            {phase === 'loading' && (
              <div className="flex flex-col items-center justify-center gap-3 py-10">
                <Loader2 className="h-7 w-7 animate-spin text-[#FF0033]" />
                <p className="text-xs text-white/65">Requesting pairing code…</p>
              </div>
            )}

            {(phase === 'waiting' || phase === 'authorized') && session && (
              <div className="space-y-5">
                <div className="flex items-center justify-center gap-1 py-2">
                  {codeTokens.map((ch, idx) =>
                    ch === '-' ? (
                      <span
                        key={`${idx}-dash`}
                        aria-hidden="true"
                        className="px-0.5 font-mono text-lg font-bold text-white/35"
                      >
                        –
                      </span>
                    ) : (
                      <div
                        key={`${idx}-${ch}`}
                        className="flex h-12 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/[0.08] font-mono text-xl font-bold tracking-wider text-white shadow-inner backdrop-blur-md"
                      >
                        {ch}
                      </div>
                    )
                  )}
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-xs">
                  <div className="flex items-center gap-2 text-white/75">
                    {phase === 'authorized' ? (
                      <>
                        <Check className="h-4 w-4 text-[#FF0033]" />
                        <span className="font-medium text-[#FF0033]">Approved! Syncing…</span>
                      </>
                    ) : (
                      <>
                        <span className="relative flex h-2.5 w-2.5">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#FF0033] opacity-75" />
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#FF0033]" />
                        </span>
                        <span>Waiting for approval…</span>
                      </>
                    )}
                  </div>
                  <span className="font-mono text-white/55">
                    {formatCountdown(remainingSec)}
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="flex flex-1 items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/[0.08] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/[0.14] active:scale-[0.98]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#FF0033]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy code</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenBrowser}
                    className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#FF0033] px-4 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 active:scale-[0.98]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open in browser</span>
                  </button>
                </div>
              </div>
            )}

            {(phase === 'expired' || phase === 'denied' || phase === 'error') && (
              <div className="space-y-4 py-4 text-center">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
                  <AlertCircle className="h-5 w-5" />
                </div>
                <p className="text-xs leading-relaxed text-white/75">
                  {errorMsg || 'YouTube Music pairing could not be completed.'}
                </p>
                <div className="flex items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setAttempt((a) => a + 1)}
                    className="flex items-center gap-2 rounded-2xl bg-[#FF0033] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 active:scale-[0.98]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Try again</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    className="rounded-2xl border border-white/15 bg-white/[0.08] px-4 py-2 text-xs font-medium text-white/80 hover:bg-white/[0.14]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
