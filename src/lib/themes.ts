import type {
  BuiltInWindowStyleId,
  CustomWindowTheme,
  ElementColorKey,
  ElementColors,
  GlassPresetId,
  WindowBackgroundMode,
  WindowStyleId,
} from '../types/aether';
import { getContrastInkColor } from './format';

export type {
  BuiltInWindowStyleId,
  CustomWindowTheme,
  ElementColorKey,
  ElementColors,
  WindowBackgroundMode,
  WindowStyleId,
};

export interface GlassPresetDef {
  id: GlassPresetId;
  name: string;
  glassAlpha: number;
  glassBlur: number;
  edgeHighlight: number;
  cornerRadius: number;
  refraction: number;
}

export const GLASS_PRESETS: GlassPresetDef[] = [
  {
    id: 'clear',
    name: 'Clear',
    glassAlpha: 36,
    glassBlur: 16,
    edgeHighlight: 18,
    cornerRadius: 26,
    refraction: 125,
  },
  {
    id: 'default',
    name: 'Default',
    glassAlpha: 68,
    glassBlur: 28,
    edgeHighlight: 14,
    cornerRadius: 26,
    refraction: 100,
  },
  {
    id: 'tinted',
    name: 'Tinted',
    glassAlpha: 82,
    glassBlur: 32,
    edgeHighlight: 12,
    cornerRadius: 24,
    refraction: 90,
  },
];

export function detectActiveGlassPreset(prefs: GlassPrefs): GlassPresetId | null {
  const match = GLASS_PRESETS.find(
    (p) =>
      p.glassAlpha === prefs.glassAlpha &&
      p.glassBlur === prefs.glassBlur &&
      p.edgeHighlight === prefs.edgeHighlight &&
      p.cornerRadius === prefs.cornerRadius &&
      p.refraction === prefs.refraction
  );
  return match ? match.id : null;
}

export interface OverglowTheme {
  id: string;
  name: string;
  sub: string;
  accent: string;
  secondary: string;
  bg: string;
  bgTop: string;
  bgBottom: string;
  bgGlow: string;
  ink: string;
  surface: string;
  refraction?: number;
  edgeLight?: number;
  author?: string;
  official?: boolean;
  dots?: [string, string, string, string, string];
}

export function getThemeDots(
  theme: Pick<OverglowTheme, 'accent' | 'secondary' | 'bgTop' | 'bg' | 'bgBottom' | 'dots'>
): [string, string, string, string, string] {
  if (theme.dots && theme.dots.length === 5) return theme.dots;
  return [theme.accent, theme.secondary, theme.bgTop, theme.bg, theme.bgBottom];
}

export const OVERGLOW_THEMES: OverglowTheme[] = [
  {
    id: 'from_song',
    name: 'From the song',
    sub: 'Adapts live to every album cover',
    accent: '#c0adff',
    secondary: '#7c6cff',
    bg: '#100e17',
    bgTop: '#161322',
    bgBottom: '#0a0810',
    bgGlow: 'rgba(192, 173, 255, 0.24)',
    ink: '#0d0b14',
    surface: '22, 19, 30',
    author: 'Overglow',
    official: true,
    dots: ['#c0adff', '#7c6cff', '#38bdf8', '#161322', '#0a0810'],
  },
  {
    id: 'default',
    name: 'Default',
    sub: 'Signature Overglow rose-violet obsidian glass',
    accent: '#f9a8b8',
    secondary: '#c084fc',
    bg: '#0e0c16',
    bgTop: '#161322',
    bgBottom: '#0a0810',
    bgGlow: 'rgba(249, 168, 184, 0.24)',
    ink: '#080c14',
    surface: '24, 21, 32',
    author: 'Overglow',
    official: true,
    dots: ['#f9a8b8', '#c084fc', '#818cf8', '#161322', '#0a0810'],
  },
  {
    id: 'obsidian_cyan',
    name: 'Obsidian Cyan',
    sub: 'Deep obsidian glass & electric cyan',
    accent: '#38e8ff',
    secondary: '#3b82f6',
    bg: '#080c14',
    bgTop: '#0e1624',
    bgBottom: '#06090f',
    bgGlow: 'rgba(56, 232, 255, 0.26)',
    ink: '#061018',
    surface: '14, 22, 36',
    refraction: 1.35,
    edgeLight: 1.45,
    author: 'Overglow',
    official: true,
    dots: ['#38e8ff', '#3b82f6', '#0ea5e9', '#0e1624', '#06090f'],
  },
  {
    id: 'aurora',
    name: 'Aurora',
    sub: 'Polar green & violet ribbons',
    accent: '#6dffc0',
    secondary: '#b59cff',
    bg: '#091418',
    bgTop: '#0f2026',
    bgBottom: '#060d10',
    bgGlow: 'rgba(109, 255, 192, 0.24)',
    ink: '#061411',
    surface: '14, 28, 32',
    author: 'Overglow',
    official: true,
    dots: ['#6dffc0', '#b59cff', '#2dd4bf', '#0f2026', '#060d10'],
  },
  {
    id: 'catppuccin_mocha',
    name: 'Catppuccin Mocha',
    sub: 'Soft pastel lavender on dark mocha',
    accent: '#cba6f7',
    secondary: '#f5c2e7',
    bg: '#14141f',
    bgTop: '#1e1e2e',
    bgBottom: '#11111b',
    bgGlow: 'rgba(203, 166, 247, 0.24)',
    ink: '#11111b',
    surface: '30, 30, 46',
    author: 'Overglow',
    official: true,
    dots: ['#cba6f7', '#f5c2e7', '#89b4fa', '#1e1e2e', '#11111b'],
  },
  {
    id: 'cherry_cola',
    name: 'Cherry Cola',
    sub: 'Rich dark cola & cherry glow',
    accent: '#ff6f86',
    secondary: '#ff3b5c',
    bg: '#17090c',
    bgTop: '#261016',
    bgBottom: '#100608',
    bgGlow: 'rgba(255, 111, 134, 0.25)',
    ink: '#1a080c',
    surface: '38, 16, 22',
    author: 'Overglow',
    official: true,
    dots: ['#ff6f86', '#ff3b5c', '#fda4af', '#261016', '#100608'],
  },
  {
    id: 'crimson_night',
    name: 'Crimson Night',
    sub: 'Velvet charcoal & crimson coral',
    accent: '#ff4d6d',
    secondary: '#c9184a',
    bg: '#14080c',
    bgTop: '#220e16',
    bgBottom: '#0d0508',
    bgGlow: 'rgba(255, 77, 109, 0.25)',
    ink: '#18060b',
    surface: '34, 14, 22',
    author: 'Overglow',
    official: true,
    dots: ['#ff4d6d', '#c9184a', '#ff758f', '#220e16', '#0d0508'],
  },
  {
    id: 'deep_sea',
    name: 'Deep Sea',
    sub: 'Bioluminescent abyssal teal',
    accent: '#4fe0d0',
    secondary: '#0ea5e9',
    bg: '#05131c',
    bgTop: '#0a202e',
    bgBottom: '#030b12',
    bgGlow: 'rgba(79, 224, 208, 0.24)',
    ink: '#041218',
    surface: '10, 32, 46',
    author: 'Overglow',
    official: true,
    dots: ['#4fe0d0', '#0ea5e9', '#38bdf8', '#0a202e', '#030b12'],
  },
  {
    id: 'dracula',
    name: 'Dracula',
    sub: 'Violet dusk with neon green play',
    accent: '#bd93f9',
    secondary: '#50fa7b',
    bg: '#191a24',
    bgTop: '#242636',
    bgBottom: '#12131c',
    bgGlow: 'rgba(189, 147, 249, 0.24)',
    ink: '#14151f',
    surface: '36, 38, 52',
    author: 'Overglow',
    official: true,
    dots: ['#bd93f9', '#50fa7b', '#ff79c6', '#282a36', '#12131c'],
  },
  {
    id: 'ember',
    name: 'Ember',
    sub: 'Glowing fireplace orange on coal',
    accent: '#ff9b6a',
    secondary: '#ff6e3c',
    bg: '#160b09',
    bgTop: '#261410',
    bgBottom: '#0f0706',
    bgGlow: 'rgba(255, 155, 106, 0.24)',
    ink: '#1a0c08',
    surface: '38, 20, 16',
    author: 'Overglow',
    official: true,
    dots: ['#ff9b6a', '#ff6e3c', '#fdba74', '#261410', '#0f0706'],
  },
  {
    id: 'espresso',
    name: 'Espresso',
    sub: 'Roasted espresso & golden crema',
    accent: '#e8b98a',
    secondary: '#d9a066',
    bg: '#140e0b',
    bgTop: '#241a14',
    bgBottom: '#0d0907',
    bgGlow: 'rgba(232, 185, 138, 0.22)',
    ink: '#18100b',
    surface: '36, 26, 20',
    author: 'Overglow',
    official: true,
    dots: ['#e8b98a', '#d9a066', '#b08968', '#241a14', '#0d0907'],
  },
  {
    id: 'everforest',
    name: 'Everforest',
    sub: 'Calm forest sage after rain',
    accent: '#a7c080',
    secondary: '#83c092',
    bg: '#1a2022',
    bgTop: '#242c30',
    bgBottom: '#121719',
    bgGlow: 'rgba(167, 192, 128, 0.22)',
    ink: '#131a16',
    surface: '36, 44, 48',
    author: 'Overglow',
    official: true,
    dots: ['#a7c080', '#83c092', '#dbbc7f', '#242c30', '#121719'],
  },
  {
    id: 'gruvbox',
    name: 'Gruvbox',
    sub: 'Warm vintage amber & charcoal',
    accent: '#fabd2f',
    secondary: '#fe8019',
    bg: '#1a1917',
    bgTop: '#282522',
    bgBottom: '#131210',
    bgGlow: 'rgba(250, 189, 47, 0.22)',
    ink: '#1a1610',
    surface: '40, 37, 34',
    author: 'Overglow',
    official: true,
    dots: ['#fabd2f', '#fe8019', '#b8bb26', '#282522', '#131210'],
  },
  {
    id: 'honey',
    name: 'Honey',
    sub: 'Warm liquid gold on dark amber',
    accent: '#ffcb57',
    secondary: '#ffb92e',
    bg: '#171107',
    bgTop: '#281e0e',
    bgBottom: '#100b04',
    bgGlow: 'rgba(255, 203, 87, 0.24)',
    ink: '#1a1205',
    surface: '40, 30, 14',
    author: 'Overglow',
    official: true,
    dots: ['#ffcb57', '#ffb92e', '#fde68a', '#281e0e', '#100b04'],
  },
  {
    id: 'ice',
    name: 'Ice',
    sub: 'Crisp pale frost on midnight blue',
    accent: '#a8e2ff',
    secondary: '#38bdf8',
    bg: '#0a1220',
    bgTop: '#121e30',
    bgBottom: '#060b14',
    bgGlow: 'rgba(168, 226, 255, 0.24)',
    ink: '#071220',
    surface: '18, 30, 48',
    author: 'Overglow',
    official: true,
    dots: ['#a8e2ff', '#38bdf8', '#e0f2fe', '#121e30', '#060b14'],
  },
  {
    id: 'lavender',
    name: 'Lavender',
    sub: 'Soft violet fields at twilight',
    accent: '#ccb2ff',
    secondary: '#e879f9',
    bg: '#120e1e',
    bgTop: '#1e1830',
    bgBottom: '#0b0814',
    bgGlow: 'rgba(204, 178, 255, 0.24)',
    ink: '#120c20',
    surface: '30, 24, 48',
    author: 'Overglow',
    official: true,
    dots: ['#ccb2ff', '#e879f9', '#a78bfa', '#1e1830', '#0b0814'],
  },
  {
    id: 'tokyo_night',
    name: 'Tokyo Night',
    sub: 'Shinjuku indigo & electric sky blue',
    accent: '#7aa2f7',
    secondary: '#bb9af7',
    bg: '#131522',
    bgTop: '#1a1b26',
    bgBottom: '#0d0e16',
    bgGlow: 'rgba(122, 162, 247, 0.24)',
    ink: '#0c0e18',
    surface: '26, 27, 38',
    author: 'Vizek',
    official: true,
    dots: ['#7aa2f7', '#bb9af7', '#7dcfff', '#1a1b26', '#0d0e16'],
  },
  {
    id: 'true_black',
    name: 'True Black',
    sub: 'Pure OLED void with crisp silver glow',
    accent: '#e4e4e7',
    secondary: '#a1a1aa',
    bg: '#000000',
    bgTop: '#08080a',
    bgBottom: '#000000',
    bgGlow: 'rgba(255, 255, 255, 0.14)',
    ink: '#000000',
    surface: '12, 12, 15',
    author: 'Vizek',
    official: true,
    dots: ['#ffffff', '#a1a1aa', '#52525b', '#121215', '#000000'],
  },
  {
    id: 'midnight_gold',
    name: 'Midnight Gold',
    sub: 'Black-tie obsidian & champagne gold',
    accent: '#f5c451',
    secondary: '#fde047',
    bg: '#0c0b09',
    bgTop: '#171410',
    bgBottom: '#060504',
    bgGlow: 'rgba(245, 196, 81, 0.24)',
    ink: '#141005',
    surface: '24, 21, 15',
    author: 'Vizek',
    official: true,
    dots: ['#f5c451', '#fde047', '#d97706', '#171410', '#060504'],
  },
  {
    id: 'blood_moon',
    name: 'Blood Moon',
    sub: 'Lunar eclipse scarlet & dark ash',
    accent: '#f43f5e',
    secondary: '#fb7185',
    bg: '#130608',
    bgTop: '#210a0f',
    bgBottom: '#090305',
    bgGlow: 'rgba(244, 63, 94, 0.26)',
    ink: '#1a0408',
    surface: '33, 10, 15',
    author: 'Vizek',
    official: true,
    dots: ['#f43f5e', '#fb7185', '#be123c', '#210a0f', '#090305'],
  },
  {
    id: 'arctic_fox',
    name: 'Arctic Fox',
    sub: 'Glacial powder blue & frost slate',
    accent: '#7dd3fc',
    secondary: '#e0f2fe',
    bg: '#0b141d',
    bgTop: '#13212e',
    bgBottom: '#070d14',
    bgGlow: 'rgba(125, 211, 252, 0.23)',
    ink: '#06121b',
    surface: '19, 33, 46',
    author: 'Vizek',
    official: true,
    dots: ['#7dd3fc', '#e0f2fe', '#38bdf8', '#13212e', '#070d14'],
  },
  {
    id: 'matcha',
    name: 'Matcha',
    sub: 'Ceremonial Kyoto green tea mist',
    accent: '#a3e635',
    secondary: '#86efac',
    bg: '#0e1610',
    bgTop: '#17241a',
    bgBottom: '#090f0b',
    bgGlow: 'rgba(163, 230, 53, 0.22)',
    ink: '#0c1608',
    surface: '23, 36, 26',
    author: 'Vizek',
    official: true,
    dots: ['#a3e635', '#86efac', '#bef264', '#17241a', '#090f0b'],
  },
  {
    id: 'neon_tokyo',
    name: 'Neon Tokyo',
    sub: 'Cyberpunk magenta & cyan rain',
    accent: '#ff2e93',
    secondary: '#00f5d4',
    bg: '#0d0718',
    bgTop: '#180c2b',
    bgBottom: '#07030f',
    bgGlow: 'rgba(255, 46, 147, 0.28)',
    ink: '#140412',
    surface: '24, 12, 43',
    author: 'Vizek',
    official: true,
    dots: ['#ff2e93', '#00f5d4', '#a855f7', '#180c2b', '#07030f'],
  },
  {
    id: 'vaporwave',
    name: 'Vaporwave',
    sub: 'Retro 80s sunset pink & teal chrome',
    accent: '#ff71ce',
    secondary: '#01cdfe',
    bg: '#160b24',
    bgTop: '#24123b',
    bgBottom: '#0e0717',
    bgGlow: 'rgba(255, 113, 206, 0.26)',
    ink: '#160720',
    surface: '36, 18, 59',
    author: 'Vizek',
    official: true,
    dots: ['#ff71ce', '#01cdfe', '#b967ff', '#24123b', '#0e0717'],
  },
  {
    id: 'desert_dusk',
    name: 'Desert Dusk',
    sub: 'Terracotta canyon & warm twilight',
    accent: '#f97316',
    secondary: '#fb7185',
    bg: '#180f0d',
    bgTop: '#281915',
    bgBottom: '#100908',
    bgGlow: 'rgba(249, 115, 22, 0.24)',
    ink: '#1a0c06',
    surface: '40, 25, 21',
    author: 'Vizek',
    official: true,
    dots: ['#f97316', '#fb7185', '#fdba74', '#281915', '#100908'],
  },
  {
    id: 'emerald_city',
    name: 'Emerald City',
    sub: 'Radiant jewel emerald & jade',
    accent: '#10b981',
    secondary: '#34d399',
    bg: '#061511',
    bgTop: '#0b241d',
    bgBottom: '#040d0a',
    bgGlow: 'rgba(16, 185, 129, 0.25)',
    ink: '#04140e',
    surface: '11, 36, 29',
    author: 'Vizek',
    official: true,
    dots: ['#10b981', '#34d399', '#6ee7b7', '#0b241d', '#040d0a'],
  },
  {
    id: 'royal_velvet',
    name: 'Royal Velvet',
    sub: 'Plush amethyst & imperial gold',
    accent: '#a855f7',
    secondary: '#facc15',
    bg: '#130b1f',
    bgTop: '#201233',
    bgBottom: '#0b0612',
    bgGlow: 'rgba(168, 85, 247, 0.26)',
    ink: '#120720',
    surface: '32, 18, 51',
    author: 'Vizek',
    official: true,
    dots: ['#a855f7', '#facc15', '#d8b4fe', '#201233', '#0b0612'],
  },
  {
    id: 'graphite',
    name: 'Graphite',
    sub: 'Brushed titanium slate & cool steel',
    accent: '#94a3b8',
    secondary: '#cbd5e1',
    bg: '#121316',
    bgTop: '#1c1e22',
    bgBottom: '#0b0c0e',
    bgGlow: 'rgba(148, 163, 184, 0.20)',
    ink: '#0d0f12',
    surface: '28, 30, 34',
    author: 'Vizek',
    official: true,
    dots: ['#94a3b8', '#cbd5e1', '#64748b', '#1c1e22', '#0b0c0e'],
  },
  {
    id: 'peach_fuzz',
    name: 'Peach Fuzz',
    sub: 'Velvet apricot & warm rose blush',
    accent: '#ffb59e',
    secondary: '#fb7185',
    bg: '#191010',
    bgTop: '#291a1a',
    bgBottom: '#110a0a',
    bgGlow: 'rgba(255, 181, 158, 0.24)',
    ink: '#1c0e0c',
    surface: '41, 26, 26',
    author: 'Vizek',
    official: true,
    dots: ['#ffb59e', '#fb7185', '#fed7aa', '#291a1a', '#110a0a'],
  },
  {
    id: 'electric_blue',
    name: 'Electric Blue',
    sub: 'High-voltage cobalt & neon sky',
    accent: '#3b82f6',
    secondary: '#22d3ee',
    bg: '#060d1c',
    bgTop: '#0c1833',
    bgBottom: '#040812',
    bgGlow: 'rgba(59, 130, 246, 0.27)',
    ink: '#040c1e',
    surface: '12, 24, 51',
    author: 'Vizek',
    official: true,
    dots: ['#3b82f6', '#22d3ee', '#60a5fa', '#0c1833', '#040812'],
  },
  {
    id: 'mango',
    name: 'Mango',
    sub: 'Juicy tropical mango & tangerine',
    accent: '#fbbf24',
    secondary: '#fb923c',
    bg: '#181107',
    bgTop: '#291c0b',
    bgBottom: '#0f0a04',
    bgGlow: 'rgba(251, 191, 36, 0.24)',
    ink: '#1c1204',
    surface: '41, 28, 11',
    author: 'Vizek',
    official: true,
    dots: ['#fbbf24', '#fb923c', '#fde047', '#291c0b', '#0f0a04'],
  },
  {
    id: 'forest_rain',
    name: 'Forest Rain',
    sub: 'Misty pine canopy & fresh moss',
    accent: '#4ade80',
    secondary: '#2dd4bf',
    bg: '#07140f',
    bgTop: '#0e241b',
    bgBottom: '#040c09',
    bgGlow: 'rgba(74, 222, 128, 0.22)',
    ink: '#05140c',
    surface: '14, 36, 27',
    author: 'Vizek',
    official: true,
    dots: ['#4ade80', '#2dd4bf', '#86efac', '#0e241b', '#040c09'],
  },
  {
    id: 'lilac_haze',
    name: 'Lilac Haze',
    sub: 'Dreamy soft lilac & plum mist',
    accent: '#d8b4fe',
    secondary: '#f0abfc',
    bg: '#140f1c',
    bgTop: '#221a2e',
    bgBottom: '#0c0912',
    bgGlow: 'rgba(216, 180, 254, 0.24)',
    ink: '#140b20',
    surface: '34, 26, 46',
    author: 'Vizek',
    official: true,
    dots: ['#d8b4fe', '#f0abfc', '#c084fc', '#221a2e', '#0c0912'],
  },
  {
    id: 'copper',
    name: 'Copper',
    sub: 'Burnished bronze & warm patina',
    accent: '#e08e6d',
    secondary: '#f59e0b',
    bg: '#160e0b',
    bgTop: '#241712',
    bgBottom: '#0e0806',
    bgGlow: 'rgba(224, 142, 109, 0.24)',
    ink: '#1a0e09',
    surface: '36, 23, 18',
    author: 'Vizek',
    official: true,
    dots: ['#e08e6d', '#f59e0b', '#fdba74', '#241712', '#0e0806'],
  },
  {
    id: 'lagoon',
    name: 'Lagoon',
    sub: 'Tropical aqua reef & turquoise wave',
    accent: '#2dd4bf',
    secondary: '#38bdf8',
    bg: '#061518',
    bgTop: '#0c2429',
    bgBottom: '#040d0f',
    bgGlow: 'rgba(45, 212, 191, 0.25)',
    ink: '#041416',
    surface: '12, 36, 41',
    author: 'Vizek',
    official: true,
    dots: ['#2dd4bf', '#38bdf8', '#5eead4', '#0c2429', '#040d0f'],
  },
  {
    id: 'bubblegum',
    name: 'Bubblegum',
    sub: 'Glossy pop pink & cotton candy',
    accent: '#f472b6',
    secondary: '#a78bfa',
    bg: '#190c17',
    bgTop: '#291426',
    bgBottom: '#10070e',
    bgGlow: 'rgba(244, 114, 182, 0.26)',
    ink: '#1c0716',
    surface: '41, 20, 38',
    author: 'Vizek',
    official: true,
    dots: ['#f472b6', '#a78bfa', '#f9a8d4', '#291426', '#10070e'],
  },
  {
    id: 'whisky',
    name: 'Whisky',
    sub: 'Aged oak barrel & smoky amber',
    accent: '#d97706',
    secondary: '#f59e0b',
    bg: '#150e08',
    bgTop: '#24180d',
    bgBottom: '#0d0804',
    bgGlow: 'rgba(217, 119, 6, 0.24)',
    ink: '#1a0f04',
    surface: '36, 24, 13',
    author: 'Vizek',
    official: true,
    dots: ['#d97706', '#f59e0b', '#fbbf24', '#24180d', '#0d0804'],
  },
  {
    id: 'solar_flare',
    name: 'Solar Flare',
    sub: 'Blazing corona orange & plasma gold',
    accent: '#ff6b35',
    secondary: '#ffd166',
    bg: '#180a06',
    bgTop: '#2a120a',
    bgBottom: '#0f0503',
    bgGlow: 'rgba(255, 107, 53, 0.27)',
    ink: '#1c0803',
    surface: '42, 18, 10',
    author: 'Vizek',
    official: true,
    dots: ['#ff6b35', '#ffd166', '#fb923c', '#2a120a', '#0f0503'],
  },
  {
    id: 'ultraviolet',
    name: 'Ultraviolet',
    sub: 'Deep cosmic UV & electric indigo',
    accent: '#8b5cf6',
    secondary: '#ec4899',
    bg: '#0c081a',
    bgTop: '#160f30',
    bgBottom: '#070410',
    bgGlow: 'rgba(139, 92, 246, 0.28)',
    ink: '#0d0622',
    surface: '22, 15, 48',
    author: 'Vizek',
    official: true,
    dots: ['#8b5cf6', '#ec4899', '#a78bfa', '#160f30', '#070410'],
  },
  {
    id: 'steel_rose',
    name: 'Steel Rose',
    sub: 'Dusty mauve metal & muted slate',
    accent: '#e18aaa',
    secondary: '#94a3b8',
    bg: '#141115',
    bgTop: '#221c24',
    bgBottom: '#0c0a0d',
    bgGlow: 'rgba(225, 138, 170, 0.22)',
    ink: '#160e14',
    surface: '34, 28, 36',
    author: 'Vizek',
    official: true,
    dots: ['#e18aaa', '#94a3b8', '#f472b6', '#221c24', '#0c0a0d'],
  },
  {
    id: 'toxic',
    name: 'Toxic',
    sub: 'Radioactive acid lime & dark obsidian',
    accent: '#bef264',
    secondary: '#22c55e',
    bg: '#0a1207',
    bgTop: '#13210d',
    bgBottom: '#050a04',
    bgGlow: 'rgba(190, 242, 100, 0.24)',
    ink: '#0a1404',
    surface: '19, 33, 13',
    author: 'Vizek',
    official: true,
    dots: ['#bef264', '#22c55e', '#84cc16', '#13210d', '#050a04'],
  },
  {
    id: 'mint',
    name: 'Mint',
    sub: 'Cool fresh mint on deep emerald',
    accent: '#7df5cb',
    secondary: '#2dd4bf',
    bg: '#081412',
    bgTop: '#0e221e',
    bgBottom: '#050d0c',
    bgGlow: 'rgba(125, 245, 203, 0.24)',
    ink: '#061612',
    surface: '14, 34, 30',
    author: 'Overglow',
    official: true,
    dots: ['#7df5cb', '#2dd4bf', '#99f6e4', '#0e221e', '#050d0c'],
  },
  {
    id: 'nord',
    name: 'Nord',
    sub: 'Arctic slate & frost blue',
    accent: '#88c0d0',
    secondary: '#81a1c1',
    bg: '#1e222b',
    bgTop: '#2a303c',
    bgBottom: '#161920',
    bgGlow: 'rgba(136, 192, 208, 0.22)',
    ink: '#161b24',
    surface: '42, 48, 60',
    author: 'Overglow',
    official: true,
    dots: ['#88c0d0', '#81a1c1', '#5e81ac', '#2e3440', '#161920'],
  },
];

export interface AccentSwatch {
  id: string;
  name: string;
  hex: string;
}

export const ACCENT_SWATCHES: AccentSwatch[] = [
  { id: 'rose', name: 'Rose', hex: '#fb7185' },
  { id: 'orange', name: 'Orange', hex: '#fb923c' },
  { id: 'honey', name: 'Honey', hex: '#fbbf24' },
  { id: 'green', name: 'Green', hex: '#4ade80' },
  { id: 'teal', name: 'Teal', hex: '#2dd4bf' },
  { id: 'blue', name: 'Blue', hex: '#60a5fa' },
  { id: 'violet', name: 'Violet', hex: '#a78bfa' },
  { id: 'pink', name: 'Pink', hex: '#f472b6' },
];

export interface ElementColorDef {
  key: ElementColorKey;
  label: string;
  cssVar: string;
  defaultHint: string;
}

export const ELEMENT_COLOR_DEFS: ElementColorDef[] = [
  { key: 'accent', label: 'Accent', cssVar: '--accent', defaultHint: '#f9a8b8' },
  { key: 'text', label: 'Text', cssVar: '--text', defaultHint: '#eef6ff' },
  { key: 'mutedText', label: 'Muted text', cssVar: '--muted', defaultHint: '#9ea6b8' },
  { key: 'icons', label: 'Icons', cssVar: '--icon-color', defaultHint: '#cbd5e1' },
  { key: 'background', label: 'Background', cssVar: '--bg-top', defaultHint: '#100e17' },
  { key: 'panelsAndCards', label: 'Panels and cards', cssVar: '--surface-bg', defaultHint: '#181520' },
  { key: 'buttons', label: 'Buttons', cssVar: '--button-bg', defaultHint: '#262335' },
  { key: 'buttonText', label: 'Button text', cssVar: '--button-color', defaultHint: '#eef6ff' },
  { key: 'activeButtons', label: 'Active buttons', cssVar: '--button-active-bg', defaultHint: '#f9a8b8' },
  { key: 'activeButtonText', label: 'Active button text', cssVar: '--button-active-color', defaultHint: '#080c14' },
  { key: 'playButton', label: 'Play button', cssVar: '--play-bg', defaultHint: '#f9a8b8' },
  { key: 'playIcon', label: 'Play icon', cssVar: '--play-color', defaultHint: '#080c14' },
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

export type HeroSceneId =
  | 'waves'
  | 'aurora'
  | 'silk'
  | 'halo'
  | 'cosmos'
  | 'fireflies'
  | 'lava'
  | 'bars'
  | 'none';

export const HERO_SCENES: { id: HeroSceneId; name: string; sub: string }[] = [
  { id: 'waves', name: 'Waves', sub: 'Signature flowing ribbon waves' },
  { id: 'aurora', name: 'Aurora', sub: 'Flowing polar light ribbons' },
  { id: 'silk', name: 'Silk', sub: 'Smooth flowing silk currents' },
  { id: 'halo', name: 'Halo', sub: 'Luminous breathing orbital ring' },
  { id: 'cosmos', name: 'Cosmos', sub: 'Drifting deep-space starfield' },
  { id: 'fireflies', name: 'Fireflies', sub: 'Floating warm glowing particles' },
  { id: 'lava', name: 'Lava', sub: 'Slow morphing ambient orbs' },
  { id: 'bars', name: 'Bars', sub: 'Subtle spectrum horizon' },
  { id: 'none', name: 'None', sub: 'Clean static hero gradient' },
];

const VALID_HERO_SCENES = new Set<HeroSceneId>(HERO_SCENES.map((s) => s.id));

export type HeroCircleStyleId =
  | 'bars'
  | 'halo'
  | 'wave'
  | 'ripple'
  | 'orbit'
  | 'none';

export const HERO_CIRCLE_STYLES: { id: HeroCircleStyleId; name: string; sub: string }[] = [
  { id: 'bars', name: 'Bars', sub: 'Centered symmetrical radial spectrum bars' },
  { id: 'halo', name: 'Halo', sub: 'Luminous beat-reactive plasma ring' },
  { id: 'wave', name: 'Wave', sub: 'Smooth circular audio waveform ring' },
  { id: 'ripple', name: 'Ripple', sub: 'Concentric beat-triggered light rings' },
  { id: 'orbit', name: 'Orbit', sub: 'Glowing orbiting light arcs & particles' },
  { id: 'none', name: 'None', sub: 'Clean circle without outer visualizer' },
];

const VALID_HERO_CIRCLE_STYLES = new Set<HeroCircleStyleId>(
  HERO_CIRCLE_STYLES.map((s) => s.id)
);

export type BeatPulseIntensity = 'subtle' | 'balanced' | 'intense';

export const BEAT_PULSE_INTENSITIES: {
  id: BeatPulseIntensity;
  name: string;
  sub: string;
  multiplier: number;
}[] = [
  { id: 'subtle', name: 'Subtle', sub: 'Gentle breathing pulse — easy on the eyes', multiplier: 0.36 },
  { id: 'balanced', name: 'Balanced', sub: 'Smooth musical pulse without harsh thumps', multiplier: 0.65 },
  { id: 'intense', name: 'Intense', sub: 'Full punchy high-energy beat reaction', multiplier: 1.0 },
];

const VALID_BEAT_PULSE_INTENSITIES = new Set<BeatPulseIntensity>(
  BEAT_PULSE_INTENSITIES.map((b) => b.id)
);

export function getBeatPulseIntensityFactor(
  prefs: Pick<GlassPrefs, 'beatPulseEnabled' | 'beatPulseIntensity' | 'reduceMotion'>
): number {
  if (prefs.reduceMotion || !prefs.beatPulseEnabled) return 0;
  const match = BEAT_PULSE_INTENSITIES.find((item) => item.id === prefs.beatPulseIntensity);
  return match ? match.multiplier : 0.65;
}

export interface GlassPrefs {
  themeId: string;
  sceneId: SceneId;
  heroSceneId: HeroSceneId;
  heroCircleStyle: HeroCircleStyleId;
  glassAlpha: number; // 20..95
  glassBlur: number; // 0..40
  edgeHighlight: number; // 0..30
  cornerRadius: number; // 8..32
  refraction: number; // 0..200 (default 100 -> --refraction: 1.00)
  reduceMotion: boolean; // default false
  beatPulseEnabled: boolean; // default true
  beatPulseIntensity: BeatPulseIntensity; // default 'balanced'
  customCss: string;
  windowStyle: WindowStyleId;
  backgroundMode: WindowBackgroundMode;
  accentOverride: string | null;
  installedThemeIds: string[];
  customThemes: CustomWindowTheme[];
  customColorThemes: OverglowTheme[];
  elementColors: ElementColors;
}

const STORAGE_KEY = 'aether_overglow_prefs_v1';

export const DEFAULT_INSTALLED_THEME_IDS = [
  'liquid-glass',
  'spotify',
  'obsidian-cyan',
  'apple_music',
  'youtube_music',
  'soundcloud',
  'from_song',
  'default',
];

export const DEFAULT_GLASS_PREFS: GlassPrefs = {
  themeId: 'from_song',
  sceneId: 'calm',
  heroSceneId: 'waves',
  heroCircleStyle: 'bars',
  glassAlpha: 68,
  glassBlur: 28,
  edgeHighlight: 14,
  cornerRadius: 26,
  refraction: 100,
  reduceMotion: false,
  beatPulseEnabled: true,
  beatPulseIntensity: 'balanced',
  customCss: '',
  windowStyle: 'liquid-glass',
  backgroundMode: 'music',
  accentOverride: null,
  installedThemeIds: [...DEFAULT_INSTALLED_THEME_IDS],
  customThemes: [],
  customColorThemes: [],
  elementColors: {},
};

export function normalizeGlassPrefs(parsed?: Partial<GlassPrefs> | null): GlassPrefs {
  if (!parsed) {
    return {
      ...DEFAULT_GLASS_PREFS,
      installedThemeIds: [...DEFAULT_INSTALLED_THEME_IDS],
      customThemes: [],
      customColorThemes: [],
      elementColors: {},
    };
  }
  const installed = Array.isArray(parsed.installedThemeIds)
    ? Array.from(new Set(parsed.installedThemeIds.filter((id): id is string => typeof id === 'string')))
    : [...DEFAULT_INSTALLED_THEME_IDS];

  const heroSceneId:
    | HeroSceneId = typeof parsed.heroSceneId === 'string' && VALID_HERO_SCENES.has(parsed.heroSceneId as HeroSceneId)
    ? (parsed.heroSceneId as HeroSceneId)
    : DEFAULT_GLASS_PREFS.heroSceneId;

  const heroCircleStyle: HeroCircleStyleId =
    typeof parsed.heroCircleStyle === 'string' &&
    VALID_HERO_CIRCLE_STYLES.has(parsed.heroCircleStyle as HeroCircleStyleId)
      ? (parsed.heroCircleStyle as HeroCircleStyleId)
      : DEFAULT_GLASS_PREFS.heroCircleStyle;

  const beatPulseIntensity: BeatPulseIntensity =
    typeof parsed.beatPulseIntensity === 'string' &&
    VALID_BEAT_PULSE_INTENSITIES.has(parsed.beatPulseIntensity as BeatPulseIntensity)
      ? (parsed.beatPulseIntensity as BeatPulseIntensity)
      : DEFAULT_GLASS_PREFS.beatPulseIntensity;

  return {
    themeId: parsed.themeId || DEFAULT_GLASS_PREFS.themeId,
    sceneId: (parsed.sceneId as SceneId) || DEFAULT_GLASS_PREFS.sceneId,
    heroSceneId,
    heroCircleStyle,
    glassAlpha: typeof parsed.glassAlpha === 'number' ? parsed.glassAlpha : DEFAULT_GLASS_PREFS.glassAlpha,
    glassBlur: typeof parsed.glassBlur === 'number' ? parsed.glassBlur : DEFAULT_GLASS_PREFS.glassBlur,
    edgeHighlight: typeof parsed.edgeHighlight === 'number' ? parsed.edgeHighlight : DEFAULT_GLASS_PREFS.edgeHighlight,
    cornerRadius: typeof parsed.cornerRadius === 'number' ? parsed.cornerRadius : DEFAULT_GLASS_PREFS.cornerRadius,
    refraction: typeof parsed.refraction === 'number' ? parsed.refraction : DEFAULT_GLASS_PREFS.refraction,
    reduceMotion: typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : DEFAULT_GLASS_PREFS.reduceMotion,
    beatPulseEnabled:
      typeof parsed.beatPulseEnabled === 'boolean'
        ? parsed.beatPulseEnabled
        : DEFAULT_GLASS_PREFS.beatPulseEnabled,
    beatPulseIntensity,
    customCss: typeof parsed.customCss === 'string' ? parsed.customCss : DEFAULT_GLASS_PREFS.customCss,
    windowStyle:
      typeof parsed.windowStyle === 'string' && parsed.windowStyle.trim()
        ? parsed.windowStyle
        : DEFAULT_GLASS_PREFS.windowStyle,
    backgroundMode: parsed.backgroundMode === 'theme' ? 'theme' : 'music',
    accentOverride:
      typeof parsed.accentOverride === 'string' && parsed.accentOverride.trim()
        ? parsed.accentOverride
        : null,
    installedThemeIds: installed,
    customThemes: Array.isArray(parsed.customThemes) ? parsed.customThemes : [],
    customColorThemes: Array.isArray(parsed.customColorThemes) ? parsed.customColorThemes : [],
    elementColors:
      parsed.elementColors && typeof parsed.elementColors === 'object'
        ? { ...parsed.elementColors }
        : {},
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
  return normalizeGlassPrefs(null);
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
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const allPalettes = [...OVERGLOW_THEMES, ...(prefs.customColorThemes ?? [])];
  const theme = allPalettes.find((t) => t.id === prefs.themeId) || allPalettes[0];

  const activeCustomTheme = (prefs.customThemes ?? []).find((t) => t.id === prefs.windowStyle);
  const resolvedWindowStyle = activeCustomTheme?.base ?? prefs.windowStyle ?? 'liquid-glass';
  root.setAttribute('data-window-style', resolvedWindowStyle);
  root.setAttribute('data-bg-mode', prefs.backgroundMode ?? 'music');

  // Palette & accent variables
  if (theme.id !== 'from_song') {
    root.style.setProperty('--accent', theme.accent);
    root.style.setProperty('--aether-accent', theme.accent);
    root.style.setProperty('--aether-secondary', theme.secondary);
  }
  if (prefs.accentOverride) {
    root.style.setProperty('--accent', prefs.accentOverride);
    root.style.setProperty('--aether-accent', prefs.accentOverride);
  }

  root.style.setProperty('--bg-top', theme.bgTop);
  root.style.setProperty('--bg-bottom', theme.bgBottom);
  root.style.setProperty('--bg-glow', theme.bgGlow);
  root.style.setProperty('--ink', theme.ink);
  root.style.setProperty('--text', '#eef6ff');
  root.style.setProperty('--muted', 'rgba(255, 255, 255, 0.62)');
  root.style.setProperty('--faint', 'rgba(255, 255, 255, 0.40)');

  // Optical glass variables (Overglow canonical + Aether mirrors)
  const alphaRatio = Math.max(0.2, Math.min(0.95, prefs.glassAlpha / 100));
  const glassTint = alphaRatio.toFixed(2);
  const softTint = Math.max(0.16, alphaRatio * 0.78).toFixed(2);
  const strongTint = Math.min(0.96, alphaRatio + 0.14).toFixed(2);

  const surfaceBg = `rgba(${theme.surface}, ${glassTint})`;
  const glassBgSoft = `rgba(${theme.surface}, ${softTint})`;
  const glassBgStrong = `rgba(${theme.surface}, ${strongTint})`;

  const edgeAlpha = (prefs.edgeHighlight / 100).toFixed(2);
  const surfaceBorder = `rgba(255, 255, 255, ${edgeAlpha})`;
  const refractionScale = ((prefs.refraction / 100) * (theme.refraction ?? 1)).toFixed(2);
  const edgeLightScale = ((prefs.edgeHighlight / 14) * (theme.edgeLight ?? 1)).toFixed(2);

  root.style.setProperty('--blur', `${prefs.glassBlur}px`);
  root.style.setProperty('--glass-blur', `${prefs.glassBlur}px`);
  root.style.setProperty('--glass-tint', glassTint);
  root.style.setProperty('--refraction', refractionScale);
  root.style.setProperty('--edge-light', edgeLightScale);
  root.style.setProperty('--surface-bg', surfaceBg);
  root.style.setProperty('--glass-bg', surfaceBg);
  root.style.setProperty('--glass-bg-soft', glassBgSoft);
  root.style.setProperty('--glass-bg-strong', glassBgStrong);
  root.style.setProperty('--surface-border', surfaceBorder);
  root.style.setProperty('--glass-border', surfaceBorder);

  // Layout & scale variables
  root.style.setProperty('--radius', `${prefs.cornerRadius}px`);
  root.style.setProperty('--glass-radius', `${prefs.cornerRadius}px`);
  root.style.setProperty('--button-radius', '24px');
  root.style.setProperty('--cover-radius', '8px');
  root.style.setProperty('--gap', '12px');
  root.style.setProperty('--library-width', '304px');
  root.style.setProperty('--row-height', '48px');
  root.style.setProperty('--cover-size', '155px');
  root.style.setProperty('--cover-space', '18px');

  // Button & play accent tokens (clear optional inline overrides first so resets work cleanly)
  const ec = prefs.elementColors ?? {};
  const baseAccent =
    theme.id !== 'from_song' || Boolean(prefs.accentOverride) || Boolean(ec.accent)
      ? (ec.accent || prefs.accentOverride || theme.accent)
      : (root.style.getPropertyValue('--accent').trim() || theme.accent);

  root.style.removeProperty('--icon-color');
  root.style.removeProperty('--button-bg');
  root.style.removeProperty('--button-color');
  root.style.setProperty('--button-active-bg', 'var(--accent)');
  root.style.setProperty(
    '--button-active-color',
    getContrastInkColor(ec.activeButtons || baseAccent)
  );
  root.style.setProperty('--play-bg', 'var(--accent)');
  root.style.setProperty(
    '--play-color',
    getContrastInkColor(ec.playButton || baseAccent)
  );

  // Apply 12 Element Color overrides last so they always win over base palette tokens
  if (theme.id !== 'from_song' || Boolean(prefs.accentOverride) || Boolean(ec.accent)) {
    root.setAttribute('data-custom-accent', 'true');
  } else {
    root.removeAttribute('data-custom-accent');
  }
  if (ec.accent) {
    root.style.setProperty('--accent', ec.accent);
    root.style.setProperty('--aether-accent', ec.accent);
  }
  if (ec.text) {
    root.style.setProperty('--text', ec.text);
  }
  if (ec.mutedText) {
    root.style.setProperty('--muted', ec.mutedText);
  }
  if (ec.icons) {
    root.style.setProperty('--icon-color', ec.icons);
  }
  if (ec.background) {
    root.style.setProperty('--bg-top', ec.background);
    root.style.setProperty('--bg-bottom', ec.background);
  }
  if (ec.panelsAndCards) {
    root.style.setProperty('--surface-bg', ec.panelsAndCards);
    root.style.setProperty('--glass-bg', ec.panelsAndCards);
    root.style.setProperty('--glass-bg-soft', ec.panelsAndCards);
    root.style.setProperty('--glass-bg-strong', ec.panelsAndCards);
  }
  if (ec.buttons) {
    root.style.setProperty('--button-bg', ec.buttons);
  }
  if (ec.buttonText) {
    root.style.setProperty('--button-color', ec.buttonText);
  }
  if (ec.activeButtons) {
    root.style.setProperty('--button-active-bg', ec.activeButtons);
  }
  if (ec.activeButtonText) {
    root.style.setProperty('--button-active-color', ec.activeButtonText);
  }
  if (ec.playButton) {
    root.style.setProperty('--play-bg', ec.playButton);
  }
  if (ec.playIcon) {
    root.style.setProperty('--play-color', ec.playIcon);
  }

  // Reduce motion attribute
  if (prefs.reduceMotion) {
    root.setAttribute('data-reduce-motion', 'true');
  } else {
    root.removeAttribute('data-reduce-motion');
  }

  document.body.style.backgroundColor = ec.background || theme.bg;

  // Isolated custom window theme CSS (<style id="overglow-window-theme-css">)
  let windowThemeStyleEl = document.getElementById('overglow-window-theme-css') as HTMLStyleElement | null;
  if (!windowThemeStyleEl) {
    windowThemeStyleEl = document.createElement('style');
    windowThemeStyleEl.id = 'overglow-window-theme-css';
    document.head.appendChild(windowThemeStyleEl);
  }
  windowThemeStyleEl.textContent = activeCustomTheme?.customCss || '';

  // Isolated user Custom CSS (<style id="aether-custom-css">)
  let styleEl = document.getElementById('aether-custom-css') as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'aether-custom-css';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = prefs.customCss || '';
}

export const applyThemeToDom = applyGlassPrefsToDom;
export const saveGlassPrefs = saveAndApplyGlassPrefs;

export const OVERGLOW_AI_THEME_GUIDE = `/* ============================================================================
   OVERGLOW / AETHER CSS THEME GUIDE
   Drop any .css file matching this format anywhere onto the Aether window!
   ============================================================================

/*
@name: Midnight Neon
@author: Your Name
@description: Crisp deep glass with neon cyan & magenta highlights
@base: liquid-glass   (options: liquid-glass | spotify | obsidian-cyan | apple_music | youtube_music | soundcloud)
@colors: #38e8ff, #f472b6, #a78bfa, #0e1624, #06090f
*/

:root {
  --accent: #38e8ff;
  --aether-secondary: #f472b6;
  --bg-top: #0e1624;
  --bg-bottom: #06090f;
  --surface-bg: rgba(14, 22, 36, 0.72);
  --surface-border: rgba(255, 255, 255, 0.16);
  --text: #eef6ff;
  --muted: rgba(255, 255, 255, 0.62);
  --icon-color: #cbd5e1;
  --button-bg: rgba(255, 255, 255, 0.08);
  --button-color: #eef6ff;
  --button-active-bg: #38e8ff;
  --button-active-color: #061018;
  --play-bg: #38e8ff;
  --play-color: #061018;
  --blur: 28px;
  --radius: 26px;
}

/* Optional custom selectors below: */
.glass-panel {
  border-color: var(--surface-border);
}
`;

function normalizeThemeBase(raw?: string | null): BuiltInWindowStyleId {
  const cleaned = (raw ?? '').trim().toLowerCase().replace(/[_\s]+/g, '-');
  if (cleaned === 'spotify') return 'spotify';
  if (cleaned === 'obsidian-cyan') return 'obsidian-cyan';
  if (cleaned === 'apple-music') return 'apple_music';
  if (cleaned === 'youtube-music') return 'youtube_music';
  if (cleaned === 'soundcloud') return 'soundcloud';
  return 'liquid-glass';
}

function parseHexToRgbTriplet(hex: string): string | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `${r}, ${g}, ${b}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `${r}, ${g}, ${b}`;
  }
  return null;
}

function parseRgbaOrHexSurfaceTriplet(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  const rgbMatch = trimmed.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    return `${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}`;
  }
  return parseHexToRgbTriplet(trimmed);
}

export function parseOverglowThemeCss(
  rawCss: string,
  fallbackName?: string
): {
  theme: CustomWindowTheme;
  extractedCustomCss: string;
  rootTokens: Record<string, string>;
} {
  // 1. Extract metadata from header comments BEFORE stripping comments
  const meta: Record<string, string> = {};
  const commentBlocks = rawCss.match(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g) ?? [];
  for (const block of commentBlocks) {
    const lines = block.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/@([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
      if (m) {
        const key = m[1].trim().toLowerCase();
        const val = m[2].replace(/\*\/\s*$/, '').trim();
        if (val) meta[key] = val;
      }
    }
  }

  // Also allow top-level @tag lines outside comments if an author wrote them bare
  const strippedComments = rawCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

  // 2. Parse :root { --var: val; } declarations after stripping comments
  const rootTokens: Record<string, string> = {};
  const rootBlocks = strippedComments.match(/:root\s*\{[\s\S]*?\}/g) ?? [];
  for (const block of rootBlocks) {
    const body = block.replace(/^:root\s*\{/, '').replace(/\}$/, '');
    const declRegex = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);?/g;
    let match: RegExpExecArray | null;
    while ((match = declRegex.exec(body)) !== null) {
      rootTokens[match[1].trim()] = match[2].trim();
    }
  }

  const name = (meta.name || fallbackName || 'Imported Theme').trim();
  const author = (meta.author || 'Community').trim();
  const description = (
    meta.description || 'Imported Overglow CSS theme'
  ).trim();
  const base = normalizeThemeBase(meta.base);

  const fallbackPalette =
    base === 'spotify'
      ? ['#1ed760', '#1db954', '#282828', '#181818', '#121212']
      : base === 'obsidian-cyan'
        ? ['#38e8ff', '#3b82f6', '#0ea5e9', '#0e1624', '#06090f']
        : base === 'apple_music'
          ? ['#FA243C', '#FF5E7E', '#3a2229', '#1c1820', '#0e0c12']
          : base === 'youtube_music'
            ? ['#FF0033', '#FF4E6E', '#212121', '#1c1c1c', '#030303']
            : base === 'soundcloud'
              ? ['#FF5500', '#FF7700', '#2b2b2b', '#181818', '#111111']
              : ['#c0adff', '#7c6cff', '#38bdf8', '#161322', '#0a0810'];

  const parsedColors = (meta.colors ?? '')
    .split(/[\s,]+/)
    .map((c) => c.trim())
    .filter((c) => /^#[0-9a-fA-F]{3,8}$/.test(c));

  const accent = rootTokens['--accent'] || rootTokens['--aether-accent'] || parsedColors[0] || fallbackPalette[0];
  const secondary =
    rootTokens['--aether-secondary'] ||
    rootTokens['--secondary'] ||
    parsedColors[1] ||
    fallbackPalette[1];
  const bgTop = rootTokens['--bg-top'] || parsedColors[3] || fallbackPalette[3];
  const bgBottom = rootTokens['--bg-bottom'] || parsedColors[4] || fallbackPalette[4];
  const bg = rootTokens['--bg'] || bgBottom || bgTop;
  const ink = rootTokens['--ink'] || rootTokens['--play-color'] || '#080c14';
  const surface =
    parseRgbaOrHexSurfaceTriplet(rootTokens['--surface-bg']) ||
    parseHexToRgbTriplet(bgTop) ||
    '22, 19, 30';

  const paddedColors: [string, string, string, string, string] = [
    parsedColors[0] || accent,
    parsedColors[1] || secondary,
    parsedColors[2] || fallbackPalette[2],
    parsedColors[3] || bgTop,
    parsedColors[4] || bgBottom,
  ];

  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const id = `custom-${slug || 'theme'}-${Date.now().toString(36).slice(-4)}`;

  const extractedCustomCss = strippedComments.trim();

  const theme: CustomWindowTheme = {
    id,
    name,
    author,
    description,
    base,
    colors: paddedColors,
    accent,
    secondary,
    bg,
    bgTop,
    bgBottom,
    surface,
    ink,
    customCss: extractedCustomCss,
    official: false,
  };

  return { theme, extractedCustomCss, rootTokens };
}
