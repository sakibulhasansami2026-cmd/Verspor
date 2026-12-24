import { memo } from 'react';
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
  dockCollapsed?: boolean;
  liveLyricLine?: string | null;
  showLiveLyric?: boolean;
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
  dockCollapsed = false,
  liveLyricLine = null,
  showLiveLyric = true,
  onOpenNowPlaying,
  onTogglePlay,
  onNext,
  onOpenDac,
}: MiniPlayerProps) {
  if (!track) return null;
  const showingLiveLyric = Boolean(isPlaying && showLiveLyric && liveLyricLine);

  const progressPct = track.durationSec > 0 ? Math.min(100, (currentTimeSec / track.durationSec) * 100) : 0;
  const isMaterial = appStyle === 'material';
  const isWarmTube = appStyle === 'warm-tube';
  const isObsidian = appStyle === 'obsidian-studio';
  const isNordic = appStyle === 'nordic-paper';
  const isMatcha = appStyle === 'midnight-matcha';
  const isWalkman = appStyle === 'walkman-retro';

  const isGlass = !isMaterial && !isWarmTube && !isObsidian && !isNordic && !isWalkman;

  const glassShiftClass = dockCollapsed ? 'translate-y-[8px]' : 'translate-y-0';

  const containerClass = isMaterial
    ? 'fixed bottom-[calc(76px+env(safe-area-inset-bottom,0px))] left-2.5 right-2.5 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden rounded-[22px] border border-[var(--mat-border-strong)] bg-[var(--mat-card)] shadow-lg'
    : isWarmTube
    ? 'fixed bottom-[calc(70px+env(safe-area-inset-bottom,0px))] left-0 right-0 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden border-t md:border md:rounded-[18px] border-[var(--theme-border-strong)] bg-[var(--theme-surface)] shadow-xl'
    : isObsidian
    ? 'fixed bottom-[calc(68px+env(safe-area-inset-bottom,0px))] left-0 right-0 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden border-t md:border md:rounded-lg border-[var(--theme-border)] bg-[var(--theme-surface)]'
    : isNordic
    ? 'fixed bottom-[calc(68px+env(safe-area-inset-bottom,0px))] left-0 right-0 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden border-t md:border md:rounded-xl border-[var(--theme-border)] bg-[var(--theme-surface)]'
    : isWalkman
    ? 'fixed bottom-[calc(68px+env(safe-area-inset-bottom,0px))] left-0 right-0 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-4xl md:-translate-x-1/2 overflow-hidden border-t-2 md:border-2 md:rounded-lg border-[var(--theme-border)] bg-[var(--theme-surface)] shadow-lg'
    : isMatcha
    ? `vesper-glass vesper-glass-floating vesper-glass-dock vesper-miniplayer-dock fixed bottom-[calc(78px+env(safe-area-inset-bottom,0px))] left-4 right-4 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-[440px] md:-translate-x-1/2 ${glassShiftClass} overflow-hidden rounded-full transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform`
    : `vesper-glass vesper-glass-floating vesper-glass-dock vesper-miniplayer-dock fixed bottom-[calc(78px+env(safe-area-inset-bottom,0px))] left-4 right-4 md:left-1/2 md:right-auto z-30 md:w-[calc(100%-2rem)] md:max-w-[440px] md:-translate-x-1/2 ${glassShiftClass} overflow-hidden rounded-full transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform`;

  const artShapeClass =
    isObsidian || isWalkman
      ? 'rounded-md'
      : isNordic
      ? 'rounded-lg'
      : isMaterial
      ? 'rounded-2xl'
      : isWarmTube
      ? 'rounded-xl'
      : 'rounded-[11px]';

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
      {isGlass && (
        <div aria-hidden="true" className="vesper-miniplayer-scrim pointer-events-none absolute inset-0 z-0" />
      )}
      <div
        className={`relative z-10 flex items-center justify-between gap-2 md:gap-3 ${
          isGlass ? 'pl-2.5 pr-2 md:pl-3 md:pr-2.5 py-[7px]' : 'px-3 md:px-4 py-2.5'
        }`}
      >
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
            className={`${isGlass ? 'h-10 w-10' : 'h-11 w-11'} shrink-0 shadow-sm shadow-black/35 ring-1 ring-white/20 ${
              isGlass ? 'rounded-[10px]' : artShapeClass
            }`}
          />
          <div className="min-w-0 flex-1">
            <div
              className={`truncate font-display ${
                isGlass
                  ? 'text-[13.5px] leading-tight tracking-[-0.01em] text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.58)]'
                  : 'text-xs md:text-sm text-slate-900 dark:text-zinc-100'
              } font-semibold`}
            >
              {track.title}
            </div>
            <div
              className={`truncate ${
                isGlass
                  ? 'mt-[1px] text-[11.5px] leading-tight text-white/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.52)]'
                  : 'text-[11px] md:text-xs text-slate-500 dark:text-zinc-400'
              }`}
            >
              {showingLiveLyric ? (
                <span className={isGlass ? 'text-white/95 font-medium' : 'font-medium text-slate-700 dark:text-zinc-200'}>
                  ♪ {liveLyricLine}
                </span>
              ) : (
                <>
                  {track.artist}
                  {!minimalUi && (
                    <span className="hidden md:inline font-mono">
                      {' '}· {formatOutputRoute(track, dac, dsp)}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1 md:gap-1.5 shrink-0">
          {!minimalUi && (
            <span className={isGlass ? 'hidden sm:inline-flex' : 'inline-flex'}>
              <UsbHqBadge
                compact
                dac={dac}
                dsp={dsp}
                track={track}
                usbDacConnected={usbDacConnected}
                accentColor={accentColor}
                onClick={onOpenDac}
              />
            </span>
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
                  : 'vesper-glass-subtle vesper-press hover:brightness-105'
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
                : isGlass
                ? undefined
                : {
                    backgroundColor: accentColor,
                    color: accentInkColor,
                    boxShadow: minimalUi ? undefined : `0 6px 16px -6px ${accentColor}aa`,
                  }
            }
            className={`flex items-center justify-center ${
              isGlass
                ? 'h-10 w-10 rounded-full text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.50)] hover:bg-white/[0.12] active:scale-90 transition-transform'
                : `h-10 w-10 ${playBtnShapeClass} hover:opacity-95 vesper-press`
            } ${isMaterial ? 'border border-[var(--mat-border)]' : ''}`}
          >
            {isPlaying ? (
              <Pause className={isGlass ? 'h-[19px] w-[19px] fill-current' : 'h-4 w-4 fill-current'} aria-hidden="true" />
            ) : (
              <Play className={isGlass ? 'h-[19px] w-[19px] fill-current ml-0.5' : 'h-4 w-4 fill-current ml-0.5'} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Skip to next track"
            className={`flex items-center justify-center ${
              isObsidian || isWalkman
                ? 'h-10 w-10 rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface-alt)] text-slate-700 dark:text-zinc-100'
                : isGlass
                ? 'h-10 w-10 rounded-full text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.50)] hover:bg-white/[0.12] active:scale-90 transition-transform'
                : 'h-10 w-10 rounded-full text-slate-700 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
            } transition-colors`}
          >
            {isGlass ? (
              <svg viewBox="0 0 28 18" fill="currentColor" className="h-[15px] w-[22px]" aria-hidden="true">
                <path d="M1.5 2.2c0-1 1.1-1.6 1.9-1l10 6.8c.7.5.7 1.5 0 2l-10 6.8c-.8.6-1.9 0-1.9-1V2.2z" />
                <path d="M13.5 2.2c0-1 1.1-1.6 1.9-1l10 6.8c.7.5.7 1.5 0 2l-10 6.8c-.8.6-1.9 0-1.9-1V2.2z" />
              </svg>
            ) : (
              <SkipForward className="h-4 w-4 fill-current" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Bottom progress hairline */}
      <div
        className={`relative z-10 ${
          isGlass
            ? 'mx-5 mb-[1.5px] h-[1.5px] rounded-full bg-white/[0.16]'
            : isMaterial
            ? 'h-[3px] bg-slate-900/[0.08] dark:bg-white/[0.12]'
            : 'h-[2px] bg-slate-900/[0.08] dark:bg-white/[0.12]'
        } overflow-hidden`}
      >
        <div
          className={`h-full transition-all duration-300 ${isGlass ? 'rounded-full' : ''}`}
          style={{
            width: `${progressPct}%`,
            backgroundColor: isGlass ? `var(--lg-accent, ${accentColor})` : accentColor,
            boxShadow: isGlass || minimalUi ? undefined : `0 0 8px ${accentColor}`,
          }}
        />
      </div>
    </aside>
  );
});
