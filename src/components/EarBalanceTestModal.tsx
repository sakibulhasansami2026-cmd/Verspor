import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Play,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
  DEFAULT_EAR_BALANCE_THRESHOLDS,
  EAR_BALANCE_MAX_DB,
  EAR_BALANCE_MIN_DB,
  EAR_BALANCE_STEPS,
  applyTrebleTiltToBands,
  computeEarBalanceCalibration,
  type EarBalanceStepId,
  type EarBalanceThresholds,
} from '../core/earBalanceTest';
import type { DspSettings } from '../core/types';

interface EarBalanceTestModalProps {
  dsp: DspSettings;
  accentColor: string;
  accentInkColor: string;
  onPauseMainPlayer?: () => void;
  onApplyDsp: (patch: Partial<DspSettings>) => void;
  onClose: () => void;
}

// Gentle safe base amplitude (~ -24 dBFS at 0 dB slider)
const SAFE_BASE_GAIN = 0.063;

function dbToSafeLinear(db: number): number {
  const clamped = Math.max(EAR_BALANCE_MIN_DB, Math.min(EAR_BALANCE_MAX_DB, db));
  return Math.min(0.14, SAFE_BASE_GAIN * Math.pow(10, clamped / 20));
}

export function EarBalanceTestModal({
  dsp,
  accentColor,
  accentInkColor,
  onPauseMainPlayer,
  onApplyDsp,
  onClose,
}: EarBalanceTestModalProps) {
  const [stepIndex, setStepIndex] = useState(0); // 0..5 = steps, 6 = summary
  const [thresholds, setThresholds] = useState<EarBalanceThresholds>({
    ...DEFAULT_EAR_BALANCE_THRESHOLDS,
  });
  const [isTonePlaying, setIsTonePlaying] = useState(false);
  const [applyTrebleEq, setApplyTrebleEq] = useState(true);
  const [audioError, setAudioError] = useState<string | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const pannerRef = useRef<StereoPannerNode | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  const isSummary = stepIndex >= EAR_BALANCE_STEPS.length;
  const activeStep = isSummary ? null : EAR_BALANCE_STEPS[stepIndex];
  const currentThresholdDb = activeStep ? thresholds[activeStep.id] : 0;

  const result = useMemo(() => computeEarBalanceCalibration(thresholds), [thresholds]);

  const stopTone = useCallback((closeContext = false) => {
    if (pulseTimerRef.current !== null) {
      window.clearInterval(pulseTimerRef.current);
      pulseTimerRef.current = null;
    }
    const ctx = ctxRef.current;
    const gain = gainRef.current;
    const osc = oscRef.current;
    oscRef.current = null;
    gainRef.current = null;
    pannerRef.current = null;

    if (ctx && gain && osc) {
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.025);
        osc.stop(now + 0.035);
      } catch {
        // Ignore teardown error
      }
    }

    if (closeContext && ctx) {
      ctxRef.current = null;
      void ctx.close().catch(() => {});
    }
    setIsTonePlaying(false);
  }, []);

  useEffect(() => {
    onPauseMainPlayer?.();
    return () => {
      stopTone(true);
    };
  }, [stopTone]);

  // Live-update gain while tone is playing as slider moves
  useEffect(() => {
    const ctx = ctxRef.current;
    const gain = gainRef.current;
    if (!isTonePlaying || !ctx || !gain) return;
    const now = ctx.currentTime;
    gain.gain.setTargetAtTime(dbToSafeLinear(currentThresholdDb), now, 0.025);
  }, [currentThresholdDb, isTonePlaying]);

  // Auto-stop tone when switching steps or reaching summary
  useEffect(() => {
    stopTone(false);
  }, [stepIndex, stopTone]);

  const startTone = async () => {
    if (!activeStep) return;
    setAudioError(null);
    stopTone(false);

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      setAudioError('Web Audio is unavailable on this browser.');
      return;
    }

    try {
      let ctx = ctxRef.current;
      if (!ctx || ctx.state === 'closed') {
        ctx = new AudioCtx();
        ctxRef.current = ctx;
      }
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const panner = ctx.createStereoPanner();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(activeStep.freqHz, ctx.currentTime);
      panner.pan.setValueAtTime(activeStep.ear === 'left' ? -1 : 1, ctx.currentTime);

      const targetGain = dbToSafeLinear(thresholds[activeStep.id]);
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(targetGain, now + 0.03);

      osc.connect(gain);
      gain.connect(panner);
      panner.connect(ctx.destination);
      osc.start(now);

      oscRef.current = osc;
      gainRef.current = gain;
      pannerRef.current = panner;
      setIsTonePlaying(true);

      // Gentle rhythmic pulse so the ear never fatigues or adapts out
      let high = true;
      pulseTimerRef.current = window.setInterval(() => {
        const c = ctxRef.current;
        const g = gainRef.current;
        if (!c || !g) return;
        high = !high;
        const t = c.currentTime;
        const liveDb = thresholdsRef.current[activeStepRef.current?.id ?? 'L-500'];
        const amp = dbToSafeLinear(liveDb);
        g.gain.cancelScheduledValues(t);
        g.gain.setTargetAtTime(high ? amp : 0.0002, t, 0.045);
      }, 650);
    } catch {
      setAudioError('Could not play test tone. Check audio permissions.');
      stopTone(false);
    }
  };

  const thresholdsRef = useRef(thresholds);
  const activeStepRef = useRef(activeStep);
  useEffect(() => {
    thresholdsRef.current = thresholds;
    activeStepRef.current = activeStep;
  }, [thresholds, activeStep]);

  const setStepThreshold = (id: EarBalanceStepId, db: number) => {
    const clamped = Math.max(EAR_BALANCE_MIN_DB, Math.min(EAR_BALANCE_MAX_DB, Math.round(db * 2) / 2));
    setThresholds((prev) => ({ ...prev, [id]: clamped }));
  };

  const handleApplyCalibration = () => {
    stopTone(true);
    const patch: Partial<DspSettings> = {
      pureMode: false,
      balance: result.balance,
    };
    if (applyTrebleEq && Math.abs(result.trebleTiltDb) >= 0.5) {
      patch.eqEnabled = true;
      patch.bandGains = applyTrebleTiltToBands(dsp.bandGains, result.trebleTiltDb);
    }
    onApplyDsp(patch);
    onClose();
  };

  const handleResetCenter = () => {
    stopTone(true);
    onApplyDsp({ balance: 0 });
    onClose();
  };

  const handleClose = () => {
    stopTone(true);
    onClose();
  };

  return (
    <div
      className="vesper-glass-backdrop fixed inset-0 z-[90] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="20-Second Ear Balance and Treble Test"
    >
      <div className="vesper-glass vesper-glass-modal relative w-full max-w-md rounded-3xl border p-5 sm:p-6 space-y-5 text-slate-900 dark:text-zinc-100">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: `${accentColor}22`, color: accentColor }}
            >
              <Headphones className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight truncate">
                20s Ear Balance Test
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Put on headphones · Low safe reference level
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close ear balance test"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200/70 dark:bg-white/[0.08] text-slate-600 dark:text-zinc-300 hover:opacity-80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step progress bar */}
        <div className="grid grid-cols-6 gap-1.5" aria-hidden="true">
          {EAR_BALANCE_STEPS.map((step, idx) => (
            <div
              key={step.id}
              className="h-1.5 rounded-full transition-colors"
              style={{
                backgroundColor:
                  idx < stepIndex || isSummary
                    ? accentColor
                    : idx === stepIndex
                    ? `${accentColor}aa`
                    : 'rgba(148,163,184,0.28)',
              }}
            />
          ))}
        </div>

        {!isSummary && activeStep ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200/70 dark:border-white/[0.08] bg-white/40 dark:bg-black/25 p-4 text-center space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                Step {stepIndex + 1} of {EAR_BALANCE_STEPS.length} ·{' '}
                {activeStep.ear === 'left' ? 'Left Ear Only' : 'Right Ear Only'}
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums" style={{ color: accentColor }}>
                {activeStep.freqHz >= 1000 ? `${activeStep.freqHz / 1000} kHz` : `${activeStep.freqHz} Hz`}
              </div>
              <div className="text-xs text-slate-600 dark:text-zinc-300">{activeStep.hint}</div>
            </div>

            {/* Play / Stop button */}
            <button
              type="button"
              onClick={() => (isTonePlaying ? stopTone(false) : void startTone())}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl px-4 text-sm font-semibold hover:opacity-92 transition-opacity"
            >
              {isTonePlaying ? (
                <>
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Stop Test Tone</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Play {activeStep.ear === 'left' ? 'Left' : 'Right'} Tone</span>
                </>
              )}
            </button>

            {audioError && (
              <p className="text-xs text-rose-500 text-center">{audioError}</p>
            )}

            {/* Threshold Slider */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-zinc-200">
                  <Volume2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Match Perceived Loudness</span>
                </span>
                <span className="font-mono font-bold tabular-nums" style={{ color: accentColor }}>
                  {currentThresholdDb > 0 ? `+${currentThresholdDb.toFixed(1)}` : currentThresholdDb.toFixed(1)} dB
                </span>
              </div>
              <input
                type="range"
                min={EAR_BALANCE_MIN_DB}
                max={EAR_BALANCE_MAX_DB}
                step={0.5}
                value={currentThresholdDb}
                onChange={(e) => setStepThreshold(activeStep.id, Number(e.target.value))}
                className="w-full accent-emerald-500"
                aria-label={`${activeStep.label} level adjustment`}
              />
              <div className="flex justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                <span>Softer ({EAR_BALANCE_MIN_DB} dB)</span>
                <span>0 dB Ref</span>
                <span>Louder (+{EAR_BALANCE_MAX_DB} dB)</span>
              </div>
            </div>

            {/* Navigation */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="inline-flex min-h-[42px] items-center gap-1 rounded-2xl border border-slate-200/80 dark:border-white/[0.12] px-3.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.min(EAR_BALANCE_STEPS.length, i + 1))}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-2xl bg-slate-900/10 dark:bg-white/[0.12] px-4 text-xs font-semibold text-slate-900 dark:text-white hover:opacity-90"
              >
                <span>{stepIndex === EAR_BALANCE_STEPS.length - 1 ? 'See Results' : 'Sounds Equal · Next'}</span>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200/70 dark:border-white/[0.08] bg-white/40 dark:bg-black/25 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                <span>Calibration Summary</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-slate-200/50 dark:bg-white/[0.05] p-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Left / Right Avg</div>
                  <div className="font-mono font-semibold tabular-nums mt-0.5">
                    L {result.leftAvgDb >= 0 ? '+' : ''}
                    {result.leftAvgDb.toFixed(1)} · R {result.rightAvgDb >= 0 ? '+' : ''}
                    {result.rightAvgDb.toFixed(1)} dB
                  </div>
                </div>
                <div className="rounded-xl bg-slate-200/50 dark:bg-white/[0.05] p-2.5">
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">DSP Balance</div>
                  <div className="font-mono font-semibold tabular-nums mt-0.5" style={{ color: accentColor }}>
                    {result.balance > 0 ? '+' : ''}
                    {result.balance.toFixed(2)} ({result.balance === 0 ? 'Center' : result.balance > 0 ? 'R' : 'L'})
                  </div>
                </div>
              </div>

              <div className="space-y-1 text-xs text-slate-600 dark:text-zinc-300">
                <div>{result.symmetryLabel}</div>
                <div>{result.trebleLabel}</div>
              </div>

              {Math.abs(result.trebleTiltDb) >= 0.5 && (
                <label className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.08] cursor-pointer">
                  <span className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                    Also apply gentle 8 kHz / 16 kHz treble tilt
                  </span>
                  <input
                    type="checkbox"
                    checked={applyTrebleEq}
                    onChange={(e) => setApplyTrebleEq(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={handleApplyCalibration}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="min-h-[44px] w-full rounded-2xl px-4 text-xs font-bold hover:opacity-92"
              >
                Apply Calibration to DSP
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStepIndex(0)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.12] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Retest</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetCenter}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-2xl border border-slate-200/80 dark:border-white/[0.12] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200"
                >
                  Reset to Center
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
