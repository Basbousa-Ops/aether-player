import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { APPLE_EASE } from '../lib/motion';
import {
  Calendar,
  Check,
  Clapperboard,
  Copy,
  Disc3,
  Download,
  FileText,
  Languages,
  ListMusic,
  Loader2,
  Mic2,
  Minus,
  Music,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Sparkles,
  Type,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { formatReleaseDate, getThumbnailUrl, isRtlText } from '../lib/format';
import { powerManager } from '../lib/powerManager';
import {
  computeLineFillProgress,
  computeLineWords,
  findActiveLineIndex,
  getInstrumentalGapProgress,
  getSyncTypeLabel,
  getWordFillStyle,
  isRealSyncedLyrics,
  parseFurigana,
  renderLyricQuoteCard,
  romanizeCjk,
} from '../lib/lyricsHelper';
import { api } from '../lib/tauri';
import { usePlayerStore } from '../store/playerStore';
import { FluidSelect } from './ui/FluidSelect';
import type { LyricsCandidate } from '../types/aether';

const TRANSLATION_LANGS = [
  { code: 'en', label: 'EN' },
  { code: 'ar', label: 'AR' },
  { code: 'egyptian arabic', label: 'AR-EG' },
  { code: 'es', label: 'ES' },
  { code: 'fr', label: 'FR' },
  { code: 'de', label: 'DE' },
  { code: 'ja', label: 'JA' },
  { code: 'ko', label: 'KO' },
  { code: 'tr', label: 'TR' },
];

const InstrumentalDots: React.FC<{ progress: number }> = ({ progress }) => (
  <div
    className="flex items-center gap-2.5 px-4 py-2"
    aria-label="Instrumental break"
  >
    {[0, 1, 2].map((dotIdx) => {
      const dotThreshold = dotIdx / 3;
      const dotProgress = Math.max(0, Math.min(1, (progress - dotThreshold) * 3));
      return (
        <span
          key={dotIdx}
          className="h-2.5 w-2.5 rounded-full transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
          style={{
            backgroundColor: 'var(--aether-accent, #7c6cff)',
            opacity: 0.25 + dotProgress * 0.75,
            transform: `scale(${0.8 + dotProgress * 0.45})`,
            boxShadow:
              dotProgress > 0.2
                ? '0 0 12px var(--aether-accent, #7c6cff)'
                : undefined,
          }}
        />
      );
    })}
  </div>
);

export const LyricsView: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const lyricsLoading = usePlayerStore((s) => s.lyricsLoading);
  const aiSyncLoading = usePlayerStore((s) => s.aiSyncLoading);
  const translationLoading = usePlayerStore((s) => s.translationLoading);
  const lyricsTranslation = usePlayerStore((s) => s.lyricsTranslation);
  const lyricsSettings = usePlayerStore((s) => s.lyricsSettings);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const cinemaOpen = usePlayerStore((s) => s.cinemaOpen);
  const seekTo = usePlayerStore((s) => s.seekTo);
  const adjustLyricsOffset = usePlayerStore((s) => s.adjustLyricsOffset);
  const resetLyricsOffset = usePlayerStore((s) => s.resetLyricsOffset);
  const refreshLyrics = usePlayerStore((s) => s.refreshLyrics);
  const runAiSyncLyrics = usePlayerStore((s) => s.runAiSyncLyrics);
  const applyCustomLyrics = usePlayerStore((s) => s.applyCustomLyrics);
  const updateLyricsSettings = usePlayerStore((s) => s.updateLyricsSettings);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const showToast = usePlayerStore((s) => s.showToast);

  const [livePosMs, setLivePosMs] = useState(() => audioEngine.getCurrentTimeMs());
  const [freeScrolling, setFreeScrolling] = useState(false);

  // Switch Lyrics Modal state
  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [switchTab, setSwitchTab] = useState<'candidates' | 'custom'>('candidates');
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatesError, setCandidatesError] = useState<string | null>(null);
  const [customLrcText, setCustomLrcText] = useState('');

  // Share Quote Card state
  const [shareMode, setShareMode] = useState(false);
  const [selectedLineIndices, setSelectedLineIndices] = useState<number[]>([]);
  const [quoteCardUrl, setQuoteCardUrl] = useState<string | null>(null);
  const [quoteCardBlob, setQuoteCardBlob] = useState<Blob | null>(null);
  const [quoteRendering, setQuoteRendering] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef<number | null>(null);
  const expectedScrollTopRef = useRef<number | null>(null);
  const wheelAccumRef = useRef(0);
  const wheelResetTimerRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const pointerStartYRef = useRef<number | null>(null);
  const lastActiveIdxRef = useRef<number>(-1);

  useEffect(() => {
    if (cinemaOpen) return;
    const initialMs = audioEngine.getCurrentTimeMs();
    setLivePosMs(initialMs);
    const synced = isRealSyncedLyrics(lyrics);
    const lines = lyrics?.lines ?? [];
    const offset = lyrics?.offset_ms ?? 0;
    const needsSmooth =
      lyricsSettings.highlightMode === 'word' || lyricsSettings.highlightMode === 'fill';
    let lastIdx = synced ? findActiveLineIndex(lines, initialMs + offset) : -1;
    let lastGapAfter = synced
      ? (getInstrumentalGapProgress(lines, initialMs + offset)?.afterIndex ?? null)
      : null;
    let lastEmitAt = 0;

    const unsubTime = audioEngine.subscribeTime((ms) => {
      if (powerManager.isSleeping()) return;
      if (!synced) return;
      const effMs = ms + offset;
      const nextIdx = findActiveLineIndex(lines, effMs);
      const gap = getInstrumentalGapProgress(lines, effMs);
      const nextGapAfter = gap?.afterIndex ?? null;
      const lineChanged = nextIdx !== lastIdx || nextGapAfter !== lastGapAfter;
      if (needsSmooth || gap !== null) {
        const now = performance.now();
        if (!lineChanged && now - lastEmitAt < 66) return;
        lastEmitAt = now;
        lastIdx = nextIdx;
        lastGapAfter = nextGapAfter;
        setLivePosMs(ms);
        return;
      }
      if (lineChanged) {
        lastIdx = nextIdx;
        lastGapAfter = nextGapAfter;
        setLivePosMs(ms);
      }
    });

    const unsubPower = powerManager.subscribe((ps) => {
      if (!ps.sleeping) {
        const curMs = audioEngine.getCurrentTimeMs();
        lastIdx = synced ? findActiveLineIndex(lines, curMs + offset) : -1;
        lastGapAfter = synced
          ? (getInstrumentalGapProgress(lines, curMs + offset)?.afterIndex ?? null)
          : null;
        setLivePosMs(curMs);
      }
    });

    return () => {
      unsubTime();
      unsubPower();
    };
  }, [lyrics, lyricsSettings.highlightMode, cinemaOpen]);

  // Reset scroll & selection state on track change
  useEffect(() => {
    setFreeScrolling(false);
    setShareMode(false);
    setSelectedLineIndices([]);
    lastActiveIdxRef.current = -1;
    expectedScrollTopRef.current = 0;
    wheelAccumRef.current = 0;
    touchStartYRef.current = null;
    pointerStartYRef.current = null;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [currentTrack?.id]);

  // Cleanup scroll timers on unmount
  useEffect(() => {
    return () => {
      if (programmaticScrollTimerRef.current) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
      if (wheelResetTimerRef.current) {
        window.clearTimeout(wheelResetTimerRef.current);
      }
    };
  }, []);

  // Cleanup quote card object URL
  useEffect(() => {
    return () => {
      if (quoteCardUrl) URL.revokeObjectURL(quoteCardUrl);
    };
  }, [quoteCardUrl]);

  const isSynced = isRealSyncedLyrics(lyrics);
  const effectiveMs = livePosMs + (lyrics?.offset_ms ?? 0);
  const activeIdx = isSynced && lyrics ? findActiveLineIndex(lyrics.lines, effectiveMs) : -1;
  const instrumentalGap =
    isSynced && lyrics ? getInstrumentalGapProgress(lyrics.lines, effectiveMs) : null;

  // Smooth auto-scroll to active line unless user is free-scrolling or selecting quote lines
  useEffect(() => {
    if (!isSynced || freeScrolling || shareMode || activeIdx < 0) return;
    if (activeIdx === lastActiveIdxRef.current) return;
    lastActiveIdxRef.current = activeIdx;

    const target = lineRefs.current[activeIdx];
    const container = scrollContainerRef.current;
    if (!target || !container) return;

    programmaticScrollRef.current = true;
    wheelAccumRef.current = 0;
    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const desiredTop = Math.max(
      0,
      container.scrollTop +
        (targetRect.top - containerRect.top) -
        containerRect.height * 0.36
    );
    expectedScrollTopRef.current = desiredTop;

    container.scrollTo({
      top: desiredTop,
      behavior: 'smooth',
    });

    if (programmaticScrollTimerRef.current) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
    programmaticScrollTimerRef.current = window.setTimeout(() => {
      programmaticScrollRef.current = false;
      programmaticScrollTimerRef.current = null;
    }, 600);
  }, [activeIdx, isSynced, freeScrolling, shareMode]);

  const resetScrollIntent = () => {
    wheelAccumRef.current = 0;
    if (wheelResetTimerRef.current) {
      window.clearTimeout(wheelResetTimerRef.current);
      wheelResetTimerRef.current = null;
    }
    touchStartYRef.current = null;
    pointerStartYRef.current = null;
  };

  const handleLyricsWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!isSynced || freeScrolling) return;
    if (e.deltaY === 0) return;
    if (
      wheelAccumRef.current !== 0 &&
      Math.sign(e.deltaY) !== Math.sign(wheelAccumRef.current)
    ) {
      wheelAccumRef.current = 0;
    }
    wheelAccumRef.current += e.deltaY;
    if (wheelResetTimerRef.current) {
      window.clearTimeout(wheelResetTimerRef.current);
    }
    wheelResetTimerRef.current = window.setTimeout(() => {
      wheelAccumRef.current = 0;
      wheelResetTimerRef.current = null;
    }, 400);
    if (Math.abs(wheelAccumRef.current) >= 56) {
      setFreeScrolling(true);
      resetScrollIntent();
    }
  };

  const handleLyricsTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleLyricsTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isSynced || freeScrolling || touchStartYRef.current === null) return;
    const currentY = e.touches[0]?.clientY;
    if (typeof currentY === 'number' && Math.abs(currentY - touchStartYRef.current) >= 56) {
      setFreeScrolling(true);
      touchStartYRef.current = null;
    }
  };

  const handleLyricsTouchEnd = () => {
    touchStartYRef.current = null;
  };

  const handleLyricsPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    pointerStartYRef.current = e.clientY;
  };

  const handleLyricsPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSynced || freeScrolling || pointerStartYRef.current === null) return;
    if ((e.buttons & 1) === 0 && e.pointerType === 'mouse') return;
    if (Math.abs(e.clientY - pointerStartYRef.current) >= 56) {
      setFreeScrolling(true);
      pointerStartYRef.current = null;
    }
  };

  const handleLyricsPointerUp = () => {
    pointerStartYRef.current = null;
  };

  const handleUserScroll = () => {
    if (programmaticScrollRef.current) return;
    if (!isSynced || freeScrolling) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const refTop = expectedScrollTopRef.current;
    if (refTop !== null && Math.abs(container.scrollTop - refTop) >= 64) {
      setFreeScrolling(true);
      resetScrollIntent();
    }
  };

  const handleResumeSync = () => {
    resetScrollIntent();
    setFreeScrolling(false);
    lastActiveIdxRef.current = -1;
  };

  const handleOpenSwitchModal = async () => {
    if (!currentTrack) return;
    setSwitchModalOpen(true);
    setSwitchTab('candidates');
    setCandidates([]);
    setCandidatesError(null);
    setCandidatesLoading(true);
    try {
      const res = await api.searchLyricsCandidates(currentTrack);
      setCandidates(res);
    } catch (err) {
      setCandidatesError(err instanceof Error ? err.message : String(err));
    } finally {
      setCandidatesLoading(false);
    }
  };

  const handleUseCandidate = async (cand: LyricsCandidate) => {
    setSwitchModalOpen(false);
    await applyCustomLyrics(
      cand.provider,
      cand.sync_type,
      cand.lines,
      cand.plain_text,
      null
    );
  };

  const handleSaveCustomLrc = async () => {
    const trimmed = customLrcText.trim();
    if (!trimmed) return;
    setSwitchModalOpen(false);
    const hasTimestamps = /\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/.test(trimmed);
    await applyCustomLyrics(
      'custom-lrc',
      hasTimestamps ? 'line' : 'plain',
      [],
      trimmed,
      hasTimestamps ? trimmed : null
    );
    setCustomLrcText('');
  };

  const handleLrcFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomLrcText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const toggleSelectLine = (idx: number) => {
    setSelectedLineIndices((prev) => {
      if (prev.includes(idx)) return prev.filter((i) => i !== idx);
      if (prev.length >= 4) {
        showToast('Select up to 4 lyric lines for a quote card', 'info');
        return prev;
      }
      return [...prev, idx].sort((a, b) => a - b);
    });
  };

  const handleCreateQuoteCard = async () => {
    if (!currentTrack || selectedLineIndices.length === 0) return;
    const allTextLines =
      isSynced && lyrics
        ? lyrics.lines.map((l) => l.text)
        : (lyrics?.plain_text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    const chosen = selectedLineIndices
      .map((i) => allTextLines[i])
      .filter((t): t is string => Boolean(t && t.trim()));
    if (chosen.length === 0) return;

    setQuoteRendering(true);
    try {
      const artUrlForCard = getThumbnailUrl(
        currentTrack.artwork_url,
        proxyPort,
        'hero',
        artworkQuality
      );
      const blob = await renderLyricQuoteCard({
        lines: chosen,
        title: currentTrack.title,
        artist: currentTrack.artist,
        artworkUrl: artUrlForCard,
        accentColor,
        secondaryColor,
      });
      if (quoteCardUrl) URL.revokeObjectURL(quoteCardUrl);
      setQuoteCardBlob(blob);
      setQuoteCardUrl(URL.createObjectURL(blob));
    } catch (err) {
      showToast(
        `Failed to render quote card: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setQuoteRendering(false);
    }
  };

  const handleCopyQuoteImage = async () => {
    if (!quoteCardBlob) return;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': quoteCardBlob }),
      ]);
      showToast('Quote card copied to clipboard', 'success');
    } catch {
      showToast('Clipboard image copy not supported here — use Download PNG', 'error');
    }
  };

  const handleDownloadQuoteImage = () => {
    if (!quoteCardUrl || !currentTrack) return;
    const a = document.createElement('a');
    a.href = quoteCardUrl;
    const safeName = `${currentTrack.artist}-${currentTrack.title}`
      .replace(/[^a-zA-Z0-9\-_ ]/g, '')
      .slice(0, 60);
    a.download = `${safeName || 'aether-quote'}.png`;
    a.click();
  };

  if (!currentTrack) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-10 text-center">
        <div className="glass-panel flex h-20 w-20 items-center justify-center rounded-3xl mb-4">
          <Mic2 className="h-9 w-9 text-white/40" />
        </div>
        <h2 className="text-xl font-bold text-white/90">Spicy Lyrics</h2>
        <p className="mt-1.5 max-w-sm text-sm text-white/50">
          Start playing any song to experience word-by-word Overglow karaoke lyrics with full Arabic RTL & English sync.
        </p>
      </div>
    );
  }

  const artUrl = getThumbnailUrl(currentTrack.artwork_url, proxyPort, 'hero', artworkQuality);
  const releaseLabel = formatReleaseDate(currentTrack.release_date);
  const offsetMs = lyrics?.offset_ms ?? 0;
  const hasPlainText = Boolean(lyrics?.plain_text?.trim());
  const showTranslation = Boolean(lyricsSettings.showTranslation);
  const showRomanization = Boolean(lyricsSettings.showRomanization);
  const translationLang = lyricsSettings.translationLang || 'en';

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

  const plainLines = lyrics?.plain_text
    ? lyrics.plain_text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

  return (
    <div className="relative flex h-full w-full flex-col lg:grid lg:grid-cols-[340px_1fr] gap-6 p-6 overflow-hidden">
      {/* LEFT: Floating Album Art & Metadata + Sync Offset & AI Controls */}
      <div className="flex flex-col items-center lg:items-start justify-center shrink-0">
        <div className="glass-panel w-full max-w-[330px] rounded-3xl p-5 space-y-4">
          {/* Glowing Album Cover */}
          <div
            onClick={() => {
              if (artUrl) {
                usePlayerStore.getState().openLightbox({
                  url: artUrl,
                  title: currentTrack.title,
                  subtitle: currentTrack.artist,
                });
              }
            }}
            title={artUrl ? 'Click to view full artwork' : undefined}
            className={`relative mx-auto aspect-square w-full max-w-[250px] overflow-hidden rounded-2xl border border-white/15 shadow-2xl ${artUrl ? 'cursor-zoom-in' : ''}`}
          >
            {artUrl ? (
              <img
                src={artUrl}
                alt={currentTrack.title}
                className={`h-full w-full object-cover transition-transform duration-700 ${
                  isPlaying ? 'scale-[1.03]' : 'scale-100'
                }`}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-white/[0.06]">
                <Music className="h-14 w-14 text-white/25" />
              </div>
            )}
            <div
              className="pointer-events-none absolute inset-0 rounded-2xl"
              style={{
                boxShadow:
                  'inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -30px 60px rgba(0,0,0,0.35)',
              }}
            />
          </div>

          {/* Track Meta */}
          <div className="space-y-1">
            <h1
              dir={isRtlText(currentTrack.title) ? 'rtl' : 'ltr'}
              className={`text-lg font-bold tracking-tight text-white line-clamp-2 ${
                isRtlText(currentTrack.title) ? 'lyric-rtl text-right' : ''
              }`}
            >
              {currentTrack.title}
            </h1>
            <p className="text-sm font-medium text-white/70 truncate">
              {currentTrack.artist}
            </p>
            {currentTrack.album && (
              <p className="text-xs text-white/45 truncate">{currentTrack.album}</p>
            )}
          </div>

          {/* Badges: Release Date + Sync Provider */}
          <div className="flex flex-wrap items-center gap-1.5">
            {releaseLabel && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-white/85">
                <Calendar className="h-3 w-3 text-[var(--aether-secondary)]" />
                {releaseLabel}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white/75">
              <Sparkles className="h-3 w-3 text-[var(--aether-accent)]" />
              {getSyncTypeLabel(lyrics)}
            </span>
            {lyrics?.provider && (
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] text-white/50">
                {lyrics.provider}
              </span>
            )}
          </div>

          {/* Translation / Romanization / Share / Switch Quick Bar */}
          <div className="space-y-2 pt-1 border-t border-white/[0.08]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => updateLyricsSettings({ showTranslation: !showTranslation })}
                disabled={translationLoading}
                title="Toggle live AI translation"
                className={`flex flex-1 items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] cursor-pointer ${
                  showTranslation
                    ? 'border-[var(--aether-accent)]/60 bg-[var(--aether-accent)]/25 text-white'
                    : 'border-white/10 bg-white/[0.05] text-white/70 hover:text-white'
                }`}
              >
                {translationLoading && showTranslation ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Languages className="h-3 w-3" />
                )}
                Translate
              </button>
              <button
                type="button"
                onClick={() => updateLyricsSettings({ showRomanization: !showRomanization })}
                disabled={translationLoading}
                title="Toggle phonetic romanization"
                className={`flex flex-1 items-center justify-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] cursor-pointer ${
                  showRomanization
                    ? 'border-[var(--aether-secondary)]/60 bg-[var(--aether-secondary)]/25 text-white'
                    : 'border-white/10 bg-white/[0.05] text-white/70 hover:text-white'
                }`}
              >
                {translationLoading && showRomanization ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Type className="h-3 w-3" />
                )}
                Romanize
              </button>
              <FluidSelect
                value={translationLang}
                options={TRANSLATION_LANGS.map((l) => ({ value: l.code, label: l.label }))}
                onChange={(val) => updateLyricsSettings({ translationLang: val })}
                ariaLabel="Target language"
                size="sm"
                align="right"
                className="font-bold text-[11px]"
                menuClassName="min-w-[84px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => void runAiSyncLyrics()}
                disabled={aiSyncLoading || lyricsLoading}
                className="glass-pill flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-semibold text-white/85 hover:text-white disabled:opacity-50 cursor-pointer"
              >
                {aiSyncLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--aether-accent)]" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                )}
                {aiSyncLoading
                  ? 'Processing…'
                  : hasPlainText
                    ? 'AI Sync'
                    : 'AI Transcribe'}
              </button>
              <button
                type="button"
                onClick={() => void handleOpenSwitchModal()}
                className="glass-pill flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-semibold text-white/85 hover:text-white cursor-pointer"
              >
                <ListMusic className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                Switch Lyrics
              </button>
            </div>
          </div>

          {/* Timing Offset Stepper + Actions */}
          <div className="space-y-2 pt-1 border-t border-white/[0.08]">
            <div className="flex items-center justify-between text-[11px] text-white/55">
              <span>Timing Offset</span>
              <span className="font-mono text-white/85">
                {offsetMs >= 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
              </span>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
              <button
                type="button"
                onClick={() => void adjustLyricsOffset(-100)}
                className="glass-pill flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-medium text-white/80 hover:text-white cursor-pointer"
              >
                <Minus className="h-3 w-3" />
                100ms
              </button>
              <button
                type="button"
                onClick={() => void resetLyricsOffset()}
                title="Reset timing offset to 0ms"
                className="glass-pill flex h-8 w-8 items-center justify-center rounded-xl text-white/65 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void adjustLyricsOffset(100)}
                className="glass-pill flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-medium text-white/80 hover:text-white cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                100ms
              </button>
            </div>

            <div className="flex items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => void refreshLyrics()}
                disabled={lyricsLoading}
                className="glass-pill flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium text-white/80 hover:text-white disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${lyricsLoading ? 'animate-spin' : ''}`}
                />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  setShareMode((v) => !v);
                  setSelectedLineIndices([]);
                }}
                disabled={!isSynced && plainLines.length === 0}
                title="Select 1–4 lines to create a Liquid Glass quote card"
                className={`flex items-center justify-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] disabled:opacity-40 cursor-pointer ${
                  shareMode
                    ? 'border-[var(--aether-accent)] bg-[var(--aether-accent)]/30 text-white'
                    : 'glass-pill text-white/80 hover:text-white'
                }`}
              >
                <Share2 className="h-3.5 w-3.5" />
                Share
              </button>
              <button
                type="button"
                onClick={() => setCinemaOpen(true)}
                className="accent-glow-btn flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Clapperboard className="h-3.5 w-3.5" />
                Cinema
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT: Luminous Scrolling Spicy Lyrics Stage */}
      <div className="lyrics-font-surface relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl glass-panel">
        {/* Top & Bottom soft gradient masks */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 bg-gradient-to-b from-[#090b14]/80 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-20 bg-gradient-to-t from-[#090b14]/85 to-transparent" />

        <AnimatePresence>
          {shareMode && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: APPLE_EASE }}
              className="z-20 flex items-center justify-between border-b border-white/10 bg-black/50 px-5 py-2.5 backdrop-blur-md"
            >
              <span className="text-xs font-semibold text-white/90">
                Tap 1–4 lyric lines to build a quote card ({selectedLineIndices.length}/4)
              </span>
              <button
                type="button"
                onClick={() => {
                  setShareMode(false);
                  setSelectedLineIndices([]);
                }}
                className="text-xs font-semibold text-white/60 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {lyricsLoading || aiSyncLoading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-white/60">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--aether-secondary)]" />
            <span className="text-sm font-medium">
              {aiSyncLoading
                ? hasPlainText
                  ? 'AI syncing lyrics to audio…'
                  : 'AI transcribing audio to synced lyrics…'
                : 'Fetching synced lyrics…'}
            </span>
          </div>
        ) : lyrics?.sync_type === 'instrumental' ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
            <div
              className="flex h-24 w-24 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] animate-pulse-glow"
              style={{
                boxShadow:
                  '0 0 50px color-mix(in srgb, var(--aether-accent) 45%, transparent)',
              }}
            >
              <Disc3 className="h-10 w-10 text-white/85 animate-vinyl" />
            </div>
            <div>
              <h3 className="text-2xl font-bold text-white">Instrumental</h3>
              <p className="mt-1 text-sm text-white/55">
                Sit back and let the Overglow ambient visuals breathe with the music.
              </p>
            </div>
          </div>
        ) : isSynced && lyrics ? (
          <div
            ref={scrollContainerRef}
            onWheel={handleLyricsWheel}
            onTouchStart={handleLyricsTouchStart}
            onTouchMove={handleLyricsTouchMove}
            onTouchEnd={handleLyricsTouchEnd}
            onTouchCancel={handleLyricsTouchEnd}
            onPointerDown={handleLyricsPointerDown}
            onPointerMove={handleLyricsPointerMove}
            onPointerUp={handleLyricsPointerUp}
            onPointerCancel={handleLyricsPointerUp}
            onScroll={handleUserScroll}
            className="aether-scroll flex-1 overflow-y-auto px-8 py-28 space-y-6"
          >
            {instrumentalGap && instrumentalGap.afterIndex === -1 && (
              <InstrumentalDots progress={instrumentalGap.progress} />
            )}
            {lyrics.lines.map((line, idx) => {
              const rtl = isRtlText(line.text);
              const isBg = Boolean(line.is_background);
              const isDuetRight = !rtl && line.agent === 'v2';
              const isCurrent = idx === activeIdx;
              const isPast = activeIdx >= 0 && idx < activeIdx;
              const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : idx;
              const nextLine = lyrics.lines[idx + 1];
              const isSelected = shareMode && selectedLineIndices.includes(idx);

              const lineProgress = computeLineFillProgress(
                line,
                nextLine,
                effectiveMs,
                isCurrent,
                isPast
              );

              const words =
                lyricsSettings.highlightMode === 'word'
                  ? computeLineWords(
                      line,
                      nextLine,
                      effectiveMs,
                      isCurrent,
                      isPast
                    )
                  : null;

              const opacityClass = shareMode
                ? isSelected
                  ? 'opacity-100'
                  : 'opacity-75 hover:opacity-100'
                : isCurrent
                  ? 'opacity-100'
                  : dist === 1
                    ? 'opacity-55 hover:opacity-95'
                    : dist === 2
                      ? 'opacity-35 hover:opacity-90'
                      : 'opacity-22 hover:opacity-85';

              const blurStyle: React.CSSProperties =
                !shareMode && !isCurrent && dist >= 3
                  ? { filter: 'blur(0.7px)' }
                  : {};

              const transText = showTranslation
                ? (lyricsTranslation?.translations?.[idx] ?? line.translation ?? null)
                : null;
              const romText = showRomanization
                ? (lyricsTranslation?.romanizations?.[idx] ?? line.romanization ?? null)
                : null;
              const transRtl = transText ? isRtlText(transText) : false;

              return (
                <React.Fragment key={`${idx}-${line.start_ms}`}>
                  <button
                    ref={(el) => {
                      lineRefs.current[idx] = el;
                    }}
                    type="button"
                    dir={rtl ? 'rtl' : 'ltr'}
                    onClick={() => {
                      if (shareMode) {
                        toggleSelectLine(idx);
                        return;
                      }
                      resetScrollIntent();
                      setFreeScrolling(false);
                      lastActiveIdxRef.current = -1;
                      const rawTargetMs = Math.max(0, line.start_ms - offsetMs);
                      const maxSeekMs = durationMs > 500 ? durationMs - 250 : rawTargetMs;
                      const targetMs = durationMs > 500 ? Math.min(rawTargetMs, maxSeekMs) : rawTargetMs;
                      setLivePosMs(targetMs);
                      seekTo(targetMs);
                    }}
                    style={blurStyle}
                    className={`group block w-full rounded-2xl px-4 py-2 transition-[transform,opacity,background-color] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] cursor-pointer hover:bg-white/[0.04] hover:blur-none ${
                      rtl
                        ? 'text-right lyric-rtl'
                        : isDuetRight
                          ? 'text-right origin-right'
                          : 'text-left'
                    } ${opacityClass} ${isBg ? 'italic opacity-75' : ''} ${
                      isCurrent && !shareMode
                        ? isDuetRight
                          ? 'scale-[1.02] origin-right'
                          : 'scale-[1.02] origin-left'
                        : 'scale-100'
                    } ${
                      isSelected
                        ? 'bg-[var(--aether-accent)]/20 ring-1 ring-[var(--aether-accent)]/70'
                        : ''
                    }`}
                  >
                    <div
                      className={`font-bold tracking-tight leading-snug transition-colors duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                        isBg
                          ? 'text-base sm:text-lg'
                          : isCurrent
                            ? 'text-2xl sm:text-3xl md:text-[34px]'
                            : 'text-xl sm:text-2xl md:text-[26px]'
                      }`}
                    >
                      <span className="lyrics-scaled-line inline-block">
                        {words ? (
                          words.map((w, wIdx) => {
                            const cls = w.isActive
                              ? 'lyric-word lyric-word-active'
                              : w.isSung
                                ? 'lyric-word lyric-word-sung'
                                : isCurrent
                                  ? 'lyric-word'
                                  : 'lyric-word text-white/75';
                            return (
                              <React.Fragment key={wIdx}>
                                <span
                                  className={cls}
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
                            );
                          })
                        ) : lyricsSettings.highlightMode === 'fill' && isCurrent ? (
                          <span
                            className="lyric-line-fill"
                            style={getWordFillStyle(lineProgress, rtl)}
                          >
                            {renderTransformedText(line.text || '♪')}
                          </span>
                        ) : (
                          <span
                            className={
                              isCurrent
                                ? 'lyric-line-active'
                                : isPast
                                  ? 'text-white/85'
                                  : 'text-white/70'
                            }
                          >
                            {renderTransformedText(line.text || '♪')}
                          </span>
                        )}
                      </span>
                    </div>
                    {romText && (
                      <div className="mt-1 text-sm font-medium text-white/60">
                        {romText}
                      </div>
                    )}
                    {transText && (
                      <div
                        dir={transRtl ? 'rtl' : 'ltr'}
                        className={`mt-1 text-sm font-medium text-white/65 ${
                          transRtl ? 'lyric-rtl' : ''
                        }`}
                      >
                        {transText}
                      </div>
                    )}
                  </button>
                  {instrumentalGap && instrumentalGap.afterIndex === idx && (
                    <InstrumentalDots progress={instrumentalGap.progress} />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        ) : plainLines.length > 0 ? (
          <div className="aether-scroll flex-1 overflow-y-auto px-10 py-14 space-y-3">
            {plainLines.map((trimmed, idx) => {
              const rtl = isRtlText(trimmed);
              const isSelected = shareMode && selectedLineIndices.includes(idx);
              const transText = showTranslation
                ? (lyricsTranslation?.translations?.[idx] ?? null)
                : null;
              const romText = showRomanization
                ? (lyricsTranslation?.romanizations?.[idx] ?? null)
                : null;
              const transRtl = transText ? isRtlText(transText) : false;
              return (
                <div
                  key={idx}
                  dir={rtl ? 'rtl' : 'ltr'}
                  onClick={() => {
                    if (shareMode) toggleSelectLine(idx);
                  }}
                  className={`rounded-xl px-3 py-1.5 transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                    shareMode ? 'cursor-pointer hover:bg-white/[0.06]' : ''
                  } ${
                    isSelected
                      ? 'bg-[var(--aether-accent)]/20 ring-1 ring-[var(--aether-accent)]/70'
                      : ''
                  } ${rtl ? 'text-right lyric-rtl' : 'text-left'}`}
                >
                  <p className="text-xl font-semibold leading-relaxed text-white/85">
                    <span className="lyrics-scaled-line inline-block">
                      {renderTransformedText(trimmed)}
                    </span>
                  </p>
                  {romText && (
                    <div className="mt-0.5 text-sm font-medium text-white/60">{romText}</div>
                  )}
                  {transText && (
                    <div
                      dir={transRtl ? 'rtl' : 'ltr'}
                      className={`mt-0.5 text-sm font-medium text-white/65 ${
                        transRtl ? 'lyric-rtl' : ''
                      }`}
                    >
                      {transText}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <Mic2 className="h-10 w-10 text-white/30" />
            <div className="text-base font-semibold text-white/80">
              No lyrics found for this track
            </div>
            <p className="max-w-xs text-xs text-white/45">
              Transcribe synced lyrics directly from the audio with AI, switch providers, or paste custom LRC.
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void runAiSyncLyrics()}
                className="accent-glow-btn flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Wand2 className="h-3.5 w-3.5" />
                AI Transcribe
              </button>
              <button
                type="button"
                onClick={() => void handleOpenSwitchModal()}
                className="glass-pill rounded-full px-4 py-1.5 text-xs font-semibold text-white/85 cursor-pointer"
              >
                Switch / Paste LRC
              </button>
              <button
                type="button"
                onClick={() => void refreshLyrics()}
                className="glass-pill rounded-full px-4 py-1.5 text-xs font-semibold text-white/85 cursor-pointer"
              >
                Try Again
              </button>
            </div>
          </div>
        )}

        {/* Floating Create Quote Card bar when lines are selected */}
        <AnimatePresence>
          {shareMode && selectedLineIndices.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18, ease: APPLE_EASE }}
              className="absolute bottom-5 inset-x-6 z-20 flex items-center justify-between rounded-2xl border border-white/15 bg-black/75 px-4 py-3 backdrop-blur-xl shadow-2xl"
            >
              <span className="text-xs font-semibold text-white/90">
                {selectedLineIndices.length} line{selectedLineIndices.length > 1 ? 's' : ''} selected
              </span>
              <button
                type="button"
                onClick={() => void handleCreateQuoteCard()}
                disabled={quoteRendering}
                className="accent-glow-btn flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {quoteRendering ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Share2 className="h-3.5 w-3.5" />
                )}
                Create Card
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Free-Scroll "Resume sync" floating pill */}
        <AnimatePresence>
          {freeScrolling && isSynced && !shareMode && (
            <motion.button
              type="button"
              onClick={handleResumeSync}
              initial={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
              animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
              transition={{ duration: 0.18, ease: APPLE_EASE }}
              className="accent-glow-btn absolute bottom-5 right-6 z-20 flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white shadow-2xl cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Resume sync
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Switch Lyrics Modal */}
      <AnimatePresence>
        {switchModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
            onClick={() => setSwitchModalOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
              animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
              transition={{ duration: 0.22, ease: APPLE_EASE }}
              className="glass-panel flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#0c0f1d]/95 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-white">Switch Lyrics</h3>
                <p className="text-xs text-white/50 truncate max-w-sm">
                  {currentTrack.title} — {currentTrack.artist}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSwitchModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-white/70 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-2 border-b border-white/10 px-6 py-3">
              <button
                type="button"
                onClick={() => setSwitchTab('candidates')}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] cursor-pointer ${
                  switchTab === 'candidates'
                    ? 'bg-white text-black'
                    : 'bg-white/5 text-white/70 hover:text-white'
                }`}
              >
                <ListMusic className="h-3.5 w-3.5" />
                Search Results
              </button>
              <button
                type="button"
                onClick={() => setSwitchTab('custom')}
                className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] cursor-pointer ${
                  switchTab === 'custom'
                    ? 'bg-white text-black'
                    : 'bg-white/5 text-white/70 hover:text-white'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Custom .lrc
              </button>
            </div>

            <div className="aether-scroll flex-1 overflow-y-auto p-6">
              {switchTab === 'candidates' ? (
                candidatesLoading ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-12 text-white/60">
                    <Loader2 className="h-6 w-6 animate-spin text-[var(--aether-secondary)]" />
                    <span className="text-xs">Searching lyric providers…</span>
                  </div>
                ) : candidatesError ? (
                  <div className="py-10 text-center text-xs text-rose-300">
                    {candidatesError}
                  </div>
                ) : candidates.length === 0 ? (
                  <div className="py-10 text-center text-xs text-white/50">
                    No alternative lyric candidates found. Try pasting custom .lrc or using AI Transcribe.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {candidates.map((cand) => {
                      const diffSec =
                        cand.duration_diff_ms != null
                          ? Math.round(cand.duration_diff_ms / 1000)
                          : null;
                      return (
                        <div
                          key={cand.id}
                          className="flex items-start justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 hover:border-white/20 transition-colors"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white/90">
                                {cand.provider}
                              </span>
                              <span className="rounded-full bg-[var(--aether-accent)]/25 px-2 py-0.5 text-[10px] font-semibold text-white/90">
                                {cand.sync_type === 'word'
                                  ? 'Word-Synced'
                                  : cand.sync_type === 'line'
                                    ? 'Line-Synced'
                                    : 'Plain'}
                              </span>
                              {diffSec != null && (
                                <span className="text-[10px] font-mono text-white/50">
                                  {diffSec >= 0 ? `+${diffSec}s` : `${diffSec}s`}
                                </span>
                              )}
                            </div>
                            <div className="truncate text-xs font-semibold text-white">
                              {cand.title} — {cand.artist}
                            </div>
                            {cand.preview && (
                              <p className="line-clamp-2 text-[11px] text-white/55">
                                {cand.preview}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleUseCandidate(cand)}
                            className="accent-glow-btn shrink-0 flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Use
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-white/65">
                      Paste timestamped .lrc or plain lyrics, or load a file:
                    </span>
                    <label className="glass-pill flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-white/85 hover:text-white cursor-pointer">
                      <Upload className="h-3.5 w-3.5" />
                      Import .lrc
                      <input
                        type="file"
                        accept=".lrc,.txt"
                        onChange={handleLrcFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <textarea
                    value={customLrcText}
                    onChange={(e) => setCustomLrcText(e.target.value)}
                    rows={10}
                    placeholder="[00:12.40] First synced line&#10;[00:16.80] Second synced line"
                    className="w-full rounded-2xl border border-white/15 bg-black/40 p-3.5 font-mono text-xs text-white placeholder-white/30 outline-none focus:border-white/35"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleSaveCustomLrc()}
                      disabled={!customLrcText.trim()}
                      className="accent-glow-btn rounded-xl px-5 py-2 text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
                    >
                      Save Custom Lyrics
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
        )}
      </AnimatePresence>

      {/* Quote Card Preview Modal */}
      <AnimatePresence>
        {quoteCardUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: APPLE_EASE }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
            onClick={() => setQuoteCardUrl(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
              animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
              transition={{ duration: 0.22, ease: APPLE_EASE }}
              className="glass-panel flex max-h-[90vh] w-full max-w-md flex-col items-center gap-4 overflow-hidden rounded-3xl border border-white/15 bg-[#0c0f1d]/95 p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex w-full items-center justify-between">
              <h3 className="text-sm font-bold text-white">Lyric Quote Card</h3>
              <button
                type="button"
                onClick={() => setQuoteCardUrl(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/5 text-white/70 hover:bg-white/15 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <img
              src={quoteCardUrl}
              alt="Lyric Quote Card"
              className="max-h-[65vh] w-auto rounded-2xl border border-white/15 shadow-2xl"
            />
            <div className="flex w-full items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyQuoteImage()}
                className="glass-pill flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold text-white/90 hover:text-white cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Image
              </button>
              <button
                type="button"
                onClick={handleDownloadQuoteImage}
                className="accent-glow-btn flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download PNG
              </button>
            </div>
          </motion.div>
        </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
