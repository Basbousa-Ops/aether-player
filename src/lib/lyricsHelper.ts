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
