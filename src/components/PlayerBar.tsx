import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Calendar,
  Clapperboard,
  Gauge,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  Music,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatReleaseDate, getThumbnailUrl } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import { LoopySeekbar } from './LoopySeekbar';

export const PlayerBar: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isLoadingStream = usePlayerStore((s) => s.isLoadingStream);
  const streamError = usePlayerStore((s) => s.streamError);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const preservesPitch = usePlayerStore((s) => s.preservesPitch);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const activeView = usePlayerStore((s) => s.activeView);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const queueOpen = usePlayerStore((s) => s.queueOpen);
  const miniplayerOpen = usePlayerStore((s) => s.miniplayerOpen);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const favorites = usePlayerStore((s) => s.favorites);
  const loopy = usePlayerStore((s) => s.loopy);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const cycleRepeatMode = usePlayerStore((s) => s.cycleRepeatMode);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const setPlaybackRate = usePlayerStore((s) => s.setPlaybackRate);
  const setPreservesPitch = usePlayerStore((s) => s.setPreservesPitch);
  const resetPlaybackSpeed = usePlayerStore((s) => s.resetPlaybackSpeed);
  const toggleFavorite = usePlayerStore((s) => s.toggleFavorite);
  const setActiveView = usePlayerStore((s) => s.setActiveView);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const setCinemaOpen = usePlayerStore((s) => s.setCinemaOpen);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const setSleepTimer = usePlayerStore((s) => s.setSleepTimer);
  const toggleMiniplayer = usePlayerStore((s) => s.toggleMiniplayer);

  const [sleepOpen, setSleepOpen] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [sleepRemaining, setSleepRemaining] = useState('');
  const [loopyExpanded, setLoopyExpanded] = useState(true);
  const speedWrapRef = useRef<HTMLDivElement | null>(null);
  const sleepWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!speedOpen && !sleepOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (speedOpen && speedWrapRef.current && target && !speedWrapRef.current.contains(target)) {
        setSpeedOpen(false);
      }
      if (sleepOpen && sleepWrapRef.current && target && !sleepWrapRef.current.contains(target)) {
        setSleepOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [speedOpen, sleepOpen]);

  useEffect(() => {
    if (!sleepTimerEndsAt) {
      setSleepRemaining('');
      return;
    }
    const update = () => {
      const remSec = Math.max(0, Math.ceil((sleepTimerEndsAt - Date.now()) / 1000));
      const m = Math.floor(remSec / 60);
      const s = remSec % 60;
      setSleepRemaining(`${m}:${String(s).padStart(2, '0')}`);
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [sleepTimerEndsAt]);

  const isFav = currentTrack ? favorites.some((f) => f.id === currentTrack.id) : false;
  const artUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'card');
  const releaseLabel = formatReleaseDate(currentTrack?.release_date);

  const sourceBadge =
    currentTrack?.source === 'spotify' ? (
      <span className="inline-flex items-center rounded-full border border-emerald-400/30 bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-300">
        Spotify
      </span>
    ) : currentTrack?.source === 'ytm' ? (
      <span className="inline-flex items-center rounded-full border border-rose-400/30 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-rose-300">
        YT Music
      </span>
    ) : currentTrack ? (
      <span className="inline-flex items-center rounded-full border border-violet-400/30 bg-violet-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-300">
        Local
      </span>
    ) : null;

  const VolumeIcon =
    muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <footer className="relative z-30 mx-3 mb-3 shrink-0">
      {/* Stream error quick recovery strip */}
      {streamError && currentTrack && (
        <div className="mb-1.5 flex items-center justify-between rounded-xl border border-rose-400/35 bg-rose-950/75 px-3.5 py-1.5 text-xs text-rose-100 backdrop-blur-xl animate-fade-up">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span className="truncate">{streamError}</span>
          </div>
          <button
            type="button"
            onClick={() => setSwapSourceTrack(currentTrack)}
            className="ml-3 shrink-0 rounded-full border border-rose-300/40 bg-rose-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-500/50 transition-colors"
          >
            Swap Audio Source
          </button>
        </div>
      )}

      <div className="glass-dock rounded-2xl px-4 py-2.5">
        <div className="grid grid-cols-[minmax(220px,1fr)_minmax(340px,1.7fr)_minmax(220px,1fr)] items-center gap-4">
          {/* LEFT: Now Playing Info */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => currentTrack && setActiveView('lyrics')}
              className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-white/[0.06] shadow-lg transition-transform hover:scale-[1.03]"
              title={currentTrack ? 'Open Spicy Lyrics' : 'No track playing'}
            >
              {artUrl ? (
                <img
                  src={artUrl}
                  alt={currentTrack?.title || 'Artwork'}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-white/30">
                  <Music className="h-6 w-6" />
                </div>
              )}
              {isPlaying && (
                <div
                  className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/25"
                  style={{
                    boxShadow:
                      'inset 0 0 18px color-mix(in srgb, var(--aether-accent) 35%, transparent)',
                  }}
                />
              )}
            </button>

            <div className="min-w-0 flex-1">
              {currentTrack ? (
                <>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveView('lyrics')}
                      className="truncate text-[13.5px] font-semibold text-white hover:underline text-left"
                    >
                      {currentTrack.title}
                    </button>
                    {sourceBadge}
                  </div>
                  <div className="truncate text-xs text-white/60">
                    {currentTrack.artist}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10.5px] text-white/45">
                    {releaseLabel && (
                      <span
                        title={`Released ${releaseLabel}`}
                        className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/[0.09] px-1.5 py-0.5 text-[10px] font-medium text-white/75"
                      >
                        <Calendar className="h-2.5 w-2.5 text-[var(--aether-secondary)]" />
                        {releaseLabel}
                      </span>
                    )}
                    {loopy?.loop_enabled && (
                      <span className="inline-flex items-center rounded-full bg-violet-500/25 border border-violet-400/40 px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-200">
                        Loopy ON
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-xs text-white/45">
                  <div className="font-medium text-white/65">Ready to play</div>
                  <div>Pick a song or paste a Spotify URL</div>
                </div>
              )}
            </div>

            {currentTrack && (
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void toggleFavorite(currentTrack)}
                  title={isFav ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-all hover:bg-white/10 ${
                    isFav ? 'text-rose-400' : 'text-white/55 hover:text-white'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${isFav ? 'fill-rose-400' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setSwapSourceTrack(currentTrack)}
                  title="Swap Audio Source (Pick another YouTube Music stream)"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-white/55 transition-all hover:bg-white/10 hover:text-white"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* CENTER: Transport Controls + Loopy Seekbar */}
          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleShuffle}
                title="Shuffle"
                className={`flex h-7 w-7 items-center justify-center rounded-full transition-all hover:bg-white/10 ${
                  shuffle ? 'text-[var(--aether-secondary)]' : 'text-white/55 hover:text-white'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => void prevTrack()}
                disabled={!currentTrack}
                title="Previous Track"
                className="flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition-all hover:bg-white/10 hover:text-white disabled:opacity-35"
              >
                <SkipBack className="h-4 w-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => void togglePlay()}
                disabled={!currentTrack}
                title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                className="accent-glow-btn flex h-10 w-10 items-center justify-center rounded-full text-white disabled:opacity-40"
              >
                {isLoadingStream ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void nextTrack()}
                disabled={!currentTrack}
                title="Next Track"
                className="flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition-all hover:bg-white/10 hover:text-white disabled:opacity-35"
              >
                <SkipForward className="h-4 w-4 fill-current" />
              </button>

              <button
                type="button"
                onClick={cycleRepeatMode}
                title={`Repeat: ${repeatMode}`}
                className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-all hover:bg-white/10 ${
                  repeatMode !== 'off'
                    ? 'text-[var(--aether-secondary)]'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="h-3.5 w-3.5" />
                ) : (
                  <Repeat className="h-3.5 w-3.5" />
                )}
                {repeatMode !== 'off' && (
                  <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-[var(--aether-secondary)]" />
                )}
              </button>

              {currentTrack && (
                <button
                  type="button"
                  onClick={() => setLoopyExpanded((v) => !v)}
                  title="Toggle Loopy Loop A-B Bar"
                  className={`ml-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-all ${
                    loopyExpanded || loopy?.loop_enabled
                      ? 'border-violet-400/40 bg-violet-500/20 text-violet-200'
                      : 'border-white/10 bg-white/[0.04] text-white/50 hover:text-white'
                  }`}
                >
                  Loopy
                </button>
              )}
            </div>

            <LoopySeekbar showLoopyControls={loopyExpanded} compact />
          </div>

          {/* RIGHT: Utilities & Volume */}
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() =>
                setActiveView(activeView === 'lyrics' ? 'home' : 'lyrics')
              }
              title="Spicy Lyrics (L)"
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-all hover:bg-white/10 ${
                activeView === 'lyrics'
                  ? 'bg-white/15 text-[var(--aether-secondary)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <Mic2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setQueueOpen(!queueOpen)}
              title="Up Next Queue"
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-all hover:bg-white/10 ${
                queueOpen
                  ? 'bg-white/15 text-[var(--aether-secondary)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <ListMusic className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setEqOpen(true)}
              title="10-Band Parametric Equalizer"
              className={`relative flex h-8 w-8 items-center justify-center rounded-full transition-all hover:bg-white/10 ${
                eqEnabled
                  ? 'text-[var(--aether-secondary)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <Sliders className="h-4 w-4" />
              {eqEnabled && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--aether-secondary)] shadow-[0_0_8px_var(--aether-secondary)]" />
              )}
            </button>

            {/* Playback Speed Control */}
            <div ref={speedWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setSpeedOpen((v) => !v);
                  setSleepOpen(false);
                }}
                title={`Playback Speed (${playbackRate.toFixed(2).replace(/\.?0+$/, '')}x${!preservesPitch ? ' · Tape Pitch' : ''})`}
                className={`flex h-8 items-center gap-1 rounded-full px-2 transition-all hover:bg-white/10 ${
                  playbackRate !== 1 || !preservesPitch
                    ? 'border border-[var(--aether-secondary)]/40 bg-[var(--aether-secondary)]/15 text-[var(--aether-secondary)]'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <Gauge className="h-3.5 w-3.5" />
                <span className="font-mono text-[10.5px] font-bold tabular-nums">
                  {playbackRate === 1
                    ? '1x'
                    : `${playbackRate.toFixed(2).replace(/0$/, '')}x`}
                </span>
              </button>

              {speedOpen && (
                <div className="glass-modal absolute bottom-11 right-0 z-50 w-64 rounded-2xl bg-[#0d101f]/95 p-3.5 text-xs space-y-3 shadow-2xl animate-fade-up">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Gauge className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                      <span className="text-[11px] font-bold uppercase tracking-wider text-white/75">
                        Playback Speed
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[11px] font-bold text-white tabular-nums">
                        {playbackRate.toFixed(2)}x
                      </span>
                      {(playbackRate !== 1 || !preservesPitch) && (
                        <button
                          type="button"
                          onClick={resetPlaybackSpeed}
                          title="Reset to 1.0x"
                          className="rounded-full p-1 text-white/55 hover:bg-white/10 hover:text-white transition-colors"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Fine Speed Slider */}
                  <div className="space-y-1">
                    <input
                      type="range"
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={playbackRate}
                      onChange={(e) => setPlaybackRate(parseFloat(e.target.value))}
                      aria-label="Playback speed"
                      className="glass-range w-full"
                    />
                    <div className="flex justify-between font-mono text-[9.5px] text-white/35">
                      <span>0.5x</span>
                      <span>1.0x</span>
                      <span>1.5x</span>
                      <span>2.0x</span>
                    </div>
                  </div>

                  {/* Quick Speed Presets */}
                  <div className="grid grid-cols-4 gap-1.5">
                    {[0.5, 0.75, 0.85, 1.0, 1.15, 1.25, 1.5, 2.0].map((preset) => {
                      const active = Math.abs(playbackRate - preset) < 0.01;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setPlaybackRate(preset)}
                          className={`rounded-xl py-1.5 font-mono text-[11px] font-semibold transition-all ${
                            active
                              ? 'bg-white text-black shadow-md'
                              : 'bg-white/[0.06] text-white/75 hover:bg-white/15 hover:text-white'
                          }`}
                        >
                          {preset === 1 ? '1.0x' : `${preset}x`}
                        </button>
                      );
                    })}
                  </div>

                  {/* Preserve Pitch Toggle (Tempo Only vs Slowed/Nightcore Pitch) */}
                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-white">
                        Preserve Pitch
                      </div>
                      <div className="text-[10px] text-white/45">
                        {preservesPitch
                          ? 'Natural voice pitch (tempo only)'
                          : 'Slowed / Nightcore tape pitch'}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={preservesPitch}
                      onClick={() => setPreservesPitch(!preservesPitch)}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        preservesPitch
                          ? 'bg-[var(--aether-secondary)]'
                          : 'bg-white/20'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                          preservesPitch ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Sleep Timer */}
            <div ref={sleepWrapRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setSleepOpen((v) => !v);
                  setSpeedOpen(false);
                }}
                title="Sleep Timer"
                className={`flex h-8 items-center gap-1 rounded-full px-2 transition-all hover:bg-white/10 ${
                  sleepTimerEndsAt
                    ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/35'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                {sleepRemaining && (
                  <span className="font-mono text-[10px] font-semibold">
                    {sleepRemaining}
                  </span>
                )}
              </button>

              {sleepOpen && (
                <div className="glass-modal absolute bottom-11 right-0 z-50 w-44 rounded-2xl p-2 text-xs animate-fade-up">
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-white/45">
                    Sleep Timer
                  </div>
                  {[null, 15, 30, 45, 60, 90].map((mins) => (
                    <button
                      key={String(mins)}
                      type="button"
                      onClick={() => {
                        setSleepTimer(mins);
                        setSleepOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                    >
                      <span>{mins === null ? 'Turn Off' : `${mins} minutes`}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void toggleMiniplayer()}
              title="Floating Lyric Miniplayer (Always-on-Top PiP)"
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-all hover:bg-white/10 ${
                miniplayerOpen
                  ? 'bg-white/15 text-[var(--aether-secondary)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <PictureInPicture2 className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setCinemaOpen(true)}
              disabled={!currentTrack}
              title="Cinema Mode (C)"
              className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 transition-all hover:bg-white/10 hover:text-white disabled:opacity-35"
            >
              <Clapperboard className="h-4 w-4" />
            </button>

            {/* Volume Control */}
            <div className="ml-1 flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                title={muted ? 'Unmute (M)' : 'Mute (M)'}
                className="flex h-7 w-7 items-center justify-center rounded-full text-white/65 hover:bg-white/10 hover:text-white transition-colors"
              >
                <VolumeIcon className="h-4 w-4" />
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                onChange={(e) => setVolume(parseFloat(e.target.value))}
                aria-label="Volume"
                className="glass-range w-20"
              />
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};
