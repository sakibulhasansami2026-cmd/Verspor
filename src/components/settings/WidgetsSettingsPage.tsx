import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Disc3,
  LayoutGrid,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import {
  getAndroidBridge,
  isNativeWidgetPinSupported,
  requestPinNativeWidget,
  type NativeWidgetKind,
} from '../../core/androidBridge';
import { formatSampleRate } from '../../core/libraryEngine';
import type { Track } from '../../core/types';
import { AlbumCover } from '../AlbumCover';

interface WidgetsSettingsPageProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  accentColor: string;
  accentInkColor: string;
  onBack: () => void;
}

interface WidgetCardSpec {
  id: NativeWidgetKind;
  title: string;
  gridSize: string;
  summary: string;
}

const WIDGET_SPECS: WidgetCardSpec[] = [
  {
    id: 'compact',
    title: 'Compact Hi-Fi Bar',
    gridSize: '4 × 1',
    summary: 'Album art, track info, audio spec & Prev / Play / Next controls.',
  },
  {
    id: 'artwork',
    title: 'Album Cover Square',
    gridSize: '2 × 2',
    summary: 'Full-bleed rounded album artwork with overlaid transport controls.',
  },
  {
    id: 'studio',
    title: 'Studio Lyrics & DAC',
    gridSize: '4 × 2',
    summary: 'Includes live synced lyric line readout, Hi-Res stream badge & transport.',
  },
  {
    id: 'mini',
    title: 'Mini Quick Pill',
    gridSize: '2 × 1',
    summary: 'Ultra-compact bar for clean home screens with Play & Next.',
  },
];

export function WidgetsSettingsPage({
  currentTrack,
  isPlaying,
  accentColor,
  accentInkColor,
  onBack,
}: WidgetsSettingsPageProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const isApk = Boolean(getAndroidBridge());
  const pinSupported = isNativeWidgetPinSupported();

  const title = currentTrack?.title || 'Verspor Hi-Fi';
  const artist = currentTrack?.artist || 'Lossless FLAC Master';
  const specLine = currentTrack
    ? `${currentTrack.codec} · ${currentTrack.bitDepth === 1 ? '1-bit' : `${currentTrack.bitDepth}bit`} · ${formatSampleRate(currentTrack.sampleRateHz)}`
    : 'FLAC · 24bit · 96 kHz';

  const handlePinWidget = (spec: WidgetCardSpec) => {
    if (pinSupported) {
      const ok = requestPinNativeWidget(spec.id);
      if (ok) {
        setNotice(`Sent "${spec.title}" prompt to your launcher. Confirm to place on Home Screen.`);
        return;
      }
    }
    setNotice(
      isApk
        ? `Long-press an empty space on your phone Home Screen -> Widgets -> Verspor Hi-Fi -> drag "${spec.title}" (${spec.gridSize}).`
        : `Install the Android APK and long-press your Home Screen -> Widgets -> Verspor Hi-Fi to add "${spec.title}".`
    );
  };

  return (
    <section className="mx-auto max-w-3xl space-y-6 min-w-0">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-full pr-3 text-sm font-medium hover:opacity-80"
          style={{ color: accentColor }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Settings</span>
        </button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              Home Screen Widgets
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              4 native Android widgets that stay synced with playback, USB DAC specs &amp; live lyrics.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-300">
            <LayoutGrid className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
            <span>4 Widgets Ready</span>
          </span>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-start gap-2.5"
        >
          <Check className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {WIDGET_SPECS.map((spec) => (
          <div
            key={spec.id}
            className="vesper-glass rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-50">
                  {spec.title}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">{spec.summary}</p>
              </div>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                {spec.gridSize}
              </span>
            </div>

            {/* Live Widget Preview */}
            <div className="flex items-center justify-center rounded-2xl bg-slate-950/85 p-3.5 border border-white/[0.08]">
              {spec.id === 'compact' && (
                <div className="w-full rounded-[18px] bg-[#0B0E17] border border-white/15 px-3 py-2.5 flex items-center gap-2.5">
                  <AlbumCover
                    artUrl={currentTrack?.artUrl ?? null}
                    title={title}
                    dominantColor={currentTrack?.dominantColor ?? accentColor}
                    size="sm"
                    className="h-11 w-11 rounded-xl shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-white">{title}</div>
                    <div className="truncate text-[11px] text-slate-400">{artist}</div>
                    <div className="truncate text-[10px] font-semibold text-blue-400">{specLine}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-white">
                    <SkipBack className="h-4 w-4 opacity-80" aria-hidden="true" />
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-950">
                      {isPlaying ? (
                        <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                      )}
                    </span>
                    <SkipForward className="h-4 w-4 opacity-80" aria-hidden="true" />
                  </div>
                </div>
              )}

              {spec.id === 'artwork' && (
                <div className="relative h-40 w-40 rounded-[20px] overflow-hidden border border-white/15 bg-[#0B0E17]">
                  <AlbumCover
                    artUrl={currentTrack?.artUrl ?? null}
                    title={title}
                    dominantColor={currentTrack?.dominantColor ?? accentColor}
                    size="md"
                    className="h-full w-full"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15 p-3 flex flex-col justify-end">
                    <div className="truncate text-[10px] font-semibold text-blue-300">{specLine}</div>
                    <div className="truncate text-xs font-bold text-white">{title}</div>
                    <div className="truncate text-[10px] text-slate-300">{artist}</div>
                    <div className="mt-2 flex items-center justify-center gap-3 text-white">
                      <SkipBack className="h-3.5 w-3.5 opacity-85" aria-hidden="true" />
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-950">
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                        )}
                      </span>
                      <SkipForward className="h-3.5 w-3.5 opacity-85" aria-hidden="true" />
                    </div>
                  </div>
                </div>
              )}

              {spec.id === 'studio' && (
                <div className="w-full rounded-[20px] bg-[#0B0E17] border border-white/15 p-3 space-y-2.5">
                  <div className="flex items-center gap-3">
                    <AlbumCover
                      artUrl={currentTrack?.artUrl ?? null}
                      title={title}
                      dominantColor={currentTrack?.dominantColor ?? accentColor}
                      size="sm"
                      className="h-12 w-12 rounded-xl shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10px] font-bold text-blue-400">{specLine}</div>
                      <div className="truncate text-sm font-bold text-white">{title}</div>
                      <div className="truncate text-[11px] text-slate-400">{artist}</div>
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.08] border border-white/10 px-2.5 py-1.5 text-[11px] text-slate-200 truncate flex items-center gap-1.5">
                    <Sparkles className="h-3 w-3 shrink-0 text-blue-400" aria-hidden="true" />
                    <span className="truncate">Live synced lyric line displays here</span>
                  </div>
                  <div className="flex items-center justify-center gap-5 text-white pt-0.5">
                    <SkipBack className="h-4 w-4 opacity-80" aria-hidden="true" />
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-950">
                      {isPlaying ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                      )}
                    </span>
                    <SkipForward className="h-4 w-4 opacity-80" aria-hidden="true" />
                  </div>
                </div>
              )}

              {spec.id === 'mini' && (
                <div className="w-4/5 rounded-[18px] bg-[#0B0E17] border border-white/15 px-2.5 py-2 flex items-center gap-2">
                  <AlbumCover
                    artUrl={currentTrack?.artUrl ?? null}
                    title={title}
                    dominantColor={currentTrack?.dominantColor ?? accentColor}
                    size="sm"
                    className="h-9 w-9 rounded-xl shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-white">{title}</div>
                    <div className="truncate text-[10px] text-slate-400">{artist}</div>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-slate-950">
                    {isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                    )}
                  </span>
                  <SkipForward className="h-4 w-4 text-white opacity-80 shrink-0" aria-hidden="true" />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => handlePinWidget(spec)}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold hover:opacity-90 active:scale-[0.99] transition-transform"
            >
              {pinSupported ? (
                <>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add to Home Screen</span>
                </>
              ) : (
                <>
                  <Disc3 className="h-4 w-4" aria-hidden="true" />
                  <span>How to Add Widget</span>
                </>
              )}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
