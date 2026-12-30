import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  AudioWaveform,
  Calendar,
  Cpu,
  Disc3,
  Gauge,
  ListMusic,
  Mic2,
  Music2,
  Play,
  Radio,
  Sliders,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { formatTime, formatReleaseDate, getThumbnailUrl } from '../lib/format';
import { usePlayerStore } from '../store/playerStore';
import type { StreamResolution } from '../types/aether';

const FX_LABELS: Record<string, string> = {
  none: 'Off',
  '8d': '8D Spatial',
  underwater: 'Underwater',
  underwater_wave: 'Underwater Wave',
  lofi: 'Lo-Fi Radio',
  telephone: 'Telephone',
  echo: 'Echo Hall',
  chorus: 'Chorus',
  reverb: 'Concert Reverb',
};

function formatSourceLabel(source: string): string {
  if (source === 'spotify') return 'Spotify';
  if (source === 'ytm') return 'YouTube Music';
  if (source === 'local') return 'Local';
  return source.toUpperCase();
}

function formatCodecLabel(mime?: string | null): string {
  if (!mime) return 'Auto';
  const lower = mime.toLowerCase();
  if (lower.includes('opus')) return 'Opus · WebM';
  if (lower.includes('mp4a') || lower.includes('aac') || lower.includes('m4a')) return 'AAC · MP4';
  if (lower.includes('flac')) return 'FLAC · Lossless';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'MP3';
  if (lower.includes('ogg')) return 'Vorbis · OGG';
  if (lower.includes('wav')) return 'PCM · WAV';
  return mime.split(';')[0] || mime;
}

export type RightPanelTab = 'queue' | 'lyrics' | 'details';

interface RightPanelProps {
  open: boolean;
  tab: RightPanelTab;
  onTabChange: (tab: RightPanelTab) => void;
  onClose: () => void;
}

export const RightPanel: React.FC<RightPanelProps> = ({
  open,
  tab,
  onTabChange,
  onClose,
}) => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const lyrics = usePlayerStore((s) => s.lyrics);
  const lyricsLoading = usePlayerStore((s) => s.lyricsLoading);
  const proxyPort = usePlayerStore((s) => s.appInfo?.proxy_port);
  const eqEnabled = usePlayerStore((s) => s.eqEnabled);
  const eqPreset = usePlayerStore((s) => s.eqPreset);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const preservesPitch = usePlayerStore((s) => s.preservesPitch);
  const lastStreamResolution = usePlayerStore(
    (s) => (s as unknown as { lastStreamResolution?: StreamResolution | null }).lastStreamResolution ?? null
  );
  const storeAudioFx = usePlayerStore(
    (s) => (s as unknown as { audioFx?: string }).audioFx
  );

  const playTrack = usePlayerStore((s) => s.playTrack);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const setSwapSourceTrack = usePlayerStore((s) => s.setSwapSourceTrack);
  const seekTo = usePlayerStore((s) => s.seekTo);

  const [lyricOffsetMs, setLyricOffsetMs] = useState(0);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const syncedLines = lyrics?.lines ?? [];
  const isSynced = lyrics?.sync_type === 'word' || lyrics?.sync_type === 'line';
  const activeLineIdx = React.useMemo(() => {
    if (!isSynced || syncedLines.length === 0) return -1;
    const t = positionMs + lyricOffsetMs;
    let idx = -1;
    for (let i = 0; i < syncedLines.length; i++) {
      if ((syncedLines[i].start_ms ?? 0) <= t) idx = i;
      else break;
    }
    return idx;
  }, [isSynced, syncedLines, positionMs, lyricOffsetMs]);

  useEffect(() => {
    if (tab === 'lyrics' && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLineIdx, tab]);

  if (!open) return null;

  const artUrl = getThumbnailUrl(currentTrack?.artwork_url, proxyPort, 'card');
  const upNext = queue.slice(queueIndex + 1);

  return (
    <aside className="glass-panel flex w-80 shrink-0 flex-col rounded-2xl overflow-hidden select-none">
      {/* Header Tabs: Queue | Lyrics | Details + Close */}
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2 border-b border-white/[0.07]">
        <div className="flex items-center gap-1 rounded-full bg-white/[0.05] p-0.5">
          {(
            [
              ['queue', 'Queue'],
              ['lyrics', 'Lyrics'],
              ['details', 'Details'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors ${
                tab === id
                  ? 'bg-white/[0.16] text-white'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close panel"
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white transition-colors"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Tab Body */}
      <div className="aether-scroll flex-1 overflow-y-auto p-3">
        {tab === 'queue' && (
          <div className="space-y-4">
            {currentTrack && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-white/45 px-1">
                  Now Playing
                </div>
                <div className="flex items-center gap-2.5 rounded-xl bg-white/[0.08] p-2">
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/10">
                    {artUrl ? (
                      <img src={artUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-white/40">
                        <Music2 className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-[var(--aether-accent)]">
                      {currentTrack.title}
                    </div>
                    <div className="truncate text-[11px] text-white/60">
                      {currentTrack.artist}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-white/45 px-1">
                Up Next ({upNext.length})
              </div>
              {upNext.length === 0 ? (
                <div className="py-8 text-center text-xs text-white/45">
                  Queue is empty
                </div>
              ) : (
                <div className="space-y-1">
                  {upNext.map((tr, i) => {
                    const realIdx = queueIndex + 1 + i;
                    const tArt = getThumbnailUrl(tr.artwork_url, proxyPort, 'card');
                    return (
                      <div
                        key={`${tr.id}-${realIdx}`}
                        className="group flex items-center gap-2.5 rounded-xl px-2 py-1.5 hover:bg-white/[0.07] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => void playTrack(tr, queue, realIdx)}
                          className="flex flex-1 min-w-0 items-center gap-2.5 text-left"
                        >
                          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-white/10">
                            {tArt ? (
                              <img src={tArt} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-white/40">
                                <Play className="h-3.5 w-3.5" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-white/90">
                              {tr.title}
                            </div>
                            <div className="truncate text-[11px] text-white/50">
                              {tr.artist}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromQueue(realIdx)}
                          title="Remove from queue"
                          className="opacity-0 group-hover:opacity-100 flex h-6 w-6 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-rose-300 transition-all"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'lyrics' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] text-white/55 px-1">
              <span>
                {isSynced ? 'Synced' : lyrics ? 'Unsynced' : 'No lyrics'}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLyricOffsetMs((v) => v - 100)}
                  className="rounded px-1.5 py-0.5 hover:bg-white/10 text-white/75"
                >
                  -100
                </button>
                <span className="min-w-[44px] text-center text-white/80">
                  {lyricOffsetMs >= 0 ? `+${lyricOffsetMs}` : lyricOffsetMs}ms
                </span>
                <button
                  type="button"
                  onClick={() => setLyricOffsetMs((v) => v + 100)}
                  className="rounded px-1.5 py-0.5 hover:bg-white/10 text-white/75"
                >
                  +100
                </button>
              </div>
            </div>

            {lyricsLoading ? (
              <div className="py-12 text-center text-xs text-white/50">
                Loading lyrics...
              </div>
            ) : syncedLines.length === 0 ? (
              <div className="py-12 text-center text-xs text-white/45 space-y-2">
                <Mic2 className="h-6 w-6 mx-auto text-white/30" />
                <div>Play a song to see live synced lyrics here.</div>
              </div>
            ) : (
              <div className="space-y-2.5 py-2">
                {syncedLines.map((line, i) => {
                  const active = i === activeLineIdx;
                  const past = activeLineIdx >= 0 && i < activeLineIdx;
                  return (
                    <button
                      key={i}
                      ref={active ? activeLineRef : undefined}
                      type="button"
                      onClick={() => {
                        if (typeof line.start_ms === 'number') {
                          seekTo(line.start_ms);
                        }
                      }}
                      className={`block w-full text-left text-[15px] leading-relaxed font-semibold transition-all duration-200 ${
                        active
                          ? 'text-white scale-[1.02] origin-left'
                          : past
                          ? 'text-white/35 hover:text-white/65'
                          : 'text-white/55 hover:text-white/85'
                      }`}
                    >
                      {line.text || '♪'}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'details' && (() => {
          const engineWithTelemetry = audioEngine as unknown as {
            getAudioTelemetry?: () => {
              sampleRate: number;
              activeFx: string;
              eqEnabled: boolean;
              autoPreamp: boolean;
              normalization: string;
              playbackRate: number;
              preservesPitch: boolean;
            };
            getAudioFx?: () => string;
            getNormalization?: () => string;
          };
          const telemetry = engineWithTelemetry.getAudioTelemetry?.();
          const sampleRateHz = telemetry?.sampleRate ?? 48000;
          const activeFxKey = telemetry?.activeFx ?? storeAudioFx ?? engineWithTelemetry.getAudioFx?.() ?? 'none';
          const normMode = telemetry?.normalization ?? engineWithTelemetry.getNormalization?.() ?? 'off';
          const autoPreamp = telemetry?.autoPreamp ?? false;
          const matchedVideoId = lastStreamResolution?.ytm_video_id || currentTrack?.ytm_video_id || null;
          const matchedTitle = lastStreamResolution?.matched_title || null;
          const matchedArtist = lastStreamResolution?.matched_artist || null;
          const sourceLabel = currentTrack ? formatSourceLabel(currentTrack.source) : '';
          const releaseFormatted = currentTrack?.release_date
            ? formatReleaseDate(currentTrack.release_date)
            : '';

          return (
            <div className="space-y-3.5">
              {!currentTrack ? (
                <div className="py-12 text-center text-xs text-white/45 space-y-2">
                  <Disc3 className="h-6 w-6 mx-auto text-white/30" />
                  <div>Play a track to inspect metadata & audio telemetry.</div>
                </div>
              ) : (
                <>
                  {/* Full-width Album Artwork Card */}
                  <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] overflow-hidden shadow-xl">
                    <div className="relative w-full aspect-square bg-white/[0.05]">
                      {artUrl ? (
                        <img
                          src={artUrl}
                          alt={currentTrack.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/30">
                          <Music2 className="h-12 w-12" />
                        </div>
                      )}
                      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                        <span className="rounded-full border border-white/15 bg-black/55 backdrop-blur-md px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90">
                          {sourceLabel}
                        </span>
                        {currentTrack.is_explicit && (
                          <span className="rounded border border-white/20 bg-black/60 px-1.5 py-0.5 text-[9px] font-extrabold text-white/80">
                            E
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-3.5 space-y-2.5">
                      <div className="space-y-0.5">
                        <h3 className="text-[15px] font-bold text-white leading-snug line-clamp-2">
                          {currentTrack.title}
                        </h3>
                        <p className="text-xs font-medium text-white/65 truncate">
                          {currentTrack.artist}
                        </p>
                      </div>

                      <div className="space-y-1.5 pt-1 border-t border-white/[0.07] text-[11.5px]">
                        {currentTrack.album && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-white/45 flex items-center gap-1.5 shrink-0">
                              <Disc3 className="h-3.5 w-3.5" /> Album
                            </span>
                            <span className="truncate text-white/85 font-medium text-right">
                              {currentTrack.album}
                            </span>
                          </div>
                        )}
                        {releaseFormatted && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-white/45 flex items-center gap-1.5 shrink-0">
                              <Calendar className="h-3.5 w-3.5" /> Released
                            </span>
                            <span className="text-white/85 font-medium">
                              {releaseFormatted}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-white/45 flex items-center gap-1.5 shrink-0">
                            <ListMusic className="h-3.5 w-3.5" /> Duration
                          </span>
                          <span className="text-white/85 font-medium tabular-nums">
                            {formatTime(currentTrack.duration_ms)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Audio & DSP Telemetry Card */}
                  <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-white/55">
                        <Activity className="h-3.5 w-3.5 text-[var(--aether-secondary)]" />
                        <span>Audio & DSP Telemetry</span>
                      </div>
                      <span className="rounded-full bg-[var(--aether-accent)]/20 border border-[var(--aether-accent)]/35 px-2 py-0.5 text-[10px] font-bold text-[var(--aether-accent)]">
                        {sourceLabel}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-[11.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <AudioWaveform className="h-3.5 w-3.5" /> Codec / Stream
                        </span>
                        <span className="truncate text-white/85 font-medium max-w-[145px]" title={lastStreamResolution?.mime_type || undefined}>
                          {formatCodecLabel(lastStreamResolution?.mime_type)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Cpu className="h-3.5 w-3.5" /> Sample Rate
                        </span>
                        <span className="text-white/85 font-medium tabular-nums">
                          {sampleRateHz > 0 ? `${(sampleRateHz / 1000).toFixed(1)} kHz` : '48.0 kHz'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5" /> DSP FX
                        </span>
                        <span className={`font-semibold ${activeFxKey !== 'none' ? 'text-[var(--aether-secondary)]' : 'text-white/70'}`}>
                          {FX_LABELS[activeFxKey] ?? activeFxKey}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Sliders className="h-3.5 w-3.5" /> Equalizer
                        </span>
                        <span className="truncate text-white/85 font-medium max-w-[145px]">
                          {eqEnabled ? `${eqPreset}${autoPreamp ? ' · Auto' : ''}` : 'Off'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Volume2 className="h-3.5 w-3.5" /> Normalization
                        </span>
                        <span className="capitalize text-white/85 font-medium">
                          {normMode}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-white/45 flex items-center gap-1.5">
                          <Gauge className="h-3.5 w-3.5" /> Speed
                        </span>
                        <span className="text-white/85 font-medium tabular-nums">
                          {playbackRate.toFixed(2)}×{!preservesPitch ? ' · Varispeed' : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Matched Audio Source Card */}
                  <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-3.5 space-y-3">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-white/55">
                      <Radio className="h-3.5 w-3.5 text-[var(--aether-accent)]" />
                      <span>Matched Audio Source</span>
                    </div>

                    {currentTrack.source === 'local' ? (
                      <div className="text-[11.5px] text-white/65 leading-relaxed">
                        Streaming directly from your local audio library.
                      </div>
                    ) : (
                      <div className="space-y-1.5 text-[11.5px]">
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-white/90">
                            {matchedTitle || currentTrack.title}
                          </div>
                          <div className="truncate text-[11px] text-white/55">
                            {matchedArtist || currentTrack.artist}
                          </div>
                        </div>
                        {matchedVideoId && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                            <span className="text-white/45">YouTube ID</span>
                            <code className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10.5px] text-white/80">
                              {matchedVideoId}
                            </code>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setSwapSourceTrack(currentTrack)}
                      className="glass-pill flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white hover:bg-white/[0.14] transition-colors"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      Swap Audio Source
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </div>
    </aside>
  );
};
