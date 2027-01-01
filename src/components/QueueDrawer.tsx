import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, ListMusic, Music, Play, Trash2, X } from 'lucide-react';
import { formatReleaseDate, formatTime, getThumbnailUrl } from '../lib/format';
import { APPLE_EASE, SPRING_PANEL } from '../lib/motion';
import { usePlayerStore } from '../store/playerStore';

export const QueueDrawer: React.FC = () => {
  const queueOpen = usePlayerStore((s) => s.queueOpen);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const loopy = usePlayerStore((s) => s.loopy);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);

  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const playQueueIndex = usePlayerStore((s) => s.playQueueIndex);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const clearUpcomingQueue = usePlayerStore((s) => s.clearUpcomingQueue);

  const upcoming = queue
    .map((track, idx) => ({ track, idx }))
    .filter(({ idx }) => idx > queueIndex);

  const currentArt = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'card');
  const currentRel = formatReleaseDate(currentTrack?.release_date);

  return (
    <AnimatePresence>
      {queueOpen && (
        <motion.div
          key="queue-drawer-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: APPLE_EASE }}
          onClick={() => setQueueOpen(false)}
          className="fixed inset-0 z-40 flex justify-end bg-black/40 backdrop-blur-[2px]"
        >
          <motion.aside
            key="queue-drawer-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={SPRING_PANEL}
            onClick={(e) => e.stopPropagation()}
            className="glass-modal m-3 flex w-full max-w-sm flex-col rounded-3xl overflow-hidden"
          >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2">
            <ListMusic className="h-4.5 w-4.5 text-[var(--aether-secondary)]" />
            <h2 className="text-sm font-bold text-white">Up Next Queue</h2>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/65">
              {upcoming.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {upcoming.length > 0 && (
              <button
                type="button"
                onClick={clearUpcomingQueue}
                className="rounded-full px-2.5 py-1 text-[11px] font-medium text-white/55 hover:bg-white/10 hover:text-white transition-colors active:scale-[0.97]"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setQueueOpen(false)}
              className="rounded-full p-1 text-white/55 hover:bg-white/10 hover:text-white transition-colors active:scale-[0.97]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Queue Body */}
        <div className="aether-scroll flex-1 overflow-y-auto p-4 space-y-5">
          {/* Now Playing */}
          {currentTrack && (
            <div className="space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-widest text-white/45">
                Now Playing
              </div>
              <div className="flex items-center gap-3 rounded-2xl border border-white/15 bg-white/[0.09] p-3">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-white/[0.06]">
                  {currentArt ? (
                    <img
                      src={currentArt}
                      alt={currentTrack.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <Music className="h-5 w-5 text-white/30" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-[var(--aether-secondary)]">
                    {currentTrack.title}
                  </div>
                  <div className="truncate text-xs text-white/70">
                    {currentTrack.artist}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10px] text-white/50">
                    {currentRel && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                        {currentRel}
                      </span>
                    )}
                    {loopy?.loop_enabled && (
                      <span className="rounded bg-violet-500/25 px-1.5 py-0.5 text-[9px] font-bold text-violet-200">
                        Loopy A-B
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Upcoming Tracks */}
          <div className="space-y-2">
            <div className="text-[10.5px] font-bold uppercase tracking-widest text-white/45">
              Next in Queue
            </div>
            {upcoming.length === 0 ? (
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] py-10 text-center text-xs text-white/45">
                Queue is empty. Play a song to auto-fill Radio Up Next!
              </div>
            ) : (
              <div className="space-y-1">
                {upcoming.map(({ track, idx }) => {
                  const art = getThumbnailUrl(track.artwork_url, proxyPort, 'card');
                  const rel = formatReleaseDate(track.release_date);
                  return (
                    <div
                      key={`${track.id}-${idx}`}
                      onClick={() => void playQueueIndex(idx)}
                      className="group flex items-center gap-2.5 rounded-xl p-2 cursor-pointer transition-colors hover:bg-white/[0.08]"
                    >
                      <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.06] border border-white/[0.08]">
                        {art ? (
                          <img
                            src={art}
                            alt={track.title}
                            className="h-full w-full object-cover"
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <Music className="h-4 w-4 text-white/30" />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                          <Play className="h-3.5 w-3.5 fill-white text-white" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-white">
                          {track.title}
                        </div>
                        <div className="truncate text-[11px] text-white/50">
                          {track.artist}
                          {rel ? ` · ${rel}` : ''}
                        </div>
                      </div>
                      <span className="font-mono text-[10.5px] text-white/40 group-hover:hidden">
                        {formatTime(track.duration_ms)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFromQueue(idx);
                        }}
                        title="Remove from queue"
                        className="hidden h-7 w-7 items-center justify-center rounded-full text-white/50 hover:bg-rose-500/20 hover:text-rose-300 group-hover:flex"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
