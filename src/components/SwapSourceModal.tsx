import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { APPLE_EASE } from '../lib/motion';
import {
  ArrowLeftRight,
  Check,
  Loader2,
  Music,
  Search,
  X,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import { formatTime, getThumbnailUrl } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { Track } from '../types/aether';

export const SwapSourceModal: React.FC = () => {
  const track = usePlayerStore((s) => s.swapSourceTrack);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const swapAudioSource = usePlayerStore((s) => s.swapAudioSource);

  const [candidates, setCandidates] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [customQuery, setCustomQuery] = useState('');
  const [swappingId, setSwappingId] = useState<string | null>(null);

  useEffect(() => {
    if (!track) {
      setCandidates([]);
      setCustomQuery('');
      return;
    }

    setCustomQuery(`${track.title} ${track.artist}`);

    if (!isTauriEnv()) return;
    let cancelled = false;
    setLoading(true);

    void api
      .searchAudioMatches(track)
      .then((res) => {
        if (!cancelled) {
          setCandidates(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCandidates([]);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [track]);


  const scoreCandidate = (cand: Track, target: Track): number => {
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const hasPhrase = (hay: string, phrase: string) =>
      ` ${hay} `.includes(` ${phrase} `);
    const tokenF1 = (a: string, b: string) => {
      const at = new Set(a.split(' ').filter(Boolean));
      const bt = new Set(b.split(' ').filter(Boolean));
      if (at.size === 0 || bt.size === 0) return 0;
      let inter = 0;
      at.forEach((t) => {
        if (bt.has(t)) inter += 1;
      });
      if (inter === 0) return 0;
      const p = inter / bt.size;
      const r = inter / at.size;
      return (2 * p * r) / (p + r);
    };

    let score = 0;
    const tTitle = norm(target.title);
    const cTitle = norm(cand.title);
    if (tTitle && cTitle === tTitle) {
      score += 45;
    } else {
      score += tokenF1(tTitle, cTitle) * 36;
      if (tTitle && (cTitle.includes(tTitle) || tTitle.includes(cTitle))) {
        score += 8;
      }
    }

    const tArtist = norm(target.artist);
    const cArtist = norm(cand.artist.replace(/\s*-\s*topic$/i, ''));
    if (tArtist && cArtist === tArtist) {
      score += 30;
    } else {
      score += tokenF1(tArtist, cArtist) * 24;
      if (tArtist && (cArtist.includes(tArtist) || tArtist.includes(cArtist))) {
        score += 8;
      }
    }

    if (target.duration_ms > 0 && cand.duration_ms > 0) {
      const diffSec = Math.abs(cand.duration_ms - target.duration_ms) / 1000;
      if (diffSec <= 2) score += 25;
      else if (diffSec <= 5) score += 18;
      else if (diffSec <= 10) score += 10;
      else if (diffSec <= 20) score += 3;
      else score -= Math.min(35, (diffSec - 20) * 0.6);
    }

    const variants = [
      'cover',
      'remix',
      'slowed',
      'reverb',
      'sped up',
      'speed up',
      'nightcore',
      'daycore',
      'live',
      'karaoke',
      'instrumental',
      'acoustic',
      '8d',
      'pitched',
      'mashup',
      'tribute',
      'bass boosted',
      'acapella',
      'a cappella',
    ];
    let unmatched = 0;
    for (const v of variants) {
      if (hasPhrase(cTitle, v)) {
        if (hasPhrase(tTitle, v)) score += 10;
        else unmatched += 1;
      }
    }
    if (unmatched > 0) {
      score -= 35 + (unmatched - 1) * 12;
    }
    return score;
  };

  const handleCustomSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customQuery.trim() || !isTauriEnv()) return;
    setLoading(true);
    try {
      const res = await api.ytmSearch(customQuery.trim(), 'all');
      if (track) {
        const ranked = res
          .map((cand, idx) => ({ cand, idx, score: scoreCandidate(cand, track) }))
          .sort((a, b) => b.score - a.score || a.idx - b.idx)
          .map((item) => item.cand);
        setCandidates(ranked);
      } else {
        setCandidates(res);
      }
    } catch {
      setCandidates([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectCandidate = async (candidate: Track) => {
    if (!track) return;
    setSwappingId(candidate.id);
    try {
      await swapAudioSource(track, candidate);
    } finally {
      setSwappingId(null);
    }
  };

  const formatDiff = (candMs: number, origMs: number) => {
    if (!origMs || !candMs) return null;
    const diffSec = Math.round((candMs - origMs) / 1000);
    if (Math.abs(diffSec) <= 2) {
      return (
        <span className="rounded-full bg-emerald-500/20 border border-emerald-400/35 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
          Exact duration
        </span>
      );
    }
    const sign = diffSec > 0 ? '+' : '';
    return (
      <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-white/65">
        {sign}
        {diffSec}s
      </span>
    );
  };

  return (
    <AnimatePresence>
      {track && (
        <motion.div
          onClick={() => setSwapSourceTrack(null)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: APPLE_EASE }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="glass-modal flex max-h-[82%] w-full max-w-xl flex-col rounded-3xl overflow-hidden"
          >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[var(--aether-secondary)]">
              <ArrowLeftRight className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white">Swap Audio Source</h2>
              <p className="truncate text-xs text-white/55">
                {track.title} — {track.artist} ({formatTime(track.duration_ms)})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSwapSourceTrack(null)}
            className="rounded-full p-1.5 text-white/55 hover:bg-white/10 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Refine Search Bar */}
        <form
          onSubmit={(e) => void handleCustomSearch(e)}
          className="flex items-center gap-2 border-b border-white/[0.07] px-6 py-3"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/45" />
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder="Refine YouTube Music search…"
              className="glass-input w-full rounded-xl py-2 pl-9 pr-3 text-xs text-white placeholder:text-white/35"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="glass-pill rounded-xl px-4 py-2 text-xs font-semibold text-white/85 hover:text-white"
          >
            Search
          </button>
        </form>

        {/* Candidate Matches List */}
        <div className="aether-scroll flex-1 overflow-y-auto p-4 space-y-2">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-white/55">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--aether-secondary)]" />
              <span className="text-xs">Finding best YouTube Music audio streams…</span>
            </div>
          ) : candidates.length === 0 ? (
            <div className="py-12 text-center text-xs text-white/45">
              No candidate streams found. Try refining the query above.
            </div>
          ) : (
            candidates.map((cand, idx) => {
              const art = getThumbnailUrl(cand.artwork_url, proxyPort, 'card');
              const isCurrentOverride =
                track.ytm_video_id &&
                (cand.ytm_video_id === track.ytm_video_id ||
                  cand.id === track.ytm_video_id);
              const isBusy = swappingId === cand.id;

              return (
                <div
                  key={`${cand.id}-${idx}`}
                  className={`flex items-center gap-3 rounded-2xl border p-3 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                    isCurrentOverride
                      ? 'border-[var(--aether-secondary)]/50 bg-white/[0.11]'
                      : 'border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-white/[0.06] border border-white/10">
                    {art ? (
                      <img
                        src={art}
                        alt={cand.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Music className="h-5 w-5 text-white/30" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-white">
                      {cand.title}
                    </div>
                    <div className="truncate text-xs text-white/55">
                      {cand.artist}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="font-mono text-[11px] text-white/60">
                        {formatTime(cand.duration_ms)}
                      </span>
                      {formatDiff(cand.duration_ms, track.duration_ms)}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSelectCandidate(cand)}
                    className={`shrink-0 flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                      isCurrentOverride
                        ? 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                        : 'accent-glow-btn text-white'
                    }`}
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isCurrentOverride ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Active
                      </>
                    ) : (
                      'Use this stream'
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
