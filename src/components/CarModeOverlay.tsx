import { useState } from 'react';
import {
  Car,
  Moon,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  Star,
  Sun,
  X,
} from 'lucide-react';
import { formatDuration, formatTrackSpec } from '../core/libraryEngine';
import type { DacDeviceProfile, DspSettings, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';

interface CarModeOverlayProps {
  open: boolean;
  track: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  abRepeat: { aSec: number | null; bSec: number | null };
  dac: DacDeviceProfile;
  dsp: DspSettings;
  accentColor: string;
  accentInkColor: string;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onRateTrack: (trackId: string, rating: number) => void;
  onSetAbPoint: (point: 'A' | 'B' | 'clear') => void;
  onClose: () => void;
}

export function CarModeOverlay({
  open,
  track,
  isPlaying,
  currentTimeSec,
  abRepeat,
  dac,
  dsp,
  accentColor,
  accentInkColor,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onRateTrack,
  onSetAbPoint,
  onClose,
}: CarModeOverlayProps) {
  const [amberNight, setAmberNight] = useState(false);
  const [showTotalDuration, setShowTotalDuration] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('vesper-show-total-duration') === '1';
    } catch {
      return false;
    }
  });
  const toggleShowTotalDuration = () => {
    setShowTotalDuration((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('vesper-show-total-duration', next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  if (!open) return null;

  const activeColor = amberNight ? '#f59e0b' : accentColor;
  const activeInk = amberNight ? '#090a0f' : accentInkColor;
  const isFavorite = (track?.rating ?? 0) >= 5;

  const abReady = abRepeat.aSec !== null && abRepeat.bSec !== null;
  const dur = Math.max(1, track?.durationSec ?? 1);
  const progressPct = Math.min(100, Math.max(0, (currentTimeSec / dur) * 100));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Car Driving Mode"
      data-testid="car-mode-overlay"
      data-amber-night={amberNight ? 'true' : 'false'}
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto px-4 py-5 sm:px-8 sm:py-7 text-white"
      style={{
        backgroundColor: amberNight ? '#040301' : '#06080f',
        backgroundImage: amberNight
          ? 'radial-gradient(circle at 50% 18%, rgba(245,158,11,0.14), transparent 65%)'
          : `radial-gradient(circle at 50% 18%, ${track?.dominantColor ?? activeColor}33, transparent 65%)`,
      }}
    >
      {/* Top Safe Driving Header */}
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
            style={{ backgroundColor: `${activeColor}28`, color: activeColor }}
          >
            <Car className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-bold tracking-tight" style={{ color: activeColor }}>
              Car Driving Mode
            </div>
            <div className="truncate font-mono text-[11px] text-zinc-400">
              {dsp.pureMode ? 'Pure Bit-Perfect' : 'HiBy DSP'} · {dac.name}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAmberNight((v) => !v)}
            aria-pressed={amberNight}
            data-testid="car-amber-night-toggle"
            className="inline-flex min-h-[48px] items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.06] px-3.5 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12]"
          >
            {amberNight ? (
              <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 text-amber-300" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{amberNight ? 'Standard HUD' : 'Amber Night'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Car Driving Mode"
            data-testid="car-mode-exit"
            className="inline-flex min-h-[48px] items-center gap-1.5 rounded-2xl border border-white/15 bg-white/[0.09] px-4 text-xs font-semibold text-white hover:bg-white/[0.16]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Exit</span>
          </button>
        </div>
      </div>

      {/* Center High-Contrast Track Stage */}
      {track ? (
        <div className="mx-auto my-auto flex w-full max-w-3xl flex-col items-center gap-6 py-4 text-center">
          <AlbumCover
            artUrl={track.artUrl}
            title={track.album}
            dominantColor={amberNight ? '#d97706' : track.dominantColor}
            size="lg"
            className="h-36 w-36 sm:h-48 sm:w-48 rounded-3xl shadow-2xl border border-white/15"
          />

          <div className="w-full space-y-2 overflow-hidden px-2">
            <h2
              className="truncate font-display text-3xl sm:text-4xl font-bold tracking-tight"
              style={{ color: amberNight ? '#fde68a' : '#ffffff' }}
            >
              {track.title}
            </h2>
            <p className="truncate text-base sm:text-lg text-zinc-300">
              {track.artist} · {track.album}
            </p>
            <p className="truncate font-mono text-xs tabular-nums text-zinc-400">
              {formatTrackSpec(track)}
            </p>
          </div>

          {/* Oversized Progress Bar & Time */}
          <div className="w-full space-y-2">
            <div className="relative h-3 w-full overflow-hidden rounded-full bg-white/15">
              {abRepeat.aSec !== null && (
                <div
                  aria-hidden="true"
                  className="absolute inset-y-0"
                  style={{
                    left: `${Math.min(100, (abRepeat.aSec / dur) * 100)}%`,
                    width: `${
                      abRepeat.bSec !== null
                        ? Math.max(2, ((abRepeat.bSec - abRepeat.aSec) / dur) * 100)
                        : 2
                    }%`,
                    backgroundColor: `${activeColor}70`,
                  }}
                />
              )}
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{ width: `${progressPct}%`, backgroundColor: activeColor }}
              />
            </div>

            <input
              aria-label="Car mode track seek"
              type="range"
              min={0}
              max={dur}
              step={1}
              value={Math.min(currentTimeSec, dur)}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="vesper-slider w-full h-9 cursor-pointer"
            />

            <div className="flex items-center justify-between font-mono text-sm tabular-nums text-zinc-300">
              <span>{formatDuration(currentTimeSec)}</span>
              <button
                type="button"
                onClick={toggleShowTotalDuration}
                aria-label={
                  showTotalDuration
                    ? `Total duration ${formatDuration(dur)}. Tap to show remaining time.`
                    : `Remaining time ${formatDuration(Math.max(0, dur - currentTimeSec))}. Tap to show total duration.`
                }
                title={showTotalDuration ? 'Tap for remaining time' : 'Tap for total duration'}
                className="cursor-pointer rounded px-1 -mr-1 text-right hover:text-white active:opacity-70"
              >
                {showTotalDuration
                  ? formatDuration(dur)
                  : `-${formatDuration(Math.max(0, dur - currentTimeSec))}`}
              </button>
            </div>
          </div>

          {/* Oversized Driving Touch Controls (>= 64px targets) */}
          <div className="flex w-full items-center justify-center gap-3 sm:gap-6">
            <button
              type="button"
              onClick={() => onRateTrack(track.id, isFavorite ? 0 : 5)}
              aria-label={isFavorite ? 'Remove favorite' : 'Mark favorite'}
              aria-pressed={isFavorite}
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06] text-zinc-200 hover:bg-white/[0.14]"
              style={isFavorite ? { color: activeColor, borderColor: activeColor } : undefined}
            >
              <Star className={`h-7 w-7 ${isFavorite ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous track"
              className="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-3xl border border-white/15 bg-white/[0.08] text-white hover:bg-white/[0.16] active:scale-95"
            >
              <SkipBack className="h-8 w-8 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              style={{ backgroundColor: activeColor, color: activeInk }}
              className="flex h-20 w-24 sm:h-24 sm:w-28 shrink-0 items-center justify-center rounded-3xl shadow-2xl transition-transform hover:opacity-95 active:scale-95"
            >
              {isPlaying ? (
                <Pause className="h-10 w-10 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-10 w-10 fill-current ml-1" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-3xl border border-white/15 bg-white/[0.08] text-white hover:bg-white/[0.16] active:scale-95"
            >
              <SkipForward className="h-8 w-8 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (abRepeat.aSec === null) onSetAbPoint('A');
                else if (abRepeat.bSec === null) onSetAbPoint('B');
                else onSetAbPoint('clear');
              }}
              aria-label={
                abReady ? 'Clear A-B loop' : abRepeat.aSec !== null ? 'Set loop point B' : 'Set loop point A'
              }
              className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border border-white/15 bg-white/[0.06] text-xs font-bold text-zinc-200 hover:bg-white/[0.14]"
              style={
                abRepeat.aSec !== null ? { color: activeColor, borderColor: activeColor } : undefined
              }
            >
              {abReady ? (
                <RotateCcw className="h-6 w-6" aria-hidden="true" />
              ) : (
                <Repeat className="h-6 w-6" aria-hidden="true" />
              )}
              <span className="mt-0.5 font-mono text-[10px]">
                {abReady ? 'CLR' : abRepeat.aSec !== null ? 'SET B' : 'SET A'}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="my-auto text-center text-zinc-400">
          Select a track to start Car Driving Mode.
        </div>
      )}

      <div className="mx-auto w-full max-w-3xl text-center text-[11px] text-zinc-500">
        Tap Play, Prev, Next, or Exit · High-contrast distraction-free HUD
      </div>
    </div>
  );
}
