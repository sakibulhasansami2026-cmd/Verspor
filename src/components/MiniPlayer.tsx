import { memo, type CSSProperties } from 'react';
import { Pause, Play, SkipForward, Volume2 } from 'lucide-react';
import { formatDuration, formatOutputRoute } from '../core/libraryEngine';
import type { AppStyle, DacDeviceProfile, DspSettings, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';
import { UsbHqBadge } from './UsbHqBadge';

interface MiniPlayerProps {
  track: Track | null;
  appStyle: AppStyle;
  isPlaying: boolean;
  currentTimeSec: number;
  dac: DacDeviceProfile;
  dsp: DspSettings;
  accentColor: string;
  accentInkColor: string;
  usbDacConnected?: boolean;
  minimalUi?: boolean;
  onOpenNowPlaying: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onOpenDac: () => void;
}

export const MiniPlayer = memo(function MiniPlayer({
  track,
  appStyle,
  isPlaying,
  currentTimeSec,
  dac,
  dsp,
  accentColor,
  accentInkColor,
  usbDacConnected = false,
  minimalUi = false,
  onOpenNowPlaying,
  onTogglePlay,
  onNext,
  onOpenDac,
}: MiniPlayerProps) {
  if (!track) return null;

  const progressPct = track.durationSec > 0 ? Math.min(100, (currentTimeSec / track.durationSec) * 100) : 0;
  const isMaterial = appStyle === 'material';
  const isWarmTube = appStyle === 'warm-tube';
  const isObsidian = appStyle === 'obsidian-studio';
  const isNordic = appStyle === 'nordic-paper';
  const isMatcha = appStyle === 'midnight-matcha';
  const isWalkman = appStyle === 'walkman-retro';
  const isGlassTheme = appStyle === 'mornye' || isMatcha;

  const containerClass = isMaterial
    ? 'fixed bottom-[calc(74px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-2.5 right-2.5 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden rounded-[22px] border border-[var(--mat-border-strong)] bg-[var(--mat-card)] shadow-lg'
    : isWarmTube
    ? 'fixed bottom-[calc(68px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-0 right-0 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden border-t md:border md:rounded-[18px] border-[var(--theme-border-strong)] bg-[var(--theme-surface)] shadow-xl'
    : isObsidian
    ? 'fixed bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-0 right-0 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden border-t md:border md:rounded-lg border-[var(--theme-border)] bg-[var(--theme-surface)]'
    : isNordic
    ? 'fixed bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-0 right-0 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden border-t md:border md:rounded-xl border-[var(--theme-border)] bg-[var(--theme-surface)]'
    : isWalkman
    ? 'fixed bottom-[calc(66px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-0 right-0 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden border-t-2 md:border-2 md:rounded-lg border-[var(--theme-border)] bg-[var(--theme-surface)] shadow-lg'
    : isMatcha
    ? 'vesper-glass vesper-glass-floating fixed bottom-[calc(74px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-3 right-3 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 rounded-[28px]'
    : 'vesper-glass vesper-glass-floating fixed bottom-[calc(74px+env(safe-area-inset-bottom,0px))] md:bottom-4 left-3 right-3 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 rounded-full';

  const artShapeClass =
    isObsidian || isWalkman
      ? 'rounded-md'
      : isNordic
      ? 'rounded-lg'
      : isMaterial
      ? 'rounded-2xl'
      : isWarmTube
      ? 'rounded-xl'
      : isMatcha
      ? 'rounded-2xl'
      : 'rounded-full';

  const playBtnShapeClass =
    isObsidian || isWalkman
      ? 'rounded-md border border-transparent'
      : isNordic
      ? 'rounded-lg'
      : isMaterial
      ? isPlaying
        ? 'rounded-full'
        : 'rounded-[14px]'
      : 'rounded-full';

  return (
    <aside aria-label="Mini player" className={containerClass}>
      <div className="relative z-10 overflow-hidden rounded-[inherit]">
        <div className={`flex items-center justify-between gap-2 md:gap-4 ${isGlassTheme ? 'px-2.5 md:px-3.5 py-1.5' : 'px-3 md:px-4 py-2'}`}>
        <button
          type="button"
          onClick={onOpenNowPlaying}
          className="flex min-w-0 flex-1 items-center gap-2.5 md:gap-3 text-left focus-visible:outline-2"
        >
          <AlbumCover
            artUrl={track.artUrl}
            title={track.album}
            dominantColor={track.dominantColor}
            size="sm"
            className={`h-10 w-10 shrink-0 shadow-md shadow-black/20 ring-1 ring-black/5 dark:ring-white/15 ${artShapeClass}`}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-xs md:text-sm font-semibold text-slate-900 dark:text-zinc-100">
              {track.title}
            </div>
            <div className="truncate text-[11px] md:text-xs text-slate-500 dark:text-zinc-400">
              {track.artist}
              {!minimalUi && (
                <span className="hidden md:inline font-mono">
                  {' '}· {formatOutputRoute(track, dac, dsp)}
                </span>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
          {!minimalUi && (
            <UsbHqBadge
              compact
              dac={dac}
              dsp={dsp}
              track={track}
              usbDacConnected={usbDacConnected}
              accentColor={accentColor}
              onClick={onOpenDac}
            />
          )}

          {!minimalUi && (
            <span
              className={`${
                isObsidian || isWalkman ? 'inline' : 'hidden sm:inline'
              } font-mono text-[11px] sm:text-xs tabular-nums text-slate-500 dark:text-zinc-400 mr-0.5 sm:mr-1`}
            >
              {formatDuration(currentTimeSec)}
              <span className="hidden sm:inline"> / {formatDuration(track.durationSec)}</span>
            </span>
          )}

          {usbDacConnected && !minimalUi && (
            <button
              type="button"
              onClick={onOpenDac}
              aria-label={`DAC volume step ${dac.volumeStep} of 100`}
              className={`hidden lg:inline-flex min-h-[36px] items-center gap-1.5 ${
                isObsidian || isWalkman ? 'rounded-md' : 'rounded-full'
              } px-3 font-mono text-xs tabular-nums text-slate-800 dark:text-zinc-100 ${
                isMaterial
                  ? 'border border-[var(--mat-border)] bg-[var(--mat-card-alt)] hover:opacity-90'
                  : 'border border-slate-200 dark:border-white/[0.1] bg-slate-100/80 dark:bg-white/[0.06] hover:bg-slate-200/70 dark:hover:bg-white/[0.12]'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
              <span>{dac.volumeStep}/100</span>
            </button>
          )}

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            style={
              isMaterial
                ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                : isGlassTheme
                ? undefined
                : {
                    backgroundColor: accentColor,
                    color: accentInkColor,
                    boxShadow: minimalUi ? undefined : `0 6px 16px -6px ${accentColor}aa`,
                  }
            }
            className={`vesper-press flex h-10 w-10 items-center justify-center ${playBtnShapeClass} hover:opacity-95 ${
              isMaterial
                ? 'border border-[var(--mat-border)]'
                : isGlassTheme
                ? 'text-slate-900 dark:text-white md:vesper-liquid-btn'
                : ''
            }`}
          >
            {isPlaying ? (
              <Pause className={`${isGlassTheme ? 'h-[20px] w-[20px]' : 'h-4 w-4'} fill-current`} aria-hidden="true" />
            ) : (
              <Play className={`${isGlassTheme ? 'h-[20px] w-[20px]' : 'h-4 w-4'} fill-current ml-0.5`} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Skip to next track"
            className={`flex h-9 w-9 md:h-10 md:w-10 items-center justify-center ${
              isObsidian || isWalkman
                ? 'rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface-alt)] text-slate-700 dark:text-zinc-100'
                : isGlassTheme
                ? 'rounded-full text-slate-900 dark:text-white md:vesper-liquid-btn hover:bg-black/5 dark:hover:bg-white/10'
                : 'rounded-full text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
            } transition-colors`}
          >
            <SkipForward className={`${isGlassTheme ? 'h-[19px] w-[19px]' : 'h-4 w-4'} fill-current`} aria-hidden="true" />
          </button>
        </div>
        </div>

        {/* Tucked bottom progress hairline inside the rounded capsule */}
        <div
          className={`${isGlassTheme ? 'mx-5 mb-0.5 h-[2px] rounded-full' : isMaterial ? 'h-[3px]' : 'h-[2px]'} bg-slate-900/[0.08] dark:bg-white/[0.10] overflow-hidden`}
        >
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${progressPct}%`,
              backgroundColor: accentColor,
              boxShadow: minimalUi ? undefined : `0 0 8px ${accentColor}aa`,
            }}
          />
        </div>
      </div>
    </aside>
  );
});
