import React from 'react';
import { Clock, Music2, Play } from 'lucide-react';
import { formatReleaseDate, formatTime, getThumbnailUrl } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';

export const RecentsView: React.FC = () => {
  const stats = usePlayerStore((s) => s.stats);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const playTrack = usePlayerStore((s) => s.playTrack);

  const recents = stats?.recent_plays ?? [];

  return (
    <div className="aether-scroll h-full overflow-y-auto px-4 pt-3 pb-8 space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white flex items-center gap-2.5">
            <Clock className="h-6 w-6 text-[var(--aether-accent)]" />
            Recently Played
          </h1>
          <p className="text-xs text-white/55 mt-0.5">
            {recents.length} tracks in your listening history
          </p>
        </div>
      </div>

      {recents.length === 0 ? (
        <div className="glass-panel rounded-3xl p-10 text-center text-sm text-white/50">
          Play any song and your history will appear here.
        </div>
      ) : (
        <div className="glass-panel rounded-3xl p-3 space-y-1">
          {recents.map((tr, idx) => {
            const art = getThumbnailUrl(tr.artwork_url, proxyPort, 'card');
            const active = currentTrack?.id === tr.id;
            return (
              <button
                key={`${tr.id}-${idx}`}
                type="button"
                onClick={() => void playTrack(tr, recents, idx)}
                className={`group flex w-full items-center gap-3.5 rounded-2xl px-3 py-2 text-left transition-colors ${
                  active
                    ? 'bg-white/[0.11] text-white'
                    : 'hover:bg-white/[0.06] text-white/85'
                }`}
              >
                <div className="w-5 text-center text-xs text-white/40 group-hover:hidden">
                  {idx + 1}
                </div>
                <div className="hidden w-5 items-center justify-center text-white group-hover:flex">
                  <Play className="h-3.5 w-3.5 fill-current" />
                </div>
                <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl bg-white/10">
                  {art ? (
                    <img src={art} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-white/40">
                      <Music2 className="h-4 w-4" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className={`truncate text-[13.5px] font-semibold ${active ? 'text-[var(--aether-accent)]' : 'text-white'}`}>
                    {tr.title}
                  </div>
                  <div className="truncate text-xs text-white/55">{tr.artist}</div>
                </div>
                <div className="hidden md:block truncate text-xs text-white/45 max-w-[180px]">
                  {tr.album}
                </div>
                <div className="hidden sm:block text-xs text-white/45 w-24 text-right">
                  {formatReleaseDate(tr.release_date) || '—'}
                </div>
                <div className="text-xs text-white/55 font-mono w-12 text-right">
                  {formatTime(tr.duration_ms)}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
