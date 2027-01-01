import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { APPLE_EASE } from '../lib/motion';
import {
  Calendar,
  Check,
  Clock,
  Copy,
  Disc3,
  Music,
  Sparkles,
  X,
} from 'lucide-react';
import { api, isTauriEnv } from '../lib/tauri';
import {
  formatReleaseDate,
  formatTime,
  getThumbnailUrl,
} from '../lib/format';
import { usePlayerStore } from '../store/playerStore';

function splitArtistSegments(
  raw: string
): Array<{ text: string; isArtist: boolean }> {
  if (!raw) return [];
  const regex = /(\s*,\s*|\s+&\s+|\s+(?:feat\.|ft\.)\s+)/gi;
  const parts: Array<{ text: string; isArtist: boolean }> = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const artistPart = raw.slice(lastIdx, match.index).trim();
    if (artistPart) parts.push({ text: artistPart, isArtist: true });
    parts.push({ text: match[0], isArtist: false });
    lastIdx = match.index + match[0].length;
  }
  const tail = raw.slice(lastIdx).trim();
  if (tail) parts.push({ text: tail, isArtist: true });
  return parts.length > 0 ? parts : [{ text: raw.trim(), isArtist: true }];
}

export const TrackCreditsModal: React.FC = () => {
  const track = usePlayerStore((s) => s.creditsTrack);
  const setCreditsTrack = usePlayerStore((s) => s.setCreditsTrack);
  const trackAnalysis = usePlayerStore((s) => s.trackAnalysis);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);
  const showToast = usePlayerStore((s) => s.showToast);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const analysis = track ? (trackAnalysis[track.id] ?? null) : null;
  const artUrl = track ? getThumbnailUrl(track.artwork_url, proxyPort, 'card', artworkQuality) : null;
  const releaseLabel = track ? formatReleaseDate(track.release_date) : '';
  const artistSegments = track ? splitArtistSegments(track.artist) : [];

  const handleArtistClick = async (artistName: string) => {
    const clean = artistName.trim();
    if (!clean) return;
    setCreditsTrack(null);
    if (isTauriEnv()) {
      try {
        const res = await api.spotifySearchAll(clean, 'artists');
        const uri =
          res.artists?.[0]?.uri ||
          (res.top_result?.kind === 'artist' ? res.top_result.uri : null);
        if (uri) {
          await openSpotifyArtist(uri);
          return;
        }
      } catch {
        // fallback to search
      }
    }
    navigateToSearch(clean);
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(`Copied ${key}`, 'success');
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      showToast('Could not copy to clipboard', 'error');
    }
  };

  const sourceLabel =
    track?.source === 'spotify'
      ? 'Spotify'
      : track?.source === 'ytm'
        ? 'YouTube Music'
        : 'Local File';

  return (
    <AnimatePresence>
      {track && (
        <motion.div
          onClick={() => setCreditsTrack(null)}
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
            className="glass-modal w-full max-w-md rounded-3xl p-6 space-y-5"
          >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-white/[0.06] shadow-lg">
              {artUrl ? (
                <img
                  src={artUrl}
                  alt={track.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-white/35">
                  <Music className="h-7 w-7" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--aether-secondary)]">
                Track Credits
              </div>
              <h2 className="truncate text-base font-extrabold text-white">
                {track.title}
              </h2>
              <div className="mt-0.5 truncate text-xs text-white/70">
                {artistSegments.map((seg, idx) =>
                  seg.isArtist ? (
                    <button
                      key={`${seg.text}-${idx}`}
                      type="button"
                      onClick={() => void handleArtistClick(seg.text)}
                      className="inline cursor-pointer hover:text-white hover:underline transition-colors"
                    >
                      {seg.text}
                    </button>
                  ) : (
                    <span key={`sep-${idx}`} className="text-white/45">
                      {seg.text}
                    </span>
                  )
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setCreditsTrack(null)}
            aria-label="Close Track Credits"
            className="rounded-full p-1.5 text-white/55 hover:bg-white/10 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Metadata Grid */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/45">
              <Disc3 className="h-3 w-3" />
              Album
            </div>
            <div className="mt-1 truncate font-semibold text-white/90">
              {track.album || 'Single'}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/45">
              <Clock className="h-3 w-3" />
              Duration
            </div>
            <div className="mt-1 font-mono font-semibold text-white/90">
              {formatTime(track.duration_ms)}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/45">
              <Calendar className="h-3 w-3" />
              Release Date
            </div>
            <div className="mt-1 font-semibold text-white/90">
              {releaseLabel || 'Unknown'}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/45">
              <Music className="h-3 w-3" />
              Source
            </div>
            <div className="mt-1 font-semibold text-white/90">{sourceLabel}</div>
          </div>
        </div>

        {/* Audio Analysis (BPM & Camelot / Musical Key) */}
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-white/50">
            <Sparkles className="h-3 w-3 text-[var(--aether-accent)]" />
            Audio Analysis
          </div>
          {analysis && (analysis.bpm || analysis.camelotKey || analysis.musicalKey) ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {analysis.bpm && (
                <span className="rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-1 font-mono text-xs font-bold text-white">
                  {Math.round(analysis.bpm)} BPM
                </span>
              )}
              {analysis.camelotKey && (
                <span className="rounded-full border border-[var(--aether-accent)]/45 bg-[var(--aether-accent)]/20 px-2.5 py-1 font-mono text-xs font-bold text-white">
                  Camelot {analysis.camelotKey}
                </span>
              )}
              {analysis.musicalKey && (
                <span className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-white/85">
                  {analysis.musicalKey}
                </span>
              )}
            </div>
          ) : (
            <div className="mt-1.5 text-xs text-white/50">
              Play this track for a few seconds to analyze BPM &amp; musical key.
            </div>
          )}
        </div>

        {/* External IDs */}
        {(track.spotify_id || track.ytm_video_id) && (
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/45">
              Identifiers
            </div>
            {track.spotify_id && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <span className="text-white/50 mr-2">Spotify ID:</span>
                  <code className="font-mono text-white/85">{track.spotify_id}</code>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('Spotify ID', track.spotify_id!)}
                  className="shrink-0 rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  title="Copy Spotify ID"
                >
                  {copiedKey === 'Spotify ID' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}
            {track.ytm_video_id && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs">
                <div className="min-w-0">
                  <span className="text-white/50 mr-2">YTM Video ID:</span>
                  <code className="font-mono text-white/85">{track.ytm_video_id}</code>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('YTM Video ID', track.ytm_video_id!)}
                  className="shrink-0 rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  title="Copy YTM Video ID"
                >
                  {copiedKey === 'YTM Video ID' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            )}
          </div>
        )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
