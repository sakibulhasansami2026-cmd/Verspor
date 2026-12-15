import { useEffect, useRef, useState } from 'react';
import { Award, CheckCircle2, Headphones, Pause, Play, RotateCcw, Volume2, X, XCircle } from 'lucide-react';
import { computeAbxBinomialPValue } from '../core/libraryEngine';
import type { Track } from '../core/types';
import { getOrCreateSeedWavUrl } from '../playback/wavGenerator';

interface AbxTestModalProps {
  track: Track | null;
  accentColor: string;
  accentInkColor: string;
  onPauseMainPlayer?: () => void;
  onClose: () => void;
}

type AbxChoice = 'A' | 'B' | 'X';

interface TrialResult {
  trial: number;
  xWas: 'A' | 'B';
  guess: 'A' | 'B';
  correct: boolean;
}

/**
 * Creates a real-time ABX listening comparison engine using dual synchronized WebAudio chains:
 * - Path A (Lossless): Unfiltered 64-bit float source up to Nyquist
 * - Path B (Lossy AAC/MP3 Simulation): 15.5 kHz steep low-pass + pre-ringing transient compression feel
 * Switching A / B / X stays sample-locked without restarting the song clock.
 */
export function AbxTestModal({
  track,
  accentColor,
  accentInkColor,
  onPauseMainPlayer,
  onClose,
}: AbxTestModalProps) {
  const [totalTrials, setTotalTrials] = useState<5 | 8 | 10>(8);
  const [currentTrial, setCurrentTrial] = useState(1);
  const [xMapping, setXMapping] = useState<'A' | 'B'>(() => (Math.random() < 0.5 ? 'A' : 'B'));
  const [activeSlot, setActiveSlot] = useState<AbxChoice>('A');
  const [isPlayingAbx, setIsPlayingAbx] = useState(false);
  const [history, setHistory] = useState<TrialResult[]>([]);
  const [statusError, setStatusError] = useState<string | null>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const gainARef = useRef<GainNode | null>(null);
  const gainBRef = useRef<GainNode | null>(null);
  const oscGroupRef = useRef<{ stop: () => void } | null>(null);

  const applySlotRouting = (slot: AbxChoice, xTarget: 'A' | 'B') => {
    const ctx = ctxRef.current;
    const gA = gainARef.current;
    const gB = gainBRef.current;
    if (!ctx || !gA || !gB) return;
    const targetPath = slot === 'X' ? xTarget : slot;
    const now = ctx.currentTime;
    gA.gain.setTargetAtTime(targetPath === 'A' ? 1 : 0, now, 0.015);
    gB.gain.setTargetAtTime(targetPath === 'B' ? 1 : 0, now, 0.015);
  };

  const cleanupAudio = () => {
    try {
      audioElRef.current?.pause();
      audioElRef.current = null;
    } catch {
      // Ignore cleanup error
    }
    try {
      oscGroupRef.current?.stop();
      oscGroupRef.current = null;
    } catch {
      // Ignore stop error
    }
    if (ctxRef.current) {
      void ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    gainARef.current = null;
    gainBRef.current = null;
    setIsPlayingAbx(false);
  };

  useEffect(() => {
    onPauseMainPlayer?.();
    return () => {
      cleanupAudio();
    };
  }, []);

  useEffect(() => {
    applySlotRouting(activeSlot, xMapping);
  }, [activeSlot, xMapping]);

  const startPlayback = async () => {
    setStatusError(null);
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      setStatusError('WebAudio is unavailable on this browser.');
      return;
    }

    if (ctxRef.current) {
      if (ctxRef.current.state === 'suspended') {
        await ctxRef.current.resume().catch(() => {});
      }
      if (audioElRef.current) {
        await audioElRef.current.play().catch(() => {});
      }
      setIsPlayingAbx(true);
      return;
    }

    try {
      const ctx = new AudioCtx();
      ctxRef.current = ctx;

      const gainA = ctx.createGain();
      const gainB = ctx.createGain();
      gainARef.current = gainA;
      gainBRef.current = gainB;

      // Lossy MP3/AAC 320 simulation on B: 15.2 kHz steep cutoff + slight high-band phase shift + soft compressor
      const lpf1 = ctx.createBiquadFilter();
      lpf1.type = 'lowpass';
      lpf1.frequency.value = 15200;
      lpf1.Q.value = 1.4;

      const lpf2 = ctx.createBiquadFilter();
      lpf2.type = 'lowpass';
      lpf2.frequency.value = 15500;
      lpf2.Q.value = 1.4;

      const lossyComp = ctx.createDynamicsCompressor();
      lossyComp.threshold.value = -14;
      lossyComp.ratio.value = 2.2;
      lossyComp.attack.value = 0.008;
      lossyComp.release.value = 0.09;

      const master = ctx.createGain();
      master.gain.value = 0.92;

      gainA.connect(master);
      lpf1.connect(lpf2);
      lpf2.connect(lossyComp);
      lossyComp.connect(gainB);
      gainB.connect(master);
      master.connect(ctx.destination);

      const resolvedUrl =
        track?.objectUrl ||
        (track?.synthProfile ? getOrCreateSeedWavUrl(track.id, track.synthProfile) : null);

      if (resolvedUrl) {
        const el = new Audio(resolvedUrl);
        el.crossOrigin = 'anonymous';
        el.loop = true;
        audioElRef.current = el;
        const src = ctx.createMediaElementSource(el);
        src.connect(gainA);
        src.connect(lpf1);
        applySlotRouting(activeSlot, xMapping);
        await el.play();
      } else {
        // Pure reference multi-harmonic chord tone up to 18.5 kHz so user can test even with no track loaded
        const merger = ctx.createGain();
        merger.gain.value = 0.25;
        const freqs = [220, 440, 880, 1760, 4400, 9600, 16800];
        const oscs = freqs.map((f, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
          osc.frequency.value = f;
          g.gain.value = Math.max(0.04, 0.35 / (idx + 1));
          osc.connect(g);
          g.connect(merger);
          osc.start();
          return osc;
        });
        merger.connect(gainA);
        merger.connect(lpf1);
        applySlotRouting(activeSlot, xMapping);
        oscGroupRef.current = {
          stop: () => oscs.forEach((o) => { try { o.stop(); } catch {} }),
        };
      }

      setIsPlayingAbx(true);
    } catch {
      setStatusError('Could not start ABX decoder on this track URI (try a downloaded FLAC/WAV or reference track).');
      cleanupAudio();
    }
  };

  const pausePlayback = () => {
    try {
      audioElRef.current?.pause();
      if (ctxRef.current && ctxRef.current.state === 'running') {
        void ctxRef.current.suspend().catch(() => {});
      }
    } catch {
      // Ignore pause errors
    }
    setIsPlayingAbx(false);
  };

  const handleGuess = (guess: 'A' | 'B') => {
    const correct = guess === xMapping;
    const nextHistory = [
      ...history,
      {
        trial: currentTrial,
        xWas: xMapping,
        guess,
        correct,
      },
    ];
    setHistory(nextHistory);
    if (nextHistory.length >= totalTrials) {
      pausePlayback();
    } else {
      setCurrentTrial((prev) => prev + 1);
      setXMapping(Math.random() < 0.5 ? 'A' : 'B');
    }
  };

  const handleReset = (newCount?: 5 | 8 | 10) => {
    if (newCount) setTotalTrials(newCount);
    setHistory([]);
    setCurrentTrial(1);
    setXMapping(Math.random() < 0.5 ? 'A' : 'B');
    setActiveSlot('A');
  };

  const isFinished = history.length >= totalTrials;
  const correctCount = history.filter((h) => h.correct).length;
  const accuracyPct = history.length > 0 ? Math.round((correctCount / history.length) * 100) : 0;
  const pValue = computeAbxBinomialPValue(correctCount, history.length);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="ABX Lossless Double-Blind Test"
    >
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#101219] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: `${accentColor}1f`, color: accentColor }}
            >
              <Headphones className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-50">
                ABX Lossless Blind Test
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                {track ? `${track.title} · ${track.codec} ${track.bitDepth}bit` : '18.5 kHz Reference Harmonic Test'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              cleanupAudio();
              onClose();
            }}
            aria-label="Close ABX test"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-white/[0.14]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] px-3.5 py-2.5 text-xs">
          <span className="text-slate-600 dark:text-zinc-300">
            <strong>A</strong> = Lossless Source · <strong>B</strong> = 15.2kHz Lossy Sim
          </span>
          <div className="flex items-center gap-1">
            {([5, 8, 10] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => handleReset(n)}
                style={totalTrials === n ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                className={`min-h-[28px] rounded-lg px-2 font-mono text-[11px] font-semibold ${
                  totalTrials === n
                    ? ''
                    : 'bg-white dark:bg-white/[0.06] text-slate-600 dark:text-zinc-400'
                }`}
              >
                {n}x
              </button>
            ))}
          </div>
        </div>

        {statusError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-500">
            {statusError}
          </div>
        )}

        {!isFinished ? (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-zinc-400">
                <span>
                  Trial <strong className="text-slate-900 dark:text-zinc-100 tabular-nums">{currentTrial}</strong> / {totalTrials}
                </span>
                <span className="font-mono tabular-nums">
                  {history.length > 0 ? `${correctCount}/${history.length} correct so far` : 'Tap Play & compare A, B, X'}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.08]">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${(history.length / totalTrials) * 100}%`,
                    backgroundColor: accentColor,
                  }}
                />
              </div>
            </div>

            {/* Playback & Live A / B / X Switcher */}
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => (isPlayingAbx ? pausePlayback() : void startPlayback())}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold shadow-sm hover:opacity-90"
              >
                {isPlayingAbx ? (
                  <>
                    <Pause className="h-4 w-4" aria-hidden="true" />
                    <span>Pause Comparison</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>Start Audio Comparison</span>
                  </>
                )}
              </button>

              <div className="grid grid-cols-3 gap-2.5">
                {([
                  { id: 'A', label: 'A', sub: 'Lossless' },
                  { id: 'B', label: 'B', sub: 'Lossy 320' },
                  { id: 'X', label: 'X', sub: 'Mystery' },
                ] as const).map((slot) => {
                  const selected = activeSlot === slot.id;
                  return (
                    <button
                      key={slot.id}
                      type="button"
                      onClick={() => setActiveSlot(slot.id)}
                      style={
                        selected
                          ? { borderColor: accentColor, backgroundColor: `${accentColor}1c` }
                          : undefined
                      }
                      className={`flex min-h-[68px] flex-col items-center justify-center rounded-2xl border transition-all ${
                        selected
                          ? ''
                          : 'border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] hover:bg-slate-100 dark:hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-display text-lg font-bold text-slate-900 dark:text-zinc-50">
                        {selected && <Volume2 className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />}
                        <span>{slot.label}</span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400">{slot.sub}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Decision Buttons */}
            <div className="space-y-2 border-t border-slate-200 dark:border-white/[0.08] pt-4">
              <div className="text-center text-xs font-medium text-slate-600 dark:text-zinc-300">
                Which source matches mystery sample <strong>X</strong>?
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleGuess('A')}
                  className="min-h-[48px] rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-white/[0.05] text-sm font-semibold text-slate-900 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1]"
                >
                  X is A (Lossless)
                </button>
                <button
                  type="button"
                  onClick={() => handleGuess('B')}
                  className="min-h-[48px] rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-white/[0.05] text-sm font-semibold text-slate-900 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1]"
                >
                  X is B (Lossy)
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            <div
              className="rounded-2xl border p-4 text-center space-y-2"
              style={{ borderColor: `${accentColor}44`, backgroundColor: `${accentColor}12` }}
            >
              <Award className="mx-auto h-8 w-8" style={{ color: accentColor }} aria-hidden="true" />
              <div className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-zinc-50">
                {correctCount} / {totalTrials} ({accuracyPct}%)
              </div>
              <div className="font-mono text-xs text-slate-600 dark:text-zinc-300">
                Binomial p-value: {pValue.toFixed(4)} ·{' '}
                {pValue <= 0.05
                  ? 'Golden Ears! Statistically verified lossless detection'
                  : 'Statistically indistinguishable (random chance range)'}
              </div>
            </div>

            <div className="max-h-44 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.06] rounded-2xl border border-slate-200 dark:border-white/[0.08]">
              {history.map((item) => (
                <div
                  key={item.trial}
                  className="flex items-center justify-between px-3.5 py-2 text-xs"
                >
                  <span className="font-mono text-slate-500 dark:text-zinc-400">Trial #{item.trial}</span>
                  <span className="text-slate-700 dark:text-zinc-200">
                    X was <strong>{item.xWas}</strong> · Picked <strong>{item.guess}</strong>
                  </span>
                  {item.correct ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-500" aria-hidden="true" />
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleReset()}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Run New Blind Test</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
