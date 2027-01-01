import React from 'react';
import { Sparkles } from 'lucide-react';
import { usePlayerStore } from '../store/playerStore';
import type { FeedSourceFilter } from '../types/aether';

interface FeedSourceSwitcherProps {
  value?: FeedSourceFilter;
  onChange?: (source: FeedSourceFilter) => void;
  size?: 'sm' | 'md';
  className?: string;
}

const OPTIONS: {
  id: FeedSourceFilter;
  label: string;
  dotClass?: string;
  activeClass: string;
}[] = [
  {
    id: 'mixed',
    label: 'Mixed',
    activeClass:
      'bg-white text-black shadow-[0_0_16px_rgba(255,255,255,0.28)]',
  },
  {
    id: 'spotify',
    label: 'Spotify',
    dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]',
    activeClass:
      'bg-emerald-500/25 text-emerald-100 border border-emerald-400/45 shadow-[0_0_18px_rgba(16,185,129,0.32)]',
  },
  {
    id: 'ytm',
    label: 'YouTube Music',
    dotClass: 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)]',
    activeClass:
      'bg-rose-500/25 text-rose-100 border border-rose-400/45 shadow-[0_0_18px_rgba(244,63,94,0.32)]',
  },
];

export const FeedSourceSwitcher: React.FC<FeedSourceSwitcherProps> = ({
  value,
  onChange,
  size = 'md',
  className = '',
}) => {
  const storeSource = usePlayerStore((s) => s.feedSource);
  const storeSetSource = usePlayerStore((s) => s.setFeedSource);

  const activeSource = value ?? storeSource;
  const handleChange = onChange ?? ((src: FeedSourceFilter) => void storeSetSource(src));

  const pad = size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-1.5 text-xs';

  return (
    <div
      role="tablist"
      aria-label="Music Source Filter"
      className={`inline-flex items-center gap-1 rounded-full border border-white/12 bg-black/35 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${className}`}
    >
      {OPTIONS.map((opt) => {
        const isActive = activeSource === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => handleChange(opt.id)}
            className={`flex items-center gap-1.5 rounded-full font-semibold transition-colors duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.97] ${pad} ${
              isActive
                ? opt.activeClass
                : 'border border-transparent text-white/60 hover:bg-white/[0.07] hover:text-white'
            }`}
          >
            {opt.id === 'mixed' ? (
              <Sparkles
                className={`h-3 w-3 ${isActive ? 'text-violet-600' : 'text-[var(--aether-secondary)]'}`}
              />
            ) : (
              <span className={`h-2 w-2 shrink-0 rounded-full ${opt.dotClass}`} />
            )}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};
