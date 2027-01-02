import React from 'react';
import {
  ArrowLeft,
  Heart,
  ListMusic,
  ListPlus,
  Loader2,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Shuffle,
} from 'lucide-react';
import { formatTime, getThumbnailUrl } from '../lib/format';
import { useT } from '../lib/i18n';
import { usePlayerStore } from '../store/playerStore';
import type { Track } from '../types/aether';

export const TrackRadioView: React.FC = () => {
  const { t, rtl } = useT();

  const radioSeedTrack = usePlayerStore((s) => s.radioSeedTrack);
  const radioTracks = usePlayerStore((s) => s.radioTracks);
  const radioLoading = usePlayerStore((s) => s.radioLoading);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const favorites = usePlayerStore((s) => s.favorites);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const artworkQuality = usePlayerStore((s) => s.appearanceSettings.artworkQuality);
  const canGoBack = usePlayerStore((s) => s.canGoBack);

  const goBack = usePlayerStore((s) => s.goBack);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const playNext = usePlayerStore((s) => s.playNext);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const startTrackRadio = usePlayerStore((s) => s.startTrackRadio);
  const showToast = usePlayerStore((s) => s.showToast);

  const heroArtUrl = getThumbnailUrl(radioSeedTrack?.artwork_url, proxyPort, 'hero', artworkQuality);

  const handlePlayAll = () => {
    if (radioTracks.length === 0) return;
    void playTrack(radioTracks[0], radioTracks, 0);
  };

  const handleShufflePlay = () => {
    if (radioTracks.length === 0) return;
    const shuffled = [...radioTracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    void playTrack(shuffled[0], shuffled, 0);
  };

  const handleQueueAll = () => {
    if (radioTracks.length === 0) return;
    for (const tr of radioTracks) {
      addToQueue(tr);
    }
    showToast(`Added ${radioTracks.length} radio tracks to queue`, 'success');
  };

  const handleRowPlay = (track: Track, index: number) => {
    if (currentTrack?.id === track.id) {
      void togglePlay();
    } else {
      void playTrack(track, radioTracks, index);
    }
  };

  if (!radioSeedTrack && radioTracks.length === 0 && !radioLoading) {
    return (
      <div className="glass-panel flex h-full w-full flex-col items-center justify-center gap-4 rounded-[var(--radius,26px)] p-8 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/[0.06] border border-white/10 text-white/40">
          <Radio className="h-8 w-8" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-white">Track Radio</h2>
          <p className="mt-1 text-sm text-white/55">
            Start a Track Radio from any song&apos;s menu to generate an endless station.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (canGoBack ? goBack() : setActiveView('home'))}
          className="glass-pill rounded-full px-4 py-2 text-xs font-semibold text-white/85 hover:text-white"
        >
          Go Back
        </button>
      </div>
    );
  }

  return (
    <div className="glass-panel flex h-full w-full flex-col overflow-hidden rounded-[var(--radius,26px)]">
      <div className="aether-scroll flex-1 overflow-y-auto">
        {/* Hero Header */}
        <div className="relative overflow-hidden px-6 pt-5 pb-6 md:px-8">
          {heroArtUrl && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-20 blur-3xl saturate-150"
              style={{
                backgroundImage: `url("${heroArtUrl}")`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
            />
          )}
          <div className="relative z-10 flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => (canGoBack ? goBack() : setActiveView('home'))}
                title={t('titlebar.back')}
                className="glass-pill flex h-8 w-8 items-center justify-center rounded-full text-white/75 hover:text-white"
              >
                <ArrowLeft className={`h-4 w-4 ${rtl ? 'rotate-180' : ''}`} />
              </button>
              {radioSeedTrack && (
                <button
                  type="button"
                  disabled={radioLoading}
                  onClick={() => void startTrackRadio(radioSeedTrack)}
                  className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${radioLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh Radio</span>
                </button>
              )}
            </div>

            <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
              <div
                onClick={() => {
                  if (heroArtUrl) {
                    usePlayerStore.getState().openLightbox({
                      url: heroArtUrl,
                      title: radioSeedTrack?.title || 'Track Radio',
                      subtitle: radioSeedTrack?.artist,
                    });
                  }
                }}
                title={heroArtUrl ? 'Click to view full artwork' : undefined}
                className={`relative h-36 w-36 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-white/[0.06] shadow-2xl ${heroArtUrl ? 'cursor-zoom-in group' : ''}`}
              >
                {heroArtUrl ? (
                  <img
                    src={heroArtUrl}
                    alt={radioSeedTrack?.title || 'Track Radio'}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-white/30">
                    <Radio className="h-12 w-12" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--aether-accent)]/40 bg-[var(--aether-accent)]/15 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-[var(--aether-accent)]">
                  <Radio className="h-3 w-3" />
                  <span>Track Radio</span>
                </div>
                <h1 className="truncate text-2xl sm:text-3xl xl:text-4xl font-black tracking-tight text-white">
                  {radioSeedTrack ? `${radioSeedTrack.title} Radio` : 'Track Radio'}
                </h1>
                <p className="truncate text-sm text-white/65">
                  {radioSeedTrack
                    ? `Based on ${radioSeedTrack.title} by ${radioSeedTrack.artist}`
                    : 'Generated radio station'}
                  {!radioLoading && radioTracks.length > 0 && (
                    <span className="text-white/45"> · {radioTracks.length} tracks</span>
                  )}
                </p>

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handlePlayAll}
                    disabled={radioTracks.length === 0}
                    className="accent-glow-btn inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold text-white shadow-lg transition-transform active:scale-[0.97] disabled:opacity-40"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span>Play All</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleShufflePlay}
                    disabled={radioTracks.length === 0}
                    className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold text-white/85 hover:text-white active:scale-[0.97] disabled:opacity-40"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Shuffle</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleQueueAll}
                    disabled={radioTracks.length === 0}
                    className="glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold text-white/85 hover:text-white active:scale-[0.97] disabled:opacity-40"
                  >
                    <ListMusic className="h-3.5 w-3.5" />
                    <span>Queue All</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Track List */}
        <div className="px-4 pb-8 md:px-6">
          {radioLoading && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2.5 text-xs text-white/75">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--aether-accent)]" />
              <span>Generating similar tracks for your station…</span>
            </div>
          )}

          <div className="space-y-1">
            {radioTracks.map((track, idx) => {
              const isCurrent = currentTrack?.id === track.id;
              const isSeed = idx === 0 && radioSeedTrack?.id === track.id;
              const isFav = favorites.some((f) => f.id === track.id);
              const art = getThumbnailUrl(track.artwork_url, proxyPort, 'thumb', artworkQuality);

              return (
                <div
                  key={`${track.id}-${idx}`}
                  className={`group flex items-center gap-3 rounded-xl px-3 py-2 transition-colors ${
                    isCurrent
                      ? 'bg-white/[0.12] border border-white/[0.12]'
                      : 'border border-transparent hover:bg-white/[0.07]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleRowPlay(track, idx)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-mono text-white/50 group-hover:bg-white/15 group-hover:text-white"
                  >
                    {isCurrent && isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current text-[var(--aether-accent)]" />
                    ) : isCurrent ? (
                      <Play className="h-3.5 w-3.5 fill-current text-[var(--aether-accent)]" />
                    ) : (
                      <>
                        <span className="group-hover:hidden">{idx + 1}</span>
                        <Play className="hidden h-3.5 w-3.5 fill-current group-hover:block" />
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRowPlay(track, idx)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/10">
                      {art ? (
                        <img
                          src={art}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/35">
                          <Music2 className="h-4 w-4" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`truncate text-sm font-semibold ${
                            isCurrent ? 'text-[var(--aether-accent)]' : 'text-white'
                          }`}
                        >
                          {track.title}
                        </span>
                        {isSeed && (
                          <span className="shrink-0 rounded-full border border-[var(--aether-accent)]/40 bg-[var(--aether-accent)]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--aether-accent)]">
                            Seed
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-white/55">
                        {track.artist}
                        {track.album ? ` · ${track.album}` : ''}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => playNext(track)}
                      title="Play Next"
                      className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
                    >
                      <ListPlus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => addToQueue(track)}
                      title="Add to Queue"
                      className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
                    >
                      <ListMusic className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleFavorite(track)}
                      title={isFav ? t('player.likeRemove') : t('player.likeSave')}
                      className={`flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10 ${
                        isFav ? 'text-rose-400' : 'text-white/60 hover:text-white'
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-rose-400' : ''}`} />
                    </button>
                  </div>

                  <span className="w-11 shrink-0 text-right font-mono text-xs text-white/45 tabular-nums">
                    {track.duration_ms ? formatTime(track.duration_ms) : '--:--'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
