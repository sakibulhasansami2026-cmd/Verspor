import { Pause, Play, SkipForward, Volume2 } from 'lucide-react';
import { formatDuration, formatOutputRoute } from '../core/libraryEngine';
import type { DacDeviceProfile, DspSettings, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';

interface MiniPlayerProps {
  track: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  dac: DacDeviceProfile;
  dsp: DspSettings;
  accentColor: string;
  accentInkColor: string;
  onOpenNowPlaying: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onOpenDac: () => void;
}

export function MiniPlayer({
  track,
  isPlaying,
  currentTimeSec,
  dac,
  dsp,
  accentColor,
  accentInkColor,
  onOpenNowPlaying,
  onTogglePlay,
  onNext,
  onOpenDac,
}: MiniPlayerProps) {
  if (!track) return null;

  const progressPct = track.durationSec > 0 ? Math.min(100, (currentTimeSec / track.durationSec) * 100) : 0;

  return (
    <aside
      aria-label="Mini player"
      className="vesper-glass hidden md:block fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-5xl -translate-x-1/2 overflow-hidden rounded-2xl"
    >
      {/* Top progress hairline */}
      <div className="h-0.5 w-full bg-slate-200 dark:bg-white/[0.08]">
        <div
          className="h-full transition-all duration-300"
          style={{ width: `${progressPct}%`, backgroundColor: accentColor }}
        />
      </div>

      <div className="flex items-center justify-between gap-4 px-4 py-2.5">
        <button
          type="button"
          onClick={onOpenNowPlaying}
          className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2"
        >
          <AlbumCover
            artUrl={track.artUrl}
            title={track.album}
            dominantColor={track.dominantColor}
            size="sm"
            className="h-11 w-11 shrink-0 rounded-xl"
          />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">{track.title}</div>
            <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
              {track.artist} · <span className="font-mono">{formatOutputRoute(track, dac, dsp)}</span>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 mr-2">
            {formatDuration(currentTimeSec)} / {formatDuration(track.durationSec)}
          </span>

          <button
            type="button"
            onClick={onOpenDac}
            aria-label={`DAC volume step ${dac.volumeStep} of 100`}
            className="hidden lg:inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-100/80 dark:bg-white/[0.05] px-3 font-mono text-xs tabular-nums text-slate-800 dark:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.1]"
          >
            <Volume2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
            <span>{dac.volumeStep}/100</span>
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            style={{ backgroundColor: accentColor, color: accentInkColor }}
            className="flex h-10 w-10 items-center justify-center rounded-xl transition-opacity hover:opacity-90"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Skip to next track"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors"
          >
            <SkipForward className="h-4 w-4 fill-current" aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}
