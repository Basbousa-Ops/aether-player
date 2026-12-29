import type { LyricLine, LyricsData, LyricWord } from '../types/aether';

export interface ComputedWord {
  text: string;
  progress: number; // 0 = unsung, 0..1 = active sweep, 1 = sung
  isActive: boolean;
  isSung: boolean;
}

/**
 * Find the currently active lyric line index given effective time (posMs + offsetMs).
 */
export function findActiveLineIndex(lines: LyricLine[], effectiveMs: number): number {
  if (!lines || lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (effectiveMs >= lines[i].start_ms) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

/**
 * Compute per-word karaoke progress for a given lyric line.
 * Uses exact `line.words[]` timestamps when available, and otherwise synthesizes
 * natural character-weighted word sweep across `[line.start_ms, lineEndMs]`.
 */
export function computeLineWords(
  line: LyricLine,
  nextLine: LyricLine | undefined,
  effectiveMs: number,
  isCurrentLine: boolean,
  isPastLine: boolean
): ComputedWord[] {
  const words: LyricWord[] =
    line.words && line.words.length > 0
      ? line.words
      : synthesizeWeightedWords(line, nextLine);

  if (words.length === 0) {
    return [
      {
        text: line.text,
        progress: isPastLine ? 1 : isCurrentLine ? 1 : 0,
        isActive: isCurrentLine,
        isSung: isPastLine,
      },
    ];
  }

  return words.map((w) => {
    if (isPastLine) {
      return { text: w.text, progress: 1, isActive: false, isSung: true };
    }
    if (!isCurrentLine) {
      return { text: w.text, progress: 0, isActive: false, isSung: false };
    }
    const dur = Math.max(80, w.end_ms - w.start_ms);
    if (effectiveMs <= w.start_ms) {
      return { text: w.text, progress: 0, isActive: false, isSung: false };
    }
    if (effectiveMs >= w.end_ms) {
      return { text: w.text, progress: 1, isActive: false, isSung: true };
    }
    const progress = Math.max(0, Math.min(1, (effectiveMs - w.start_ms) / dur));
    return {
      text: w.text,
      progress,
      isActive: true,
      isSung: false,
    };
  });
}

function synthesizeWeightedWords(
  line: LyricLine,
  nextLine: LyricLine | undefined
): LyricWord[] {
  const tokens = line.text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const startMs = line.start_ms;
  let endMs = line.end_ms;
  if (!endMs || endMs <= startMs + 150) {
    if (nextLine && nextLine.start_ms > startMs + 250) {
      endMs = Math.min(startMs + 6500, nextLine.start_ms - 80);
    } else {
      endMs = startMs + Math.max(1800, tokens.length * 420);
    }
  }
  const totalDur = Math.max(300, endMs - startMs);
  const weights = tokens.map((t) => Math.max(2, t.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = startMs;
  return tokens.map((token, idx) => {
    const share = (weights[idx] / totalWeight) * totalDur;
    const wStart = cursor;
    const wEnd = idx === tokens.length - 1 ? endMs : cursor + share;
    cursor = wEnd;
    return {
      text: token,
      start_ms: wStart,
      end_ms: wEnd,
    };
  });
}

/**
 * Returns a smooth directional linear-gradient background for a partially-sung karaoke word.
 */
export function getWordFillStyle(progress: number, rtl: boolean): React.CSSProperties {
  const pct = Math.round(progress * 100);
  const feather = 14;
  const dir = rtl ? 'to left' : 'to right';
  const stopA = Math.max(0, pct - feather);
  const stopB = Math.min(100, pct + feather);
  return {
    backgroundImage: `linear-gradient(${dir}, #ffffff ${stopA}%, rgba(255,255,255,0.95) ${pct}%, rgba(255,255,255,0.3) ${stopB}%)`,
  };
}

export function isRealSyncedLyrics(lyrics: LyricsData | null | undefined): boolean {
  if (!lyrics) return false;
  if (lyrics.provider?.endsWith('-auto-sync')) return false;
  return (
    (lyrics.sync_type === 'word' || lyrics.sync_type === 'line') &&
    Array.isArray(lyrics.lines) &&
    lyrics.lines.length > 0
  );
}

export function getSyncTypeLabel(lyrics: LyricsData | null): string {
  if (!lyrics) return 'No Lyrics';
  if (lyrics.provider?.endsWith('-auto-sync')) return 'Plain Lyrics';
  switch (lyrics.sync_type) {
    case 'word':
      return 'Word-Synced';
    case 'line':
      return 'Line-Synced';
    case 'plain':
      return 'Plain Lyrics';
    case 'instrumental':
      return 'Instrumental';
    default:
      return 'Unavailable';
  }
}
