import { useState } from 'react';
import { ArrowLeft, Plus, RotateCcw, Save, ShieldCheck, Sliders, Sparkles, Trash2, Upload } from 'lucide-react';
import { computeAutoPreampDb } from '../core/libraryEngine';
import { EQ_FREQUENCIES } from '../core/types';
import type {
  DspSettings,
  EqPreset,
  MsebSettings,
  ParametricBand,
  ParametricFilterType,
  ReplayGainMode,
  ResamplerQuality,
} from '../core/types';

interface EqualizerViewProps {
  dsp: DspSettings;
  presets: EqPreset[];
  isDacBitPerfect: boolean;
  accentColor: string;
  accentInkColor: string;
  onChangeDsp: (patch: Partial<DspSettings>) => void;
  onSelectPreset: (preset: EqPreset) => void;
  onSaveCustomPreset: (name: string, gains: number[]) => void;
  onBack: () => void;
}

type EqSubTab = 'mseb' | 'graphic' | 'parametric';

function formatFreqLabel(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
}

export function EqualizerView({
  dsp,
  presets,
  isDacBitPerfect,
  accentColor,
  accentInkColor,
  onChangeDsp,
  onSelectPreset,
  onSaveCustomPreset,
  onBack,
}: EqualizerViewProps) {
  const [subTab, setSubTab] = useState<EqSubTab>(
    dsp.eqMode === 'parametric' ? 'parametric' : dsp.mseb.enabled ? 'mseb' : 'graphic'
  );
  const [customName, setCustomName] = useState('');
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  const isPureBypassed = dsp.pureMode && isDacBitPerfect;
  const computedAutoPreamp = computeAutoPreampDb(dsp);

  const handleBandChange = (idx: number, val: number) => {
    const next = [...dsp.bandGains];
    next[idx] = val;
    onChangeDsp({
      pureMode: false,
      eqEnabled: true,
      eqMode: 'graphic',
      activePresetId: 'custom',
      bandGains: next,
    });
  };

  const handleMsebChange = (patch: Partial<MsebSettings>) => {
    onChangeDsp({
      pureMode: false,
      mseb: { ...dsp.mseb, enabled: true, ...patch },
    });
  };

  const handleAddParametricBand = () => {
    const newBand: ParametricBand = {
      id: `peq-${Date.now()}`,
      freqHz: 1000,
      gainDb: 1.5,
      q: 1.4,
      type: 'peaking',
      enabled: true,
    };
    onChangeDsp({
      pureMode: false,
      eqEnabled: true,
      eqMode: 'parametric',
      parametricBands: [...dsp.parametricBands, newBand],
    });
  };

  const handleUpdateParametricBand = (id: string, patch: Partial<ParametricBand>) => {
    onChangeDsp({
      pureMode: false,
      eqEnabled: true,
      eqMode: 'parametric',
      parametricBands: dsp.parametricBands.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    });
  };

  const handleRemoveParametricBand = (id: string) => {
    onChangeDsp({
      pureMode: false,
      eqMode: 'parametric',
      parametricBands: dsp.parametricBands.filter((b) => b.id !== id),
    });
  };

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customName.trim();
    if (!trimmed) return;
    onSaveCustomPreset(trimmed, dsp.bandGains);
    setCustomName('');
  };

  const handleAutoEqImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const matches = Array.from(text.matchAll(/(\d+)\s+([-+]?\d+(?:\.\d+)?)/g));
      if (matches.length >= 5) {
        const parsed = EQ_FREQUENCIES.map((freq) => {
          let bestVal = 0;
          let bestDiff = Infinity;
          for (const m of matches) {
            const f = Number(m[1]);
            const diff = Math.abs(f - freq);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestVal = Math.max(-12, Math.min(12, Number(m[2])));
            }
          }
          return Number(bestVal.toFixed(1));
        });
        const label = file.name.replace(/\.[^.]+$/, '');
        onSaveCustomPreset(`AutoEQ: ${label}`, parsed);
        setImportFeedback(`Imported AutoEQ profile "${label}".`);
      } else {
        setImportFeedback('Could not recognize GraphicEQ bands in that file.');
      }
    } catch {
      setImportFeedback('Failed to read AutoEQ file.');
    }
  };

  const curvePoints = dsp.bandGains
    .map((gain, i) => {
      const x = (i / (EQ_FREQUENCIES.length - 1)) * 600;
      const y = 50 - (gain / 12) * 40;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[34px] items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Now Playing</span>
          </button>
          <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            MSEB, Parametric EQ & DSP
          </h1>
          <p className="text-sm text-slate-500 dark:text-zinc-400">
            64-bit float tone shaping with MSEB tuner, 10-band Graphic EQ, unlimited Parametric EQ, and headphone crossfeed.
          </p>
        </div>

        {/* Pure Mode vs DSP Mode Toggle */}
        <div
          role="group"
          aria-label="Signal processing mode"
          className="grid grid-cols-2 sm:inline-flex items-center rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.04] p-1 backdrop-blur-md w-full sm:w-auto"
        >
          <button
            type="button"
            onClick={() => onChangeDsp({ pureMode: true })}
            style={dsp.pureMode ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
            className={`min-h-[40px] rounded-lg px-2.5 sm:px-4 py-1.5 text-[11px] sm:text-xs font-semibold text-center transition-colors ${
              dsp.pureMode ? '' : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
            }`}
          >
            Pure Mode (Bit-Perfect)
          </button>
          <button
            type="button"
            onClick={() => onChangeDsp({ pureMode: false, eqEnabled: true })}
            className={`min-h-[40px] rounded-lg px-2.5 sm:px-4 py-1.5 text-[11px] sm:text-xs font-semibold text-center transition-colors ${
              !dsp.pureMode
                ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
            }`}
          >
            DSP Mode (EQ + MSEB)
          </button>
        </div>
      </div>

      {isPureBypassed && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-5 py-4 text-sm text-slate-800 dark:text-amber-200">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <span>
              <strong>Pure Bit-Perfect Mode is active.</strong> MSEB, EQ, Crossfeed, and ReplayGain are bypassed for unmodified PCM streaming.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onChangeDsp({ pureMode: false, eqEnabled: true })}
            style={{ backgroundColor: accentColor, color: accentInkColor }}
            className="min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 hover:opacity-90"
          >
            Switch to DSP Mode
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 8 Columns: MSEB / Graphic EQ / Parametric EQ */}
        <div className="min-w-0 lg:col-span-8 rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#11131b]/90 p-5 md:p-6 backdrop-blur-md space-y-5">
          {/* Sub-Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Equalizer engines"
              className="flex flex-wrap sm:inline-flex max-w-full rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-100 dark:bg-black/30 p-1 gap-1"
            >
              {(
                [
                  { id: 'mseb', label: 'MSEB Tuner' },
                  { id: 'graphic', label: '10-Band Graphic' },
                  { id: 'parametric', label: 'Parametric EQ' },
                ] as { id: EqSubTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={subTab === tab.id}
                  onClick={() => {
                    setSubTab(tab.id);
                    if (tab.id === 'graphic') {
                      onChangeDsp({ eqMode: 'graphic' });
                    } else if (tab.id === 'parametric') {
                      onChangeDsp({ eqMode: 'parametric' });
                    }
                  }}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    subTab === tab.id
                      ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {subTab !== 'mseb' && (
              <button
                type="button"
                onClick={() =>
                  onChangeDsp({
                    pureMode: false,
                    eqEnabled: !dsp.eqEnabled,
                  })
                }
                aria-pressed={dsp.eqEnabled && !dsp.pureMode}
                style={
                  dsp.eqEnabled && !dsp.pureMode
                    ? { backgroundColor: `${accentColor}22`, borderColor: `${accentColor}66`, color: accentColor }
                    : undefined
                }
                className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold border transition-colors ${
                  dsp.eqEnabled && !dsp.pureMode
                    ? ''
                    : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-white/[0.08]'
                }`}
              >
                {dsp.eqEnabled && !dsp.pureMode ? 'EQ: Enabled' : 'EQ: Bypassed'}
              </button>
            )}
          </div>

          {/* SUBTAB 1: MSEB AUDIOPHILE TUNER */}
          {subTab === 'mseb' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
                      MageSound Eight-Ball (MSEB) Tuner
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      Sculpt musical character without guessing raw Q values or frequencies.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={dsp.mseb.enabled && !dsp.pureMode}
                    onClick={() =>
                      onChangeDsp({
                        pureMode: false,
                        mseb: { ...dsp.mseb, enabled: !dsp.mseb.enabled },
                      })
                    }
                    style={
                      dsp.mseb.enabled && !dsp.pureMode
                        ? { backgroundColor: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[36px] rounded-xl px-3.5 text-xs font-semibold ${
                      dsp.mseb.enabled && !dsp.pureMode
                        ? ''
                        : 'border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    {dsp.mseb.enabled && !dsp.pureMode ? 'MSEB On' : 'MSEB Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeDsp({
                        mseb: {
                          enabled: false,
                          bass: 0,
                          warmth: 0,
                          vocal: 0,
                          air: 0,
                          sibilance: 0,
                          soundstage: 0,
                        },
                      })
                    }
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.04] px-3 text-xs text-slate-700 dark:text-zinc-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {(
                  [
                    { key: 'bass', label: 'Overall Bass (Sub & Punch)', left: 'Lean', right: 'Deep', min: -10, max: 10 },
                    { key: 'warmth', label: 'Temperature / Warmth', left: 'Cool', right: 'Warm', min: -10, max: 10 },
                    { key: 'vocal', label: 'Vocal Presence', left: 'Recessed', right: 'Forward', min: -10, max: 10 },
                    { key: 'air', label: 'Ultra-High Air', left: 'Smooth', right: 'Airy', min: -10, max: 10 },
                    { key: 'sibilance', label: 'Sibilance / Crispness', left: 'Softened', right: 'Crisp', min: -10, max: 10 },
                    { key: 'soundstage', label: 'Soundstage Spatial Width', left: 'Intimate', right: 'Wide', min: 0, max: 100 },
                  ] as const
                ).map((item) => {
                  const val = dsp.mseb[item.key];
                  return (
                    <div
                      key={item.key}
                      className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-black/25 p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <label htmlFor={`mseb-${item.key}`} className="font-medium text-slate-800 dark:text-zinc-200">
                          {item.label}
                        </label>
                        <span className="font-mono font-semibold tabular-nums" style={{ color: accentColor }}>
                          {item.key === 'soundstage' ? `${val}%` : val > 0 ? `+${val}` : val}
                        </span>
                      </div>
                      <input
                        id={`mseb-${item.key}`}
                        type="range"
                        min={item.min}
                        max={item.max}
                        step={1}
                        value={val}
                        onChange={(e) => handleMsebChange({ [item.key]: Number(e.target.value) })}
                        className="vesper-slider w-full"
                      />
                      <div className="flex justify-between text-[11px] text-slate-400 dark:text-zinc-500">
                        <span>{item.left}</span>
                        <span>{item.right}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* SUBTAB 2: 10-BAND GRAPHIC EQ */}
          {subTab === 'graphic' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {presets.map((preset) => {
                    const active = dsp.activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onSelectPreset(preset)}
                        style={active ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                        className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                          active
                            ? ''
                            : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.1]'
                        }`}
                      >
                        {preset.name}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onChangeDsp({
                      activePresetId: 'flat',
                      bandGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                    })
                  }
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.04] px-3 text-xs text-slate-700 dark:text-zinc-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Flatten</span>
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.06] bg-slate-900 dark:bg-black/35 p-2.5">
                <svg viewBox="0 0 600 100" className="h-16 w-full" aria-hidden="true">
                  <line x1="0" y1="50" x2="600" y2="50" stroke="rgba(255,255,255,0.14)" strokeDasharray="4 4" />
                  <polyline
                    fill="none"
                    stroke={isPureBypassed ? '#71717a' : accentColor}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={curvePoints}
                  />
                </svg>
              </div>

              <div className="grid grid-cols-5 sm:grid-cols-10 gap-3 pt-1">
                {EQ_FREQUENCIES.map((freq, idx) => {
                  const gain = dsp.bandGains[idx] ?? 0;
                  return (
                    <div key={freq} className="flex flex-col items-center gap-1.5">
                      <span className="font-mono text-[11px] tabular-nums" style={{ color: accentColor }}>
                        {gain > 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)}
                      </span>
                      <label htmlFor={`eq-band-${freq}`} className="sr-only">
                        {freq} Hz band gain in dB
                      </label>
                      <input
                        id={`eq-band-${freq}`}
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={gain}
                        onChange={(e) => handleBandChange(idx, Number(e.target.value))}
                        className="vesper-slider h-24 w-6 [writing-mode:vertical-lr] [direction:rtl]"
                      />
                      <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        {formatFreqLabel(freq)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-200 dark:border-white/[0.06] pt-4">
                <form onSubmit={handleSavePreset} className="flex min-w-0 flex-1 items-center gap-2">
                  <label htmlFor="custom-preset-name" className="sr-only">
                    Custom preset name
                  </label>
                  <input
                    id="custom-preset-name"
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="New preset name..."
                    className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-black/30 px-3 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 text-white dark:bg-white/[0.08] dark:text-zinc-100 px-3.5 text-xs font-medium hover:opacity-90"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Preset</span>
                  </button>
                </form>

                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.04] px-3.5 text-xs font-medium text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.08]">
                  <Upload className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Import AutoEQ (.txt)</span>
                  <input
                    type="file"
                    accept=".txt,.json"
                    className="sr-only"
                    onChange={(e) => void handleAutoEqImport(e.target.files?.[0])}
                  />
                </label>
              </div>
              {importFeedback && (
                <p className="text-xs font-medium" style={{ color: accentColor }}>
                  {importFeedback}
                </p>
              )}
            </div>
          )}

          {/* SUBTAB 3: UNLIMITED PARAMETRIC EQ */}
          {subTab === 'parametric' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sliders className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
                    Parametric Equalizer ({dsp.parametricBands.length} bands)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={handleAddParametricBand}
                  style={{ backgroundColor: accentColor, color: accentInkColor }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold hover:opacity-90"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add PEQ Band</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {dsp.parametricBands.map((band, idx) => (
                  <div
                    key={band.id}
                    className="grid grid-cols-1 gap-3 sm:grid-cols-12 items-center rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-black/25 p-3.5 text-xs"
                  >
                    <div className="sm:col-span-2 flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={band.enabled}
                        aria-label={`Enable band ${idx + 1}`}
                        onChange={(e) => handleUpdateParametricBand(band.id, { enabled: e.target.checked })}
                        className="h-4 w-4"
                        style={{ accentColor }}
                      />
                      <span className="font-mono font-semibold text-slate-700 dark:text-zinc-200">
                        B{idx + 1}
                      </span>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="sr-only" htmlFor={`peq-type-${band.id}`}>
                        Filter type
                      </label>
                      <select
                        id={`peq-type-${band.id}`}
                        value={band.type}
                        onChange={(e) =>
                          handleUpdateParametricBand(band.id, {
                            type: e.target.value as ParametricFilterType,
                          })
                        }
                        className="h-9 w-full rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-zinc-900 px-2 text-xs text-slate-900 dark:text-zinc-100"
                      >
                        <option value="peaking">Peaking</option>
                        <option value="lowshelf">Low Shelf</option>
                        <option value="highshelf">High Shelf</option>
                        <option value="highpass">High Pass</option>
                        <option value="lowpass">Low Pass</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <div className="flex justify-between font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        <span>Hz</span>
                        <span>{band.freqHz}</span>
                      </div>
                      <input
                        type="number"
                        min={20}
                        max={20000}
                        step={10}
                        aria-label={`Band ${idx + 1} frequency in Hz`}
                        value={band.freqHz}
                        onChange={(e) =>
                          handleUpdateParametricBand(band.id, {
                            freqHz: Math.max(20, Math.min(20000, Number(e.target.value) || 20)),
                          })
                        }
                        className="h-8 w-full rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-zinc-900 px-2 font-mono text-xs text-slate-900 dark:text-zinc-100"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <div className="flex justify-between font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        <span>Gain</span>
                        <span style={{ color: accentColor }}>
                          {band.gainDb > 0 ? `+${band.gainDb}` : band.gainDb} dB
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-15}
                        max={15}
                        step={0.5}
                        aria-label={`Band ${idx + 1} gain in dB`}
                        value={band.gainDb}
                        onChange={(e) =>
                          handleUpdateParametricBand(band.id, { gainDb: Number(e.target.value) })
                        }
                        className="vesper-slider w-full"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <div className="flex justify-between font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        <span>Q</span>
                        <span>{band.q.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={12}
                        step={0.1}
                        aria-label={`Band ${idx + 1} Q factor`}
                        value={band.q}
                        onChange={(e) =>
                          handleUpdateParametricBand(band.id, { q: Number(e.target.value) })
                        }
                        className="vesper-slider w-full"
                      />
                    </div>

                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveParametricBand(band.id)}
                        aria-label={`Delete band ${idx + 1}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-500/15 hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right 4 Columns: Pre-amp, Crossfeed, Channel Matrix, Resampler & ReplayGain */}
        <div className="min-w-0 lg:col-span-4 rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-5 sm:p-6 backdrop-blur-md space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Pre-amp, Crossfeed & Matrix
          </h2>

          {/* Pre-amp + Auto Pre-amp */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-black/25 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="preamp-slider" className="font-medium text-slate-700 dark:text-zinc-300">
                Pre-amp Headroom
              </label>
              <span className="font-mono tabular-nums font-semibold" style={{ color: accentColor }}>
                {(dsp.autoPreamp ? computedAutoPreamp : dsp.preampDb).toFixed(1)} dB
              </span>
            </div>
            <input
              id="preamp-slider"
              type="range"
              min={-12}
              max={6}
              step={0.5}
              disabled={dsp.autoPreamp}
              value={dsp.autoPreamp ? computedAutoPreamp : dsp.preampDb}
              onChange={(e) => onChangeDsp({ pureMode: false, preampDb: Number(e.target.value) })}
              className="vesper-slider w-full disabled:opacity-50"
            />
            <label className="flex cursor-pointer items-center justify-between text-xs text-slate-600 dark:text-zinc-400">
              <span>Auto Pre-amp Clipping Guard</span>
              <input
                type="checkbox"
                checked={dsp.autoPreamp}
                onChange={(e) => onChangeDsp({ pureMode: false, autoPreamp: e.target.checked })}
                className="h-4 w-4"
                style={{ accentColor }}
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <label htmlFor="crossfeed-slider" className="text-slate-700 dark:text-zinc-300">
                Headphone Crossfeed
              </label>
              <span className="font-mono tabular-nums text-slate-800 dark:text-zinc-200">{dsp.crossfeedPct}%</span>
            </div>
            <input
              id="crossfeed-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={dsp.crossfeedPct}
              onChange={(e) => onChangeDsp({ pureMode: false, crossfeedPct: Number(e.target.value) })}
              className="vesper-slider w-full"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <label htmlFor="bass-boost-slider" className="text-slate-700 dark:text-zinc-300">
                Bass Boost Shelf
              </label>
              <span className="font-mono tabular-nums" style={{ color: accentColor }}>
                +{dsp.bassBoostDb} dB
              </span>
            </div>
            <input
              id="bass-boost-slider"
              type="range"
              min={0}
              max={12}
              step={1}
              value={dsp.bassBoostDb}
              onChange={(e) => onChangeDsp({ pureMode: false, bassBoostDb: Number(e.target.value) })}
              className="vesper-slider w-full"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <label htmlFor="balance-slider" className="text-slate-700 dark:text-zinc-300">
                Channel Balance (L / R)
              </label>
              <span className="font-mono tabular-nums text-slate-800 dark:text-zinc-200">
                {dsp.balance === 0
                  ? 'Center'
                  : dsp.balance < 0
                  ? `L ${Math.round(Math.abs(dsp.balance) * 100)}%`
                  : `R ${Math.round(dsp.balance * 100)}%`}
              </span>
            </div>
            <input
              id="balance-slider"
              type="range"
              min={-1}
              max={1}
              step={0.05}
              value={dsp.balance}
              onChange={(e) => onChangeDsp({ pureMode: false, balance: Number(e.target.value) })}
              className="vesper-slider w-full"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <label htmlFor="crossfade-slider" className="text-slate-700 dark:text-zinc-300">
                Gapless / Crossfade
              </label>
              <span className="font-mono tabular-nums text-slate-800 dark:text-zinc-200">
                {dsp.crossfadeSec === 0 ? 'Gapless (0s)' : `${dsp.crossfadeSec}s`}
              </span>
            </div>
            <input
              id="crossfade-slider"
              type="range"
              min={0}
              max={12}
              step={1}
              value={dsp.crossfadeSec}
              onChange={(e) => onChangeDsp({ pureMode: false, crossfadeSec: Number(e.target.value) })}
              className="vesper-slider w-full"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <label htmlFor="speed-slider" className="text-slate-700 dark:text-zinc-300">
                Playback Speed
              </label>
              <span className="font-mono tabular-nums text-slate-800 dark:text-zinc-200">
                {dsp.playbackSpeed.toFixed(2)}x
              </span>
            </div>
            <input
              id="speed-slider"
              type="range"
              min={0.5}
              max={2.0}
              step={0.05}
              value={dsp.playbackSpeed}
              onChange={(e) => onChangeDsp({ pureMode: false, playbackSpeed: Number(e.target.value) })}
              className="vesper-slider w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div>
              <label htmlFor="resampler-select" className="block text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                Resampler Quality
              </label>
              <select
                id="resampler-select"
                value={dsp.resamplerQuality}
                onChange={(e) =>
                  onChangeDsp({ pureMode: false, resamplerQuality: e.target.value as ResamplerQuality })
                }
                className="h-9 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-zinc-900 px-2.5 text-xs text-slate-900 dark:text-zinc-100"
              >
                <option value="standard">Standard</option>
                <option value="sox-high">SoX High</option>
                <option value="ultra-64bit">Ultra 64-bit</option>
              </select>
            </div>
            <div>
              <label htmlFor="replaygain-select" className="block text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                ReplayGain
              </label>
              <select
                id="replaygain-select"
                value={dsp.replayGainMode}
                onChange={(e) =>
                  onChangeDsp({ pureMode: false, replayGainMode: e.target.value as ReplayGainMode })
                }
                className="h-9 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-zinc-900 px-2.5 text-xs text-slate-900 dark:text-zinc-100"
              >
                <option value="off">Off</option>
                <option value="track">Track Gain</option>
                <option value="album">Album Gain</option>
              </select>
            </div>
          </div>

          {/* Channel Swap / Mono Sum / Loudness */}
          <div className="flex flex-wrap gap-2 border-t border-slate-200 dark:border-white/[0.06] pt-3">
            <button
              type="button"
              aria-pressed={dsp.channelSwap}
              onClick={() => onChangeDsp({ pureMode: false, channelSwap: !dsp.channelSwap })}
              style={
                dsp.channelSwap ? { backgroundColor: accentColor, color: accentInkColor } : undefined
              }
              className={`min-h-[34px] flex-1 rounded-lg px-2.5 text-xs font-medium ${
                dsp.channelSwap
                  ? ''
                  : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300'
              }`}
            >
              Swap L/R
            </button>
            <button
              type="button"
              aria-pressed={dsp.monoMode}
              onClick={() => onChangeDsp({ pureMode: false, monoMode: !dsp.monoMode })}
              style={dsp.monoMode ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
              className={`min-h-[34px] flex-1 rounded-lg px-2.5 text-xs font-medium ${
                dsp.monoMode
                  ? ''
                  : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300'
              }`}
            >
              Mono Sum
            </button>
            <button
              type="button"
              aria-pressed={dsp.loudnessEnabled}
              onClick={() => onChangeDsp({ pureMode: false, loudnessEnabled: !dsp.loudnessEnabled })}
              style={
                dsp.loudnessEnabled ? { backgroundColor: accentColor, color: accentInkColor } : undefined
              }
              className={`min-h-[34px] flex-1 rounded-lg px-2.5 text-xs font-medium ${
                dsp.loudnessEnabled
                  ? ''
                  : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300'
              }`}
            >
              Loudness
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
