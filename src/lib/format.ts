import type { ArtworkQuality, Track } from '../types/aether';
import { api, isTauriEnv } from './tauri';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const RTL_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u0590-\u05FF]/;

export function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  return formatTime(sec * 1000);
}

export function formatSecPrecise(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00.0';
  const minutes = Math.floor(sec / 60);
  const rem = sec % 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${minutes}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export function formatDurationLong(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0m';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d ${minutes}m`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return seconds > 0 && minutes < 10 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${seconds}s`;
}

export function formatReleaseDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  const trimmed = dateStr.trim();
  if (!trimmed) return '';

  // ISO full date: YYYY-MM-DD (optionally with T...)
  const fullMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (fullMatch) {
    const year = parseInt(fullMatch[1], 10);
    const month = parseInt(fullMatch[2], 10);
    const day = parseInt(fullMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${MONTHS_SHORT[month - 1]} ${day}, ${year}`;
    }
    return String(year);
  }

  // Year-Month: YYYY-MM
  const ymMatch = trimmed.match(/^(\d{4})-(\d{1,2})$/);
  if (ymMatch) {
    const year = parseInt(ymMatch[1], 10);
    const month = parseInt(ymMatch[2], 10);
    if (month >= 1 && month <= 12) {
      return `${MONTHS_SHORT[month - 1]} ${year}`;
    }
    return String(year);
  }

  // Year only: YYYY
  const yearMatch = trimmed.match(/^(\d{4})$/);
  if (yearMatch) {
    return yearMatch[1];
  }

  // Fallback: try Date parsing for human strings like "March 20, 2020"
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() > 1900) {
    return `${MONTHS_SHORT[parsed.getUTCMonth()]} ${parsed.getUTCDate()}, ${parsed.getUTCFullYear()}`;
  }

  return trimmed;
}

export function extractReleaseYear(dateStr?: string | null): string {
  if (!dateStr) return '';
  const match = dateStr.match(/\b(19|20)\d{2}\b/);
  return match ? match[0] : '';
}

export function isRtlText(text: string): boolean {
  if (!text) return false;
  return RTL_REGEX.test(text);
}

export function getProxiedArtworkUrl(
  artworkUrl?: string | null,
  proxyPort?: number | null
): string {
  if (!artworkUrl) return '';
  if (!proxyPort || proxyPort <= 0) return artworkUrl;
  if (
    artworkUrl.startsWith('http://127.0.0.1:') ||
    artworkUrl.startsWith('http://localhost:') ||
    artworkUrl.startsWith('data:') ||
    artworkUrl.startsWith('blob:')
  ) {
    return artworkUrl;
  }
  if (artworkUrl.startsWith('http://') || artworkUrl.startsWith('https://')) {
    return `http://127.0.0.1:${proxyPort}/artwork?url=${encodeURIComponent(artworkUrl)}`;
  }
  return artworkUrl;
}

const LS_ARTWORK_QUALITY = 'aether_artwork_quality_v1';

export function getStoredArtworkQuality(): ArtworkQuality {
  try {
    const raw = localStorage.getItem(LS_ARTWORK_QUALITY);
    if (raw === 'low' || raw === 'default' || raw === 'highest') return raw;
  } catch {
    // ignore
  }
  return 'default';
}

export function setStoredArtworkQuality(quality: ArtworkQuality): void {
  try {
    localStorage.setItem(LS_ARTWORK_QUALITY, quality);
  } catch {
    // ignore
  }
}

/**
 * HiDPI-smart artwork URL optimizer:
 * - 'thumb': crisp 256–320px thumbnails for rows/bars on HiDPI displays.
 * - 'card': crisp 512–640px artwork for grids/cards.
 * - 'hero': high-res artwork (640–1080px) for Now Playing / Cinema / Playlist covers.
 */
export function getThumbnailUrl(
  artworkUrl?: string | null,
  proxyPort?: number | null,
  size: 'thumb' | 'card' | 'hero' = 'card',
  quality?: ArtworkQuality
): string {
  if (!artworkUrl) return '';
  let optimized = artworkUrl;
  const resolvedQuality = quality ?? getStoredArtworkQuality();

  const isGoogleThumb =
    optimized.includes('googleusercontent.com') ||
    optimized.includes('ggpht.com');

  if (isGoogleThumb) {
    let targetParam = '=w512-h512-l95-rj';
    if (size === 'hero') {
      targetParam =
        resolvedQuality === 'low'
          ? '=w512-h512-l88-rj'
          : '=w1080-h1080-l95-rj';
    } else if (size === 'thumb') {
      targetParam =
        resolvedQuality === 'low'
          ? '=w160-h160-l85-rj'
          : resolvedQuality === 'highest'
            ? '=w320-h320-l95-rj'
            : '=w256-h256-l95-rj';
    } else {
      targetParam =
        resolvedQuality === 'low'
          ? '=w226-h226-l85-rj'
          : resolvedQuality === 'highest'
            ? '=w640-h640-l95-rj'
            : '=w512-h512-l95-rj';
    }

    if (/=w\d+-h\d+[^&?]*/.test(optimized)) {
      optimized = optimized.replace(/=w\d+-h\d+[^&?]*/, targetParam);
    } else if (/=s\d+[^&?]*/.test(optimized)) {
      optimized = optimized.replace(/=s\d+[^&?]*/, targetParam);
    }
  } else if (optimized.includes('i.scdn.co/image/')) {
    if (size === 'thumb') {
      // Upgrade tiny 64px Spotify thumbnails to 300px; use 640px for highest quality.
      if (resolvedQuality === 'highest') {
        optimized = optimized
          .replace('ab67616d00004851', 'ab67616d0000b273')
          .replace('ab67616d00001e02', 'ab67616d0000b273');
      } else {
        optimized = optimized
          .replace('ab67616d00004851', 'ab67616d00001e02')
          .replace('ab67616d0000b273', 'ab67616d00001e02');
      }
    } else {
      // Keep full 640px for card & hero; upgrade 64px / 300px album hashes to 640px.
      optimized = optimized
        .replace('ab67616d00004851', 'ab67616d0000b273')
        .replace('ab67616d00001e02', 'ab67616d0000b273');
    }
  } else if (optimized.includes('sndcdn.com')) {
    if (size === 'thumb') {
      optimized = optimized.replace(/-(t50x50|large|t200x200)\./, '-t300x300.');
    } else {
      // Upgrade small SoundCloud artwork to crisp 500x500 for card & hero.
      optimized = optimized.replace(
        /-(t50x50|large|t200x200|t300x300)\./,
        '-t500x500.'
      );
    }
  }

  return getProxiedArtworkUrl(optimized, proxyPort);
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [124, 108, 255];
}

export function getContrastInkColor(hex: string): '#080c14' | '#ffffff' {
  const [r, g, b] = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance =
    0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.34 ? '#080c14' : '#ffffff';
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ];
}

function boostForObsidianGlass(r: number, g: number, b: number): string {
  const [h, s, l] = rgbToHsl(r, g, b);
  const boostedS = Math.min(0.92, Math.max(0.55, s * 1.25));
  const boostedL = Math.min(0.68, Math.max(0.48, l < 0.42 ? 0.54 : l));
  const [nr, ng, nb] = hslToRgb(h, boostedS, boostedL);
  return rgbToHex(nr, ng, nb);
}

const DEFAULT_COLORS = { accent: '#7c6cff', secondary: '#38bdf8' };
const MAX_COLOR_CACHE = 80;
const colorCache = new Map<string, { accent: string; secondary: string }>();

function setColorCache(key: string, value: { accent: string; secondary: string }): void {
  if (colorCache.has(key)) {
    colorCache.delete(key);
  } else if (colorCache.size >= MAX_COLOR_CACHE) {
    const oldestKey = colorCache.keys().next().value;
    if (oldestKey !== undefined) {
      colorCache.delete(oldestKey);
    }
  }
  colorCache.set(key, value);
}

export function clearFormatColorCache(): void {
  colorCache.clear();
}

export async function extractColorsFromImage(
  artworkUrl?: string | null,
  proxyPort?: number | null
): Promise<{ accent: string; secondary: string }> {
  if (!artworkUrl) return DEFAULT_COLORS;
  const cached = colorCache.get(artworkUrl);
  if (cached) {
    colorCache.delete(artworkUrl);
    colorCache.set(artworkUrl, cached);
    return cached;
  }

  if (isTauriEnv()) {
    try {
      const palette = await api.extractArtPalette(artworkUrl);
      if (palette && palette.length > 0) {
        const validHexRe = /^#?[0-9a-f]{3}([0-9a-f]{3})?$/i;
        const parsedSwatches = palette
          .map((hex) => hex.trim())
          .filter((hex) => validHexRe.test(hex))
          .map((hex) => {
            const [r, g, b] = hexToRgb(hex);
            const [h, s, l] = rgbToHsl(r, g, b);
            return { r, g, b, h, s, l };
          });

        if (parsedSwatches.length > 0) {
          const vibrant = parsedSwatches
            .map((sw) => ({
              ...sw,
              score:
                sw.l >= 0.08 && sw.l <= 0.92 && sw.s >= 0.14
                  ? sw.s * sw.s * (1 - Math.abs(sw.l - 0.52) * 1.4)
                  : 0,
            }))
            .filter((sw) => sw.score > 0)
            .sort((a, b) => b.score - a.score);

          const ranked =
            vibrant.length > 0
              ? vibrant
              : parsedSwatches
                  .map((sw) => ({
                    ...sw,
                    score: sw.s * 1.2 + (1 - Math.abs(sw.l - 0.5)) * 0.4,
                  }))
                  .sort((a, b) => b.score - a.score);

          const primary = ranked[0];
          const accent = boostForObsidianGlass(primary.r, primary.g, primary.b);

          const secondarySwatch = ranked.slice(1).find((sw) => {
            const diff = Math.abs(sw.h - primary.h);
            const angular = Math.min(diff, 360 - diff);
            return angular >= 35;
          });

          let secondary: string;
          if (secondarySwatch) {
            secondary = boostForObsidianGlass(
              secondarySwatch.r,
              secondarySwatch.g,
              secondarySwatch.b
            );
          } else {
            const [sr, sg, sb] = hslToRgb(
              (primary.h + 48) % 360,
              Math.min(0.88, Math.max(0.58, primary.s)),
              Math.min(0.66, Math.max(0.5, primary.l))
            );
            secondary = rgbToHex(sr, sg, sb);
          }

          const result = { accent, secondary };
          setColorCache(artworkUrl, result);
          return result;
        }
      }
    } catch {
      // fallback to canvas extractor
    }
  }

  const targetUrl = getProxiedArtworkUrl(artworkUrl, proxyPort);

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const timeout = window.setTimeout(() => {
      resolve(DEFAULT_COLORS);
    }, 5000);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(DEFAULT_COLORS);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Quantize into 18 hue buckets (20 deg each) weighted by vibrancy
        interface Bucket {
          weight: number;
          r: number;
          g: number;
          b: number;
          hueCenter: number;
        }
        const buckets: Bucket[] = Array.from({ length: 18 }, (_, i) => ({
          weight: 0,
          r: 0,
          g: 0,
          b: 0,
          hueCenter: i * 20 + 10,
        }));

        let fallbackR = 0;
        let fallbackG = 0;
        let fallbackB = 0;
        let fallbackCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          fallbackR += r;
          fallbackG += g;
          fallbackB += b;
          fallbackCount += 1;

          const [h, s, l] = rgbToHsl(r, g, b);
          if (l < 0.08 || l > 0.92 || s < 0.14) continue;

          const vibrancy = s * s * (1 - Math.abs(l - 0.52) * 1.4);
          if (vibrancy <= 0.02) continue;

          const idx = Math.floor(((h % 360) + 360) % 360 / 20) % 18;
          const bucket = buckets[idx];
          bucket.weight += vibrancy;
          bucket.r += r * vibrancy;
          bucket.g += g * vibrancy;
          bucket.b += b * vibrancy;
        }

        const ranked = buckets
          .filter((b) => b.weight > 0.25)
          .sort((a, b) => b.weight - a.weight);

        if (ranked.length === 0) {
          if (fallbackCount > 0) {
            const avgR = fallbackR / fallbackCount;
            const avgG = fallbackG / fallbackCount;
            const avgB = fallbackB / fallbackCount;
            const [fh] = rgbToHsl(avgR, avgG, avgB);
            const [sr, sg, sb] = hslToRgb((fh + 55) % 360, 0.72, 0.58);
            const res = {
              accent: boostForObsidianGlass(avgR, avgG, avgB),
              secondary: rgbToHex(sr, sg, sb),
            };
            setColorCache(artworkUrl, res);
            resolve(res);
            return;
          }
          resolve(DEFAULT_COLORS);
          return;
        }

        const primary = ranked[0];
        const pr = primary.r / primary.weight;
        const pg = primary.g / primary.weight;
        const pb = primary.b / primary.weight;
        const accent = boostForObsidianGlass(pr, pg, pb);

        // Pick secondary bucket at least 35 deg away in hue for lush Liquid Glass bloom
        const secondaryBucket = ranked.find((b) => {
          const diff = Math.abs(b.hueCenter - primary.hueCenter);
          const angular = Math.min(diff, 360 - diff);
          return angular >= 35;
        });

        let secondary: string;
        if (secondaryBucket) {
          secondary = boostForObsidianGlass(
            secondaryBucket.r / secondaryBucket.weight,
            secondaryBucket.g / secondaryBucket.weight,
            secondaryBucket.b / secondaryBucket.weight
          );
        } else {
          const [ph, ps, pl] = rgbToHsl(pr, pg, pb);
          const [sr, sg, sb] = hslToRgb(
            (ph + 48) % 360,
            Math.min(0.88, Math.max(0.58, ps)),
            Math.min(0.66, Math.max(0.5, pl))
          );
          secondary = rgbToHex(sr, sg, sb);
        }

        const result = { accent, secondary };
        setColorCache(artworkUrl, result);
        resolve(result);
      } catch {
        resolve(DEFAULT_COLORS);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(DEFAULT_COLORS);
    };

    img.src = targetUrl;
  });
}

export function detectImportUrl(raw: string): 'spotify' | 'ytm' | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (
    s.includes('open.spotify.com/') ||
    s.startsWith('spotify:playlist:') ||
    s.startsWith('spotify:album:') ||
    s.startsWith('spotify:track:')
  ) {
    return 'spotify';
  }
  if (
    s.includes('music.youtube.com/playlist') ||
    s.includes('youtube.com/playlist') ||
    (s.includes('youtube.com') && s.includes('list=')) ||
    (s.includes('youtu.be') && s.includes('list='))
  ) {
    return 'ytm';
  }
  return null;
}

export function getTimeGreeting(date?: Date, lang?: string): string {
  const now = date ?? new Date();
  const hour = now.getHours();
  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((now.getTime() - startOfYear.getTime()) / 86_400_000);
  const code = (lang ?? 'en').toLowerCase().slice(0, 2);

  const pick = (options: readonly string[], slotOffset: number): string =>
    options[(dayOfYear + slotOffset) % options.length];

  if (code === 'ar') {
    if (hour < 3) return pick(['أجواء منتصف الليل', 'استماع متأخر ليلاً'], 0);
    if (hour < 5) return pick(['سهرة هادئة', 'ساعات متأخرة'], 1);
    if (hour < 7) return pick(['صباح الإشراق', 'بداية الصباح'], 2);
    if (hour < 10) return pick(['صباح الخير', 'إيقاع الصباح'], 3);
    if (hour < 12) return pick(['صباح الخير', 'أواخر الصباح'], 4);
    if (hour < 15) return pick(['مساء الخير', 'أجواء الظهيرة'], 5);
    if (hour < 17) return pick(['إيقاع العصر', 'مساء الخير'], 6);
    if (hour < 19) return pick(['الساعة الذهبية', 'بداية المساء'], 7);
    if (hour < 21) return pick(['مساء الخير', 'أجواء المساء'], 8);
    if (hour < 23) return pick(['سهرة ممتعة', 'أجواء الليل'], 9);
    return pick(['ساعات متأخرة', 'أجواء منتصف الليل'], 10);
  }

  if (code === 'es') {
    if (hour < 3) return pick(['Vibras de medianoche', 'Escucha nocturna'], 0);
    if (hour < 5) return pick(['Madrugada tranquila', 'Horas nocturnas'], 1);
    if (hour < 7) return pick(['Arriba y a brillar', 'Mañana temprana'], 2);
    if (hour < 10) return pick(['Buenos días', 'Ritmo matinal'], 3);
    if (hour < 12) return pick(['Media mañana', 'Buenos días'], 4);
    if (hour < 15) return pick(['Buenas tardes', 'Vibras del mediodía'], 5);
    if (hour < 17) return pick(['Ritmo de la tarde', 'Buenas tardes'], 6);
    if (hour < 19) return pick(['Hora dorada', 'Comienzo de la tarde'], 7);
    if (hour < 21) return pick(['Buenas noches', 'Vibras de la noche'], 8);
    if (hour < 23) return pick(['Noche avanzada', 'Vibras nocturnas'], 9);
    return pick(['Horas nocturnas', 'Vibras de medianoche'], 10);
  }

  if (code === 'fr') {
    if (hour < 3) return pick(['Ambiance de minuit', 'Écoute nocturne'], 0);
    if (hour < 5) return pick(['Oiseau de nuit', 'Nuit avancée'], 1);
    if (hour < 7) return pick(['Debout et en musique', 'Tôt le matin'], 2);
    if (hour < 10) return pick(['Bonjour', 'Rythme du matin'], 3);
    if (hour < 12) return pick(['Fin de matinée', 'Bonjour'], 4);
    if (hour < 15) return pick(['Bon après-midi', 'Ambiance de midi'], 5);
    if (hour < 17) return pick(['Rythme de l’après-midi', 'Bon après-midi'], 6);
    if (hour < 19) return pick(['Heure dorée', 'Début de soirée'], 7);
    if (hour < 21) return pick(['Bonsoir', 'Ambiance du soir'], 8);
    if (hour < 23) return pick(['Fin de soirée', 'Ambiance de nuit'], 9);
    return pick(['Nuit avancée', 'Ambiance de minuit'], 10);
  }

  if (hour < 3) return pick(['Midnight vibes', 'Late night listening'], 0);
  if (hour < 5) return pick(['Night owl', 'After hours'], 1);
  if (hour < 7) return pick(['Rise & shine', 'Early morning'], 2);
  if (hour < 10) return pick(['Good morning', 'Morning groove'], 3);
  if (hour < 12) return pick(['Late morning', 'Good morning'], 4);
  if (hour < 15) return pick(['Good afternoon', 'Midday vibes'], 5);
  if (hour < 17) return pick(['Afternoon groove', 'Good afternoon'], 6);
  if (hour < 19) return pick(['Golden hour', 'Early evening'], 7);
  if (hour < 21) return pick(['Good evening', 'Evening vibes'], 8);
  if (hour < 23) return pick(['Late evening', 'Night vibes'], 9);
  return pick(['After hours', 'Midnight vibes'], 10);
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.length > 0) {
    let last = lines[maxLines - 1];
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length > 3) {
      last = last.slice(0, -1);
    }
    if (words.join(' ') !== lines.join(' ')) {
      lines[maxLines - 1] = `${last}…`;
    }
  }
  return lines;
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Renders a stylish Liquid Glass 1080x1350 album card PNG and triggers browser download.
 * Uses proxied CORS-safe artwork with a gradient + music-note fallback so canvas.toDataURL()
 * never throws a tainted-canvas SecurityError.
 */
export async function saveTrackPictureCard(
  track: Track,
  proxyPort?: number | null,
  accentHex = '#c0adff'
): Promise<void> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const [ar, ag, ab] = hexToRgb(accentHex || '#c0adff');
  const artUrl = track.artwork_url
    ? getThumbnailUrl(track.artwork_url, proxyPort, 'hero', 'highest')
    : '';
  const img = await loadCorsImage(artUrl);

  // 1. Deep Obsidian Ambient Backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#141122');
  bgGrad.addColorStop(0.55, '#0b0a14');
  bgGrad.addColorStop(1, '#06070d');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle blurred artwork wash if image loaded cleanly
  if (img) {
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.filter = 'blur(72px) saturate(150%)';
    ctx.drawImage(img, -120, -120, W + 240, H + 240);
    ctx.restore();
  }

  // Accent radial bloom
  const glowA = ctx.createRadialGradient(W * 0.25, H * 0.22, 40, W * 0.25, H * 0.22, 680);
  glowA.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0.36)`);
  glowA.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glowA;
  ctx.fillRect(0, 0, W, H);

  // 2. Outer Liquid Glass Card
  const cardX = 84;
  const cardY = 92;
  const cardW = W - cardX * 2;
  const cardH = H - cardY * 2;
  ctx.save();
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.fillStyle = 'rgba(20, 18, 30, 0.72)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.stroke();
  ctx.restore();

  // 3. Album Artwork Square (or stylized fallback)
  const artSize = 740;
  const artX = (W - artSize) / 2;
  const artY = cardY + 84;
  ctx.save();
  drawRoundedRectPath(ctx, artX, artY, artSize, artSize, 32);
  ctx.clip();

  if (img) {
    try {
      ctx.drawImage(img, artX, artY, artSize, artSize);
    } catch {
      // Fallback fill if drawImage fails
      const fb = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
      fb.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0.85)`);
      fb.addColorStop(1, '#1a162b');
      ctx.fillStyle = fb;
      ctx.fillRect(artX, artY, artSize, artSize);
    }
  } else {
    const fb = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
    fb.addColorStop(0, `rgba(${ar}, ${ag}, ${ab}, 0.78)`);
    fb.addColorStop(0.55, '#251e42');
    fb.addColorStop(1, '#0f0d1a');
    ctx.fillStyle = fb;
    ctx.fillRect(artX, artY, artSize, artSize);

    // Stylized music note glyph
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = '700 180px Inter, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('♫', artX + artSize / 2, artY + artSize / 2);
  }
  ctx.restore();

  // Artwork inner border
  ctx.save();
  drawRoundedRectPath(ctx, artX, artY, artSize, artSize, 32);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.stroke();
  ctx.restore();

  // 4. Typography (Title, Artist, Album & Metadata)
  const textX = artX;
  let cursorY = artY + artSize + 64;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 48px Inter, Cairo, Segoe UI, sans-serif';
  const titleLines = wrapCanvasText(ctx, track.title || 'Unknown Title', artSize, 2);
  for (const line of titleLines) {
    ctx.fillText(line, textX, cursorY);
    cursorY += 58;
  }

  cursorY += 8;
  ctx.fillStyle = `rgba(${ar}, ${ag}, ${ab}, 0.95)`;
  ctx.font = '600 32px Inter, Cairo, Segoe UI, sans-serif';
  const artistLines = wrapCanvasText(ctx, track.artist || 'Unknown Artist', artSize, 1);
  ctx.fillText(artistLines[0] || '', textX, cursorY);
  cursorY += 46;

  if (track.album) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.font = '500 24px Inter, Cairo, Segoe UI, sans-serif';
    const albumLines = wrapCanvasText(ctx, track.album, artSize, 1);
    ctx.fillText(albumLines[0] || '', textX, cursorY);
  }

  // 5. Footer Badge & Duration
  const footerY = cardY + cardH - 82;
  const metaParts: string[] = ['AETHER PLAYER'];
  const rel = formatReleaseDate(track.release_date);
  if (rel) metaParts.push(rel);
  if (track.duration_ms > 0) metaParts.push(formatTime(track.duration_ms));

  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.font = '700 20px Inter, Segoe UI, sans-serif';
  ctx.fillText(metaParts.join('  ·  '), textX, footerY);

  // Accent dot
  ctx.beginPath();
  ctx.arc(artX + artSize - 10, footerY + 11, 8, 0, Math.PI * 2);
  ctx.fillStyle = `rgb(${ar}, ${ag}, ${ab})`;
  ctx.fill();

  // 6. Export PNG safely
  let dataUrl: string;
  try {
    dataUrl = canvas.toDataURL('image/png');
  } catch {
    // Re-render without external image in case browser still flagged CORS
    const safeCanvas = document.createElement('canvas');
    safeCanvas.width = W;
    safeCanvas.height = H;
    const sctx = safeCanvas.getContext('2d');
    if (!sctx) throw new Error('Could not export card');
    sctx.fillStyle = '#0e0c18';
    sctx.fillRect(0, 0, W, H);
    sctx.fillStyle = '#ffffff';
    sctx.font = '800 48px Inter, sans-serif';
    sctx.fillText(track.title, 84, 520);
    sctx.fillStyle = `rgb(${ar}, ${ag}, ${ab})`;
    sctx.font = '600 32px Inter, sans-serif';
    sctx.fillText(track.artist, 84, 590);
    dataUrl = safeCanvas.toDataURL('image/png');
  }

  const safeName = `${track.artist || 'Aether'} - ${track.title || 'Track'}`
    .replace(/[\\/:*?"<>|]+/g, '')
    .trim()
    .slice(0, 80);
  const link = document.createElement('a');
  link.download = `${safeName || 'aether-track'}.png`;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
