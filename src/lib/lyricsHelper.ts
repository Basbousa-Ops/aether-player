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

const CJK_CHAR_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7A3]/;
const LATIN_VOWEL_GROUP_RE = /[aeiouyàáâãäåæèéêëìíîïòóôõöøùúûüýÿ]+/gi;
const PAUSE_PUNCT_RE = /[,;:—–…،、.!?]+$/;

function estimateTokenSyllables(token: string): number {
  const cleaned = token.replace(/[^\p{L}\p{N}]/gu, '');
  if (!cleaned) return 1;

  let cjkCount = 0;
  for (const ch of cleaned) {
    if (CJK_CHAR_RE.test(ch)) cjkCount += 1;
  }
  if (cjkCount > 0) {
    return Math.max(1, cjkCount + Math.ceil((cleaned.length - cjkCount) / 3));
  }

  const vowelGroups = cleaned.match(LATIN_VOWEL_GROUP_RE);
  if (vowelGroups && vowelGroups.length > 0) {
    let count = vowelGroups.length;
    if (cleaned.length > 3 && /e$/i.test(cleaned) && !/le$/i.test(cleaned)) {
      count = Math.max(1, count - 1);
    }
    return Math.max(1, count);
  }

  // Arabic, Cyrillic, etc.: ~2.2 letters per sung syllable
  return Math.max(1, Math.round(cleaned.length / 2.2));
}

/**
 * Estimate a natural vocal singing duration (ms) for a lyric line based on
 * syllable/word count and mid-line punctuation pauses, clamped to [700, 5200]ms.
 */
export function estimateVocalDurationMs(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 900;

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 900;

  let syllables = 0;
  let pauseMs = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    syllables += estimateTokenSyllables(tok);
    if (i < tokens.length - 1 && PAUSE_PUNCT_RE.test(tok)) {
      pauseMs += 140;
    }
  }

  // Natural singing pace: ~225ms per syllable + onset/tail breathing room
  const bySyllables = syllables * 225 + 180 + pauseMs;
  const byWords = tokens.length * 340 + 180 + pauseMs;
  const estimated = Math.round(bySyllables * 0.65 + byWords * 0.35);
  return Math.max(700, Math.min(5200, estimated));
}

function clampLastWordEndMs(word: LyricWord): number {
  const charCount = Math.max(1, word.text.trim().length);
  const maxLastWordDur = Math.max(600, Math.min(2000, charCount * 180));
  if (word.end_ms <= word.start_ms) {
    return word.start_ms + Math.min(600, maxLastWordDur);
  }
  return Math.min(word.end_ms, word.start_ms + maxLastWordDur);
}

/**
 * Compute the effective vocal end timestamp (ms) for a lyric line.
 * - If real per-word timestamps exist, uses the last word's end_ms (clamped if absurdly long).
 * - For line-synced LRC, ignores inflated `line.end_ms` (often set to `next_start`) and caps
 *   to `min(availableMs, estimateVocalDurationMs(line.text))`.
 */
export function getEffectiveLineEndMs(
  line: LyricLine,
  nextLine: LyricLine | undefined
): number {
  if (line.words && line.words.length > 0) {
    const last = line.words[line.words.length - 1];
    return Math.max(line.start_ms + 300, clampLastWordEndMs(last));
  }

  const availableMs =
    nextLine && nextLine.start_ms > line.start_ms + 380
      ? Math.max(300, nextLine.start_ms - line.start_ms - 80)
      : Infinity;
  return line.start_ms + Math.min(availableMs, estimateVocalDurationMs(line.text));
}

/**
 * Resolve per-word timing entries for a lyric line, using exact `line.words[]`
 * when available (with last-word gap clamping) or synthesizing syllable-weighted words.
 */
export function resolveLineWords(
  line: LyricLine,
  nextLine: LyricLine | undefined
): LyricWord[] {
  if (line.words && line.words.length > 0) {
    const lastIdx = line.words.length - 1;
    const last = line.words[lastIdx];
    const clampedEnd = clampLastWordEndMs(last);
    if (clampedEnd === last.end_ms) {
      return line.words;
    }
    const copy = line.words.slice();
    copy[lastIdx] = { ...last, end_ms: clampedEnd };
    return copy;
  }
  return synthesizeWeightedWords(line, nextLine);
}

/**
 * Compute per-word karaoke progress for a given lyric line.
 * Uses exact `line.words[]` timestamps when available, and otherwise synthesizes
 * natural syllable/character-weighted word sweep across `[line.start_ms, effectiveEndMs]`.
 */
export function computeLineWords(
  line: LyricLine,
  nextLine: LyricLine | undefined,
  effectiveMs: number,
  isCurrentLine: boolean,
  isPastLine: boolean
): ComputedWord[] {
  const words: LyricWord[] = resolveLineWords(line, nextLine);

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

/**
 * Compute continuous 0..1 fill progress for `highlightMode === 'fill'`.
 * - When real `line.words` exist, maps `effectiveMs` piecewise through word timestamps
 *   weighted by character length so Fill mode follows the singer's real vocal timing.
 * - Otherwise computes progress against `[line.start_ms, getEffectiveLineEndMs(line, nextLine)]`.
 */
export function computeLineFillProgress(
  line: LyricLine,
  nextLine: LyricLine | undefined,
  effectiveMs: number,
  isCurrent: boolean,
  isPast: boolean
): number {
  if (isPast) return 1;
  if (!isCurrent) return 0;

  if (line.words && line.words.length > 0) {
    const words = resolveLineWords(line, nextLine);
    const weights = words.map((w) => Math.max(1, w.text.trim().length));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    if (totalWeight <= 0) return 0;

    if (effectiveMs <= words[0].start_ms) return 0;
    const lastWord = words[words.length - 1];
    if (effectiveMs >= lastWord.end_ms) return 1;

    let accWeight = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const weight = weights[i];
      if (effectiveMs < w.start_ms) {
        return accWeight / totalWeight;
      }
      if (effectiveMs < w.end_ms) {
        const dur = Math.max(50, w.end_ms - w.start_ms);
        const local = Math.max(0, Math.min(1, (effectiveMs - w.start_ms) / dur));
        return (accWeight + weight * local) / totalWeight;
      }
      accWeight += weight;
    }
    return 1;
  }

  const endMs = getEffectiveLineEndMs(line, nextLine);
  return Math.max(
    0,
    Math.min(1, (effectiveMs - line.start_ms) / Math.max(300, endMs - line.start_ms))
  );
}

function synthesizeWeightedWords(
  line: LyricLine,
  nextLine: LyricLine | undefined
): LyricWord[] {
  const tokens = line.text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];

  const startMs = line.start_ms;
  const endMs = getEffectiveLineEndMs(line, nextLine);
  const totalDur = Math.max(300, endMs - startMs);
  const weights = tokens.map((token, idx) => {
    const sylWeight = estimateTokenSyllables(token) * 1.4;
    const charWeight = Math.max(2, token.replace(/[^\p{L}\p{N}]/gu, '').length) * 0.45;
    const pauseWeight =
      idx < tokens.length - 1 && PAUSE_PUNCT_RE.test(token) ? 1.15 : 0;
    return Math.max(1.5, sylWeight + charWeight + pauseWeight);
  });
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

export interface FuriganaSegment {
  base: string;
  reading?: string;
}

/**
 * Deterministic pure-TS parser for inline furigana annotations:
 * supports `漢字(かな)`, `漢字[かな]`, and `漢字《かな》`.
 * Unannotated text and normal parentheticals pass through safely.
 */
export function parseFurigana(text: string): FuriganaSegment[] {
  if (!text) return [];
  const pattern =
    /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆]+)(?:\(([\u3040-\u30FFーA-Za-z0-9\s]+)\)|\[([^\[\]]+)\]|《([^《》]+)》)|([^\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆]+?)《([^《》]+)》/g;

  const segments: FuriganaSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ base: text.slice(lastIndex, match.index) });
    }
    if (match[1]) {
      const reading = (match[2] ?? match[3] ?? match[4] ?? '').trim();
      segments.push({
        base: match[1],
        reading: reading || undefined,
      });
    } else if (match[5]) {
      segments.push({
        base: match[5],
        reading: match[6]?.trim() || undefined,
      });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({ base: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ base: text }];
}

const KANA_DIGRAPHS: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo',
  ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo',
  ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo',
  てぃ: 'ti', でぃ: 'di', とぅ: 'tu', どぅ: 'du',
  うぃ: 'wi', うぇ: 'we', うぉ: 'wo',
  ちぇ: 'che', しぇ: 'she', じぇ: 'je',
  ヴぁ: 'va', ヴぃ: 'vi', ヴぇ: 've', ヴぉ: 'vo', ヴゅ: 'vyu',
  ゔぁ: 'va', ゔぃ: 'vi', ゔぇ: 've', ゔぉ: 'vo', ゔゅ: 'vyu',
};

const KANA_SINGLE: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', ゐ: 'wi', ゑ: 'we', を: 'o', ん: 'n',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ゃ: 'ya', ゅ: 'yu', ょ: 'yo', ゎ: 'wa', ヴ: 'v', ゔ: 'v',
};

const HANGUL_INITIAL = [
  'g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's',
  'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h',
];
const HANGUL_MEDIAL = [
  'a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa',
  'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i',
];
const HANGUL_FINAL = [
  '', 'k', 'k', 'ks', 'n', 'nj', 'nh', 't', 'l', 'lk',
  'lm', 'lb', 'ls', 'lt', 'lp', 'lh', 'm', 'p', 'ps', 't',
  't', 'ng', 't', 't', 'k', 't', 'p', 't',
];

function katakanaToHiraganaChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (code >= 0x30a1 && code <= 0x30f6) {
    return String.fromCharCode(code - 0x60);
  }
  return ch;
}

/**
 * Deterministic pure-TS CJK romanizer:
 * - Hiragana & Katakana -> Hepburn Romaji
 * - Hangul Syllables (0xAC00..0xD7A3) -> Revised Romanization of Korean
 * - Hanzi / Latin / punctuation -> safe pass-through
 */
export function romanizeCjk(text: string): string {
  if (!text) return '';
  let out = '';
  const chars = Array.from(text);

  for (let i = 0; i < chars.length; i++) {
    const raw = chars[i];
    const code = raw.charCodeAt(0);

    // Hangul syllables
    if (code >= 0xac00 && code <= 0xd7a3) {
      const sIndex = code - 0xac00;
      const l = Math.floor(sIndex / 588);
      const v = Math.floor((sIndex % 588) / 28);
      const t = sIndex % 28;
      out += (HANGUL_INITIAL[l] ?? '') + (HANGUL_MEDIAL[v] ?? '') + (HANGUL_FINAL[t] ?? '');
      continue;
    }

    const hira = katakanaToHiraganaChar(raw);

    // Small tsu (geminate consonant)
    if (hira === 'っ' && i + 1 < chars.length) {
      const nextHira = katakanaToHiraganaChar(chars[i + 1]);
      const nextTwo = i + 2 < chars.length ? nextHira + katakanaToHiraganaChar(chars[i + 2]) : '';
      const nextRom = KANA_DIGRAPHS[nextTwo] ?? KANA_SINGLE[nextHira] ?? '';
      if (nextRom && /^[a-z]/.test(nextRom)) {
        out += nextRom.startsWith('ch') ? 't' : nextRom[0];
        continue;
      }
    }

    // Long vowel mark (katakana 'ー')
    if (raw === 'ー') {
      const lastChar = out[out.length - 1];
      if (lastChar && /[aeiou]/.test(lastChar)) {
        out += lastChar;
      }
      continue;
    }

    // Check 2-char kana digraph
    if (i + 1 < chars.length) {
      const pair = hira + katakanaToHiraganaChar(chars[i + 1]);
      if (KANA_DIGRAPHS[pair]) {
        out += KANA_DIGRAPHS[pair];
        i += 1;
        continue;
      }
    }

    if (KANA_SINGLE[hira]) {
      out += KANA_SINGLE[hira];
      continue;
    }

    out += raw;
  }

  return out;
}

export interface InstrumentalGapInfo {
  progress: number; // 0..1 across the instrumental gap
  remainingMs: number;
  afterIndex: number; // -1 if before first line, else index of preceding line
}

/**
 * Detects whether `effectiveMs` falls inside an instrumental break longer than `minGapMs` (default 5000ms),
 * either before the first line or between two consecutive lines.
 */
export function getInstrumentalGapProgress(
  lines: LyricLine[],
  effectiveMs: number,
  minGapMs = 5000
): InstrumentalGapInfo | null {
  if (!lines || lines.length === 0) return null;

  // Intro gap before first lyric line
  const firstStart = lines[0].start_ms;
  if (firstStart > minGapMs && effectiveMs >= 0 && effectiveMs < firstStart) {
    return {
      progress: Math.max(0, Math.min(1, effectiveMs / firstStart)),
      remainingMs: Math.max(0, firstStart - effectiveMs),
      afterIndex: -1,
    };
  }

  // Interlude gap between line[i] and line[i + 1]
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i];
    const next = lines[i + 1];
    const lineEnd = getEffectiveLineEndMs(line, next);
    const gap = next.start_ms - lineEnd;
    if (gap > minGapMs && effectiveMs >= lineEnd && effectiveMs < next.start_ms) {
      return {
        progress: Math.max(0, Math.min(1, (effectiveMs - lineEnd) / gap)),
        remainingMs: Math.max(0, next.start_ms - effectiveMs),
        afterIndex: i,
      };
    }
  }

  return null;
}

export interface LyricQuoteCardOptions {
  lines: string[];
  title: string;
  artist: string;
  artworkUrl?: string | null;
  accentColor?: string;
  secondaryColor?: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Renders a 1080x1350 Liquid Glass lyric quote card PNG onto an offscreen canvas.
 */
export async function renderLyricQuoteCard(
  opts: LyricQuoteCardOptions
): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const accent = opts.accentColor || '#7c6cff';
  const secondary = opts.secondaryColor || '#38bdf8';

  // Base dark gradient
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#090b16');
  bgGrad.addColorStop(0.5, '#111428');
  bgGrad.addColorStop(1, '#070812');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Ambient glow orbs
  const orb1 = ctx.createRadialGradient(W * 0.2, H * 0.18, 40, W * 0.2, H * 0.18, 560);
  orb1.addColorStop(0, `${accent}88`);
  orb1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, W, H);

  const orb2 = ctx.createRadialGradient(W * 0.85, H * 0.82, 40, W * 0.85, H * 0.82, 540);
  orb2.addColorStop(0, `${secondary}66`);
  orb2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, W, H);

  // Optional album art load
  let artImg: HTMLImageElement | null = null;
  if (opts.artworkUrl) {
    try {
      artImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = opts.artworkUrl!;
      });
    } catch {
      artImg = null;
    }
  }

  // Subtle blurred artwork wash behind glass card
  if (artImg) {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.filter = 'blur(48px)';
    ctx.drawImage(artImg, -80, -80, W + 160, H + 160);
    ctx.restore();
  }

  // Liquid Glass card container
  const pad = 76;
  const cardX = pad;
  const cardY = 96;
  const cardW = W - pad * 2;
  const cardH = H - 192;

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.fillStyle = 'rgba(15, 18, 32, 0.58)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.stroke();
  ctx.restore();

  // Header: Album Art + Track Title & Artist
  const headerY = cardY + 64;
  const artSize = 112;
  const artX = cardX + 64;
  if (artImg) {
    ctx.save();
    drawRoundedRect(ctx, artX, headerY, artSize, artSize, 22);
    ctx.clip();
    ctx.drawImage(artImg, artX, headerY, artSize, artSize);
    ctx.restore();
  } else {
    ctx.save();
    drawRoundedRect(ctx, artX, headerY, artSize, artSize, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fill();
    ctx.restore();
  }

  const metaX = artX + artSize + 28;
  const metaMaxW = cardW - 64 * 2 - artSize - 28;
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 34px "Inter", "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const titleLines = wrapCanvasText(ctx, opts.title, metaMaxW).slice(0, 2);
  titleLines.forEach((tl, i) => {
    ctx.fillText(tl, metaX, headerY + 14 + i * 40, metaMaxW);
  });

  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.font = '500 26px "Inter", "Segoe UI", sans-serif';
  ctx.fillText(opts.artist, metaX, headerY + 14 + titleLines.length * 40 + 8, metaMaxW);

  // Lyric Lines
  const lyricsTop = headerY + artSize + 72;
  const lyricsBottom = cardY + cardH - 110;
  const lyricsMaxW = cardW - 128;
  const selected = opts.lines.filter((l) => l.trim().length > 0).slice(0, 4);
  const isRtl = selected.some((l) => /[\u0600-\u06FF\u0750-\u077F\u0590-\u05FF]/.test(l));

  ctx.font = '800 50px "Inter", "Segoe UI", "Cairo", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.direction = isRtl ? 'rtl' : 'ltr';

  const renderedBlocks: string[][] = selected.map((line) =>
    wrapCanvasText(ctx, line, lyricsMaxW)
  );
  const totalLineCount = renderedBlocks.reduce((acc, b) => acc + b.length, 0);
  const lineHeight = totalLineCount > 7 ? 60 : 68;
  const blockGap = 28;
  const totalH =
    totalLineCount * lineHeight + Math.max(0, renderedBlocks.length - 1) * blockGap;
  let cursorY = lyricsTop + Math.max(0, (lyricsBottom - lyricsTop - totalH) / 2);
  const textX = isRtl ? cardX + cardW - 64 : cardX + 64;

  for (const block of renderedBlocks) {
    for (const sub of block) {
      if (cursorY + lineHeight <= lyricsBottom + 20) {
        ctx.fillText(sub, textX, cursorY, lyricsMaxW);
      }
      cursorY += lineHeight;
    }
    cursorY += blockGap;
  }

  // Footer Watermark
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '600 22px "Inter", "Segoe UI", sans-serif';
  ctx.fillText('Aether Player', cardX + 64, cardY + cardH - 64);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to export PNG'));
    }, 'image/png');
  });
}
