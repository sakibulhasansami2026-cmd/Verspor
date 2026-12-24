import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, BookmarkPlus, Check, CloudRain, FlaskConical, Headphones, Mic2, Music2, Plus, RotateCcw, Save, Search, ShieldCheck, Sliders, Sparkles, Trash2, Upload, Volume2 } from 'lucide-react';
import { getSystemAudioEffectsInfo, openSystemAudioEffectsPanel } from '../core/androidBridge';
import {
  AUTO_EQ_PROFILES,
  buildAutoEqParametricBands,
  filterAutoEqProfiles,
  parseAutoEqParametricTxt,
  type AutoEqCategory,
  type AutoEqProfile,
} from '../core/autoEqProfiles';
import { computeAutoPreampDb, computeCumulativeHeadroomDb } from '../core/libraryEngine';
import { EQ_FREQUENCIES } from '../core/types';
import type {
  AmbientSoundClarity,
  AmbientSoundMode,
  AnalogWarmthMode,
  DspSettings,
  EqPreset,
  MsebSettings,
  ParametricBand,
  ParametricFilterType,
  ReplayGainMode,
  ResamplerQuality,
  ReverbPreset,
} from '../core/types';

interface EqualizerViewProps {
  dsp: DspSettings;
  presets: EqPreset[];
  isDacBitPerfect: boolean;
  savedProfileDeviceName?: string | null;
  currentFolderPath?: string | null;
  hasSavedFolderPreset?: boolean;
  onSaveFolderPreset?: (folderPath: string) => void;
  onClearFolderPreset?: (folderPath: string) => void;
  onOpenAbxTest?: () => void;
  ambientSoundMode?: AmbientSoundMode;
  ambientSoundVolumePct?: number;
  ambientSoundClarity?: AmbientSoundClarity;
  onChangeAmbientSound?: (patch: {
    ambientSoundMode?: AmbientSoundMode;
    ambientSoundVolumePct?: number;
    ambientSoundClarity?: AmbientSoundClarity;
  }) => void;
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

interface VerticalEqFaderProps {
  id: string;
  freqHz: number;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  accentColor: string;
  bypassed: boolean;
  onChange: (nextValue: number) => void;
}

const VerticalEqFader = memo(function VerticalEqFader({
  id,
  freqHz,
  value,
  min = -12,
  max = 12,
  step = 0.5,
  accentColor,
  bypassed,
  onChange,
}: VerticalEqFaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingPointerRef = useRef<number | null>(null);
  const [isActiveDrag, setIsActiveDrag] = useState(false);

  const clamped = Math.max(min, Math.min(max, Number.isFinite(value) ? value : 0));
  const normalized = (clamped - min) / Math.max(0.0001, max - min); // 0 at bottom (-12), 1 at top (+12)
  const zeroNormalized = (0 - min) / Math.max(0.0001, max - min); // 0.5

  const commitFromClientY = useCallback(
    (clientY: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pad = 10; // half of thumb diameter so center reaches exact extremes cleanly
      const usable = Math.max(1, rect.height - pad * 2);
      const ratio = 1 - Math.max(0, Math.min(1, (clientY - (rect.top + pad)) / usable));
      const raw = min + ratio * (max - min);
      const snapped = Math.round(raw / step) * step;
      const next = Math.max(min, Math.min(max, Number(snapped.toFixed(2))));
      onChange(next);
    },
    [min, max, step, onChange]
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    draggingPointerRef.current = e.pointerId;
    setIsActiveDrag(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore WebView capture failure
    }
    commitFromClientY(e.clientY);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingPointerRef.current !== e.pointerId) return;
    e.stopPropagation();
    commitFromClientY(e.clientY);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingPointerRef.current !== e.pointerId) return;
    draggingPointerRef.current = null;
    setIsActiveDrag(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture release error
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    let delta = 0;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') delta = step;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') delta = -step;
    else if (e.key === 'PageUp') delta = 2;
    else if (e.key === 'PageDown') delta = -2;
    else if (e.key === 'Home') {
      e.preventDefault();
      onChange(max);
      return;
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(min);
      return;
    } else {
      return;
    }
    e.preventDefault();
    const next = Math.max(min, Math.min(max, Number((clamped + delta).toFixed(2))));
    onChange(next);
  };

  const fillBottomPct = Math.min(normalized, zeroNormalized) * 100;
  const fillHeightPct = Math.abs(normalized - zeroNormalized) * 100;
  const activeTint = bypassed ? '#94a3b8' : accentColor;

  return (
    <div
      id={id}
      ref={trackRef}
      role="slider"
      tabIndex={0}
      data-no-swipe
      aria-label={`${freqHz} Hz band gain in dB`}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clamped}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => onChange(0)}
      onKeyDown={handleKeyDown}
      style={{ touchAction: 'none' }}
      className="relative flex h-40 sm:h-44 w-full cursor-pointer items-center justify-center rounded-xl bg-white/[0.04] select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
    >
      {/* Zero dB center reference notch */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-1.5 top-1/2 h-px -translate-y-1/2 bg-white/20"
      />

      {/* Full vertical rail geometry padded 10px top & bottom for exact thumb centering */}
      <div
        aria-hidden="true"
        className="pointer-events-none relative h-[calc(100%-20px)] w-full flex justify-center"
      >
        {/* Recessed track */}
        <div className="relative h-full w-[4px] rounded-full bg-white/15 overflow-hidden">
          {/* Active glow fill from 0 dB center */}
          <div
            className="absolute inset-x-0 rounded-full"
            style={{
              bottom: `${fillBottomPct}%`,
              height: `${Math.max(fillHeightPct, 0)}%`,
              backgroundColor: activeTint,
              boxShadow: bypassed ? undefined : `0 0 10px ${activeTint}88`,
            }}
          />
        </div>

        {/* Interactive thumb positioned cleanly from 0% (bottom) to 100% (top) */}
        <span
          className="absolute left-1/2 rounded-full bg-white transition-transform duration-100"
          style={{
            bottom: `${normalized * 100}%`,
            width: isActiveDrag ? '20px' : '18px',
            height: isActiveDrag ? '20px' : '18px',
            border: `2.5px solid ${activeTint}`,
            boxShadow: isActiveDrag
              ? `0 0 0 4px ${activeTint}33, 0 3px 10px rgba(0,0,0,0.45)`
              : '0 2px 8px rgba(0, 0, 0, 0.42)',
            transform: isActiveDrag
              ? 'translate(-50%, 50%) scale(1.12)'
              : 'translate(-50%, 50%) scale(1)',
          }}
        />
      </div>
    </div>
  );
});

export const EqualizerView = memo(function EqualizerView({
  dsp,
  presets,
  isDacBitPerfect,
  savedProfileDeviceName = null,
  currentFolderPath = null,
  hasSavedFolderPreset = false,
  onSaveFolderPreset,
  onClearFolderPreset,
  onOpenAbxTest,
  ambientSoundMode = 'off',
  ambientSoundVolumePct = 42,
  ambientSoundClarity = 'crisp',
  onChangeAmbientSound,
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
  const [effectsNotice, setEffectsNotice] = useState<string | null>(null);
  const [autoEqOpen, setAutoEqOpen] = useState(Boolean(dsp.activeAutoEqProfileId));
  const [autoEqQuery, setAutoEqQuery] = useState('');
  const [autoEqCategory, setAutoEqCategory] = useState<AutoEqCategory | 'ALL'>('ALL');
  const systemEffectsInfo = useMemo(() => getSystemAudioEffectsInfo(), []);
  const filteredAutoEqProfiles = useMemo(
    () => filterAutoEqProfiles(autoEqQuery, autoEqCategory),
    [autoEqQuery, autoEqCategory]
  );
  const activeAutoEqProfile = useMemo(
    () => AUTO_EQ_PROFILES.find((p) => p.id === dsp.activeAutoEqProfileId) ?? null,
    [dsp.activeAutoEqProfileId]
  );

  const isPureBypassed = dsp.pureMode && isDacBitPerfect;
  const computedAutoPreamp = Math.min(computeAutoPreampDb(dsp), computeCumulativeHeadroomDb(dsp));
  const eqEngine = dsp.equalizerEngine ?? 'studio';
  const isSystemEq = eqEngine === 'system';

  const handleApplyAutoEqProfile = (profile: AutoEqProfile) => {
    setSubTab('parametric');
    onChangeDsp({
      pureMode: false,
      eqEnabled: true,
      eqMode: 'parametric',
      equalizerEngine: 'studio',
      activeAutoEqProfileId: profile.id,
      preampDb: profile.preampDb,
      parametricBands: buildAutoEqParametricBands(profile),
    });
  };

  const handleClearAutoEqProfile = () => {
    onChangeDsp({
      activeAutoEqProfileId: null,
      preampDb: 0,
    });
  };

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
      const label = file.name.replace(/\.[^.]+$/, '');
      const peq = parseAutoEqParametricTxt(text);
      if (peq && peq.bands.length > 0) {
        setSubTab('parametric');
        onChangeDsp({
          pureMode: false,
          eqEnabled: true,
          eqMode: 'parametric',
          equalizerEngine: 'studio',
          activeAutoEqProfileId: null,
          preampDb: peq.preampDb,
          parametricBands: peq.bands,
        });
        setImportFeedback(`Imported AutoEQ Parametric EQ (${peq.bands.length} bands) for "${label}".`);
        return;
      }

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
        onSaveCustomPreset(`AutoEQ: ${label}`, parsed);
        setImportFeedback(`Imported AutoEQ Graphic EQ profile "${label}".`);
      } else {
        setImportFeedback('Could not recognize ParametricEQ or GraphicEQ bands in that file.');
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
    <section className="space-y-3.5 sm:space-y-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onBack}
              className="vesper-liquid-btn inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-slate-800 dark:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back</span>
            </button>
            <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
              Equalizer &amp; DSP
            </h1>
            <p className="hidden sm:block text-xs text-slate-500 dark:text-zinc-400">
              10-band Graphic EQ, MSEB tonal shaping, unlimited Parametric EQ, and crossfeed.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Folder Auto-Preset & ABX Test Quick Actions */}
          {currentFolderPath && onSaveFolderPreset && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSaveFolderPreset(currentFolderPath)}
                className="vesper-liquid-pill inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[11px] font-semibold text-slate-800 dark:text-zinc-100 hover:brightness-105"
              >
                <BookmarkPlus className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                <span>{hasSavedFolderPreset ? 'Update Folder EQ' : 'Save for Folder'}</span>
              </button>
              {hasSavedFolderPreset && onClearFolderPreset && (
                <button
                  type="button"
                  onClick={() => onClearFolderPreset(currentFolderPath)}
                  title="Remove saved folder auto-preset"
                  className="vesper-liquid-btn inline-flex min-h-[36px] items-center gap-1 rounded-full px-3 text-[11px] font-semibold text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {onOpenAbxTest && (
            <button
              type="button"
              onClick={onOpenAbxTest}
              className="vesper-liquid-pill inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[11px] font-semibold text-slate-800 dark:text-zinc-100 hover:brightness-105"
            >
              <FlaskConical className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
              <span>ABX Test</span>
            </button>
          )}

          {/* Pure Mode vs DSP Mode Toggle */}
          <div
            role="group"
            aria-label="Signal processing mode"
            className="vesper-ios-segmented grid grid-cols-2 sm:inline-flex items-center rounded-full p-1 w-full sm:w-auto ring-1 ring-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => onChangeDsp({ pureMode: true })}
              className={`min-h-[36px] rounded-full px-2.5 sm:px-4 py-1 text-[11px] sm:text-xs font-semibold text-center whitespace-nowrap transition-all ${
                dsp.pureMode
                  ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Pure Bit-Perfect
            </button>
            <button
              type="button"
              onClick={() => onChangeDsp({ pureMode: false, eqEnabled: true })}
              className={`min-h-[36px] rounded-full px-2.5 sm:px-4 py-1 text-[11px] sm:text-xs font-semibold text-center whitespace-nowrap transition-all ${
                !dsp.pureMode
                  ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              DSP Active (EQ)
            </button>
          </div>
        </div>
      </div>

      {isPureBypassed && (
        <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-slate-800 dark:text-amber-200">
          <div className="flex min-w-0 items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <span className="truncate">
              <strong>Pure Mode active</strong> — EQ bypassed for bit-perfect PCM
            </span>
          </div>
          <button
            type="button"
            onClick={() => onChangeDsp({ pureMode: false, eqEnabled: true })}
            style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
            className="vesper-liquid-btn-accent min-h-[32px] rounded-full px-3.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
          >
            Enable DSP
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left 8 Columns: Dual EQ Engine + MSEB / Graphic EQ / Parametric EQ */}
        <div className="vesper-ios-group min-w-0 lg:col-span-8 rounded-[26px] p-3.5 sm:p-5 md:p-6 space-y-3.5">
          {/* Dual Equalizer Engine Toggle: Studio Headroom EQ vs Phone System EQ */}
          <div className="vesper-glass-inset rounded-2xl p-2.5 sm:px-3.5 space-y-2.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  Equalizer Engine
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {isSystemEq && !dsp.eqEnabled
                    ? 'App EQ turned OFF — only your phone’s built-in System EQ / Dolby shapes sound.'
                    : isSystemEq
                    ? 'Uses Android phone built-in Equalizer hardware/system effect (clean OEM tuning).'
                    : '64-bit Studio float EQ with cumulative anti-clipping headroom (zero bass crackle).'}
                </div>
              </div>
              <div
                role="group"
                aria-label="Equalizer processing engine"
                className="vesper-ios-segmented grid grid-cols-2 shrink-0 rounded-full p-1 gap-1"
              >
                <button
                  type="button"
                  data-testid="eq-engine-studio"
                  onClick={() =>
                    onChangeDsp({
                      pureMode: false,
                      eqEnabled: true,
                      equalizerEngine: 'studio',
                    })
                  }
                  className={`min-h-[32px] rounded-full px-3 text-[11px] font-semibold whitespace-nowrap transition-all ${
                    !isSystemEq && !dsp.pureMode
                      ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Studio Headroom EQ
                </button>
                <button
                  type="button"
                  data-testid="eq-engine-system"
                  onClick={() =>
                    onChangeDsp({
                      pureMode: false,
                      eqEnabled: true,
                      equalizerEngine: 'system',
                    })
                  }
                  className={`min-h-[32px] rounded-full px-3 text-[11px] font-semibold whitespace-nowrap transition-all ${
                    isSystemEq && dsp.eqEnabled && !dsp.pureMode
                      ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Phone System EQ
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-200/70 dark:border-white/[0.06] pt-2.5">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  Turn Off Verspor App EQ (Phone EQ Only)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Use this if your phone&apos;s built-in EQ already works and you want zero app EQ interference.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                data-testid="eq-phone-only-switch"
                aria-checked={isSystemEq && !dsp.eqEnabled && !dsp.pureMode}
                onClick={() => {
                  const currentlyOff = isSystemEq && !dsp.eqEnabled && !dsp.pureMode;
                  if (currentlyOff) {
                    onChangeDsp({
                      pureMode: false,
                      equalizerEngine: 'studio',
                      eqEnabled: true,
                    });
                  } else {
                    onChangeDsp({
                      pureMode: false,
                      equalizerEngine: 'system',
                      eqEnabled: false,
                      bassBoostDb: 0,
                      loudnessEnabled: false,
                      analogWarmthMode: 'off',
                      virtualizerPct: 0,
                      crossfeedPct: 0,
                      mseb: { ...dsp.mseb, enabled: false },
                    });
                  }
                }}
                style={
                  isSystemEq && !dsp.eqEnabled && !dsp.pureMode
                    ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    : undefined
                }
                className={`min-h-[34px] shrink-0 rounded-full px-3.5 text-[11px] font-semibold transition-all ${
                  isSystemEq && !dsp.eqEnabled && !dsp.pureMode
                    ? 'vesper-liquid-btn-accent'
                    : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                }`}
              >
                {isSystemEq && !dsp.eqEnabled && !dsp.pureMode ? 'App EQ Off' : 'Use Phone Only'}
              </button>
            </div>
          </div>

          {(systemEffectsInfo === null || systemEffectsInfo.supported) && (
            <div className="vesper-glass-inset flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                  {systemEffectsInfo?.panelTitle ?? 'Phone Sound Effects & OEM Equalizer'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                  {systemEffectsInfo
                    ? systemEffectsInfo.isNativeEffectPanel
                      ? `Open your device's built-in ${systemEffectsInfo.panelTitle} panel attached to Verspor's audio session.`
                      : `Open ${systemEffectsInfo.panelTitle} on this phone to configure system audio options.`
                    : 'Auto-detects your phone’s native effects (Dolby Atmos, DeepField, SoundAlive, Xiaomi Sound, MusicFX) inside the Android APK.'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const opened = openSystemAudioEffectsPanel();
                  if (!opened) {
                    setEffectsNotice(
                      systemEffectsInfo === null
                        ? 'System phone effects launch inside the Android APK. On web or unsupported devices, use 10-Band EQ & Studio presets here.'
                        : 'This device does not expose an external system sound effects panel. Use Phone System EQ or Studio Headroom EQ below.'
                    );
                  } else {
                    setEffectsNotice(null);
                  }
                }}
                style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
                className="vesper-liquid-btn-accent inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
              >
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {systemEffectsInfo ? `Open ${systemEffectsInfo.panelTitle}` : 'Open Phone Effects'}
                </span>
              </button>
            </div>
          )}

          {systemEffectsInfo && !systemEffectsInfo.supported && (
            <div className="vesper-glass-inset rounded-2xl px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-zinc-400">
              No OEM audio effects panel was detected on this device; use Studio Headroom EQ or Phone System EQ below.
            </div>
          )}

          {effectsNotice && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-slate-700 dark:text-amber-200">
              {effectsNotice}
            </div>
          )}

          {isSystemEq && !dsp.pureMode && (
            <div className="vesper-glass-inset rounded-xl px-3 py-2 text-[11px] text-slate-600 dark:text-zinc-300">
              {!dsp.eqEnabled ? (
                <>
                  <strong>Phone EQ Only active:</strong> Verspor&apos;s in-app EQ, MSEB, Bass Boost, and virtualizer are completely off so only your phone&apos;s system equalizer processes audio.
                </>
              ) : (
                <>
                  <strong>Phone System EQ active:</strong> 10-Band EQ and Bass Boost route through Android&apos;s native session Equalizer. Software MSEB/Parametric pre-amp is bypassed to prevent double-EQ distortion.
                </>
              )}
            </div>
          )}

          {/* AutoEQ Headphone & IEM Target Profiles */}
          <div className="vesper-glass-inset rounded-2xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setAutoEqOpen((o) => !o)}
                className="flex min-h-[36px] items-center gap-2 text-left"
              >
                <Headphones className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
                    AutoEQ Headphone &amp; IEM Profiles ({AUTO_EQ_PROFILES.length})
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {activeAutoEqProfile
                      ? `Active: ${activeAutoEqProfile.brand} ${activeAutoEqProfile.model} (${activeAutoEqProfile.targetCurve})`
                      : 'Harman / IEF Neutral parametric correction curves'}
                  </div>
                </div>
              </button>
              <div className="flex items-center gap-1.5">
                {activeAutoEqProfile && (
                  <button
                    type="button"
                    onClick={handleClearAutoEqProfile}
                    className="vesper-liquid-btn min-h-[32px] rounded-full px-3 text-[11px] font-medium text-slate-700 dark:text-zinc-200"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAutoEqOpen((o) => !o)}
                  style={autoEqOpen ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined}
                  className={`min-h-[32px] rounded-full px-3 text-[11px] font-semibold ${
                    autoEqOpen ? 'vesper-liquid-btn-accent' : 'vesper-liquid-btn text-slate-700 dark:text-zinc-100'
                  }`}
                >
                  {autoEqOpen ? 'Hide' : 'Browse'}
                </button>
              </div>
            </div>

            {autoEqOpen && (
              <div className="space-y-2.5 pt-1 border-t border-slate-200/70 dark:border-white/[0.06]">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                    <input
                      type="search"
                      value={autoEqQuery}
                      onChange={(e) => setAutoEqQuery(e.target.value)}
                      placeholder="Search Moondrop, Sony, KZ, Sennheiser..."
                      aria-label="Search AutoEQ headphone profiles"
                      className="vesper-glass-input h-9 w-full rounded-full pl-8 pr-3 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    {(['ALL', 'IEM', 'Over-Ear', 'TWS'] as const).map((cat) => {
                      const active = autoEqCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setAutoEqCategory(cat)}
                          style={active ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined}
                          className={`min-h-[34px] shrink-0 rounded-full px-3 text-[11px] font-semibold ${
                            active
                              ? 'vesper-liquid-btn-accent'
                              : 'vesper-liquid-pill text-slate-700 dark:text-zinc-200'
                          }`}
                        >
                          {cat === 'ALL' ? 'All' : cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid max-h-52 grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
                  {filteredAutoEqProfiles.map((profile) => {
                    const selected = dsp.activeAutoEqProfileId === profile.id;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => handleApplyAutoEqProfile(profile)}
                        style={selected ? { borderColor: accentColor, backgroundColor: `${accentColor}18` } : undefined}
                        className="vesper-glass-inset flex flex-col justify-between gap-1 rounded-xl p-2.5 text-left transition-colors hover:brightness-110"
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="truncate text-xs font-semibold text-slate-900 dark:text-zinc-100">
                            {profile.brand} {profile.model}
                          </span>
                          {selected ? (
                            <Check className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                          ) : (
                            <span className="shrink-0 rounded-md bg-slate-100 dark:bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:text-zinc-400">
                              {profile.category}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 line-clamp-1">
                          {profile.notes}
                        </div>
                        <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 dark:text-zinc-500 w-full">
                          <span>{profile.targetCurve}</span>
                          <span>Preamp {profile.preampDb} dB · {profile.bands.length} bands</span>
                        </div>
                      </button>
                    );
                  })}
                  {filteredAutoEqProfiles.length === 0 && (
                    <p className="col-span-full py-4 text-center text-xs text-slate-500 dark:text-zinc-400">
                      No matching headphone/IEM profiles found.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sub-Tabs */}
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Equalizer engines"
              className="vesper-ios-segmented grid flex-1 sm:flex-none grid-cols-3 rounded-full p-1 gap-1 ring-1 ring-white/[0.08]"
            >
              {(
                [
                  { id: 'mseb', label: 'MSEB' },
                  { id: 'graphic', label: '10-Band' },
                  { id: 'parametric', label: 'Parametric' },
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
                  className={`min-h-[34px] rounded-full px-2 sm:px-3.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all ${
                    subTab === tab.id
                      ? 'vesper-ios-segmented-active text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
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
                    ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    : undefined
                }
                className={`min-h-[34px] shrink-0 rounded-full px-3 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all ${
                  dsp.eqEnabled && !dsp.pureMode
                    ? 'vesper-liquid-btn-accent'
                    : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                }`}
              >
                {dsp.eqEnabled && !dsp.pureMode ? 'EQ On' : 'Bypassed'}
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
                        ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[36px] rounded-full px-4 text-xs font-semibold ${
                      dsp.mseb.enabled && !dsp.pureMode
                        ? 'vesper-liquid-btn-accent'
                        : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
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
                          overallTemp: 0,
                          bass: 0,
                          bassTexture: 0,
                          warmth: 0,
                          vocal: 0,
                          femaleOvertones: 0,
                          sibilanceLf: 0,
                          sibilance: 0,
                          air: 0,
                          soundstage: 0,
                        },
                      })
                    }
                    className="vesper-liquid-btn inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-xs text-slate-700 dark:text-zinc-200"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {(
                  [
                    { key: 'overallTemp', label: 'Overall Temperature', left: 'Cool', right: 'Warm', min: -10, max: 10 },
                    { key: 'bass', label: 'Bass Extension', left: 'Light', right: 'Deep', min: -10, max: 10 },
                    { key: 'bassTexture', label: 'Bass Texture', left: 'Fast', right: 'Lush', min: -10, max: 10 },
                    { key: 'warmth', label: 'Note Thickness', left: 'Thin', right: 'Thick', min: -10, max: 10 },
                    { key: 'vocal', label: 'Vocals (Mid Presence)', left: 'Recessed', right: 'Forward', min: -10, max: 10 },
                    { key: 'femaleOvertones', label: 'Female Overtones', left: 'Dry', right: 'Bright', min: -10, max: 10 },
                    { key: 'sibilanceLf', label: 'Sibilance LF (5.2 kHz)', left: 'Soft', right: 'Crisp', min: -10, max: 10 },
                    { key: 'sibilance', label: 'Sibilance HF (7.8 kHz)', left: 'Smooth', right: 'Crisp', min: -10, max: 10 },
                    { key: 'air', label: 'HF Impulse & Air', left: 'Dark', right: 'Airy', min: -10, max: 10 },
                    { key: 'soundstage', label: 'Soundstage / Crossfeed', left: 'Intimate', right: 'Wide', min: 0, max: 100 },
                  ] as const
                ).map((item) => {
                  const val = dsp.mseb[item.key] ?? 0;
                  return (
                    <div
                      key={item.key}
                      className="vesper-glass-inset rounded-2xl p-4 space-y-2"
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
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                  {presets.map((preset) => {
                    const active = dsp.activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onSelectPreset(preset)}
                        style={active ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined}
                        className={`min-h-[32px] shrink-0 rounded-full px-3 py-1 text-[11px] sm:text-xs font-medium whitespace-nowrap transition-all ${
                          active
                            ? 'vesper-liquid-btn-accent'
                            : 'vesper-liquid-pill text-slate-700 dark:text-zinc-200'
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
                  className="vesper-liquid-btn inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full px-3 text-[11px] sm:text-xs text-slate-700 dark:text-zinc-200"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Flatten</span>
                </button>
              </div>

              <div className="rounded-3xl border border-slate-200/80 dark:border-white/[0.1] bg-slate-950/95 dark:bg-black/45 p-3 sm:p-5 space-y-3 shadow-inner">
                {/* Frequency Response Curve Console */}
                <div className="relative rounded-2xl border border-white/[0.08] bg-black/50 px-2 py-2.5 overflow-hidden">
                  <svg viewBox="0 0 600 100" className="h-16 sm:h-20 w-full" aria-hidden="true">
                    <defs>
                      <linearGradient id="vesper-eq-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={isPureBypassed ? '#71717a' : accentColor} stopOpacity="0.42" />
                        <stop offset="100%" stopColor={isPureBypassed ? '#71717a' : accentColor} stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    <line x1="0" y1="18" x2="600" y2="18" stroke="rgba(255,255,255,0.06)" />
                    <line x1="0" y1="50" x2="600" y2="50" stroke="rgba(255,255,255,0.16)" strokeDasharray="4 4" />
                    <line x1="0" y1="82" x2="600" y2="82" stroke="rgba(255,255,255,0.06)" />
                    <polygon
                      fill="url(#vesper-eq-fill)"
                      points={`0,100 ${curvePoints} 600,100`}
                    />
                    <polyline
                      fill="none"
                      stroke={isPureBypassed ? '#71717a' : accentColor}
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={curvePoints}
                    />
                  </svg>
                  <div className="pointer-events-none absolute inset-y-2 right-2 flex flex-col justify-between font-mono text-[9px] text-white/35">
                    <span>+12</span>
                    <span>0 dB</span>
                    <span>-12</span>
                  </div>
                </div>

                {/* All 10 GEQ Faders in ONE Horizontal Row */}
                <div
                  data-testid="eq-10band-row"
                  data-no-swipe
                  className="grid grid-cols-10 gap-1 sm:gap-2 pt-1"
                >
                  {EQ_FREQUENCIES.map((freq, idx) => {
                    const gain = dsp.bandGains[idx] ?? 0;
                    const gainLabel =
                      gain === 0
                        ? '0'
                        : gain > 0
                        ? `+${Number.isInteger(gain) ? gain.toFixed(0) : gain.toFixed(1)}`
                        : Number.isInteger(gain)
                        ? gain.toFixed(0)
                        : gain.toFixed(1);
                    return (
                      <div key={freq} className="min-w-0 flex flex-col items-center gap-1.5">
                        <span
                          className="font-mono text-[9px] sm:text-[11px] font-semibold tabular-nums leading-none"
                          style={{ color: isPureBypassed ? '#a1a1aa' : accentColor }}
                        >
                          {gainLabel}
                        </span>
                        <VerticalEqFader
                          id={`eq-band-${freq}`}
                          freqHz={freq}
                          value={gain}
                          min={-12}
                          max={12}
                          step={0.5}
                          accentColor={accentColor}
                          bypassed={isPureBypassed}
                          onChange={(nextVal) => handleBandChange(idx, nextVal)}
                        />
                        <span className="font-mono text-[9px] sm:text-[11px] font-medium text-zinc-400 whitespace-nowrap">
                          {formatFreqLabel(freq)}
                        </span>
                      </div>
                    );
                  })}
                </div>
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
                    className="vesper-glass-input h-10 min-w-0 flex-1 rounded-full px-3.5 text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="vesper-liquid-btn inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-medium text-slate-900 dark:text-zinc-100"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save Preset</span>
                  </button>
                </form>

                <label className="vesper-liquid-btn inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full px-4 text-xs font-medium text-slate-800 dark:text-zinc-100">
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
                  style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
                  className="vesper-liquid-btn-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add PEQ Band</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {dsp.parametricBands.map((band, idx) => (
                  <div
                    key={band.id}
                    className="vesper-glass-inset grid grid-cols-1 gap-3 sm:grid-cols-12 items-center rounded-2xl p-3.5 text-xs"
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
                        className="vesper-glass-input h-9 w-full rounded-xl px-2.5 text-xs text-slate-900 dark:text-zinc-100"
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
                        className="vesper-glass-input h-8 w-full rounded-xl px-2.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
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
        <div className="vesper-ios-group min-w-0 lg:col-span-4 rounded-[26px] p-5 sm:p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Pre-amp, Crossfeed & Matrix
          </h2>

          {/* Pre-amp + Auto Pre-amp */}
          <div className="vesper-glass-inset rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="preamp-slider" className="font-medium text-slate-700 dark:text-zinc-300">
                Pre-amp Headroom
              </label>
              <div className="flex items-center gap-1.5">
                {dsp.autoPreamp && computedAutoPreamp < -0.1 && (
                  <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Anti-Clip Guard
                  </span>
                )}
                <span className="font-mono tabular-nums font-semibold" style={{ color: accentColor }}>
                  {(dsp.autoPreamp ? computedAutoPreamp : dsp.preampDb).toFixed(1)} dB
                </span>
              </div>
            </div>
            <input
              id="preamp-slider"
              type="range"
              min={-22}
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
              <label htmlFor="virtualizer-slider" className="text-slate-700 dark:text-zinc-300">
                Stereo Virtualizer Width
              </label>
              <span className="font-mono tabular-nums text-slate-800 dark:text-zinc-200">{dsp.virtualizerPct}%</span>
            </div>
            <input
              id="virtualizer-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={dsp.virtualizerPct}
              onChange={(e) => onChangeDsp({ pureMode: false, virtualizerPct: Number(e.target.value) })}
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
                className="vesper-glass-input h-9 w-full rounded-xl px-2.5 text-xs text-slate-900 dark:text-zinc-100"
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
                className="vesper-glass-input h-9 w-full rounded-xl px-2.5 text-xs text-slate-900 dark:text-zinc-100"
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
                dsp.channelSwap ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined
              }
              className={`min-h-[34px] flex-1 rounded-full px-2.5 text-xs font-medium ${
                dsp.channelSwap
                  ? 'vesper-liquid-btn-accent'
                  : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
              }`}
            >
              Swap L/R
            </button>
            <button
              type="button"
              aria-pressed={dsp.monoMode}
              onClick={() => onChangeDsp({ pureMode: false, monoMode: !dsp.monoMode })}
              style={
                dsp.monoMode ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined
              }
              className={`min-h-[34px] flex-1 rounded-full px-2.5 text-xs font-medium ${
                dsp.monoMode
                  ? 'vesper-liquid-btn-accent'
                  : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
              }`}
            >
              Mono Sum
            </button>
            <button
              type="button"
              aria-pressed={dsp.loudnessEnabled}
              onClick={() => onChangeDsp({ pureMode: false, loudnessEnabled: !dsp.loudnessEnabled })}
              style={
                dsp.loudnessEnabled
                  ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                  : undefined
              }
              className={`min-h-[34px] flex-1 rounded-full px-2.5 text-xs font-medium ${
                dsp.loudnessEnabled
                  ? 'vesper-liquid-btn-accent'
                  : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
              }`}
            >
              Loudness
            </button>
            <button
              type="button"
              aria-pressed={dsp.limiterEnabled}
              onClick={() => onChangeDsp({ pureMode: false, limiterEnabled: !dsp.limiterEnabled })}
              style={
                dsp.limiterEnabled
                  ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                  : undefined
              }
              className={`min-h-[34px] flex-1 rounded-full px-2.5 text-xs font-medium ${
                dsp.limiterEnabled
                  ? 'vesper-liquid-btn-accent'
                  : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
              }`}
            >
              Limiter
            </button>
          </div>
        </div>
      </div>

      {/* Studio Pitch Shift & Room Reverb (Slowed + Reverb) */}
      <div className="vesper-ios-group rounded-[26px] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Music2 className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Pitch Shift &amp; Room Acoustics
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {savedProfileDeviceName
                  ? `Active output profile: ${savedProfileDeviceName}`
                  : 'Real-time semitone shifting & impulse reverb chamber'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onChangeDsp({
                  pureMode: false,
                  playbackSpeed: 0.85,
                  pitchSemitones: -2,
                  reverbPreset: 'slowed-reverb',
                  reverbWetPct: 35,
                })
              }
              style={
                dsp.reverbPreset === 'slowed-reverb' && dsp.playbackSpeed <= 0.9
                  ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                  : undefined
              }
              className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
                dsp.reverbPreset === 'slowed-reverb' && dsp.playbackSpeed <= 0.9
                  ? 'vesper-liquid-btn-accent'
                  : 'vesper-liquid-btn text-slate-800 dark:text-zinc-200'
              }`}
            >
              Slowed + Reverb
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeDsp({
                  pureMode: false,
                  playbackSpeed: 1.2,
                  pitchSemitones: 3,
                  reverbPreset: 'off',
                  reverbWetPct: 0,
                })
              }
              style={
                dsp.playbackSpeed >= 1.15 && (dsp.pitchSemitones ?? 0) >= 2.5
                  ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                  : undefined
              }
              className={`min-h-[38px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
                dsp.playbackSpeed >= 1.15 && (dsp.pitchSemitones ?? 0) >= 2.5
                  ? 'vesper-liquid-btn-accent'
                  : 'vesper-liquid-btn text-slate-800 dark:text-zinc-200'
              }`}
            >
              Nightcore
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeDsp({
                  playbackSpeed: 1.0,
                  pitchSemitones: 0,
                  reverbPreset: 'off',
                  reverbWetPct: 0,
                  analogWarmthMode: 'off',
                  vocalRemoverEnabled: false,
                })
              }
              className="vesper-liquid-btn min-h-[38px] rounded-full px-3.5 text-xs font-medium text-slate-600 dark:text-zinc-200"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Pitch Semitone Slider */}
          <div className="vesper-glass-inset rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pitch-semitones-slider" className="font-semibold text-slate-800 dark:text-zinc-100">
                Pitch Shift
              </label>
              <span className="font-mono font-semibold tabular-nums" style={{ color: accentColor }}>
                {(dsp.pitchSemitones ?? 0) > 0 ? `+${(dsp.pitchSemitones ?? 0).toFixed(1)}` : (dsp.pitchSemitones ?? 0).toFixed(1)} st
              </span>
            </div>
            <input
              id="pitch-semitones-slider"
              type="range"
              min={-12}
              max={12}
              step={0.5}
              value={dsp.pitchSemitones ?? 0}
              onChange={(e) => onChangeDsp({ pureMode: false, pitchSemitones: Number(e.target.value) })}
              className="vesper-slider w-full"
            />
            <div className="flex items-center gap-1.5">
              {[-4, -2, 0, 2, 4].map((st) => {
                const active = (dsp.pitchSemitones ?? 0) === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => onChangeDsp({ pureMode: st === 0 ? dsp.pureMode : false, pitchSemitones: st })}
                    style={
                      active ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined
                    }
                    className={`min-h-[32px] flex-1 rounded-full font-mono text-[11px] font-semibold ${
                      active
                        ? 'vesper-liquid-btn-accent'
                        : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    {st > 0 ? `+${st}` : st}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Room Acoustic Reverb */}
          <div className="vesper-glass-inset rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-zinc-100">Room Acoustic Chamber</span>
              <span className="font-mono font-semibold tabular-nums" style={{ color: accentColor }}>
                {(dsp.reverbPreset ?? 'off') === 'off' ? 'Bypassed' : `${Math.round(dsp.reverbWetPct ?? 0)}% Wet`}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'off', label: 'Off' },
                  { id: 'studio', label: 'Studio' },
                  { id: 'concert-hall', label: 'Hall' },
                  { id: 'cathedral', label: 'Cathedral' },
                  { id: 'slowed-reverb', label: 'Slowed' },
                ] as { id: ReverbPreset; label: string }[]
              ).map((room) => {
                const active = (dsp.reverbPreset ?? 'off') === room.id;
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() =>
                      onChangeDsp({
                        pureMode: room.id === 'off' ? dsp.pureMode : false,
                        reverbPreset: room.id,
                        reverbWetPct:
                          room.id === 'off'
                            ? 0
                            : (dsp.reverbWetPct ?? 0) > 0
                            ? dsp.reverbWetPct
                            : room.id === 'slowed-reverb'
                            ? 35
                            : 24,
                      })
                    }
                    style={
                      active ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined
                    }
                    className={`min-h-[34px] flex-1 rounded-full px-2 text-[11px] font-semibold ${
                      active
                        ? 'vesper-liquid-btn-accent'
                        : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    {room.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 pt-0.5">
              <label htmlFor="reverb-wet-slider" className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">
                Wet Mix
              </label>
              <input
                id="reverb-wet-slider"
                type="range"
                min={0}
                max={60}
                step={2}
                value={dsp.reverbWetPct ?? 0}
                onChange={(e) => {
                  const nextWet = Number(e.target.value);
                  onChangeDsp({
                    pureMode: nextWet > 0 ? false : dsp.pureMode,
                    reverbWetPct: nextWet,
                    reverbPreset:
                      nextWet > 0 && (dsp.reverbPreset ?? 'off') === 'off'
                        ? 'studio'
                        : dsp.reverbPreset,
                  });
                }}
                className="vesper-slider flex-1 min-w-0"
              />
              <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-zinc-200 w-10 text-right">
                {Math.round(dsp.reverbWetPct ?? 0)}%
              </span>
            </div>
          </div>
        </div>

        {/* Analog Tube/Tape Warmth + Karaoke Vocal Remover */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div className="vesper-glass-inset rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800 dark:text-zinc-100">
                Analog Saturation Warmth
              </span>
              <span className="font-mono text-[11px] uppercase" style={{ color: accentColor }}>
                {dsp.analogWarmthMode ?? 'off'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'off', label: 'Clean' },
                  { id: 'tube', label: 'Warm Tube' },
                  { id: 'tape', label: 'Analog Tape' },
                ] as { id: AnalogWarmthMode; label: string }[]
              ).map((m) => {
                const active = (dsp.analogWarmthMode ?? 'off') === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      onChangeDsp({
                        pureMode: m.id === 'off' ? dsp.pureMode : false,
                        analogWarmthMode: m.id,
                      })
                    }
                    style={
                      active ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined
                    }
                    className={`min-h-[38px] rounded-full px-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'vesper-liquid-btn-accent'
                        : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="vesper-glass-inset rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-100">
                <Mic2 className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                <span>Karaoke Vocal Reducer</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Attenuates center-panned lead vocals while preserving stereo bass
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(dsp.vocalRemoverEnabled)}
              aria-label="Toggle Karaoke Vocal Reducer"
              onClick={() =>
                onChangeDsp({
                  pureMode: dsp.vocalRemoverEnabled ? dsp.pureMode : false,
                  vocalRemoverEnabled: !dsp.vocalRemoverEnabled,
                })
              }
              style={
                dsp.vocalRemoverEnabled
                  ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                  : undefined
              }
              className={`min-h-[40px] shrink-0 rounded-full px-4 text-xs font-semibold transition-colors ${
                dsp.vocalRemoverEnabled
                  ? 'vesper-liquid-btn-accent'
                  : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
              }`}
            >
              {dsp.vocalRemoverEnabled ? 'Active' : 'Off'}
            </button>
          </div>
        </div>
      </div>

      {/* Offline Ambient Soundscape Mixer */}
      {onChangeAmbientSound && (
        <div className="vesper-ios-group rounded-[26px] p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <CloudRain className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Ambient Focus Soundscape
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Stereo Rain, Ocean, Stream, Vinyl, Cafe, or Velvet Noise tuned with airy separation above music
                </p>
              </div>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums" style={{ color: accentColor }}>
              {ambientSoundMode === 'off' ? 'Off' : `${ambientSoundVolumePct}%`}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: 'off', label: 'Off' },
                { id: 'rain', label: 'Crisp Rain' },
                { id: 'ocean', label: 'Ocean' },
                { id: 'stream', label: 'Stream' },
                { id: 'vinyl', label: 'Warm Vinyl' },
                { id: 'cafe', label: 'Cozy Cafe' },
                { id: 'brown-noise', label: 'Velvet Noise' },
              ] as { id: AmbientSoundMode; label: string }[]
            ).map((opt) => {
              const active = ambientSoundMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeAmbientSound({ ambientSoundMode: opt.id })}
                  style={
                    active ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined
                  }
                  className={`min-h-[40px] rounded-full px-3 text-xs font-semibold transition-colors ${
                    active
                      ? 'vesper-liquid-btn-accent'
                      : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {ambientSoundMode !== 'off' && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-3">
                <label htmlFor="ambient-mixer-vol" className="text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">
                  Layer Level
                </label>
                <input
                  id="ambient-mixer-vol"
                  type="range"
                  min={5}
                  max={100}
                  step={2}
                  value={ambientSoundVolumePct}
                  onChange={(e) => onChangeAmbientSound({ ambientSoundVolumePct: Number(e.target.value) })}
                  className="vesper-slider flex-1 min-w-0"
                />
                <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-zinc-200 w-10 text-right">
                  {ambientSoundVolumePct}%
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Frequency Presence
                </span>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: 'warm', label: 'Warm' },
                      { id: 'balanced', label: 'Balanced' },
                      { id: 'crisp', label: 'Crisp Air' },
                    ] as { id: AmbientSoundClarity; label: string }[]
                  ).map((tone) => {
                    const active = ambientSoundClarity === tone.id;
                    return (
                      <button
                        key={tone.id}
                        type="button"
                        onClick={() => onChangeAmbientSound({ ambientSoundClarity: tone.id })}
                        style={
                          active ? { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor } : undefined
                        }
                        className={`min-h-[32px] rounded-full px-3 text-[11px] font-semibold transition-colors ${
                          active
                            ? 'vesper-liquid-btn-accent'
                            : 'vesper-liquid-btn text-slate-700 dark:text-zinc-200'
                        }`}
                      >
                        {tone.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
});
