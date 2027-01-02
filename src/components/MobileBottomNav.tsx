import React from 'react';
import { Home, Library, Search, Settings } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';
import { useT } from '../lib/i18n';
type ActiveView = ReturnType<typeof usePlayerStore.getState>['activeView'];

interface NavTab {
  id: ActiveView;
  label: string;
  matchViews: ActiveView[];
  icon: React.FC<{ className?: string }>;
}

export const MobileBottomNav: React.FC = React.memo(() => {
  const { t } = useT();
  const activeView = usePlayerStore((s) => s.activeView);
  const setActiveView = usePlayerStore((s) => s.setActiveView);

  const tabs: NavTab[] = [
    {
      id: 'home',
      label: t('nav.home') || 'Home',
      matchViews: ['home', 'artist', 'radio', 'stats', 'themes'],
      icon: Home,
    },
    {
      id: 'search',
      label: t('nav.search') || 'Search',
      matchViews: ['search'],
      icon: Search,
    },
    {
      id: 'library',
      label: t('nav.library') || 'Library',
      matchViews: ['library', 'playlist', 'liked', 'local', 'recents'],
      icon: Library,
    },
    {
      id: 'settings',
      label: t('nav.settings') || 'Settings',
      matchViews: ['settings'],
      icon: Settings,
    },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="glass-dock safe-area-bottom relative z-30 shrink-0 rounded-t-2xl rounded-b-none border-x-0 border-b-0"
    >
      <div className="grid grid-cols-4 items-center px-2 py-1.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = tab.matchViews.includes(activeView);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 rounded-xl py-2 px-1 transition-colors active:scale-95 ${
                active
                  ? 'text-[var(--accent)]'
                  : 'text-white/55 hover:text-white/85'
              }`}
            >
              <Icon className={`h-5 w-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
              <span className="text-[10px] font-semibold tracking-tight leading-none truncate max-w-full">
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
});

MobileBottomNav.displayName = 'MobileBottomNav';
