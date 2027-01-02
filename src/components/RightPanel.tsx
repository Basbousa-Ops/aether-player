import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowLeftRight,
  AudioWaveform,
  Calendar,
  ChevronRight,
  Cpu,
  Disc3,
  Gauge,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Music2,
  Play,
  Radio,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  User,
  Users,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { powerManager } from '../lib/powerManager';
import { api, isTauriEnv } from '../lib/tauri';
import {
  formatReleaseDate,
  formatTime,
  getThumbnailUrl,
  isRtlText,
} from '../lib/format';
import { useT } from '../lib/i18n';
import {
  computeLineFillProgress,
  computeLineWords,
  findActiveLineIndex,
  getWordFillStyle,
  parseFurigana,
  romanizeCjk,
} from '../lib/lyricsHelper';
import { APPLE_EASE, SPRING_SNAPPY } from '../lib/motion';
import { usePlayerStore } from '../store/playerStore';
import type {
  RightPanelTab,
  SpotifyArtistDetail,
  StreamResolution,
} from '../types/aether';

export type { RightPanelTab };

const FX_LABELS: Record<string, string> = {
  none: 'Off',
  '8d': '8D Spatial',
  underwater: 'Underwater',
  underwater_wave: 'Underwater Wave',
  lofi: 'Lo-Fi Radio',
  telephone: 'Telephone',
  echo: 'Echo Hall',
  chorus: 'Chorus',
  reverb: 'Concert Reverb',
};

function formatCodecLabel(mime?: string | null): string {
  if (!mime) return 'Auto';
  const lower = mime.toLowerCase();
  if (lower.includes('opus')) return 'Opus · WebM';
  if (lower.includes('mp4a') || lower.includes('aac') || lower.includes('m4a')) return 'AAC · MP4';
  if (lower.includes('flac')) return 'FLAC · Lossless';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'MP3';
  if (lower.includes('ogg')) return 'Vorbis · OGG';
  if (lower.includes('wav')) return 'PCM · WAV';
  return mime.split(';')[0] || mime;
}

function formatCompactCount(n: number | null | undefined): string {
  if (!n || !Number.isFinite(n)) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString();
}

function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

const MAX_ARTIST_INFO_CACHE = 50;
const artistInfoCache = new Map<string, SpotifyArtistDetail>();

interface RightPanelProps {
  open?: boolean;
  tab?: RightPanelTab;
  onTabChange?: (tab: RightPanelTab) => void;
  onClose?: () => void;
}

export const RightPanel: React.FC<RightPanelProps> = React.memo(({
  open: propOpen,
  tab: propTab,
  onTabChange,
  onClose,
}) => {
  const storeOpen = usePlayerStore((s) => s.rightOpen);
  const storeTab = usePlayerStore((s) => s.rightTab);
  const setRightOpen = usePlayerStore((s) => s.setRightOpen);
  const setRightTab = usePlayerStore((s) => s.setRightTab);

  const open = propOpen ?? storeOpen;
  const tab = propTab ?? storeTab;
  const handleTabChange = onTabChange ?? setRightTab;
  const handleClose = onClose ?? (() => setRightOpen(false));

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const lyricsLoading = usePlayerStore((s) => s.lyricsLoading);
  const aiSyncLoading = usePlayerStore((s) => s.aiSyncLoading);
  const translationLoading = usePlayerStore((s) => s.translationLoading);
  const lyricsTranslation = usePlayerStore((s) => s.lyricsTranslation);
  const lyricsSettings = usePlayerStore((s) => s.lyricsSettings);
  const runAiSyncLyrics = usePlayerStore((s) => s.runAiSyncLyrics);
  const updateLyricsSettings = usePlayerStore((s) => s.updateLyricsSettings);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqPreset = usePlayerStore((s) => s.eqPreset);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const preservesPitch = usePlayerStore((s) => s.preservesPitch);
  const favorites = usePlayerStore((s) => s.favorites);
  const lastStreamResolution = usePlayerStore(
    (s) => s.lastStreamResolution as StreamResolution | null
  );
  const storeAudioFx = usePlayerStore((s) => s.audioFx);
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const adjustLyricsOffset = usePlayerStore((s) => s.adjustLyricsOffset);
  const resetLyricsOffset = usePlayerStore((s) => s.resetLyricsOffset);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const openSpotifyArtist = usePlayerStore((s) => s.openSpotifyArtist);
  const navigateToSearch = usePlayerStore((s) => s.navigateToSearch);
  const { t } = useT();

  const [livePosMs, setLivePosMs] = useState(() => audioEngine.getCurrentTimeMs());
  const [artistDetail, setArtistDetail] = useState<SpotifyArtistDetail | null>(null);
  const [artistLoading, setArtistLoading] = useState(false);
  const [visibleQueueCount, setVisibleQueueCount] = useState(40);

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const lastTrackedLineIdxRef = useRef<number>(-1);

  useEffect(() => {
    if (!open || tab !== 'lyrics' || cinemaOpen) return;
    if (!powerManager.isSleeping()) {
      setLivePosMs(audioEngine.getCurrentTimeMs());
    }
    const lines = lyrics?.lines ?? [];
    const offset = lyrics?.offset_ms ?? 0;
    const synced = lyrics?.sync_type === 'word' || lyrics?.sync_type === 'line';
    const needsSmooth =
      lyricsSettings.highlightMode === 'word' || lyricsSettings.highlightMode === 'fill';
    const initialMs = audioEngine.getCurrentTimeMs();
    lastTrackedLineIdxRef.current =
      synced && lines.length > 0 ? findActiveLineIndex(lines, initialMs + offset) : -1;

    let lastEmitAt = 0;
    const unsubTime = audioEngine.subscribeTime((ms) => {
      if (powerManager.isSleeping()) return;
      if (needsSmooth) {
        const now = performance.now();
        if (now - lastEmitAt < 66) return;
        lastEmitAt = now;
        setLivePosMs(ms);
        return;
      }
      if (!synced || lines.length === 0) return;
      const nextIdx = findActiveLineIndex(lines, ms + offset);
      if (nextIdx !== lastTrackedLineIdxRef.current) {
        lastTrackedLineIdxRef.current = nextIdx;
        setLivePosMs(ms);
      }
    });

    const unsubPower = powerManager.subscribe((ps) => {
      if (!ps.sleeping) {
        const curMs = audioEngine.getCurrentTimeMs();
        lastTrackedLineIdxRef.current =
          synced && lines.length > 0 ? findActiveLineIndex(lines, curMs + offset) : -1;
        setLivePosMs(curMs);
      }
    });

    return () => {
      unsubTime();
      unsubPower();
    };
  }, [open, tab, cinemaOpen, lyrics, lyricsSettings.highlightMode]);

  const primaryArtist = useMemo(() => {
    if (!currentTrack?.artist) return '';
    return currentTrack.artist.split(',')[0].trim();
  }, [currentTrack?.artist]);

  // Lazy-fetch & cache Spotify Artist Info when Details tab is viewed
  useEffect(() => {
    if (!open || tab !== 'details') return;
    if (!primaryArtist) {
      setArtistDetail(null);
      setArtistLoading(false);
      return;
    }
    const key = primaryArtist.toLowerCase();
    if (artistInfoCache.has(key)) {
      setArtistDetail(artistInfoCache.get(key) ?? null);
      setArtistLoading(false);
      return;
    }
    if (!isTauriEnv()) {
      setArtistDetail(null);
      setArtistLoading(false);
      return;
    }

    let cancelled = false;
    setArtistDetail(null);
    setArtistLoading(true);
    void (async () => {
      try {
        const res = await api.spotifySearchAll(primaryArtist, 'artists');
        const uri =
          res.artists?.[0]?.uri ||
          (res.top_result?.kind === 'artist' ? res.top_result.uri : null);
        if (!uri) {
          if (!cancelled) {
            setArtistDetail(null);
            setArtistLoading(false);
          }
          return;
        }
        const detail = await api.spotifyGetArtist(uri);
        if (detail) {
          if (artistInfoCache.size >= MAX_ARTIST_INFO_CACHE && !artistInfoCache.has(key)) {
            const oldestKey = artistInfoCache.keys().next().value;
            if (oldestKey !== undefined) artistInfoCache.delete(oldestKey);
          }
          artistInfoCache.set(key, detail);
        }
        if (!cancelled) {
          setArtistDetail(detail ?? null);
          setArtistLoading(false);
        }
      } catch {
        if (!cancelled) {
          setArtistDetail(null);
          setArtistLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, tab, primaryArtist]);

  const lyricOffsetMs = lyrics?.offset_ms ?? 0;
  const syncedLines = lyrics?.lines ?? [];
  const isSynced = lyrics?.sync_type === 'word' || lyrics?.sync_type === 'line';
  const effectiveMs = livePosMs + lyricOffsetMs;
  const activeLineIdx = useMemo(() => {
    if (!isSynced || syncedLines.length === 0) return -1;
    return findActiveLineIndex(syncedLines, effectiveMs);
  }, [isSynced, syncedLines, effectiveMs]);

  useEffect(() => {
    if (open && tab === 'lyrics' && !powerManager.isSleeping() && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLineIdx, tab, open]);

  const upNext = useMemo(() => queue.slice(queueIndex + 1), [queue, queueIndex]);

  useEffect(() => {
    if (open && tab === 'queue') {
      setVisibleQueueCount(40);
    }
  }, [open, tab, queueIndex, queue.length]);

  const cardArtUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'card', artworkQuality);
  const heroArtUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'hero', artworkQuality);
  const visibleUpNext = upNext.slice(0, visibleQueueCount);
  const isFav = currentTrack ? favorites.some((f) => f.id === currentTrack.id) : false;

  const handleOpenArtist = async () => {
    if (!primaryArtist) return;
    if (artistDetail?.uri) {
      await openSpotifyArtist(artistDetail.uri);
      return;
    }
    if (isTauriEnv()) {
      try {
        const res = await api.spotifySearchAll(primaryArtist, 'artists');
        const uri =
          res.artists?.[0]?.uri ||
          (res.top_result?.kind === 'artist' ? res.top_result.uri : null);
        if (uri) {
          await openSpotifyArtist(uri);
          return;
        }
      } catch {
        // fallback below
      }
    }
    navigateToSearch(primaryArtist);
  };

  const renderTransformedText = (rawText: string) => {
    const segments = parseFurigana(rawText);
    return segments.map((seg, idx) => {
      if (lyricsSettings.romanizeCjk) {
        const sourceForRomanize =
          lyricsSettings.furigana && seg.reading ? seg.reading : seg.base;
        return <React.Fragment key={idx}>{romanizeCjk(sourceForRomanize)}</React.Fragment>;
      }
      if (lyricsSettings.furigana && seg.reading) {
        return (
          <ruby key={idx}>
            {seg.base}
            <rt>{seg.reading}</rt>
          </ruby>
        );
      }
      return <React.Fragment key={idx}>{seg.base}</React.Fragment>;
    });
  };

  return (
    <aside
      className="glass-panel flex w-[280px] xl:w-[320px] min-w-[280px] xl:min-w-[320px] shrink-0 flex-col rounded-[var(--radius,26px)] overflow-hidden select-none"
      style={{ contain: 'layout style paint' }}
    >
      {/* Header Tabs: Queue | Lyrics | Details + Close */}
      <div className="flex min-w-0 items-center justify-between gap-2 px-3 pt-3 pb-2.5 border-b border-white/[0.07]">
        <div className="flex min-w-0 items-center gap-1 rounded-full bg-white/[0.05] border border-white/[0.07] p-0.5">
          {(
            [
              ['queue', t('rightPanel.queue')],
              ['lyrics', t('rightPanel.lyrics')],
              ['details', t('rightPanel.details')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => handleTabChange(id)}
              className={`relative rounded-full px-2.5 xl:px-3 py-1 text-[11.5px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                tab === id
                  ? 'text-white'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              {tab === id && (
                <motion.span
                  layoutId="right-panel-tab-pill"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-full bg-white/[0.16] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_2px_8px_rgba(0,0,0,0.25)]"
                />
              )}
              <span className="relative z-10">{label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={handleClose}
          title="Close panel"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.12] hover:text-white transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tab Body */}
      <div
        className="aether-scroll flex-1 overflow-y-auto p-3"
        onScroll={(e) => {
          if (tab !== 'queue' || visibleQueueCount >= upNext.length) return;
          const el = e.currentTarget;
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 240) {
            setVisibleQueueCount((c) => Math.min(upNext.length, c + 40));
          }
        }}
      >
        <AnimatePresence mode="wait" initial={false}>
        {tab === 'queue' && (
          <motion.div
            key="queue"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: APPLE_EASE }}
            className="space-y-4"
          >
            {currentTrack && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-white/45 px-1">
                  {t('rightPanel.nowPlaying')}
                </div>
                <div className="flex items-center gap-2.5 rounded-xl bg-white/[0.08] border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] p-2">
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/10">
                    {cardArtUrl ? (
                      <img src={cardArtUrl} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-white/40">
                        <Music2 className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-[var(--aether-accent)]">
                      {currentTrack.title}
                    </div>
                    <div className="truncate text-[11px] text-white/60">
                      {currentTrack.artist}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-white/45 px-1">
                {t('rightPanel.upNext')} ({upNext.length})
              </div>
              {upNext.length === 0 ? (
                <div className="py-8 text-center text-xs text-white/45">
                  Queue is empty
                </div>
              ) : (
                <div className="space-y-1">
                  {visibleUpNext.map((tr, i) => {
                    const realIdx = queueIndex + 1 + i;
                    const tArt = getThumbnailUrl(tr.artwork_url, proxyPort, 'card', artworkQuality);
                    return (
                      <div
                        key={`${tr.id}-${realIdx}`}
                        style={{ contentVisibility: 'auto', containIntrinsicSize: '0 48px' }}
                        className="group flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white/[0.08] transition-colors duration-150"
                      >
                        <button
                          type="button"
                          onClick={() => void playTrack(tr, queue, realIdx)}
                          className="flex flex-1 min-w-0 items-center gap-2.5 text-left transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                        >
                          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-white/10">
                            {tArt ? (
                              <img src={tArt} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-white/40">
                                <Play className="h-3.5 w-3.5" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-white/90">
                              {tr.title}
                            </div>
                            <div className="truncate text-[11px] text-white/50">
                              {tr.artist}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromQueue(realIdx)}
                          title="Remove from queue"
                          className="opacity-0 group-hover:opacity-100 flex h-6 w-6 items-center justify-center rounded-full text-white/45 hover:bg-white/[0.12] hover:text-rose-300 transition-opacity duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}

        {tab === 'lyrics' && (
          <motion.div
            key="lyrics"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: APPLE_EASE }}
            className="space-y-3 lyrics-font-surface"
          >
            <div className="flex items-center justify-between gap-2 text-[11px] text-white/55 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <span>
                  {isSynced ? 'Synced' : lyrics ? 'Unsynced' : 'No lyrics'}
                </span>
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => setActiveView('lyrics')}
                    aria-label="Open Full Lyrics"
                    title="Open Full Lyrics View (Switch Lyrics, .lrc Import, Quote Cards)"
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.08] px-2 py-0.5 text-[10.5px] font-semibold text-white/85 hover:bg-white/[0.16] hover:text-white transition-colors active:scale-[0.97]"
                  >
                    <Maximize2 className="h-2.5 w-2.5" />
                    <span>Full Lyrics</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void adjustLyricsOffset(-100)}
                  disabled={!lyrics}
                  className="rounded-md px-1.5 py-0.5 hover:bg-white/[0.12] text-white/75 disabled:opacity-35 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                >
                  -100
                </button>
                <button
                  type="button"
                  onClick={() => void resetLyricsOffset()}
                  disabled={!lyrics || lyricOffsetMs === 0}
                  title="Reset lyrics timing offset"
                  className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-white/80 hover:bg-white/[0.12] tabular-nums disabled:opacity-70"
                >
                  <span>{lyricOffsetMs >= 0 ? `+${lyricOffsetMs}` : lyricOffsetMs}ms</span>
                  {lyricOffsetMs !== 0 && <RotateCcw className="h-2.5 w-2.5 text-white/55" />}
                </button>
                <button
                  type="button"
                  onClick={() => void adjustLyricsOffset(100)}
                  disabled={!lyrics}
                  className="rounded-md px-1.5 py-0.5 hover:bg-white/[0.12] text-white/75 disabled:opacity-35 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                >
                  +100
                </button>
              </div>
            </div>

            {/* Quick AI Sync, Translate, Romanize & Full View controls */}
            {currentTrack && (
              <div className="flex flex-wrap items-center gap-1.5 px-0.5">
                <button
                  type="button"
                  onClick={() => void runAiSyncLyrics()}
                  disabled={aiSyncLoading}
                  title="Transcribe or align lyrics using gemini-transcribe-1"
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.07] px-2 py-1 text-[11px] font-semibold text-white/85 hover:bg-white/[0.14] disabled:opacity-50 transition-colors active:scale-[0.97]"
                >
                  {aiSyncLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Wand2 className="h-3 w-3 text-[var(--aether-accent)]" />
                  )}
                  <span>{aiSyncLoading ? 'AI Syncing...' : 'AI Transcribe / Sync'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateLyricsSettings({
                      showTranslation: !lyricsSettings.showTranslation,
                    })
                  }
                  disabled={translationLoading}
                  title="Toggle live AI translation (gemini-helium)"
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors active:scale-[0.97] ${
                    lyricsSettings.showTranslation
                      ? 'border-[var(--aether-accent)]/50 bg-[var(--aether-accent)]/20 text-white'
                      : 'border-white/10 bg-white/[0.05] text-white/70 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  <Languages className="h-3 w-3" />
                  <span>Translate</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateLyricsSettings({
                      showRomanization: !lyricsSettings.showRomanization,
                    })
                  }
                  disabled={translationLoading}
                  title="Toggle universal romanization (gemini-helium)"
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors active:scale-[0.97] ${
                    lyricsSettings.showRomanization
                      ? 'border-[var(--aether-accent)]/50 bg-[var(--aether-accent)]/20 text-white'
                      : 'border-white/10 bg-white/[0.05] text-white/70 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  <Type className="h-3 w-3" />
                  <span>Romanize</span>
                </button>

              </div>
            )}

            {lyricsLoading ? (
              <div className="py-12 text-center text-xs text-white/50">
                Loading lyrics...
              </div>
            ) : syncedLines.length === 0 ? (
              <div className="py-10 text-center text-xs text-white/50 space-y-3">
                <Mic2 className="h-6 w-6 mx-auto text-white/30" />
                <div>
                  {currentTrack
                    ? 'No synced lyrics found for this track.'
                    : 'Play a song to see live synced lyrics here.'}
                </div>
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => void runAiSyncLyrics()}
                    disabled={aiSyncLoading}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--aether-accent)] px-3.5 py-2 text-xs font-semibold text-white shadow-lg hover:brightness-110 disabled:opacity-60 transition-[filter,transform] active:scale-[0.97]"
                  >
                    {aiSyncLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {aiSyncLoading
                        ? 'Transcribing & syncing...'
                        : 'AI Transcribe & Sync Lyrics'}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 py-2">
                {syncedLines.map((line, i) => {
                  const active = i === activeLineIdx;
                  const past = activeLineIdx >= 0 && i < activeLineIdx;
                  const rtl = isRtlText(line.text);
                  const nextLine = syncedLines[i + 1];

                  const lineProgress = computeLineFillProgress(
                    line,
                    nextLine,
                    effectiveMs,
                    active,
                    past
                  );

                  const words =
                    lyricsSettings.highlightMode === 'word'
                      ? computeLineWords(line, nextLine, effectiveMs, active, past)
                      : null;

                  return (
                    <button
                      key={`${i}-${line.start_ms}`}
                      ref={active ? activeLineRef : undefined}
                      type="button"
                      dir={rtl ? 'rtl' : 'ltr'}
                      onClick={() => {
                        if (typeof line.start_ms === 'number') {
                          seekTo(Math.max(0, line.start_ms - lyricOffsetMs));
                        }
                      }}
                      className={`block w-full text-[15px] leading-relaxed font-semibold transition-[color,transform] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                        rtl ? 'text-right lyric-rtl' : 'text-left'
                      } ${
                        active
                          ? 'scale-[1.02] origin-left'
                          : past
                            ? 'text-white/35 hover:text-white/65'
                            : 'text-white/55 hover:text-white/85'
                      }`}
                    >
                      <span className="lyrics-scaled-line inline-block">
                        {words ? (
                          words.map((w, wIdx) => (
                            <React.Fragment key={wIdx}>
                              <span
                                className={
                                  w.isActive
                                    ? 'lyric-word lyric-word-active'
                                    : w.isSung
                                      ? 'lyric-word lyric-word-sung'
                                      : active
                                        ? 'lyric-word'
                                        : 'lyric-word text-inherit'
                                }
                                style={
                                  w.isActive
                                    ? getWordFillStyle(w.progress, rtl)
                                    : undefined
                                }
                              >
                                {renderTransformedText(w.text)}
                              </span>
                              {wIdx < words.length - 1 ? ' ' : ''}
                            </React.Fragment>
                          ))
                        ) : lyricsSettings.highlightMode === 'fill' && active ? (
                          <span
                            className="lyric-line-fill"
                            style={getWordFillStyle(lineProgress, rtl)}
                          >
                            {renderTransformedText(line.text || '♪')}
                          </span>
                        ) : (
                          <span className={active ? 'lyric-line-active' : undefined}>
                            {renderTransformedText(line.text || '♪')}
                          </span>
                        )}
                      </span>
                      {lyricsSettings.showRomanization &&
                        lyricsTranslation?.romanizations?.[i] && (
                          <div className="mt-0.5 text-[11px] font-normal italic text-white/55">
                            {lyricsTranslation.romanizations[i]}
                          </div>
                        )}
                      {lyricsSettings.showTranslation &&
                        lyricsTranslation?.translations?.[i] && (
                          <div
                            dir={isRtlText(lyricsTranslation.translations[i] || '') ? 'rtl' : 'ltr'}
                            className="mt-0.5 text-[11.5px] font-medium text-white/70"
                          >
                            {lyricsTranslation.translations[i]}
                          </div>
                        )}
                    </button>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}

        {tab === 'details' && (() => {
          const telemetry = audioEngine.getAudioTelemetry?.();
          const sampleRateHz = telemetry?.sampleRate ?? 48000;
          const activeFxKey = telemetry?.activeFx ?? storeAudioFx ?? 'none';
          const normMode = telemetry?.normalization ?? 'off';
          const autoPreamp = telemetry?.autoPreamp ?? false;
          const matchedVideoId = lastStreamResolution?.ytm_video_id || currentTrack?.ytm_video_id || null;
          const matchedTitle = lastStreamResolution?.matched_title || null;
          const matchedArtist = lastStreamResolution?.matched_artist || null;
          const releaseFormatted = currentTrack?.release_date
            ? formatReleaseDate(currentTrack.release_date)
            : '';

          const artistAvatar = artistDetail?.artwork_url
            ? getThumbnailUrl(artistDetail.artwork_url, proxyPort, 'card', artworkQuality)
            : '';
          const listenersText = artistDetail?.monthly_listeners
            ? `${formatCompactCount(artistDetail.monthly_listeners)} monthly listeners`
            : artistDetail?.followers
              ? `${formatCompactCount(artistDetail.followers)} followers`
              : '';
          const bioText = artistDetail?.bio ? stripHtmlTags(artistDetail.bio) : '';

          return (
            <motion.div
              key="details"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: APPLE_EASE }}
              className="space-y-3.5"
            >
              {!currentTrack ? (
                <div className="py-12 text-center text-xs text-white/45 space-y-2">
                  <Disc3 className="h-6 w-6 mx-auto text-white/30" />
                  <div>Play a track to inspect metadata &amp; audio telemetry.</div>
                </div>
              ) : (
                <>
                  {/* Overglow Large Square Artwork + Title + Clickable Artist + Heart */}
                  <div className="rounded-2xl bg-white/[0.045] border border-white/[0.10] overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_12px_28px_-12px_rgba(0,0,0,0.55)]">
                    <div
                      onClick={() => {
                        if (heroArtUrl) {
                          usePlayerStore.getState().openLightbox({
                            url: heroArtUrl,
                            title: currentTrack.title,
                            subtitle: currentTrack.artist,
                          });
                        }
                      }}
                      title={heroArtUrl ? 'Click to view full artwork' : undefined}
                      className={`relative w-full aspect-square bg-white/[0.05] ${heroArtUrl ? 'cursor-zoom-in group' : ''}`}
                    >
                      {heroArtUrl ? (
                        <img
                          src={heroArtUrl}
                          alt={currentTrack.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/30">
                          <Music2 className="h-12 w-12" />
                        </div>
                      )}
                      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
                      {currentTrack.is_explicit && (
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                          <span className="rounded border border-white/20 bg-black/60 backdrop-blur-md px-1.5 py-0.5 text-[9px] font-extrabold text-white/80">
                            E
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <h3 className="text-[15px] font-bold text-white leading-snug line-clamp-2">
                            {currentTrack.title}
                          </h3>
                          <button
                            type="button"
                            onClick={() => void handleOpenArtist()}
                            className="block max-w-full truncate text-left text-xs font-medium text-white/65 hover:text-white hover:underline transition-colors"
                          >
                            {currentTrack.artist}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => void toggleFavorite(currentTrack)}
                          title={isFav ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-white/[0.12] transition-colors active:scale-[0.97] ${
                            isFav ? 'text-rose-400' : 'text-white/55 hover:text-white'
                          }`}
                        >
                          <Heart className={`h-4 w-4 ${isFav ? 'fill-rose-400' : ''}`} />
                        </button>
                      </div>

                      <div className="space-y-1.5 pt-1 border-t border-white/[0.07] text-[11.5px]">
                        {currentTrack.album && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-white/45 flex items-center gap-1.5 shrink-0">
                              <Disc3 className="h-3.5 w-3.5" /> {t('credits.album')}
                            </span>
                            <span className="truncate text-white/85 font-medium text-right">
                              {currentTrack.album}
                            </span>
                          </div>
                        )}
                        {releaseFormatted && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-white/45 flex items-center gap-1.5 shrink-0">
                              <Calendar className="h-3.5 w-3.5" /> {t('credits.releaseDate')}
                            </span>
                            <span className="text-white/85 font-medium">
                              {releaseFormatted}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white/45 flex items-center gap-1.5 shrink-0">
                            <ListMusic className="h-3.5 w-3.5" /> {t('credits.duration')}
                          </span>
                          <span className="text-white/85 font-medium tabular-nums">
                            {formatTime(currentTrack.duration_ms)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Overglow Artist Info Card (lazy-loaded & cached, click opens ArtistView) */}
                  <button
                    type="button"
                    onClick={() => void handleOpenArtist()}
                    className="w-full text-left rounded-2xl bg-white/[0.045] hover:bg-white/[0.08] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] p-3.5 space-y-2.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-white/55">
                        <User className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                        <span>About the Artist</span>
                      </div>
                      <ChevronRight className="h-3.5 w-3.5 text-white/45" />
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-white/15 bg-white/10">
                        {artistAvatar ? (
                          <img
                            src={artistAvatar}
                            alt={artistDetail?.name || primaryArtist}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-white/40">
                            {artistLoading ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <User className="h-5 w-5" />
                            )}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-white">
                          {artistDetail?.name || primaryArtist}
                        </div>
                        {listenersText ? (
                          <div className="mt-0.5 flex items-center gap-1 text-[11px] text-white/55">
                            <Users className="h-3 w-3 shrink-0" />
                            <span className="truncate">{listenersText}</span>
                          </div>
                        ) : (
                          <div className="mt-0.5 text-[11px] text-white/45">
                            {artistLoading ? 'Loading artist info…' : 'Open artist page'}
                          </div>
                        )}
                      </div>
                    </div>

                    {bioText && (
                      <p className="text-[11px] leading-relaxed text-white/60 line-clamp-3">
                        {bioText}
                      </p>
                    )}
                  </button>

                  {/* Audio & DSP Telemetry Card */}
                  <div className="rounded-2xl bg-white/[0.045] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-white/55">
                        <Activity className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                        <span>Audio &amp; DSP Telemetry</span>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-[11.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <AudioWaveform className="h-3.5 w-3.5" /> Codec / Stream
                        </span>
                        <span
                          className="truncate text-white/85 font-medium max-w-[145px]"
                          title={lastStreamResolution?.mime_type || undefined}
                        >
                          {formatCodecLabel(lastStreamResolution?.mime_type)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Cpu className="h-3.5 w-3.5" /> Sample Rate
                        </span>
                        <span className="text-white/85 font-medium tabular-nums">
                          {sampleRateHz > 0 ? `${(sampleRateHz / 1000).toFixed(1)} kHz` : '48.0 kHz'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5" /> DSP FX
                        </span>
                        <span
                          className={`font-semibold ${
                            activeFxKey !== 'none' ? 'text-[var(--aether-secondary)]' : 'text-white/70'
                          }`}
                        >
                          {FX_LABELS[activeFxKey] ?? activeFxKey}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Sliders className="h-3.5 w-3.5" /> {t('player.equalizer')}
                        </span>
                        <span className="truncate text-white/85 font-medium max-w-[145px]">
                          {eqEnabled ? `${eqPreset}${autoPreamp ? ' · Auto' : ''}` : t('player.off')}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Volume2 className="h-3.5 w-3.5" /> Normalization
                        </span>
                        <span className="capitalize text-white/85 font-medium">
                          {normMode}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Gauge className="h-3.5 w-3.5" /> {t('player.playbackSpeed')}
                        </span>
                        <span className="text-white/85 font-medium tabular-nums">
                          {playbackRate.toFixed(2)}×{!preservesPitch ? ' · Varispeed' : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Matched Audio Source Card */}
                  <div className="rounded-2xl bg-white/[0.045] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] p-3.5 space-y-3">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-white/55">
                      <Radio className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                      <span>Matched Audio Source</span>
                    </div>

                    {currentTrack.source === 'local' ? (
                      <div className="text-[11.5px] text-white/65 leading-relaxed">
                        Streaming directly from your local audio library.
                      </div>
                    ) : (
                      <div className="space-y-1.5 text-[11.5px]">
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-white/90">
                            {matchedTitle || currentTrack.title}
                          </div>
                          <div className="truncate text-[11px] text-white/55">
                            {matchedArtist || currentTrack.artist}
                          </div>
                        </div>
                        {matchedVideoId && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                            <span className="text-white/45">YouTube ID</span>
                            <code className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10.5px] text-white/80">
                              {matchedVideoId}
                            </code>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setSwapSourceTrack(currentTrack)}
                      className="glass-pill flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white hover:bg-white/[0.14] transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      {t('player.swapAudioSource')}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          );
        })()}
        </AnimatePresence>
      </div>
    </aside>
  );
});
