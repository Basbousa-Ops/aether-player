import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useT } from '../lib/i18n';
import { APPLE_EASE, SPRING_SNAPPY } from '../lib/motion';
import { usePlayerStore } from '../store/playerStore';
import {
  OVERGLOW_SETTINGS_TABS,
  SETTING_SECTION_DESCRIPTORS,
} from './settings/SettingsSubPanels';

export const SettingsView: React.FC = () => {
  const { t } = useT();
  const settingsTab = usePlayerStore((s) => s.settingsTab);
  const setSettingsTab = usePlayerStore((s) => s.setSettingsTab);
  const rightOpen = usePlayerStore((s) => s.rightOpen);
  const prefReduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const systemReduceMotion = useReducedMotion();
  const reduceMotion = Boolean(systemReduceMotion || prefReduceMotion);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [paneWidth, setPaneWidth] = useState<number>(960);
  const [searchQuery, setSearchQuery] = useState<string>('');

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setPaneWidth(w);
    };
    updateWidth();

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setPaneWidth(entry.contentRect.width);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isCollapsed = rightOpen || paneWidth < 760;

  const activeTabMeta = useMemo(
    () =>
      OVERGLOW_SETTINGS_TABS.find((t) => t.id === settingsTab) ||
      OVERGLOW_SETTINGS_TABS[0],
    [settingsTab]
  );

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const matchingSections = useMemo(() => {
    if (!isSearching) {
      return SETTING_SECTION_DESCRIPTORS.filter((s) => s.tab === settingsTab);
    }
    return SETTING_SECTION_DESCRIPTORS.filter((s) => {
      const tabMeta = OVERGLOW_SETTINGS_TABS.find((tab) => tab.id === s.tab);
      const localizedTab = tabMeta ? t(tabMeta.labelKey) : '';
      const localizedTitle = s.titleKey ? t(s.titleKey) : '';
      const haystack = `${tabMeta?.label ?? ''} ${localizedTab} ${s.title} ${localizedTitle} ${s.keywords}`.toLowerCase();
      return haystack.includes(trimmedQuery);
    });
  }, [isSearching, trimmedQuery, settingsTab, t]);

  const searchInput = (compact = false) => (
    <div className={`relative ${compact ? 'w-44 sm:w-56' : 'w-full'}`}>
      <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/45" />
      <input
        type="text"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        placeholder={t('settings.search')}
        aria-label={t('settings.search')}
        className="glass-input w-full rounded-xl py-1.5 ps-8 pe-7 text-xs text-white placeholder:text-white/45"
      />
      {searchQuery && (
        <button
          type="button"
          onClick={() => setSearchQuery('')}
          aria-label={t('settings.clearSearch')}
          className="absolute end-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={`flex h-full min-w-0 flex-row overflow-hidden px-1 pb-4 ${
        isCollapsed ? 'gap-2.5' : 'gap-4'
      }`}
    >
      {/* Navigation: Vertical Expanded Sidebar OR Compact Vertical Icon-Only Rail */}
      {isCollapsed ? (
        <aside
          aria-label={t('settings.title')}
          className="glass-panel flex w-[58px] shrink-0 flex-col overflow-hidden rounded-2xl"
        >
          <div className="aether-scroll flex-1 min-h-0 overflow-y-auto flex flex-col items-center gap-1.5 py-2.5 px-1.5">
          {OVERGLOW_SETTINGS_TABS.map((tab) => {
            const active = !isSearching && settingsTab === tab.id;
            const tabLabel = t(tab.labelKey);
            return (
              <button
                key={tab.id}
                type="button"
                title={tabLabel}
                aria-label={tabLabel}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setSettingsTab(tab.id);
                  if (isSearching) setSearchQuery('');
                }}
                className={`group relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-[transform,opacity,background-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                  active
                    ? 'opacity-100'
                    : 'opacity-80 hover:bg-white/[0.08] hover:opacity-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="settings-tab-pill"
                    transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-xl bg-white/[0.16] ring-1 ring-white/25 shadow-sm"
                  />
                )}
                <span
                  className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-[9px] shadow-sm ${tab.squircleClass}`}
                >
                  {tab.icon}
                </span>
              </button>
            );
          })}
          </div>
        </aside>
      ) : (
        <aside
          aria-label={t('settings.title')}
          className="glass-panel flex w-56 lg:w-60 shrink-0 flex-col overflow-hidden rounded-2xl"
        >
          <div className="aether-scroll flex-1 min-h-0 overflow-y-auto flex flex-col gap-1.5 p-2.5">
          <div className="px-2 pt-1.5 pb-1 text-base font-bold text-white">
            {t('settings.title')}
          </div>
          <div className="px-1 pb-1.5">{searchInput(false)}</div>

          <div className="space-y-1">
            {OVERGLOW_SETTINGS_TABS.map((tab) => {
              const active = !isSearching && settingsTab === tab.id;
              const tabLabel = t(tab.labelKey);
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    setSettingsTab(tab.id);
                    if (isSearching) setSearchQuery('');
                  }}
                  className={`relative flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-start text-[13px] font-semibold transition-[transform,color,background-color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${
                    active
                      ? 'text-white'
                      : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="settings-tab-pill"
                      transition={reduceMotion ? { duration: 0 } : SPRING_SNAPPY}
                      className="pointer-events-none absolute inset-0 rounded-xl bg-white/[0.14] shadow-sm"
                    />
                  )}
                  <span
                    className={`relative z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] shadow-sm ${tab.squircleClass}`}
                  >
                    {tab.icon}
                  </span>
                  <span className="relative z-10 truncate">{tabLabel}</span>
                </button>
              );
            })}
          </div>
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <div className="aether-scroll min-w-0 flex-1 overflow-y-auto px-4 pt-3 pb-8 space-y-4">
        {/* Section Header (in collapsed mode, Search settings sits inline beside section title!) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-0.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {isSearching ? (
              <>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-[var(--aether-accent)]/25 text-[var(--aether-accent)] border border-[var(--aether-accent)]/35">
                  <Search className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-lg font-extrabold text-white">
                    {t('settings.searchResults')}
                  </h1>
                  <p className="text-[11px] text-white/50">
                    {matchingSections.length}{' '}
                    {matchingSections.length === 1 ? 'section' : 'sections'} matching &ldquo;
                    {searchQuery.trim()}&rdquo;
                  </p>
                </div>
              </>
            ) : (
              <>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] shadow-sm ${activeTabMeta.squircleClass}`}
                >
                  {activeTabMeta.icon}
                </span>
                <h1 className="truncate text-lg font-extrabold text-white">
                  {t(activeTabMeta.labelKey)}
                </h1>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="glass-pill rounded-full px-3 py-1 text-xs font-semibold text-white/80 hover:text-white"
              >
                {t('settings.clearSearch')}
              </button>
            )}
            {isCollapsed && searchInput(true)}
          </div>
        </div>

        {/* Rendered Panels or Live Cross-Tab Search Results */}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={isSearching ? 'search' : settingsTab}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={
              reduceMotion
                ? { duration: 0.1, ease: APPLE_EASE }
                : { duration: 0.16, ease: APPLE_EASE }
            }
            className="space-y-4"
          >
          {matchingSections.length === 0 ? (
            <div className="glass-panel rounded-3xl py-14 px-6 text-center space-y-2.5">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-white/[0.06] border border-white/10 text-white/50">
                <Search className="h-5 w-5" />
              </div>
              <div className="text-sm font-bold text-white">
                {t('settings.noMatches', { query: searchQuery.trim() })}
              </div>
              <p className="text-xs text-white/50">
                Try searching for equalizer, fonts, zoom, crossfade, cache, discord, or
                shortcuts.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {matchingSections.map((section) => {
                const tabMeta = OVERGLOW_SETTINGS_TABS.find((tab) => tab.id === section.tab);
                const sectionTitle = section.titleKey ? t(section.titleKey) : section.title;
                return (
                  <div key={section.id} className="space-y-1.5">
                    {isSearching && tabMeta && (
                      <div className="flex items-center justify-between px-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsTab(tabMeta.id);
                            setSearchQuery('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-white/85 hover:bg-white/[0.12] hover:text-white transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97]"
                        >
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-[5px] ${tabMeta.squircleClass}`}
                          >
                            {tabMeta.icon}
                          </span>
                          <span>{t(tabMeta.labelKey)}</span>
                          <span className="text-white/40">·</span>
                          <span className="text-white/70">{sectionTitle}</span>
                          <ArrowUpRight className="h-3 w-3 text-white/50" />
                        </button>
                      </div>
                    )}
                    {section.render(searchQuery)}
                  </div>
                );
              })}
            </div>
          )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
