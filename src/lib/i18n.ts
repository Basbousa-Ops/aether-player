import type { UiLanguage } from '../types/aether';

export type { UiLanguage };

export interface UiLanguageOption {
  code: UiLanguage;
  label: string;
  nativeLabel: string;
  rtl: boolean;
}

export const SUPPORTED_LANGUAGES: UiLanguageOption[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', rtl: false },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', rtl: true },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', rtl: false },
  { code: 'fr', label: 'French', nativeLabel: 'Français', rtl: false },
];

export function isRtlLanguage(lang: string | null | undefined): boolean {
  return (lang ?? 'en').toLowerCase().startsWith('ar');
}

export function normalizeUiLanguage(lang: string | null | undefined): UiLanguage {
  const code = (lang ?? 'en').toLowerCase().slice(0, 2);
  if (code === 'ar' || code === 'es' || code === 'fr') return code;
  return 'en';
}

export function applyDocumentLanguage(lang: string | null | undefined): UiLanguage {
  const normalized = normalizeUiLanguage(lang);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalized;
    document.documentElement.dir = isRtlLanguage(normalized) ? 'rtl' : 'ltr';
  }
  return normalized;
}

const DICTIONARIES: Record<UiLanguage, Record<string, string>> = {
  en: {
    'nav.home': 'Home',
    'nav.search': 'Search',
    'nav.library': 'Your Library',
    'nav.liked': 'Liked Songs',
    'nav.local': 'Local Files',
    'nav.recents': 'Recently Played',
    'nav.stats': 'Listening Stats',
    'nav.themes': 'Themes',
    'nav.settings': 'Settings',
    'sidebar.playlists': 'Playlists',
    'sidebar.folders': 'Folders',
    'sidebar.newFolder': 'New Folder',
    'sidebar.newPlaylist': 'New Playlist',
    'player.downloadTrack': 'Download Track',
    'player.trackRadio': 'Go to Track Radio',
    'player.trackCredits': 'Show Credits',
    'player.automix': 'DJ Automix',
    'settings.general': 'General',
    'settings.playback': 'Playback',
    'settings.equalizer': 'Equalizer',
    'settings.lyrics': 'Lyrics',
    'settings.appearance': 'Appearance',
    'settings.performance': 'Performance',
    'settings.downloadsStorage': 'Downloads & Storage',
    'settings.connections': 'Connections',
    'settings.keyboard': 'Keyboard',
    'settings.about': 'About',
    'settings.language': 'Language',
    'settings.closeToTray': 'Close to system tray',
    'settings.launchOnStartup': 'Launch on startup',
    'settings.globalHotkeys': 'Global OS hotkeys',
    'settings.audioCache': 'Offline Audio Cache',
    'settings.clearCache': 'Clear Cache',
    'settings.proxyUrl': 'Proxy URL',
    'auth.signInGoogleBrowser': 'Sign in with Google (System Browser)',
    'credits.title': 'Track Credits',
    'credits.artists': 'Artists',
    'credits.album': 'Album',
    'credits.releaseDate': 'Release Date',
    'credits.duration': 'Duration',
    'credits.source': 'Source',
    'credits.bpmKey': 'BPM & Key',
    'credits.identifiers': 'Identifiers',
  },
  ar: {
    'nav.home': 'الرئيسية',
    'nav.search': 'بحث',
    'nav.library': 'مكتبتك',
    'nav.liked': 'الأغاني المفضلة',
    'nav.local': 'الملفات المحلية',
    'nav.recents': 'المشغّلة مؤخراً',
    'nav.stats': 'إحصائيات الاستماع',
    'nav.themes': 'السمات',
    'nav.settings': 'الإعدادات',
    'sidebar.playlists': 'قوائم التشغيل',
    'sidebar.folders': 'المجلدات',
    'sidebar.newFolder': 'مجلد جديد',
    'sidebar.newPlaylist': 'قائمة تشغيل جديدة',
    'player.downloadTrack': 'تنزيل المقطع',
    'player.trackRadio': 'راديو المقطع',
    'player.trackCredits': 'عرض التفاصيل',
    'player.automix': 'مزج تلقائي DJ',
    'settings.general': 'عام',
    'settings.playback': 'التشغيل',
    'settings.equalizer': 'معادل الصوت',
    'settings.lyrics': 'كلمات الأغاني',
    'settings.appearance': 'المظهر',
    'settings.performance': 'الأداء',
    'settings.downloadsStorage': 'التنزيلات والتخزين',
    'settings.connections': 'الاتصالات',
    'settings.keyboard': 'لوحة المفاتيح',
    'settings.about': 'حول',
    'settings.language': 'اللغة',
    'settings.closeToTray': 'التصغير إلى شريط النظام عند الإغلاق',
    'settings.launchOnStartup': 'التشغيل عند بدء النظام',
    'settings.globalHotkeys': 'اختصارات النظام العامة',
    'settings.audioCache': 'الذاكرة المؤقتة للصوت',
    'settings.clearCache': 'مسح الذاكرة المؤقتة',
    'settings.proxyUrl': 'رابط الوكيل (Proxy)',
    'auth.signInGoogleBrowser': 'تسجيل الدخول عبر Google (المتصفح)',
    'credits.title': 'تفاصيل المقطع',
    'credits.artists': 'الفنانون',
    'credits.album': 'الألبوم',
    'credits.releaseDate': 'تاريخ الإصدار',
    'credits.duration': 'المدة',
    'credits.source': 'المصدر',
    'credits.bpmKey': 'الإيقاع والمقام',
    'credits.identifiers': 'المعرفات',
  },
  es: {
    'nav.home': 'Inicio',
    'nav.search': 'Buscar',
    'nav.library': 'Tu biblioteca',
    'nav.liked': 'Canciones favoritas',
    'nav.local': 'Archivos locales',
    'nav.recents': 'Escuchado recientemente',
    'nav.stats': 'Estadísticas',
    'nav.themes': 'Temas',
    'nav.settings': 'Configuración',
    'sidebar.playlists': 'Playlists',
    'sidebar.folders': 'Carpetas',
    'sidebar.newFolder': 'Nueva carpeta',
    'sidebar.newPlaylist': 'Nueva playlist',
    'player.downloadTrack': 'Descargar pista',
    'player.trackRadio': 'Ir a la radio de la pista',
    'player.trackCredits': 'Mostrar créditos',
    'player.automix': 'DJ Automix',
    'settings.general': 'General',
    'settings.playback': 'Reproducción',
    'settings.equalizer': 'Ecualizador',
    'settings.lyrics': 'Letras',
    'settings.appearance': 'Apariencia',
    'settings.performance': 'Rendimiento',
    'settings.downloadsStorage': 'Descargas y almacenamiento',
    'settings.connections': 'Conexiones',
    'settings.keyboard': 'Teclado',
    'settings.about': 'Acerca de',
    'settings.language': 'Idioma',
    'settings.closeToTray': 'Minimizar a la bandeja al cerrar',
    'settings.launchOnStartup': 'Iniciar con el sistema',
    'settings.globalHotkeys': 'Atajos globales del sistema',
    'settings.audioCache': 'Caché de audio sin conexión',
    'settings.clearCache': 'Limpiar caché',
    'settings.proxyUrl': 'URL del proxy',
    'auth.signInGoogleBrowser': 'Iniciar sesión con Google (Navegador)',
    'credits.title': 'Créditos de la pista',
    'credits.artists': 'Artistas',
    'credits.album': 'Álbum',
    'credits.releaseDate': 'Fecha de lanzamiento',
    'credits.duration': 'Duración',
    'credits.source': 'Fuente',
    'credits.bpmKey': 'BPM y tonalidad',
    'credits.identifiers': 'Identificadores',
  },
  fr: {
    'nav.home': 'Accueil',
    'nav.search': 'Rechercher',
    'nav.library': 'Votre bibliothèque',
    'nav.liked': 'Titres likés',
    'nav.local': 'Fichiers locaux',
    'nav.recents': 'Écoutés récemment',
    'nav.stats': 'Statistiques',
    'nav.themes': 'Thèmes',
    'nav.settings': 'Paramètres',
    'sidebar.playlists': 'Playlists',
    'sidebar.folders': 'Dossiers',
    'sidebar.newFolder': 'Nouveau dossier',
    'sidebar.newPlaylist': 'Nouvelle playlist',
    'player.downloadTrack': 'Télécharger le titre',
    'player.trackRadio': 'Aller à la radio du titre',
    'player.trackCredits': 'Afficher les crédits',
    'player.automix': 'DJ Automix',
    'settings.general': 'Général',
    'settings.playback': 'Lecture',
    'settings.equalizer': 'Égaliseur',
    'settings.lyrics': 'Paroles',
    'settings.appearance': 'Apparence',
    'settings.performance': 'Performances',
    'settings.downloadsStorage': 'Téléchargements et stockage',
    'settings.connections': 'Connexions',
    'settings.keyboard': 'Clavier',
    'settings.about': 'À propos',
    'settings.language': 'Langue',
    'settings.closeToTray': 'Réduire dans la barre système',
    'settings.launchOnStartup': 'Lancer au démarrage',
    'settings.globalHotkeys': 'Raccourcis globaux du système',
    'settings.audioCache': 'Cache audio hors ligne',
    'settings.clearCache': 'Vider le cache',
    'settings.proxyUrl': 'URL du proxy',
    'auth.signInGoogleBrowser': 'Se connecter avec Google (Navigateur)',
    'credits.title': 'Crédits du titre',
    'credits.artists': 'Artistes',
    'credits.album': 'Album',
    'credits.releaseDate': 'Date de sortie',
    'credits.duration': 'Durée',
    'credits.source': 'Source',
    'credits.bpmKey': 'BPM et tonalité',
    'credits.identifiers': 'Identifiants',
  },
};

export function t(lang: string | null | undefined, key: string): string {
  const normalized = normalizeUiLanguage(lang);
  return DICTIONARIES[normalized]?.[key] ?? DICTIONARIES.en[key] ?? key;
}
