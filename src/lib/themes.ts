export interface OverglowTheme {
  id: string;
  name: string;
  sub: string;
  accent: string;
  secondary: string;
  bg: string;
  surface: string;
}

export const OVERGLOW_THEMES: OverglowTheme[] = [
  { id: 'from_song', name: 'From the song', sub: 'Adapts live to every album cover', accent: '#c0adff', secondary: '#7c6cff', bg: '#100e17', surface: '22, 19, 30' },
  { id: 'obsidian_cyan', name: 'Obsidian Cyan', sub: 'Deep obsidian glass & electric cyan', accent: '#38e8ff', secondary: '#3b82f6', bg: '#080c14', surface: '14, 22, 36' },
  { id: 'aurora', name: 'Aurora', sub: 'Polar green & violet ribbons', accent: '#6dffc0', secondary: '#b59cff', bg: '#091418', surface: '14, 28, 32' },
  { id: 'catppuccin_mocha', name: 'Catppuccin Mocha', sub: 'Soft pastel lavender on dark mocha', accent: '#cba6f7', secondary: '#f5c2e7', bg: '#14141f', surface: '30, 30, 46' },
  { id: 'dracula', name: 'Dracula', sub: 'Violet dusk with neon green play', accent: '#bd93f9', secondary: '#50fa7b', bg: '#191a24', surface: '36, 38, 52' },
  { id: 'gruvbox', name: 'Gruvbox', sub: 'Warm vintage amber & charcoal', accent: '#fabd2f', secondary: '#fe8019', bg: '#1a1917', surface: '40, 37, 34' },
  { id: 'everforest', name: 'Everforest', sub: 'Calm forest sage after rain', accent: '#a7c080', secondary: '#83c092', bg: '#1a2022', surface: '36, 44, 48' },
  { id: 'cherry_cola', name: 'Cherry Cola', sub: 'Rich dark cola & cherry glow', accent: '#ff6f86', secondary: '#ff3b5c', bg: '#17090c', surface: '38, 16, 22' },
  { id: 'crimson_night', name: 'Crimson Night', sub: 'Velvet charcoal & crimson coral', accent: '#ff4d6d', secondary: '#c9184a', bg: '#14080c', surface: '34, 14, 22' },
  { id: 'deep_sea', name: 'Deep Sea', sub: 'Bioluminescent abyssal teal', accent: '#4fe0d0', secondary: '#0ea5e9', bg: '#05131c', surface: '10, 32, 46' },
  { id: 'ember', name: 'Ember', sub: 'Glowing fireplace orange on coal', accent: '#ff9b6a', secondary: '#ff6e3c', bg: '#160b09', surface: '38, 20, 16' },
  { id: 'espresso', name: 'Espresso', sub: 'Roasted espresso & golden crema', accent: '#e8b98a', secondary: '#d9a066', bg: '#140e0b', surface: '36, 26, 20' },
  { id: 'honey', name: 'Honey', sub: 'Warm liquid gold on dark amber', accent: '#ffcb57', secondary: '#ffb92e', bg: '#171107', surface: '40, 30, 14' },
  { id: 'ice', name: 'Ice', sub: 'Crisp pale frost on midnight blue', accent: '#a8e2ff', secondary: '#38bdf8', bg: '#0a1220', surface: '18, 30, 48' },
  { id: 'lavender', name: 'Lavender', sub: 'Soft violet fields at twilight', accent: '#ccb2ff', secondary: '#e879f9', bg: '#120e1e', surface: '30, 24, 48' },
  { id: 'mint', name: 'Mint', sub: 'Cool fresh mint on deep emerald', accent: '#7df5cb', secondary: '#2dd4bf', bg: '#081412', surface: '14, 34, 30' },
  { id: 'nord', name: 'Nord', sub: 'Arctic slate & frost blue', accent: '#88c0d0', secondary: '#81a1c1', bg: '#1e222b', surface: '42, 48, 60' },
];

export type SceneId =
  | 'calm'
  | 'aurora'
  | 'halo'
  | 'cosmos'
  | 'waves'
  | 'silk'
  | 'fireflies'
  | 'neon'
  | 'lava'
  | 'kaleidoscope'
  | 'blackhole'
  | 'bars';

export const OVERGLOW_SCENES: { id: SceneId; name: string; sub: string }[] = [
  { id: 'calm', name: 'Calm', sub: 'Subtle deep ambient glow (0% idle CPU)' },
  { id: 'aurora', name: 'Aurora', sub: 'Flowing polar light ribbons' },
  { id: 'halo', name: 'Halo', sub: 'Bass-reactive luminous ring' },
  { id: 'cosmos', name: 'Cosmos', sub: 'Drifting deep-space starfield' },
  { id: 'waves', name: 'Waves', sub: 'Layered sine audio waves' },
  { id: 'silk', name: 'Silk', sub: 'Smooth flowing silk currents' },
  { id: 'fireflies', name: 'Fireflies', sub: 'Floating warm glowing particles' },
  { id: 'neon', name: 'Neon', sub: 'Electric dual-tone horizon' },
  { id: 'lava', name: 'Lava', sub: 'Slow morphing metaball orbs' },
  { id: 'kaleidoscope', name: 'Kaleidoscope', sub: 'Symmetric rotating geometry' },
  { id: 'blackhole', name: 'Black Hole', sub: 'Accretion disk vortex' },
  { id: 'bars', name: 'Bars', sub: 'Live FFT spectrum horizon' },
];

export interface GlassPrefs {
  themeId: string;
  sceneId: SceneId;
  glassAlpha: number; // 20..95
  glassBlur: number; // 0..40
  edgeHighlight: number; // 0..30
  cornerRadius: number; // 8..32
  customCss: string;
}

const STORAGE_KEY = 'aether_overglow_prefs_v1';

export const DEFAULT_GLASS_PREFS: GlassPrefs = {
  themeId: 'from_song',
  sceneId: 'calm',
  glassAlpha: 68,
  glassBlur: 24,
  edgeHighlight: 10,
  cornerRadius: 20,
  customCss: '',
};

export function normalizeGlassPrefs(parsed?: Partial<GlassPrefs> | null): GlassPrefs {
  if (!parsed) return { ...DEFAULT_GLASS_PREFS };
  return {
    themeId: parsed.themeId || DEFAULT_GLASS_PREFS.themeId,
    sceneId: (parsed.sceneId as SceneId) || DEFAULT_GLASS_PREFS.sceneId,
    glassAlpha: typeof parsed.glassAlpha === 'number' ? parsed.glassAlpha : DEFAULT_GLASS_PREFS.glassAlpha,
    glassBlur: typeof parsed.glassBlur === 'number' ? parsed.glassBlur : DEFAULT_GLASS_PREFS.glassBlur,
    edgeHighlight: typeof parsed.edgeHighlight === 'number' ? parsed.edgeHighlight : DEFAULT_GLASS_PREFS.edgeHighlight,
    cornerRadius: typeof parsed.cornerRadius === 'number' ? parsed.cornerRadius : DEFAULT_GLASS_PREFS.cornerRadius,
    customCss: typeof parsed.customCss === 'string' ? parsed.customCss : DEFAULT_GLASS_PREFS.customCss,
  };
}

export function loadGlassPrefs(): GlassPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GlassPrefs>;
      return normalizeGlassPrefs(parsed);
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_GLASS_PREFS };
}

export function saveAndApplyGlassPrefs(prefs: GlassPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
  applyGlassPrefsToDom(prefs);
  window.dispatchEvent(new CustomEvent('aether-theme-changed', { detail: prefs }));
}

export function applyGlassPrefsToDom(prefs: GlassPrefs): void {
  const root = document.documentElement;
  const theme = OVERGLOW_THEMES.find((t) => t.id === prefs.themeId) || OVERGLOW_THEMES[0];
  if (theme.id !== 'from_song') {
    root.style.setProperty('--aether-accent', theme.accent);
    root.style.setProperty('--aether-secondary', theme.secondary);
  }
  root.style.setProperty('--glass-blur', `${prefs.glassBlur}px`);
  root.style.setProperty('--glass-bg', `rgba(${theme.surface}, ${(prefs.glassAlpha / 100).toFixed(2)})`);
  root.style.setProperty('--glass-border', `rgba(255, 255, 255, ${(prefs.edgeHighlight / 100).toFixed(2)})`);
  root.style.setProperty('--glass-radius', `${prefs.cornerRadius}px`);
  document.body.style.backgroundColor = theme.bg;

  let styleEl = document.getElementById('aether-custom-css') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'aether-custom-css';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = prefs.customCss || '';
}
