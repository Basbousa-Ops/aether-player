import type {
  AudioFxMode,
  KeyboardShortcutDef,
  MusicVibePreset,
  MusicVibePresetId,
  ShortcutActionId,
} from '../types/aether';

export const MUSIC_VIBE_PRESETS: MusicVibePreset[] = [
  {
    id: 'normal',
    label: 'Normal',
    shortLabel: '1x',
    subtitle: 'Original tempo & natural pitch',
    rate: 1.0,
    preservesPitch: true,
    audioFx: 'none',
  },
  {
    id: 'slowed',
    label: 'Slowed',
    shortLabel: 'Slowed',
    subtitle: '0.85x warm analog tape slowdown',
    rate: 0.85,
    preservesPitch: false,
    audioFx: 'none',
  },
  {
    id: 'slowed_reverb',
    label: 'Slowed + Reverb',
    shortLabel: 'Slowed+Rev',
    subtitle: '0.82x tape pitch with lush hall tail',
    rate: 0.82,
    preservesPitch: false,
    audioFx: 'reverb',
  },
  {
    id: 'ultra_slowed',
    label: 'Ultra Slowed',
    shortLabel: 'Ultra Slow',
    subtitle: '0.72x deep dreamy stretched reverb',
    rate: 0.72,
    preservesPitch: false,
    audioFx: 'reverb',
  },
  {
    id: 'sped_up',
    label: 'Sped Up',
    shortLabel: 'Sped Up',
    subtitle: '1.18x crisp upbeat tape speed',
    rate: 1.18,
    preservesPitch: false,
    audioFx: 'none',
  },
  {
    id: 'nightcore',
    label: 'Nightcore',
    shortLabel: 'Nightcore',
    subtitle: '1.28x high-energy pitched vocals',
    rate: 1.28,
    preservesPitch: false,
    audioFx: 'none',
  },
  {
    id: 'daycore',
    label: 'Daycore',
    shortLabel: 'Daycore',
    subtitle: '0.86x deep velvet vocals & ambience',
    rate: 0.86,
    preservesPitch: false,
    audioFx: 'reverb',
  },
  {
    id: '432hz',
    label: '432 Hz Tape',
    shortLabel: '432 Hz',
    subtitle: '0.98x classic 440Hz -> 432Hz detune',
    rate: 0.98,
    preservesPitch: false,
    audioFx: 'none',
  },
  {
    id: 'lofi_chill',
    label: 'Lo-Fi Chill',
    shortLabel: 'Lo-Fi',
    subtitle: '0.92x warm tape & dusty mid filter',
    rate: 0.92,
    preservesPitch: false,
    audioFx: 'lofi',
  },
  {
    id: '8d_slowed',
    label: '8D Slowed',
    shortLabel: '8D Slowed',
    subtitle: '0.85x slowed with 360° spatial pan',
    rate: 0.85,
    preservesPitch: false,
    audioFx: '8d',
  },
  {
    id: 'muffled_next_room',
    label: 'Muffled / Next Room',
    shortLabel: 'Muffled',
    subtitle: '0.92x muted bass through the wall',
    rate: 0.92,
    preservesPitch: false,
    audioFx: 'underwater',
  },
];

export function findMatchingVibePreset(
  rate: number,
  preservesPitch: boolean,
  audioFx: AudioFxMode
): MusicVibePresetId | null {
  const rounded = Math.round(rate * 100) / 100;
  const match = MUSIC_VIBE_PRESETS.find(
    (p) =>
      Math.abs(p.rate - rounded) < 0.005 &&
      p.preservesPitch === preservesPitch &&
      p.audioFx === audioFx
  );
  return match ? match.id : null;
}

export interface FontOption {
  id: string;
  label: string;
  cssFamily: string;
  category?: string;
}

export const APP_FONTS: FontOption[] = [
  {
    id: 'default',
    label: 'Default',
    cssFamily: "'Inter', 'Cairo', 'Segoe UI', 'Tahoma', system-ui, -apple-system, sans-serif",
  },
  { id: 'Inter', label: 'Inter', cssFamily: "'Inter', 'Cairo', system-ui, sans-serif" },
  { id: 'Manrope', label: 'Manrope', cssFamily: "'Manrope', 'Cairo', system-ui, sans-serif" },
  { id: 'Nunito', label: 'Nunito', cssFamily: "'Nunito', 'Cairo', system-ui, sans-serif" },
  { id: 'Rubik', label: 'Rubik', cssFamily: "'Rubik', 'Cairo', system-ui, sans-serif" },
  { id: 'Montserrat', label: 'Montserrat', cssFamily: "'Montserrat', 'Cairo', system-ui, sans-serif" },
  { id: 'Exo 2', label: 'Exo 2', cssFamily: "'Exo 2', 'Cairo', system-ui, sans-serif" },
  { id: 'Comfortaa', label: 'Comfortaa', cssFamily: "'Comfortaa', 'Cairo', system-ui, sans-serif" },
  { id: 'Unbounded', label: 'Unbounded', cssFamily: "'Unbounded', 'Cairo', system-ui, sans-serif" },
  { id: 'Oswald', label: 'Oswald', cssFamily: "'Oswald', 'Cairo', system-ui, sans-serif" },
  { id: 'Lora', label: 'Lora', cssFamily: "'Lora', 'Cairo', Georgia, serif" },
  { id: 'Playfair Display', label: 'Playfair Display', cssFamily: "'Playfair Display', 'Cairo', Georgia, serif" },
  { id: 'Caveat', label: 'Caveat', cssFamily: "'Caveat', 'Cairo', cursive" },
  { id: 'Pixelify Sans', label: 'Pixelify Sans', cssFamily: "'Pixelify Sans', 'Cairo', monospace" },
  { id: 'JetBrains Mono', label: 'JetBrains Mono', cssFamily: "'JetBrains Mono', 'Cairo', monospace" },
];

export const LYRIC_FONTS: FontOption[] = [
  {
    id: 'like_app',
    label: 'Like the app',
    cssFamily: 'var(--aether-font)',
  },
  {
    id: 'default',
    label: 'Default',
    cssFamily: "'Inter', 'Cairo', 'Segoe UI', system-ui, sans-serif",
  },
  ...APP_FONTS.filter((f) => f.id !== 'default'),
];

export function resolveAppFontCss(fontId: string): string {
  const found = APP_FONTS.find((f) => f.id === fontId);
  return found ? found.cssFamily : APP_FONTS[0].cssFamily;
}

export function resolveLyricFontCss(fontId: string): string {
  const found = LYRIC_FONTS.find((f) => f.id === fontId);
  return found ? found.cssFamily : LYRIC_FONTS[0].cssFamily;
}

export const DEFAULT_SHORTCUT_DEFS: KeyboardShortcutDef[] = [
  // Playback (11)
  { id: 'play_pause', label: 'Play / Pause', category: 'Playback', defaultCombo: 'Space' },
  { id: 'next_track', label: 'Next track', category: 'Playback', defaultCombo: 'Shift+ArrowRight' },
  { id: 'prev_track', label: 'Previous track', category: 'Playback', defaultCombo: 'Shift+ArrowLeft' },
  { id: 'seek_forward', label: 'Seek forward 5s', category: 'Playback', defaultCombo: 'ArrowRight' },
  { id: 'seek_backward', label: 'Seek backward 5s', category: 'Playback', defaultCombo: 'ArrowLeft' },
  { id: 'volume_up', label: 'Volume up', category: 'Playback', defaultCombo: 'ArrowUp' },
  { id: 'volume_down', label: 'Volume down', category: 'Playback', defaultCombo: 'ArrowDown' },
  { id: 'toggle_mute', label: 'Mute / Unmute', category: 'Playback', defaultCombo: 'M' },
  { id: 'toggle_shuffle', label: 'Toggle Shuffle', category: 'Playback', defaultCombo: 'S' },
  { id: 'cycle_repeat', label: 'Cycle Repeat mode', category: 'Playback', defaultCombo: 'R' },
  { id: 'toggle_like', label: 'Like / Unlike current song', category: 'Playback', defaultCombo: 'F' },

  // Navigation (6)
  { id: 'open_quick_search', label: 'Spotlight Quick Search', category: 'Navigation', defaultCombo: 'Ctrl+K' },
  { id: 'toggle_lyrics', label: 'Toggle Lyrics panel', category: 'Navigation', defaultCombo: 'L' },
  { id: 'toggle_queue', label: 'Toggle Queue panel', category: 'Navigation', defaultCombo: 'Q' },
  { id: 'toggle_details', label: 'Toggle Song details panel', category: 'Navigation', defaultCombo: 'D' },
  { id: 'nav_back', label: 'Navigate back', category: 'Navigation', defaultCombo: 'Alt+ArrowLeft' },
  { id: 'nav_forward', label: 'Navigate forward', category: 'Navigation', defaultCombo: 'Alt+ArrowRight' },

  // Window & Tools (6)
  { id: 'toggle_cinema', label: 'Toggle Cinema mode', category: 'Window & Tools', defaultCombo: 'C' },
  { id: 'toggle_miniplayer', label: 'Toggle Mini player', category: 'Window & Tools', defaultCombo: 'Ctrl+Shift+M' },
  { id: 'open_equalizer', label: 'Open Equalizer', category: 'Window & Tools', defaultCombo: 'Ctrl+E' },
  { id: 'toggle_fullscreen', label: 'Toggle Full screen', category: 'Window & Tools', defaultCombo: 'F11' },
  { id: 'zoom_in', label: 'Zoom in', category: 'Window & Tools', defaultCombo: 'Ctrl+=' },
  { id: 'zoom_out', label: 'Zoom out', category: 'Window & Tools', defaultCombo: 'Ctrl+-' },
];

export function getDefaultShortcutsMap(): Record<ShortcutActionId, string> {
  const map = {} as Record<ShortcutActionId, string>;
  for (const def of DEFAULT_SHORTCUT_DEFS) {
    map[def.id] = def.defaultCombo;
  }
  return map;
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

/**
 * Converts a KeyboardEvent into a canonical shortcut string like "Ctrl+Shift+M", "Space", "F11".
 * Returns null if only a modifier key was pressed.
 */
export function keyboardEventToCombo(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;

  const isPlusKey =
    e.key === '+' ||
    e.code === 'NumpadAdd' ||
    (e.code === 'Equal' && (e.key === '=' || e.key === '+'));

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey && !(isPlusKey && (e.ctrlKey || e.metaKey))) parts.push('Shift');

  let keyName = e.key;
  if (e.code === 'Space' || keyName === ' ') {
    keyName = 'Space';
  } else if (isPlusKey) {
    keyName = '=';
  } else if (keyName.length === 1) {
    keyName = keyName.toUpperCase();
  }

  parts.push(keyName);
  return parts.join('+');
}

function normalizeComboString(combo: string): string {
  let raw = combo.trim();
  if (!raw) return '';
  if (raw.endsWith('++')) {
    raw = `${raw.slice(0, -1)}=`;
  } else if (raw === '+') {
    raw = '=';
  }
  return raw
    .split('+')
    .filter(Boolean)
    .map((p) => {
      const t = p.trim();
      if (t === '+') return '=';
      if (t.toLowerCase() === 'ctrl' || t.toLowerCase() === 'cmd') return 'Ctrl';
      if (t.toLowerCase() === 'alt') return 'Alt';
      if (t.toLowerCase() === 'shift') return 'Shift';
      if (t.toLowerCase() === 'space') return 'Space';
      return t.length === 1 ? t.toUpperCase() : t;
    })
    .join('+');
}

export function matchShortcutCombo(e: KeyboardEvent, combo: string | undefined): boolean {
  if (!combo) return false;
  const pressed = keyboardEventToCombo(e);
  if (!pressed) return false;

  const pressedNorm = normalizeComboString(pressed);
  const targetNorm = normalizeComboString(combo);
  if (pressedNorm === targetNorm) return true;
  if (targetNorm === 'Ctrl+=' && pressedNorm === 'Ctrl+Shift+=') return true;
  return false;
}

export function formatShortcutCombo(combo: string): string {
  if (!combo) return 'Unbound';
  return combo
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓');
}
