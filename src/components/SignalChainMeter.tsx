import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, Cpu, Disc, Radio, Usb } from 'lucide-react';
import { buildSignalChainStages } from '../core/libraryEngine';
import type { DacDeviceProfile, DspSettings, Track } from '../core/types';
import { vesperAudio } from '../playback/audioEngine';

interface SignalChainMeterProps {
  track: Track | null;
  activeDac: DacDeviceProfile;
  dsp: DspSettings;
  isPlaying: boolean;
  accentColor: string;
  nativeActive?: boolean;
  bitPerfectMixerActive?: boolean;
  activeOutputRateHz?: number;
  activeOutputBitDepth?: number;
  mixerModeLabel?: string;
  compact?: boolean;
}

function linearToDb(val: number): number {
  if (val <= 0.0005) return -60;
  const db = 20 * Math.log10(Math.min(1.25, val));
  return Math.max(-60, Math.min(0, db));
}

function dbToPercent(db: number): number {
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
}

export function SignalChainMeter({
  track,
  activeDac,
  dsp,
  isPlaying,
  accentColor,
  nativeActive = false,
  bitPerfectMixerActive = false,
  activeOutputRateHz,
  activeOutputBitDepth,
  mixerModeLabel,
  compact = false,
}: SignalChainMeterProps) {
  const [levels, setLevels] = useState<{
    leftDb: number;
    rightDb: number;
    peakLeftDb: number;
    peakRightDb: number;
    clippingRisk: boolean;
    metered: boolean;
  }>({
    leftDb: -60,
    rightDb: -60,
    peakLeftDb: -60,
    peakRightDb: -60,
    clippingRisk: false,
    metered: false,
  });

  const peakHoldRef = useRef({ l: -60, r: -60, barL: -60, barR: -60, lTs: 0, rTs: 0, clipTs: 0 });

  useEffect(() => {
    if (!isPlaying) {
      peakHoldRef.current = { l: -60, r: -60, barL: -60, barR: -60, lTs: 0, rTs: 0, clipTs: 0 };
      setLevels({
        leftDb: -60,
        rightDb: -60,
        peakLeftDb: -60,
        peakRightDb: -60,
        clippingRisk: false,
        metered: false,
      });
      return;
    }

    let rafId = 0;
    let lastTickTs = 0;
    let lastUiUpdate = 0;

    const tick = (now: number) => {
      const dtSec = lastTickTs > 0 ? Math.min(0.1, Math.max(0.004, (now - lastTickTs) / 1000)) : 0.016;
      lastTickTs = now;

      const stereo = vesperAudio.getStereoLevels();
      const rawLeftDb = linearToDb(stereo.left);
      const rawRightDb = linearToDb(stereo.right);
      const rawPeakLeftDb = linearToDb(stereo.peakLeft);
      const rawPeakRightDb = linearToDb(stereo.peakRight);
      const holder = peakHoldRef.current;

      // Frame-rate independent RMS/bar ballistics (fast attack, smooth ~26 dB/s fall)
      const barFall = dtSec * 26;
      const barRise = 1 - Math.exp(-dtSec / 0.032);
      holder.barL = rawLeftDb >= holder.barL
        ? holder.barL + (rawLeftDb - holder.barL) * barRise
        : Math.max(rawLeftDb, holder.barL - barFall);
      holder.barR = rawRightDb >= holder.barR
        ? holder.barR + (rawRightDb - holder.barR) * barRise
        : Math.max(rawRightDb, holder.barR - barFall);

      // Peak hold 1.2s, then smooth 14 dB/s fall
      const peakFall = dtSec * 14;
      if (rawPeakLeftDb >= holder.l) {
        holder.l = rawPeakLeftDb;
        holder.lTs = now;
      } else if (now - holder.lTs > 1200) {
        holder.l = Math.max(rawPeakLeftDb, holder.l - peakFall);
      }

      if (rawPeakRightDb >= holder.r) {
        holder.r = rawPeakRightDb;
        holder.rTs = now;
      } else if (now - holder.rTs > 1200) {
        holder.r = Math.max(rawPeakRightDb, holder.r - peakFall);
      }

      if (rawPeakLeftDb > -0.35 || rawPeakRightDb > -0.35) {
        holder.clipTs = now;
      }
      const clippingRisk = now - holder.clipTs < 1800 && holder.clipTs > 0;

      if (now - lastUiUpdate >= 33) {
        lastUiUpdate = now;
        setLevels({
          leftDb: holder.barL,
          rightDb: holder.barR,
          peakLeftDb: holder.l,
          peakRightDb: holder.r,
          clippingRisk,
          metered: stereo.metered,
        });
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const diagnostics = vesperAudio.getDiagnostics();
  const stages = useMemo(
    () =>
      buildSignalChainStages({
        track,
        dac: activeDac,
        dsp,
        nativeActive,
        bitPerfectMixerActive,
        activeOutputRateHz,
        activeOutputBitDepth,
        contextSampleRateHz: diagnostics.contextSampleRateHz,
        mixerModeLabel,
      }),
    [
      track,
      activeDac,
      dsp,
      nativeActive,
      bitPerfectMixerActive,
      activeOutputRateHz,
      activeOutputBitDepth,
      diagnostics.contextSampleRateHz,
      mixerModeLabel,
    ]
  );

  const stageIcon = (id: 'source' | 'dsp' | 'mixer' | 'output') => {
    switch (id) {
      case 'source':
        return Disc;
      case 'dsp':
        return Cpu;
      case 'mixer':
        return Radio;
      case 'output':
        return Usb;
    }
  };

  const renderChannelBar = (label: string, db: number, peakDb: number) => {
    const fillPct = dbToPercent(db);
    const peakPct = dbToPercent(peakDb);
    const hot = peakDb > -1.2;
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-mono font-semibold text-slate-600 dark:text-zinc-300">{label}</span>
          <div className="flex items-center gap-2 font-mono tabular-nums text-slate-500 dark:text-zinc-400">
            <span>{db <= -59 ? '-∞' : db.toFixed(1)} dBFS</span>
            <span className={hot ? 'text-rose-500 font-semibold' : 'text-slate-400 dark:text-zinc-500'}>
              Pk {peakDb <= -59 ? '-∞' : peakDb.toFixed(1)}
            </span>
          </div>
        </div>
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-black/40 border border-slate-300/60 dark:border-white/[0.08]">
          <div
            className="h-full rounded-full"
            style={{
              width: `${fillPct}%`,
              background:
                peakDb > -1.2
                  ? 'linear-gradient(90deg, #10b981 0%, #f59e0b 75%, #ef4444 100%)'
                  : `linear-gradient(90deg, #10b981 0%, ${accentColor} 82%, #f59e0b 100%)`,
            }}
          />
          {peakPct > 1 && (
            <div
              className={`absolute top-0 bottom-0 w-0.5 ${hot ? 'bg-rose-400' : 'bg-white/90'}`}
              style={{ left: `calc(${Math.min(99, peakPct)}% - 1px)` }}
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <div className={`rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white/75 dark:bg-white/[0.04] backdrop-blur-xl ${compact ? 'p-3.5 space-y-3' : 'p-4 space-y-4'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Live Signal Path &amp; True-Peak dBFS Meter
          </h4>
        </div>
        {levels.clippingRisk ? (
          <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-500">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Clipping Risk — Lower Preamp
          </div>
        ) : (
          <div className="flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {dsp.pureMode && activeDac.bitPerfectEnabled ? 'Bit-Perfect Direct Path' : 'Clean Headroom'}
          </div>
        )}
      </div>

      {/* 4-Stage Pipeline */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${compact ? '' : 'lg:grid-cols-4'} gap-2`}>
        {stages.map((stage, idx) => {
          const Icon = stageIcon(stage.id);
          return (
            <div
              key={stage.id}
              className="relative rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-black/25 p-2.5"
            >
              <div className="flex items-center justify-between gap-1.5 mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Icon
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: stage.isBitPerfect ? '#10b981' : accentColor }}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                    {stage.title}
                  </span>
                </div>
                {idx < stages.length - 1 && (
                  <ArrowRight className="hidden lg:block h-3 w-3 text-slate-400 dark:text-zinc-600 shrink-0" aria-hidden="true" />
                )}
              </div>
              <div className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                {stage.primary}
              </div>
              <div className="truncate text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                {stage.secondary}
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Stereo dBFS Meter */}
      <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-100/70 dark:bg-black/30 p-3 space-y-2.5">
        {isPlaying && !levels.metered && (
          <div className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
            Direct OS Bypass active (play a local device track or turn off Pure Mode to tap live PCM dBFS)
          </div>
        )}
        {renderChannelBar('CH-L', levels.leftDb, levels.peakLeftDb)}
        {renderChannelBar('CH-R', levels.rightDb, levels.peakRightDb)}
        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400 dark:text-zinc-500 px-0.5 pt-0.5">
          <span>-60</span>
          <span>-48</span>
          <span>-36</span>
          <span>-24</span>
          <span>-12</span>
          <span>-6</span>
          <span>0</span>
        </div>
      </div>
    </div>
  );
}
