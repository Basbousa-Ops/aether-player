import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { SPRING_SNAPPY } from '../lib/motion';
import { FluidSlider } from './ui/FluidSlider';
import { SpringToggle } from './ui/SpringToggle';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Disc3,
  Download,
  FileCode2,
  Music,
  Palette,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { getThumbnailUrl } from '../lib/format';
import { useT } from '../lib/i18n';
import {
  ACCENT_SWATCHES,
  BEAT_PULSE_INTENSITIES,
  detectActiveGlassPreset,
  ELEMENT_COLOR_DEFS,
  getThemeDots,
  GLASS_PRESETS,
  HERO_CIRCLE_STYLES,
  HERO_SCENES,
  OVERGLOW_AI_THEME_GUIDE,
  OVERGLOW_SCENES,
  OVERGLOW_THEMES,
  type BuiltInWindowStyleId,
  type CustomWindowTheme,
  type OverglowTheme,
} from '../lib/themes';
import { usePlayerStore } from '../store/playerStore';

interface BuiltInWindowStyleDef {
  id: BuiltInWindowStyleId;
  name: string;
  author: string;
  description: string;
  official: boolean;
  colors: [string, string, string, string, string];
  base: BuiltInWindowStyleId;
}

const BUILTIN_WINDOW_STYLES: BuiltInWindowStyleDef[] = [
  {
    id: 'liquid-glass',
    name: 'Liquid Glass',
    author: 'Overglow',
    description: 'Translucent frosted optics with specular edge highlights and fluid depth.',
    official: true,
    colors: ['#f9a8b8', '#c084fc', '#818cf8', '#161322', '#0a0810'],
    base: 'liquid-glass',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    author: 'Overglow',
    description: 'Crisp flat dark #121212 & #181818 surfaces, #2a2a2a borders, zero blur.',
    official: true,
    colors: ['#1ed760', '#1db954', '#282828', '#181818', '#121212'],
    base: 'spotify',
  },
  {
    id: 'obsidian-cyan',
    name: 'Obsidian Cyan',
    author: 'Overglow',
    description: 'Deep obsidian glass panels with electric cyan specular rim glow.',
    official: true,
    colors: ['#38e8ff', '#3b82f6', '#0ea5e9', '#0e1624', '#06090f'],
    base: 'obsidian-cyan',
  },
  {
    id: 'apple_music',
    name: 'Apple Music',
    author: 'Overglow',
    description: 'Translucent macOS/iOS frosted glass vibrancy, #FA243C rose-red accent, soft specular borders.',
    official: true,
    colors: ['#FA243C', '#FF5E7E', '#3a2229', '#1c1820', '#0e0c12'],
    base: 'apple_music',
  },
  {
    id: 'youtube_music',
    name: 'YouTube Music',
    author: 'Overglow',
    description: 'Deep #030303 & #0f0f0f canvas, #1c1c1c elevated surfaces, #FF0033 signature red accent.',
    official: true,
    colors: ['#FF0033', '#FF4E6E', '#212121', '#1c1c1c', '#030303'],
    base: 'youtube_music',
  },
  {
    id: 'soundcloud',
    name: 'SoundCloud',
    author: 'Overglow',
    description: 'Dark studio #111111 & #181818 surfaces, #FF5500 orange accent, crisp studio borders.',
    official: true,
    colors: ['#FF5500', '#FF7700', '#2b2b2b', '#181818', '#111111'],
    base: 'soundcloud',
  },
];

function hexToRgbTriplet(hex: string): string {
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
  return '22, 19, 30';
}

const MiniWindowMockup: React.FC<{
  base: BuiltInWindowStyleId;
  accent: string;
  secondary: string;
  bgTop: string;
  bgBottom: string;
  surfaceHex?: string;
  artworkUrl?: string;
  trackTitle?: string;
  trackArtist?: string;
  isPlaying?: boolean;
  compact?: boolean;
}> = ({
  base,
  accent,
  secondary,
  bgTop,
  bgBottom,
  surfaceHex,
  artworkUrl,
  trackTitle,
  trackArtist,
  isPlaying,
  compact = false,
}) => {
  const isSpotify = base === 'spotify';
  const isObsidian = base === 'obsidian-cyan';
  const isAppleMusic = base === 'apple_music';
  const isYouTubeMusic = base === 'youtube_music';
  const isSoundCloud = base === 'soundcloud';
  const isFlatDark = isSpotify || isYouTubeMusic || isSoundCloud;

  const panelBg = isSpotify
    ? '#121212'
    : isYouTubeMusic
      ? '#0f0f0f'
      : isSoundCloud
        ? '#111111'
        : surfaceHex
          ? `${surfaceHex}cc`
          : isObsidian
            ? 'rgba(8, 13, 24, 0.78)'
            : isAppleMusic
              ? 'rgba(28, 28, 32, 0.64)'
              : 'rgba(255, 255, 255, 0.08)';

  const cardBg = isSpotify
    ? '#181818'
    : isYouTubeMusic
      ? '#1c1c1c'
      : isSoundCloud
        ? '#181818'
        : isObsidian
          ? 'rgba(13, 22, 40, 0.72)'
          : isAppleMusic
            ? 'rgba(42, 42, 48, 0.56)'
            : 'rgba(255, 255, 255, 0.06)';

  const borderColor = isSpotify
    ? '#2a2a2a'
    : isYouTubeMusic
      ? 'rgba(255, 255, 255, 0.12)'
      : isSoundCloud
        ? '#2b2b2b'
        : isObsidian
          ? `${accent}48`
          : 'rgba(255, 255, 255, 0.16)';

  const radiusClass = isSoundCloud
    ? 'rounded'
    : isSpotify || isYouTubeMusic
      ? 'rounded-md'
      : isAppleMusic
        ? 'rounded-2xl'
        : 'rounded-xl';
  const innerRadius = isSoundCloud
    ? 'rounded-sm'
    : isSpotify || isYouTubeMusic
      ? 'rounded'
      : 'rounded-lg';
  const outerBg = isSpotify
    ? '#0a0a0a'
    : isYouTubeMusic
      ? '#030303'
      : isSoundCloud
        ? '#0c0c0c'
        : `linear-gradient(145deg, ${bgTop}, ${bgBottom})`;
  const dockBg = isSpotify
    ? '#0f0f0f'
    : isYouTubeMusic
      ? '#030303'
      : isSoundCloud
        ? '#0c0c0c'
        : panelBg;

  return (
    <div
      className={`relative overflow-hidden border select-none ${radiusClass} ${
        compact ? 'h-24 p-2' : 'h-36 p-2.5'
      }`}
      style={{
        background: outerBg,
        borderColor,
        boxShadow: isObsidian
          ? `0 0 24px -8px ${accent}55, inset 0 1px 0 ${accent}40`
          : isAppleMusic
            ? `0 0 22px -10px ${accent}48, inset 0 1px 0 rgba(255,255,255,0.22)`
            : isFlatDark
              ? 'none'
              : 'inset 0 1px 0 rgba(255,255,255,0.16)',
      }}
    >
      {!isFlatDark && (
        <div
          className="pointer-events-none absolute -top-6 -left-6 h-20 w-20 rounded-full blur-xl opacity-45"
          style={{ background: accent }}
        />
      )}
      {!isFlatDark && (
        <div
          className="pointer-events-none absolute -bottom-6 -right-4 h-20 w-20 rounded-full blur-xl opacity-35"
          style={{ background: secondary }}
        />
      )}

      <div className="relative z-10 flex h-full flex-col gap-1.5">
        <div className="flex flex-1 min-h-0 gap-1.5">
          {/* Mini Sidebar */}
          <div
            className={`w-[28%] border p-1.5 flex flex-col gap-1 ${innerRadius}`}
            style={{ background: panelBg, borderColor }}
          >
            <div className="flex items-center gap-1">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: accent }}
              />
              <span className="h-1.5 flex-1 rounded-full bg-white/30" />
            </div>
            <div className="h-1 w-4/5 rounded-full bg-white/15" />
            <div className="h-1 w-3/5 rounded-full bg-white/10" />
            <div className="mt-auto h-1.5 w-full rounded-full bg-white/10" />
          </div>

          {/* Mini Content */}
          <div
            className={`flex-1 border p-1.5 flex flex-col justify-between min-w-0 ${innerRadius}`}
            style={{ background: panelBg, borderColor }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div
                className={`${
                  compact ? 'h-6 w-6' : 'h-9 w-9'
                } shrink-0 overflow-hidden border ${isSpotify ? 'rounded' : 'rounded-md'}`}
                style={{
                  borderColor,
                  background: `linear-gradient(135deg, ${accent}, ${secondary})`,
                }}
              >
                {artworkUrl ? (
                  <img
                    src={artworkUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-black/65">
                    <Music className={compact ? 'h-3 w-3' : 'h-4 w-4'} />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[10px] font-bold text-white leading-tight">
                  {trackTitle || 'Overglow Studio'}
                </div>
                <div className="truncate text-[8.5px] text-white/55">
                  {trackArtist || 'Live Preview'}
                </div>
              </div>
            </div>

            {!compact && (
              <div className="grid grid-cols-3 gap-1">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-5 rounded border px-1 py-0.5 flex items-center"
                    style={{ background: cardBg, borderColor }}
                  >
                    <div
                      className="h-2.5 w-2.5 rounded-sm shrink-0"
                      style={{
                        background:
                          i === 0 ? accent : i === 1 ? secondary : 'rgba(255,255,255,0.2)',
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Mini Player Bar */}
        <div
          className={`flex items-center justify-between gap-2 border px-2 ${
            compact ? 'h-5' : 'h-7'
          } ${innerRadius}`}
          style={{
            background: dockBg,
            borderColor,
          }}
        >
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <div className="h-1 flex-1 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full w-2/3 rounded-full"
                style={{ backgroundColor: accent }}
              />
            </div>
          </div>
          <div
            className={`flex items-center justify-center rounded-full shrink-0 ${
              compact ? 'h-3.5 w-3.5' : 'h-4.5 w-4.5'
            }`}
            style={{ backgroundColor: accent, color: '#080c14' }}
          >
            {isPlaying ? (
              <Pause className="h-2 w-2 fill-current" />
            ) : (
              <Play className="h-2 w-2 fill-current translate-x-[0.5px]" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const GlowingWaveformGlyph: React.FC<{
  accent: string;
  secondary: string;
  active?: boolean;
}> = ({ accent, secondary, active }) => {
  const heights = [45, 85, 60, 100, 50];
  return (
    <div
      className="flex h-7 w-9 items-center justify-center gap-[2.5px] rounded-xl border border-white/10 bg-black/30 px-1.5"
      style={{
        boxShadow: active
          ? `0 0 16px -2px ${accent}99`
          : `0 0 12px -4px ${accent}66`,
      }}
    >
      {heights.map((pct, i) => (
        <span
          key={i}
          className="w-[2.5px] rounded-full transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)]"
          style={{
            height: `${Math.round(pct * 0.18)}px`,
            background: `linear-gradient(180deg, ${accent}, ${secondary})`,
            boxShadow: `0 0 6px ${accent}90`,
          }}
        />
      ))}
    </div>
  );
};

const ColorDotsStack: React.FC<{ colors: string[] }> = ({ colors }) => (
  <div className="flex items-center -space-x-1.5">
    {colors.slice(0, 5).map((hex, i) => (
      <span
        key={`${hex}-${i}`}
        className="h-4 w-4 rounded-full border border-white/30 shadow-sm ring-1 ring-black/40"
        style={{ backgroundColor: hex }}
        title={hex}
      />
    ))}
  </div>
);

export const ThemesView: React.FC = () => {
  const showToast = usePlayerStore((s) => s.showToast);
  const prefs = usePlayerStore((s) => s.glassPrefs);
  const accentColor = usePlayerStore((s) => s.accentColor);
  const secondaryColor = usePlayerStore((s) => s.secondaryColor);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);

  const updateGlassPrefs = usePlayerStore((s) => s.updateGlassPrefs);
  const resetGlassPrefs = usePlayerStore((s) => s.resetGlassPrefs);
  const applyGlassPreset = usePlayerStore((s) => s.applyGlassPreset);
  const importThemeCss = usePlayerStore((s) => s.importThemeCss);
  const createCustomTheme = usePlayerStore((s) => s.createCustomTheme);
  const createCustomColorTheme = usePlayerStore((s) => s.createCustomColorTheme);
  const toggleInstallTheme = usePlayerStore((s) => s.toggleInstallTheme);
  const setElementColor = usePlayerStore((s) => s.setElementColor);
  const resetAllElementColors = usePlayerStore((s) => s.resetAllElementColors);
  const { t } = useT();

  const [filterTab, setFilterTab] = useState<'all' | 'installed'>('all');
  const [elementColorsOpen, setElementColorsOpen] = useState(false);
  const [copiedGuide, setCopiedGuide] = useState(false);
  const [dropCardHover, setDropCardHover] = useState(false);

  // + New Window Theme Modal State
  const [newWindowModalOpen, setNewWindowModalOpen] = useState(false);
  const [nwName, setNwName] = useState('');
  const [nwAuthor, setNwAuthor] = useState('You');
  const [nwDesc, setNwDesc] = useState('Custom Overglow window theme');
  const [nwBase, setNwBase] = useState<BuiltInWindowStyleId>('liquid-glass');
  const [nwAccent, setNwAccent] = useState('#38e8ff');
  const [nwSecondary, setNwSecondary] = useState('#a78bfa');
  const [nwBgTop, setNwBgTop] = useState('#0e1624');
  const [nwSurface, setNwSurface] = useState('#141e32');
  const [nwInk, setNwInk] = useState('#061018');
  const [nwCss, setNwCss] = useState('');

  // + New Color Theme Modal State
  const [newColorModalOpen, setNewColorModalOpen] = useState(false);
  const [ncName, setNcName] = useState('');
  const [ncAuthor, setNcAuthor] = useState('You');
  const [ncSub, setNcSub] = useState('Custom Overglow color palette');
  const [ncAccent, setNcAccent] = useState('#f472b6');
  const [ncSecondary, setNcSecondary] = useState('#60a5fa');
  const [ncBgTop, setNcBgTop] = useState('#181124');
  const [ncBgBottom, setNcBgBottom] = useState('#0b0712');
  const [ncInk, setNcInk] = useState('#090612');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const liveArtUrl = getThumbnailUrl(
    currentTrack?.artwork_url,
    proxyPort,
    'card',
    artworkQuality
  );

  const allColorThemes = useMemo(
    () => [...OVERGLOW_THEMES, ...(prefs.customColorThemes ?? [])],
    [prefs.customColorThemes]
  );

  const activeColorTheme = useMemo(
    () => allColorThemes.find((t) => t.id === prefs.themeId) ?? OVERGLOW_THEMES[0],
    [allColorThemes, prefs.themeId]
  );

  const allWindowStyles = useMemo(() => {
    const customMapped = (prefs.customThemes ?? []).map((ct) => ({
      ...ct,
      isCustom: true as const,
    }));
    const builtinMapped = BUILTIN_WINDOW_STYLES.map((b) => ({
      ...b,
      bg: b.colors[4],
      bgTop: b.colors[3],
      bgBottom: b.colors[4],
      surface: hexToRgbTriplet(b.colors[3]),
      ink: '#080c14',
      secondary: b.colors[1],
      accent: b.colors[0],
      isCustom: false as const,
    }));
    return [...builtinMapped, ...customMapped];
  }, [prefs.customThemes]);

  const activeWindowTheme = useMemo(
    () => allWindowStyles.find((w) => w.id === prefs.windowStyle) ?? allWindowStyles[0],
    [allWindowStyles, prefs.windowStyle]
  );

  const windowStyleCarouselRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = windowStyleCarouselRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const filteredWindowStyles = useMemo(() => {
    if (filterTab === 'all') return allWindowStyles;
    return allWindowStyles.filter(
      (w) => prefs.installedThemeIds.includes(w.id) || prefs.windowStyle === w.id
    );
  }, [allWindowStyles, filterTab, prefs.installedThemeIds, prefs.windowStyle]);

  const filteredColorThemes = useMemo(() => {
    if (filterTab === 'all') return allColorThemes;
    return allColorThemes.filter(
      (t) => prefs.installedThemeIds.includes(t.id) || prefs.themeId === t.id
    );
  }, [allColorThemes, filterTab, prefs.installedThemeIds, prefs.themeId]);

  const effectiveAccent =
    prefs.elementColors?.accent ??
    prefs.accentOverride ??
    (activeColorTheme.id === 'from_song' ? accentColor : activeColorTheme.accent);
  const effectiveSecondary =
    activeColorTheme.id === 'from_song' ? secondaryColor : activeColorTheme.secondary;

  const heroDots: [string, string, string, string, string] = activeWindowTheme.isCustom
    ? activeWindowTheme.colors
    : activeColorTheme.id === 'from_song'
      ? [
          effectiveAccent,
          effectiveSecondary,
          activeColorTheme.bgTop,
          activeColorTheme.bg,
          activeColorTheme.bgBottom,
        ]
      : getThemeDots(activeColorTheme);

  const heroTitle = activeWindowTheme.isCustom
    ? activeWindowTheme.name
    : `${activeWindowTheme.name} · ${activeColorTheme.name}`;
  const heroAuthor = activeWindowTheme.isCustom
    ? activeWindowTheme.author
    : activeColorTheme.author || activeWindowTheme.author;
  const heroDesc = activeWindowTheme.isCustom
    ? activeWindowTheme.description
    : activeColorTheme.sub;
  const heroIsOfficial = activeWindowTheme.isCustom
    ? Boolean(activeWindowTheme.official)
    : activeColorTheme.official !== false;

  const activeGlassPreset = detectActiveGlassPreset(prefs);
  const customizedElementCount = Object.values(prefs.elementColors ?? {}).filter(Boolean).length;

  const handleSurpriseMe = () => {
    const pool = allColorThemes.filter((t) => t.id !== prefs.themeId);
    const list = pool.length > 0 ? pool : allColorThemes;
    const pick = list[Math.floor(Math.random() * list.length)];
    if (!pick) return;
    const nextInstalled = prefs.installedThemeIds.includes(pick.id)
      ? prefs.installedThemeIds
      : [...prefs.installedThemeIds, pick.id];
    updateGlassPrefs({ themeId: pick.id, installedThemeIds: nextInstalled });
    showToast(`Surprise theme: ${pick.name}`, 'success');
  };

  const handleCopyGuide = async () => {
    try {
      await navigator.clipboard.writeText(OVERGLOW_AI_THEME_GUIDE);
      setCopiedGuide(true);
      showToast('Copied Overglow AI CSS theme guide to clipboard', 'success');
      window.setTimeout(() => setCopiedGuide(false), 2200);
    } catch {
      showToast('Could not access clipboard', 'error');
    }
  };

  const handleImportFile = async (file?: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.css') && file.type !== 'text/css') {
      showToast('Please select a .css Overglow theme file', 'error');
      return;
    }
    const text = await file.text();
    importThemeCss(text, file.name.replace(/\.css$/i, ''));
  };

  const handleDeleteCustomWindowTheme = (id: string) => {
    const nextCustom = prefs.customThemes.filter((t) => t.id !== id);
    const nextInstalled = prefs.installedThemeIds.filter((x) => x !== id);
    updateGlassPrefs({
      customThemes: nextCustom,
      installedThemeIds: nextInstalled,
      windowStyle: prefs.windowStyle === id ? 'liquid-glass' : prefs.windowStyle,
    });
    showToast('Removed custom window theme', 'info');
  };

  const handleDeleteCustomColorTheme = (id: string) => {
    const nextCustom = prefs.customColorThemes.filter((t) => t.id !== id);
    const nextInstalled = prefs.installedThemeIds.filter((x) => x !== id);
    updateGlassPrefs({
      customColorThemes: nextCustom,
      installedThemeIds: nextInstalled,
      themeId: prefs.themeId === id ? 'from_song' : prefs.themeId,
    });
    showToast('Removed custom color theme', 'info');
  };

  const handleCreateWindowTheme = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nwName.trim();
    if (!trimmed) return;
    const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const theme: CustomWindowTheme = {
      id: `custom-win-${slug || 'theme'}-${Date.now().toString(36).slice(-4)}`,
      name: trimmed,
      author: nwAuthor.trim() || 'You',
      description: nwDesc.trim() || 'Custom Overglow window theme',
      base: nwBase,
      colors: [nwAccent, nwSecondary, nwBgTop, nwSurface, nwInk],
      accent: nwAccent,
      secondary: nwSecondary,
      bg: nwBgTop,
      bgTop: nwBgTop,
      bgBottom: '#07060c',
      surface: hexToRgbTriplet(nwSurface),
      ink: nwInk,
      customCss: nwCss.trim() || undefined,
      official: false,
    };
    createCustomTheme(theme);
    setNewWindowModalOpen(false);
    setNwName('');
    setNwCss('');
  };

  const handleCreateColorTheme = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = ncName.trim();
    if (!trimmed) return;
    const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const theme: OverglowTheme = {
      id: `custom_col_${slug || 'palette'}_${Date.now().toString(36).slice(-4)}`,
      name: trimmed,
      sub: ncSub.trim() || 'Custom Overglow color palette',
      accent: ncAccent,
      secondary: ncSecondary,
      bg: ncBgBottom,
      bgTop: ncBgTop,
      bgBottom: ncBgBottom,
      bgGlow: `rgba(${hexToRgbTriplet(ncAccent)}, 0.25)`,
      ink: ncInk,
      surface: hexToRgbTriplet(ncBgTop),
      author: ncAuthor.trim() || 'You',
      official: false,
      dots: [ncAccent, ncSecondary, '#ffffff', ncBgTop, ncBgBottom],
    };
    createCustomColorTheme(theme);
    setNewColorModalOpen(false);
    setNcName('');
  };

  return (
    <div className="aether-scroll h-full min-w-0 overflow-y-auto px-4 pt-3 pb-10 space-y-6">
      {/* Header + All | Installed Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
            <Palette className="h-6 w-6 shrink-0 text-[var(--accent)]" />
            <span className="truncate">{t('themes.title')}</span>
          </h1>
          <p className="text-xs text-white/55 mt-0.5">
            {t('themes.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Filter themes"
            className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold"
          >
            {(
              [
                { id: 'all', label: t('library.all') },
                { id: 'installed', label: 'Installed' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filterTab === tab.id}
                onClick={() => setFilterTab(tab.id)}
                className={`relative rounded-full px-3.5 py-1 transition-[transform,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  filterTab === tab.id
                    ? 'text-[var(--ink,#080c14)]'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {filterTab === tab.id && (
                  <motion.span
                    layoutId="themes-filter-pill"
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-full overglow-btn-active shadow"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              resetGlassPrefs();
              showToast('Reset Overglow Studio to defaults', 'info');
            }}
            className="glass-pill flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t('themes.reset')}
          </button>
        </div>
      </div>

      {/* 1. Featured Hero Banner Card */}
      <section
        className="hero-banner glass-panel p-5 sm:p-6"
        style={{
          backgroundImage:
            activeWindowTheme.base === 'spotify' ||
            activeWindowTheme.base === 'youtube_music' ||
            activeWindowTheme.base === 'soundcloud'
              ? undefined
              : `radial-gradient(ellipse 68% 85% at 15% 15%, ${effectiveAccent}2b 0%, transparent 62%), radial-gradient(ellipse 60% 70% at 88% 80%, ${effectiveSecondary}24 0%, transparent 62%)`,
        }}
      >
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-7 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold overglow-btn-active shadow-sm">
                <Check className="h-3 w-3" />
                In use
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-white/85">
                {heroIsOfficial ? 'Official' : t('themes.custom')}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/25 px-2.5 py-0.5 text-[11px] font-medium text-white/70">
                {activeWindowTheme.name}
              </span>
            </div>

            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white truncate">
                {heroTitle}
              </h2>
              <p className="text-xs text-white/55 mt-0.5">
                By <span className="font-semibold text-white/80">{heroAuthor}</span>
              </p>
              <p className="text-xs sm:text-sm text-white/75 mt-2 line-clamp-2 max-w-xl">
                {heroDesc}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ColorDotsStack colors={heroDots} />
              <span className="text-[11px] text-white/50 font-mono">
                {effectiveAccent.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="lg:col-span-5">
            <MiniWindowMockup
              base={activeWindowTheme.base}
              accent={effectiveAccent}
              secondary={effectiveSecondary}
              bgTop={prefs.elementColors?.background || activeColorTheme.bgTop}
              bgBottom={prefs.elementColors?.background || activeColorTheme.bgBottom}
              surfaceHex={prefs.elementColors?.panelsAndCards}
              artworkUrl={liveArtUrl}
              trackTitle={currentTrack?.title}
              trackArtist={currentTrack?.artist}
              isPlaying={isPlaying}
            />
          </div>
        </div>
      </section>

      {/* 2. Window Style Carousel */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h2 className="text-sm font-bold text-white">Window style</h2>
            <p className="text-xs text-white/50">
              Switch between Liquid Glass optics, flat dark Spotify panels, Obsidian Cyan, or your own custom themes.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Scroll window styles left"
              onClick={() =>
                windowStyleCarouselRef.current?.scrollBy({ left: -280, behavior: 'smooth' })
              }
              className="glass-pill flex h-7 w-7 items-center justify-center rounded-full text-white/70 hover:text-white active:scale-[0.95]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="Scroll window styles right"
              onClick={() =>
                windowStyleCarouselRef.current?.scrollBy({ left: 280, behavior: 'smooth' })
              }
              className="glass-pill flex h-7 w-7 items-center justify-center rounded-full text-white/70 hover:text-white active:scale-[0.95]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setNewWindowModalOpen(true)}
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              + New theme
            </button>
          </div>
        </div>

        <div
          ref={windowStyleCarouselRef}
          className="aether-scroll aether-scroll-x flex gap-3 overflow-x-auto py-2 px-2 -mx-2"
        >
          {filteredWindowStyles.map((styleItem) => {
            const isActive = prefs.windowStyle === styleItem.id;
            const isInstalled = prefs.installedThemeIds.includes(styleItem.id);
            return (
              <div
                key={styleItem.id}
                onClick={() => {
                  const nextInstalled = isInstalled
                    ? prefs.installedThemeIds
                    : [...prefs.installedThemeIds, styleItem.id];
                  updateGlassPrefs({
                    windowStyle: styleItem.id,
                    installedThemeIds: nextInstalled,
                  });
                  showToast(`Window style: ${styleItem.name}`, 'success');
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    updateGlassPrefs({ windowStyle: styleItem.id });
                  }
                }}
                className={`glass-card group relative w-[250px] shrink-0 cursor-pointer p-3 text-left transition-[transform,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  isActive ? 'ring-2 ring-[var(--accent)]' : ''
                }`}
              >
                <MiniWindowMockup
                  compact
                  base={styleItem.base}
                  accent={styleItem.colors[0]}
                  secondary={styleItem.colors[1]}
                  bgTop={styleItem.bgTop}
                  bgBottom={styleItem.bgBottom}
                  artworkUrl={liveArtUrl}
                  trackTitle={currentTrack?.title}
                  trackArtist={currentTrack?.artist}
                  isPlaying={isPlaying}
                />

                <div className="mt-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-white">
                        {styleItem.name}
                      </span>
                      <span className="rounded-full bg-white/[0.08] px-1.5 py-0.5 text-[9.5px] font-semibold text-white/65">
                        {styleItem.isCustom ? 'Custom' : 'Official'}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-white/50 truncate">
                      {styleItem.author}
                    </div>
                  </div>
                  {isActive && (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full overglow-btn-active">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>

                <p className="mt-1 text-[11px] text-white/55 line-clamp-2 min-h-[30px]">
                  {styleItem.description}
                </p>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <ColorDotsStack colors={styleItem.colors} />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleInstallTheme(styleItem.id);
                      }}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border transition-colors ${
                        isInstalled
                          ? 'border-white/15 bg-white/[0.08] text-white/80 hover:bg-white/[0.14]'
                          : 'border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)]'
                      }`}
                    >
                      {isInstalled ? 'Installed' : 'Install'}
                    </button>
                    {styleItem.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomWindowTheme(styleItem.id);
                        }}
                        title="Delete custom theme"
                        className="rounded-full p-1 text-white/45 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {filterTab === 'all' && (
            <button
              type="button"
              onClick={() => setNewWindowModalOpen(true)}
              className="glass-card flex w-[180px] shrink-0 snap-start flex-col items-center justify-center gap-2 border-dashed border-white/20 p-4 text-center text-white/70 hover:text-white"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.08] border border-white/15">
                <Plus className="h-5 w-5 text-[var(--accent)]" />
              </div>
              <div className="text-xs font-bold">+ New theme</div>
              <div className="text-[10.5px] text-white/45">
                Build a custom window look
              </div>
            </button>
          )}
        </div>
      </section>

      {/* 3. Accent Color Quick Bar & Background of the Window */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Accent Color Quick Bar */}
        <section className="glass-panel p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Accent color</h2>
              <p className="text-xs text-white/50">
                Quick-override <code className="font-mono text-white/75">--accent</code> live across controls &amp; highlights.
              </p>
            </div>
            <button
              type="button"
              disabled={!prefs.accentOverride}
              onClick={() => {
                updateGlassPrefs({ accentOverride: null });
                showToast('Accent reset to active theme', 'info');
              }}
              className="glass-pill rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-40"
            >
              {t('themes.reset')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {ACCENT_SWATCHES.map((sw) => {
              const active =
                prefs.accentOverride?.toLowerCase() === sw.hex.toLowerCase();
              return (
                <button
                  key={sw.id}
                  type="button"
                  title={`${sw.name} (${sw.hex})`}
                  aria-label={`Accent ${sw.name}`}
                  onClick={() => updateGlassPrefs({ accentOverride: sw.hex })}
                  className={`relative h-8 w-8 rounded-full border transition-transform hover:scale-110 ${
                    active
                      ? 'scale-110 border-white ring-2 ring-white/60 shadow-lg'
                      : 'border-white/25'
                  }`}
                  style={{
                    backgroundColor: sw.hex,
                    boxShadow: active ? `0 0 18px ${sw.hex}` : undefined,
                  }}
                >
                  {active && (
                    <Check className="m-auto h-3.5 w-3.5 text-[#080c14]" />
                  )}
                </button>
              );
            })}

            <label
              className="glass-pill flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold cursor-pointer"
              title="Custom hex accent color"
            >
              <input
                type="color"
                value={prefs.accentOverride || effectiveAccent}
                onChange={(e) => updateGlassPrefs({ accentOverride: e.target.value })}
                aria-label="Custom hex accent color"
                className="h-5 w-5 cursor-pointer rounded-full border-0 bg-transparent p-0"
              />
              <span className="font-mono text-[11px] uppercase">
                {prefs.accentOverride || 'Custom'}
              </span>
            </label>
          </div>
        </section>

        {/* Background of the window */}
        <section className="glass-panel p-5 space-y-3 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Background of the window</h2>
              <p className="text-xs text-white/50">
                Choose ambient album-cover glow or a clean pure theme backdrop.
              </p>
            </div>
            <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
              {(
                [
                  { id: 'music', label: 'From the music' },
                  { id: 'theme', label: 'From the theme' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => updateGlassPrefs({ backgroundMode: mode.id })}
                  className={`rounded-full px-3 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                    prefs.backgroundMode === mode.id
                      ? 'overglow-btn-active shadow'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-semibold text-white/55 mr-1 inline-flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[var(--accent)]" />
              Scene:
            </span>
            {OVERGLOW_SCENES.map((s) => {
              const active = prefs.sceneId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  title={s.sub}
                  onClick={() => updateGlassPrefs({ sceneId: s.id })}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition-colors ${
                    active
                      ? 'overglow-btn-active'
                      : 'border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
                  }`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.07]">
            <span className="text-[11px] font-semibold text-white/55 mr-1 inline-flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[var(--accent)]" />
              Hero background:
            </span>
            {HERO_SCENES.map((s) => {
              const active = (prefs.heroSceneId ?? 'waves') === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  title={s.sub}
                  onClick={() => updateGlassPrefs({ heroSceneId: s.id })}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition-colors ${
                    active
                      ? 'overglow-btn-active'
                      : 'border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
                  }`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.07]">
            <span className="text-[11px] font-semibold text-white/55 mr-1 inline-flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[var(--accent)]" />
              Hero circle:
            </span>
            {HERO_CIRCLE_STYLES.map((s) => {
              const active = (prefs.heroCircleStyle ?? 'bars') === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  title={s.sub}
                  onClick={() => updateGlassPrefs({ heroCircleStyle: s.id })}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition-colors ${
                    active
                      ? 'overglow-btn-active'
                      : 'border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
                  }`}
                >
                  {s.name}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.07]">
            <span className="text-[11px] font-semibold text-white/55 mr-1 inline-flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[var(--accent)]" />
              {t('titlebar.beatPulse')}:
            </span>
            <button
              type="button"
              title="Disable beat pulse on album artwork and visualizers"
              onClick={() => updateGlassPrefs({ beatPulseEnabled: false })}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition-colors ${
                !prefs.beatPulseEnabled
                  ? 'overglow-btn-active'
                  : 'border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
              }`}
            >
              {t('titlebar.off')}
            </button>
            {BEAT_PULSE_INTENSITIES.map((b) => {
              const active = prefs.beatPulseEnabled && prefs.beatPulseIntensity === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  title={b.sub}
                  onClick={() => updateGlassPrefs({ beatPulseEnabled: true, beatPulseIntensity: b.id })}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition-colors ${
                    active
                      ? 'overglow-btn-active'
                      : 'border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
                  }`}
                >
                  {t(`titlebar.${b.id}`)}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* 4. Color Themes Gallery (40+ Palettes) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-white">Color themes</h2>
            <span className="rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-white/70">
              {filteredColorThemes.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSurpriseMe}
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold hover:text-white"
            >
              <Shuffle className="h-3.5 w-3.5 text-[var(--accent)]" />
              {t('home.surpriseMe')}
            </button>
            <button
              type="button"
              onClick={() => setNewColorModalOpen(true)}
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              + New color theme
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredColorThemes.map((t) => {
            const active = prefs.themeId === t.id;
            const isInstalled = prefs.installedThemeIds.includes(t.id);
            const isCustomColor = t.official === false;
            const dots =
              t.id === 'from_song'
                ? [accentColor, secondaryColor, t.bgTop, t.bg, t.bgBottom]
                : getThemeDots(t);
            const cardAccent = t.id === 'from_song' ? accentColor : t.accent;
            const cardSecondary = t.id === 'from_song' ? secondaryColor : t.secondary;

            return (
              <div
                key={t.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  const nextInstalled = isInstalled
                    ? prefs.installedThemeIds
                    : [...prefs.installedThemeIds, t.id];
                  updateGlassPrefs({
                    themeId: t.id,
                    installedThemeIds: nextInstalled,
                  });
                  showToast(`Color theme: ${t.name}`, 'success');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    updateGlassPrefs({ themeId: t.id });
                  }
                }}
                style={{
                  backgroundImage: `radial-gradient(ellipse 80% 70% at 15% 15%, ${cardAccent}28 0%, transparent 65%), radial-gradient(ellipse 70% 70% at 90% 90%, ${cardSecondary}22 0%, transparent 65%), linear-gradient(155deg, ${t.bgTop}d8, ${t.bgBottom}eb)`,
                  borderColor: active ? cardAccent : undefined,
                  boxShadow: active ? `0 0 28px -8px ${cardAccent}66` : undefined,
                }}
                className={`glass-card group relative cursor-pointer p-4 text-left transition-[transform,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  active ? 'ring-1 ring-[var(--accent)]' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <ColorDotsStack colors={dots} />

                  <div className="flex items-center gap-1.5">
                    {t.id === 'from_song' ? (
                      <div className="flex items-center gap-1.5">
                        <div className="h-7 w-7 overflow-hidden rounded-lg border border-white/20 bg-white/10 shadow-sm">
                          {liveArtUrl ? (
                            <img
                              src={liveArtUrl}
                              alt={currentTrack?.title || 'Now playing'}
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-white/50">
                              <Disc3 className="h-3.5 w-3.5" />
                            </div>
                          )}
                        </div>
                        <GlowingWaveformGlyph
                          accent={cardAccent}
                          secondary={cardSecondary}
                          active={active}
                        />
                      </div>
                    ) : (
                      <GlowingWaveformGlyph
                        accent={cardAccent}
                        secondary={cardSecondary}
                        active={active}
                      />
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-white">
                        {t.name}
                      </span>
                      {active && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                    </div>
                    <div className="text-[10.5px] text-white/50">
                      {t.author || 'Overglow'}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleInstallTheme(t.id);
                      }}
                      title={isInstalled ? 'Remove from Installed' : 'Add to Installed'}
                      className={`rounded-full p-1 transition-colors ${
                        isInstalled
                          ? 'text-emerald-300 hover:bg-white/10'
                          : 'text-white/40 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    {isCustomColor && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomColorTheme(t.id);
                        }}
                        title="Delete custom color theme"
                        className="rounded-full p-1 text-white/40 hover:bg-rose-500/20 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-[11px] text-white/55 mt-1 line-clamp-1">
                  {t.sub}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Glass Card (Clear | Default | Tinted + 5 sliders, synced with Settings -> Appearance) */}
      <section className="glass-panel p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-white">{t('themes.presets')}</h2>
            <p className="text-xs text-white/50">
              Synced live with Settings → Appearance.
            </p>
          </div>
          <div className="flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs font-semibold">
            {GLASS_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyGlassPreset(p.id)}
                className={`rounded-full px-3.5 py-1 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  activeGlassPreset === p.id
                    ? 'overglow-btn-active shadow'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/80">Transparency</span>
              <span className="text-white/55 font-mono">{prefs.glassAlpha}%</span>
            </div>
            <FluidSlider
              min={20}
              max={95}
              step={1}
              value={prefs.glassAlpha}
              onChange={(v) => updateGlassPrefs({ glassAlpha: Math.round(v) })}
              ariaLabel="Transparency"
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/80">Blur</span>
              <span className="text-white/55 font-mono">{prefs.glassBlur}px</span>
            </div>
            <FluidSlider
              min={0}
              max={40}
              step={1}
              value={prefs.glassBlur}
              onChange={(v) => updateGlassPrefs({ glassBlur: Math.round(v) })}
              ariaLabel="Blur"
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/80">Refraction</span>
              <span className="text-white/55 font-mono">
                {(prefs.refraction / 100).toFixed(2)}x
              </span>
            </div>
            <FluidSlider
              min={0}
              max={200}
              step={1}
              value={prefs.refraction}
              onChange={(v) => updateGlassPrefs({ refraction: Math.round(v) })}
              ariaLabel="Refraction"
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/80">Edge highlights</span>
              <span className="text-white/55 font-mono">{prefs.edgeHighlight}%</span>
            </div>
            <FluidSlider
              min={0}
              max={30}
              step={1}
              value={prefs.edgeHighlight}
              onChange={(v) => updateGlassPrefs({ edgeHighlight: Math.round(v) })}
              ariaLabel="Edge highlights"
              className="w-full"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-white/80">Rounded corners</span>
              <span className="text-white/55 font-mono">{prefs.cornerRadius}px</span>
            </div>
            <FluidSlider
              min={8}
              max={32}
              step={1}
              value={prefs.cornerRadius}
              onChange={(v) => updateGlassPrefs({ cornerRadius: Math.round(v) })}
              ariaLabel="Rounded corners"
              className="w-full"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">Reduce Motion</div>
              <div className="text-[11px] text-white/50 truncate">
                Disable wave, halo &amp; transition animations
              </div>
            </div>
            <SpringToggle
              checked={prefs.reduceMotion}
              onChange={(v) => updateGlassPrefs({ reduceMotion: v })}
              ariaLabel="Reduce Motion"
            />
          </div>
        </div>
      </section>

      {/* 6. Make a theme (Copy guide for an AI + Import .css + Dropzone) */}
      <section
        onDragOver={(e) => {
          if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).includes('Files')) {
            e.preventDefault();
            setDropCardHover(true);
          }
        }}
        onDragLeave={() => setDropCardHover(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDropCardHover(false);
          const file = e.dataTransfer?.files?.[0];
          void handleImportFile(file);
        }}
        className={`glass-panel p-6 space-y-4 transition-[background-color,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          dropCardHover ? 'ring-2 ring-[var(--accent)] bg-white/[0.09]' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-[var(--accent)]" />
              Make a theme
            </h2>
            <p className="text-xs text-white/55 mt-0.5">
              Copy the Overglow CSS specification for an AI, or import a <code className="font-mono text-white/80">.css</code> theme file.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyGuide()}
              className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold hover:text-white"
            >
              {copiedGuide ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedGuide ? 'Copied guide!' : 'Copy guide for an AI'}
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".css,text/css"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                void handleImportFile(file);
                e.currentTarget.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="accent-glow-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold text-white"
            >
              <Upload className="h-3.5 w-3.5" />
              Import .css
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-dashed border-white/20 bg-white/[0.025] px-4 py-3 text-center text-xs text-white/60">
          Drag &amp; drop any <span className="font-mono font-semibold text-white/85">.css</span> theme file anywhere onto the Aether window (supports <span className="font-mono">@name</span>, <span className="font-mono">@author</span>, <span className="font-mono">@description</span>, <span className="font-mono">@base</span>, <span className="font-mono">@colors</span>, and <span className="font-mono">:root</span> tokens).
        </div>
      </section>

      {/* 7. Only for you -> Custom CSS (hot-reload) + Collapsible Element colors (12 pickers) */}
      <section className="glass-panel p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Code2 className="h-4 w-4 text-[var(--accent)]" />
              Only for you
            </h2>
            <p className="text-xs text-white/50 mt-0.5">
              Personal hot-reload CSS overrides and fine-grained 12-element color controls.
            </p>
          </div>
          {prefs.customCss.trim().length > 0 && (
            <button
              type="button"
              onClick={() => updateGlassPrefs({ customCss: '' })}
              className="glass-pill rounded-full px-3 py-1 text-xs font-semibold text-rose-300"
            >
              Clear CSS
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-white/80 block">
            Custom CSS (hot-reload)
          </label>
          <textarea
            value={prefs.customCss}
            onChange={(e) => updateGlassPrefs({ customCss: e.target.value })}
            rows={5}
            placeholder="/* Paste any custom CSS overrides here — applies live immediately */"
            className="glass-input w-full rounded-xl p-3 font-mono text-xs text-white/90 placeholder:text-white/35"
          />
        </div>

        {/* Collapsible Element colors */}
        <div className="rounded-2xl border border-white/[0.09] bg-white/[0.025] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <button
              type="button"
              onClick={() => setElementColorsOpen((v) => !v)}
              className="flex items-center gap-2 text-left text-xs font-bold text-white hover:opacity-90"
            >
              {elementColorsOpen ? (
                <ChevronDown className="h-4 w-4 text-[var(--accent)]" />
              ) : (
                <ChevronRight className="h-4 w-4 text-white/60" />
              )}
              <Sliders className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Element colors</span>
              <span className="rounded-full bg-white/[0.08] px-2 py-0.5 font-mono text-[10px] font-semibold text-white/65">
                {customizedElementCount > 0 ? `${customizedElementCount} custom` : '12 pickers'}
              </span>
            </button>

            {customizedElementCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  resetAllElementColors();
                  showToast('Reset all 12 element colors to Default', 'info');
                }}
                className="glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
              >
                <RotateCcw className="h-3 w-3" />
                Reset all
              </button>
            )}
          </div>

          {elementColorsOpen && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 border-t border-white/[0.07] p-4">
              {ELEMENT_COLOR_DEFS.map((def) => {
                const customVal = prefs.elementColors?.[def.key];
                const pickerVal = customVal || def.defaultHint;
                return (
                  <div
                    key={def.key}
                    className="flex items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-black/25 px-3 py-2"
                  >
                    <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="color"
                        value={pickerVal}
                        onChange={(e) => setElementColor(def.key, e.target.value)}
                        aria-label={def.label}
                        className="h-7 w-7 shrink-0 cursor-pointer rounded-lg border border-white/20 bg-transparent p-0"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">
                          {def.label}
                        </div>
                        <div className="truncate font-mono text-[10px] text-white/50">
                          {customVal ? customVal.toUpperCase() : 'Default'}
                        </div>
                      </div>
                    </label>

                    <button
                      type="button"
                      disabled={!customVal}
                      onClick={() => setElementColor(def.key, null)}
                      className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 text-[10px] font-semibold text-white/75 hover:bg-white/[0.12] hover:text-white disabled:opacity-30 shrink-0"
                    >
                      Default
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* + New Window Theme Modal */}
      {newWindowModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-4">
          <form
            onSubmit={handleCreateWindowTheme}
            className="glass-modal w-full max-w-lg max-h-[90vh] overflow-hidden flex flex-col"
          >
            <div className="aether-scroll flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Create Window Theme</h3>
              <button
                type="button"
                onClick={() => setNewWindowModalOpen(false)}
                className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <MiniWindowMockup
              compact
              base={nwBase}
              accent={nwAccent}
              secondary={nwSecondary}
              bgTop={nwBgTop}
              bgBottom="#07060c"
              surfaceHex={nwSurface}
              artworkUrl={liveArtUrl}
              trackTitle={nwName || 'Preview Theme'}
              trackArtist={nwAuthor || 'You'}
              isPlaying={isPlaying}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-white/70 block mb-1">
                  Theme name
                </label>
                <input
                  type="text"
                  required
                  value={nwName}
                  onChange={(e) => setNwName(e.target.value)}
                  placeholder="Midnight Glass"
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-white/70 block mb-1">
                  Author
                </label>
                <input
                  type="text"
                  value={nwAuthor}
                  onChange={(e) => setNwAuthor(e.target.value)}
                  placeholder="You"
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-white/70 block mb-1">
                Description
              </label>
              <input
                type="text"
                value={nwDesc}
                onChange={(e) => setNwDesc(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-white/70 block mb-1">
                Base style
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([
                  'liquid-glass',
                  'spotify',
                  'obsidian-cyan',
                  'apple_music',
                  'youtube_music',
                  'soundcloud',
                ] as const).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setNwBase(b)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold capitalize transition-[transform,background-color,border-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                      nwBase === b
                        ? 'overglow-btn-active'
                        : 'border-white/10 bg-white/[0.04] text-white/75 hover:text-white'
                    }`}
                  >
                    {b.replace(/[-_]/g, ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-white/70 block mb-1.5">
                5 Theme Colors (Accent, Secondary, Bg Top, Surface, Ink)
              </label>
              <div className="grid grid-cols-5 gap-2">
                {[
                  { label: 'Accent', val: nwAccent, set: setNwAccent },
                  { label: 'Second', val: nwSecondary, set: setNwSecondary },
                  { label: 'Bg Top', val: nwBgTop, set: setNwBgTop },
                  { label: 'Surface', val: nwSurface, set: setNwSurface },
                  { label: 'Ink', val: nwInk, set: setNwInk },
                ].map((c) => (
                  <label
                    key={c.label}
                    className="flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-2 cursor-pointer"
                  >
                    <input
                      type="color"
                      value={c.val}
                      onChange={(e) => c.set(e.target.value)}
                      className="h-7 w-7 cursor-pointer rounded-full border-0 bg-transparent p-0"
                    />
                    <span className="text-[10px] text-white/70">{c.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-white/70 block mb-1">
                Optional Custom CSS
              </label>
              <textarea
                value={nwCss}
                onChange={(e) => setNwCss(e.target.value)}
                rows={3}
                placeholder="/* Optional CSS selectors for this theme */"
                className="glass-input w-full rounded-xl p-2.5 font-mono text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewWindowModalOpen(false)}
                className="glass-pill rounded-full px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="accent-glow-btn rounded-full px-5 py-2 text-xs font-bold text-white"
              >
                Create Theme
              </button>
            </div>
            </div>
          </form>
        </div>
      )}

      {/* + New Color Theme Modal */}
      {newColorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-md p-4">
          <form
            onSubmit={handleCreateColorTheme}
            className="glass-modal w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">Create Color Theme</h3>
              <button
                type="button"
                onClick={() => setNewColorModalOpen(false)}
                className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div
              className="rounded-2xl border border-white/15 p-4 flex items-center justify-between"
              style={{
                backgroundImage: `radial-gradient(ellipse 80% 70% at 15% 15%, ${ncAccent}30 0%, transparent 65%), linear-gradient(155deg, ${ncBgTop}, ${ncBgBottom})`,
              }}
            >
              <div>
                <div className="text-sm font-bold text-white">{ncName || 'My Palette'}</div>
                <div className="text-[11px] text-white/60">{ncSub}</div>
                <div className="mt-2">
                  <ColorDotsStack colors={[ncAccent, ncSecondary, '#ffffff', ncBgTop, ncBgBottom]} />
                </div>
              </div>
              <GlowingWaveformGlyph accent={ncAccent} secondary={ncSecondary} active />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-white/70 block mb-1">
                  Palette name
                </label>
                <input
                  type="text"
                  required
                  value={ncName}
                  onChange={(e) => setNcName(e.target.value)}
                  placeholder="Cosmic Plum"
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-white/70 block mb-1">
                  Author
                </label>
                <input
                  type="text"
                  value={ncAuthor}
                  onChange={(e) => setNcAuthor(e.target.value)}
                  className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-white/70 block mb-1">
                Subtitle
              </label>
              <input
                type="text"
                value={ncSub}
                onChange={(e) => setNcSub(e.target.value)}
                className="glass-input w-full rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-5 gap-2">
              {[
                { label: 'Accent', val: ncAccent, set: setNcAccent },
                { label: 'Second', val: ncSecondary, set: setNcSecondary },
                { label: 'Bg Top', val: ncBgTop, set: setNcBgTop },
                { label: 'Bg Bot', val: ncBgBottom, set: setNcBgBottom },
                { label: 'Ink', val: ncInk, set: setNcInk },
              ].map((c) => (
                <label
                  key={c.label}
                  className="flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-2 cursor-pointer"
                >
                  <input
                    type="color"
                    value={c.val}
                    onChange={(e) => c.set(e.target.value)}
                    className="h-7 w-7 cursor-pointer rounded-full border-0 bg-transparent p-0"
                  />
                  <span className="text-[10px] text-white/70">{c.label}</span>
                </label>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewColorModalOpen(false)}
                className="glass-pill rounded-full px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="accent-glow-btn rounded-full px-5 py-2 text-xs font-bold text-white"
              >
                Create Palette
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
