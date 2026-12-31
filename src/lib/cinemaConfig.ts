import type { CinemaStyle } from '../types/aether';

export type CinemaLookId =
  | 'calm'
  | 'aurora'
  | 'vinyl'
  | 'halo'
  | 'black-hole'
  | 'blurred-cover'
  | 'edge-light'
  | 'light-ring'
  | 'hologram'
  | 'lens-flare'
  | 'waves'
  | 'strings'
  | 'silk'
  | 'sound-wave'
  | 'rings-on-water'
  | 'night-sea'
  | 'peaks'
  | 'sound-bars'
  | 'liquid-glass'
  | 'cosmos'
  | 'galaxy'
  | 'tunnel'
  | 'neon'
  | 'lava'
  | 'fire'
  | 'smoke'
  | 'rain'
  | 'fireflies';

export type CinemaWordStyleId =
  | 'smooth'
  | 'glow'
  | 'wave'
  | 'magnifier'
  | 'color-flow'
  | 'focus'
  | 'afterimage'
  | 'float'
  | 'bounce'
  | 'pop-up'
  | 'jelly'
  | 'swing'
  | 'bass-hit'
  | 'letter-bars'
  | 'glitch'
  | 'neon-sign'
  | 'sparks'
  | 'on-fire'
  | 'rise-up'
  | 'drop-in'
  | 'slide-in'
  | 'flip'
  | 'spin'
  | 'domino'
  | 'typewriter'
  | 'pulse'
  | 'blur-in'
  | 'tilt';

export type CinemaDrawerTab = 'looks' | 'adjust' | 'words' | 'cinema' | 'font';
export type CinemaCoverShape = 'rounded' | 'square' | 'circle' | 'vinyl';

export interface CinemaLookDef {
  id: CinemaLookId;
  name: string;
  sub: string;
}

export const CINEMA_LOOKS: CinemaLookDef[] = [
  { id: 'calm', name: 'Calm', sub: 'Soft breathing aura' },
  { id: 'aurora', name: 'Aurora', sub: 'Flowing polar light ribbons' },
  { id: 'vinyl', name: 'Vinyl', sub: 'Spinning analog grooves' },
  { id: 'halo', name: 'Halo', sub: 'Bass-reactive luminous ring' },
  { id: 'black-hole', name: 'Black hole', sub: 'Accretion disk vortex' },
  { id: 'blurred-cover', name: 'Blurred cover', sub: 'Warm blurred album motion' },
  { id: 'edge-light', name: 'Edge light', sub: 'Peripheral stage rim glow' },
  { id: 'light-ring', name: 'Light ring', sub: 'Precision harmonic ring' },
  { id: 'hologram', name: 'Hologram', sub: 'Iridescent prism scanlines' },
  { id: 'lens-flare', name: 'Lens flare', sub: 'Anamorphic cinema streak' },
  { id: 'waves', name: 'Waves', sub: 'Layered sine audio waves' },
  { id: 'strings', name: 'Strings', sub: 'Plucked harmonic filaments' },
  { id: 'silk', name: 'Silk', sub: 'Smooth flowing silk currents' },
  { id: 'sound-wave', name: 'Sound wave', sub: 'Oscilloscope waveform' },
  { id: 'rings-on-water', name: 'Rings on water', sub: 'Expanding beat ripples' },
  { id: 'night-sea', name: 'Night sea', sub: 'Moonlit ocean swell' },
  { id: 'peaks', name: 'Peaks', sub: 'Symmetric mountain spectrum' },
  { id: 'sound-bars', name: 'Sound bars', sub: 'Live FFT bar horizon' },
  { id: 'liquid-glass', name: 'Liquid glass', sub: 'Refractive caustic blobs' },
  { id: 'cosmos', name: 'Cosmos', sub: 'Drifting deep-space starfield' },
  { id: 'galaxy', name: 'Galaxy', sub: 'Spiral nebula arms' },
  { id: 'tunnel', name: 'Tunnel', sub: 'Hyperspace depth rings' },
  { id: 'neon', name: 'Neon', sub: 'Electric retro horizon grid' },
  { id: 'lava', name: 'Lava', sub: 'Morphing magma metaballs' },
  { id: 'fire', name: 'Fire', sub: 'Rising warm ember flames' },
  { id: 'smoke', name: 'Smoke', sub: 'Velvet drifting mist plumes' },
  { id: 'rain', name: 'Rain', sub: 'Diagonal neon rain streaks' },
  { id: 'fireflies', name: 'Fireflies', sub: 'Floating glowing particles' },
];

export interface CinemaWordStyleDef {
  id: CinemaWordStyleId;
  name: string;
  sub: string;
}

export const CINEMA_WORD_STYLES: CinemaWordStyleDef[] = [
  { id: 'smooth', name: 'Smooth', sub: 'Silky gradient sweep' },
  { id: 'glow', name: 'Glow', sub: 'Luminous vocal halo' },
  { id: 'wave', name: 'Wave', sub: 'Rippling word cadence' },
  { id: 'magnifier', name: 'Magnifier', sub: 'Active word zoom focus' },
  { id: 'color-flow', name: 'Color flow', sub: 'Shifting prism gradient' },
  { id: 'focus', name: 'Focus', sub: 'Crisp spotlight contrast' },
  { id: 'afterimage', name: 'Afterimage', sub: 'Trailing phantom echo' },
  { id: 'float', name: 'Float', sub: 'Weightless levitation' },
  { id: 'bounce', name: 'Bounce', sub: 'Playful beat hop' },
  { id: 'pop-up', name: 'Pop up', sub: 'Springy word entrance' },
  { id: 'jelly', name: 'Jelly', sub: 'Elastic squash & stretch' },
  { id: 'swing', name: 'Swing', sub: 'Pendulum rhythm sway' },
  { id: 'bass-hit', name: 'Bass hit', sub: 'Punchy beat impact' },
  { id: 'letter-bars', name: 'Letter bars', sub: 'Equalizer underline pulse' },
  { id: 'glitch', name: 'Glitch', sub: 'Chromatic cyber jitter' },
  { id: 'neon-sign', name: 'Neon sign', sub: 'Buzzing tube sign glow' },
  { id: 'sparks', name: 'Sparks', sub: 'Electric starlight sheen' },
  { id: 'on-fire', name: 'On fire', sub: 'Radiant ember heat' },
  { id: 'rise-up', name: 'Rise up', sub: 'Ascending entrance' },
  { id: 'drop-in', name: 'Drop in', sub: 'Gravity settle reveal' },
  { id: 'slide-in', name: 'Slide in', sub: 'Directional glide reveal' },
  { id: 'flip', name: 'Flip', sub: '3D card flip reveal' },
  { id: 'spin', name: 'Spin', sub: 'Rotational flourish' },
  { id: 'domino', name: 'Domino', sub: 'Cascading staggered tilt' },
  { id: 'typewriter', name: 'Typewriter', sub: 'Sharp step-by-step reveal' },
  { id: 'pulse', name: 'Pulse', sub: 'Heartbeat rhythm throb' },
  { id: 'blur-in', name: 'Blur in', sub: 'Cinematic focus pull' },
  { id: 'tilt', name: 'Tilt', sub: 'Dynamic angled slant' },
];

export interface CinemaLayoutDef {
  id: CinemaStyle;
  name: string;
  sub: string;
}

export const CINEMA_LAYOUTS: CinemaLayoutDef[] = [
  { id: 'covers', name: 'Covers', sub: 'Floating multi-cover showcase' },
  { id: 'magazine', name: 'Magazine', sub: 'Editorial cover & big typography' },
  { id: 'music-video', name: 'Music video', sub: 'Widescreen letterbox frame' },
  { id: 'stage', name: 'Stage', sub: 'Concert FFT horizon & hero card' },
  { id: 'lyric-focus', name: 'Lyric focus', sub: 'Centered karaoke lyric spotlight' },
  { id: 'spotlight', name: 'Spotlight', sub: 'Dramatic radial stage beam' },
  { id: 'glass-cards', name: 'Glass cards', sub: 'Layered frosted liquid panels' },
  { id: 'ambient', name: 'Ambient', sub: 'Breathing cover & gentle glow' },
  { id: 'disc', name: 'Disc', sub: 'Spinning vinyl record showcase' },
  { id: 'orbit', name: 'Orbit', sub: 'Orbital spectrum rings' },
  { id: 'flight', name: 'Flight', sub: 'Forward-tilted horizon deck' },
  { id: 'big-clock', name: 'Big clock', sub: 'Oversized clock & live lyrics' },
  { id: 'tunnel', name: 'Tunnel', sub: 'Infinite depth frame vortex' },
  { id: 'messages', name: 'Messages', sub: 'Lyric chat bubble stream' },
  { id: 'art-gallery', name: 'Art gallery', sub: 'Framed museum wall canvas' },
  { id: 'turntable', name: 'Turntable', sub: 'Tonearm platter & VU deck' },
  { id: 'song-sheet', name: 'Song sheet', sub: 'Minimalist liner-notes folio' },
  { id: 'ticket', name: 'Ticket', sub: 'Perforated live concert pass' },
  { id: 'radio-dial', name: 'Radio dial', sub: 'Analog frequency tuner scale' },
  { id: 'lock-screen', name: 'Lock screen', sub: 'Clean clock & widget stack' },
  { id: 'film-strip', name: 'Film strip', sub: 'Sprocket 35mm cinema reel' },
  { id: 'marquee', name: 'Marquee', sub: 'Theater billboard lights' },
  { id: 'highway', name: 'Highway', sub: 'Night drive perspective dash' },
  { id: 'rainy-window', name: 'Rainy window', sub: 'Droplet glass night view' },
  { id: 'daylight', name: 'Daylight', sub: 'Warm sunlit atmospheric wash' },
  { id: 'mountains', name: 'Mountains', sub: 'Layered alpine silhouettes' },
  { id: 'winter-forest', name: 'Winter forest', sub: 'Snowy pine twilight horizon' },
  { id: 'deep-water', name: 'Deep water', sub: 'Submerged caustic sanctuary' },
];

export interface CinemaGradientOrb {
  id: string;
  label: string;
  firstHue: number;
  secondHue: number;
  hexA: string;
  hexB: string;
}

export const CINEMA_GRADIENT_ORBS: CinemaGradientOrb[] = [
  { id: 'violet-cyan', label: 'Violet / Cyan', firstHue: 265, secondHue: 195, hexA: '#8b5cf6', hexB: '#38bdf8' },
  { id: 'rose-amber', label: 'Rose / Amber', firstHue: 345, secondHue: 35, hexA: '#fb7185', hexB: '#fbbf24' },
  { id: 'emerald-teal', label: 'Emerald / Teal', firstHue: 150, secondHue: 185, hexA: '#34d399', hexB: '#2dd4bf' },
  { id: 'magenta-indigo', label: 'Magenta / Indigo', firstHue: 305, secondHue: 245, hexA: '#e879f9', hexB: '#6366f1' },
  { id: 'sunset-coral', label: 'Sunset / Coral', firstHue: 15, secondHue: 330, hexA: '#fb923c', hexB: '#f43f5e' },
  { id: 'arctic-blue', label: 'Arctic / Blue', firstHue: 200, secondHue: 225, hexA: '#7dd3fc', hexB: '#3b82f6' },
  { id: 'gold-crimson', label: 'Gold / Crimson', firstHue: 45, secondHue: 355, hexA: '#facc15', hexB: '#ef4444' },
  { id: 'mint-lavender', label: 'Mint / Lavender', firstHue: 165, secondHue: 275, hexA: '#6ee7b7', hexB: '#c084fc' },
];

export interface CinemaAdjustConfig {
  bassBeats: boolean;
  coverMoves: boolean;
  coverGlows: boolean;
  newLookPerSong: boolean;
  coverBehindCinema: boolean;
  movesWithMusic: number; // 0..100
  speed: number; // 10..200
  brightness: number; // 20..150
  patternSize: number; // 30..200
  colorStrength: number; // 0..150
  colorChanges: number; // 0..100
  shadeBehindWords: number; // 0..100
  colorMode: 'music' | 'custom';
  firstHue: number; // 0..360
  secondHue: number; // 0..360
  coverShape: CinemaCoverShape;
}

export interface CinemaStudioConfig {
  lookId: CinemaLookId;
  wordStyleId: CinemaWordStyleId;
  adjust: CinemaAdjustConfig;
}

export const DEFAULT_CINEMA_CONFIG: CinemaStudioConfig = {
  lookId: 'aurora',
  wordStyleId: 'smooth',
  adjust: {
    bassBeats: true,
    coverMoves: true,
    coverGlows: true,
    newLookPerSong: false,
    coverBehindCinema: true,
    movesWithMusic: 65,
    speed: 100,
    brightness: 100,
    patternSize: 100,
    colorStrength: 100,
    colorChanges: 45,
    shadeBehindWords: 45,
    colorMode: 'music',
    firstHue: 265,
    secondHue: 195,
    coverShape: 'rounded',
  },
};

const CINEMA_STORAGE_KEY = 'aether_cinema_config_v1';

export function normalizeCinemaConfig(
  raw?: Partial<CinemaStudioConfig> | null
): CinemaStudioConfig {
  const validLook = CINEMA_LOOKS.some((l) => l.id === raw?.lookId)
    ? (raw!.lookId as CinemaLookId)
    : DEFAULT_CINEMA_CONFIG.lookId;
  const validWord = CINEMA_WORD_STYLES.some((w) => w.id === raw?.wordStyleId)
    ? (raw!.wordStyleId as CinemaWordStyleId)
    : DEFAULT_CINEMA_CONFIG.wordStyleId;

  const adj = raw?.adjust;
  const def = DEFAULT_CINEMA_CONFIG.adjust;
  const clamp = (val: unknown, min: number, max: number, fallback: number) =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(min, Math.min(max, val))
      : fallback;

  return {
    lookId: validLook,
    wordStyleId: validWord,
    adjust: {
      bassBeats: typeof adj?.bassBeats === 'boolean' ? adj.bassBeats : def.bassBeats,
      coverMoves: typeof adj?.coverMoves === 'boolean' ? adj.coverMoves : def.coverMoves,
      coverGlows: typeof adj?.coverGlows === 'boolean' ? adj.coverGlows : def.coverGlows,
      newLookPerSong:
        typeof adj?.newLookPerSong === 'boolean' ? adj.newLookPerSong : def.newLookPerSong,
      coverBehindCinema:
        typeof adj?.coverBehindCinema === 'boolean'
          ? adj.coverBehindCinema
          : def.coverBehindCinema,
      movesWithMusic: clamp(adj?.movesWithMusic, 0, 100, def.movesWithMusic),
      speed: clamp(adj?.speed, 10, 200, def.speed),
      brightness: clamp(adj?.brightness, 20, 150, def.brightness),
      patternSize: clamp(adj?.patternSize, 30, 200, def.patternSize),
      colorStrength: clamp(adj?.colorStrength, 0, 150, def.colorStrength),
      colorChanges: clamp(adj?.colorChanges, 0, 100, def.colorChanges),
      shadeBehindWords: clamp(adj?.shadeBehindWords, 0, 100, def.shadeBehindWords),
      colorMode: adj?.colorMode === 'custom' ? 'custom' : 'music',
      firstHue: clamp(adj?.firstHue, 0, 360, def.firstHue),
      secondHue: clamp(adj?.secondHue, 0, 360, def.secondHue),
      coverShape:
        adj?.coverShape === 'square' ||
        adj?.coverShape === 'circle' ||
        adj?.coverShape === 'vinyl' ||
        adj?.coverShape === 'rounded'
          ? adj.coverShape
          : def.coverShape,
    },
  };
}

export function loadCinemaConfig(): CinemaStudioConfig {
  try {
    const raw = localStorage.getItem(CINEMA_STORAGE_KEY);
    if (!raw) return normalizeCinemaConfig(null);
    return normalizeCinemaConfig(JSON.parse(raw) as Partial<CinemaStudioConfig>);
  } catch {
    return normalizeCinemaConfig(null);
  }
}

export function saveCinemaConfig(cfg: CinemaStudioConfig): void {
  try {
    localStorage.setItem(CINEMA_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}
