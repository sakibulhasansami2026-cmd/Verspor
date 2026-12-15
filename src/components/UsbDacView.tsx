import { memo, useEffect, useState } from 'react';
import { ArrowLeft, BookmarkPlus, Check, Cpu, FlaskConical, Minus, Plus, ShieldCheck, Trash2, Unlock, Usb, Volume2 } from 'lucide-react';
import {
  getNativeUsbHardwareStatus,
  requestNativeUsbHardwareAccess,
  type NativeUsbHardwareStatus,
} from '../core/androidBridge';
import { formatSampleRate, getOutputProfileKey, volumeStepToDb } from '../core/libraryEngine';
import type { DetectedUsbDac, UsbPermissionAttemptResult } from '../core/usbDetector';
import type {
  DacDeviceProfile,
  DacDigitalFilter,
  DsdOutputMode,
  DspSettings,
  OutputAudioProfile,
  Track,
} from '../core/types';
import { vesperAudio } from '../playback/audioEngine';
import { SignalChainMeter } from './SignalChainMeter';

interface UsbDacViewProps {
  devices: DacDeviceProfile[];
  activeDac: DacDeviceProfile;
  detectedUsbDacs: DetectedUsbDac[];
  hasRedactedAudioOutputs: boolean;
  currentTrack: Track | null;
  dsp: DspSettings;
  isPlaying?: boolean;
  autoSwitchProfilePerOutput?: boolean;
  savedOutputProfiles?: Record<string, OutputAudioProfile>;
  accentColor: string;
  accentInkColor: string;
  onSelectDac: (id: string) => void;
  onUpdateDac: (id: string, patch: Partial<DacDeviceProfile>) => void;
  onConnectUsbDac: () => Promise<UsbPermissionAttemptResult>;
  onUnlockAudioLabels: () => Promise<number>;
  onStepHardwareVolume: (deltaSteps: number) => void;
  onSetVolumeStep: (step: number) => void;
  onTogglePureMode: () => void;
  onToggleAutoSwitchProfile?: () => void;
  onSaveProfileForDac?: (dac: DacDeviceProfile) => void;
  onDeleteSavedProfile?: (deviceKey: string) => void;
  onUpdateSavedProfileLimit?: (deviceKey: string, safeVolumeLimitStep: number) => void;
  onOpenAbxTest?: () => void;
  onBack: () => void;
}

export const UsbDacView = memo(function UsbDacView({
  devices,
  activeDac,
  detectedUsbDacs,
  hasRedactedAudioOutputs,
  currentTrack,
  dsp,
  isPlaying = false,
  autoSwitchProfilePerOutput = true,
  savedOutputProfiles = {},
  accentColor,
  accentInkColor,
  onSelectDac,
  onUpdateDac,
  onConnectUsbDac,
  onUnlockAudioLabels,
  onStepHardwareVolume,
  onSetVolumeStep,
  onTogglePureMode,
  onToggleAutoSwitchProfile,
  onSaveProfileForDac,
  onDeleteSavedProfile,
  onUpdateSavedProfileLimit,
  onOpenAbxTest,
  onBack,
}: UsbDacViewProps) {
  const [webUsbStatus, setWebUsbStatus] = useState<string | null>(null);
  const [nativeUsbStatus, setNativeUsbStatus] = useState<NativeUsbHardwareStatus | null>(() =>
    getNativeUsbHardwareStatus()
  );
  const diag = vesperAudio.getDiagnostics();

  useEffect(() => {
    const refresh = () => setNativeUsbStatus(getNativeUsbHardwareStatus());
    refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => window.clearInterval(timer);
  }, [activeDac.id, activeDac.driverPath, activeDac.bitPerfectEnabled, activeDac.usbExclusiveMode, detectedUsbDacs.length]);

  const handleProbeWebUsb = async () => {
    const res = await onConnectUsbDac();
    setNativeUsbStatus(getNativeUsbHardwareStatus());
    if (res.device) {
      const dev = res.device;
      const idStr =
        dev.vendorId !== undefined && dev.productId !== undefined
          ? ` (${dev.vendorId.toString(16).padStart(4, '0')}:${dev.productId.toString(16).padStart(4, '0')})`
          : '';
      setWebUsbStatus(
        `USB Exclusive Mode activated for ${dev.modelName}${idStr} · ${dev.chipsetHint}.`
      );
    } else if (res.reason === 'webusb-unavailable') {
      setWebUsbStatus(
        'WebUSB is blocked in this WebView/browser. Use "Unlock OS Output Labels" below so Android/Chrome exposes your plugged-in USB-C DAC route, or run inside the Verspor Android APK build for UAC2 Direct Control.'
      );
    } else {
      setWebUsbStatus(
        'No external USB Audio Class device selected, or Android already routed it to OS Audio Output. Tap "Unlock OS Output Labels" to reveal connected USB-C audio sinks.'
      );
    }
  };

  const handleUnlockLabels = async () => {
    const count = await onUnlockAudioLabels();
    if (count > 0) {
      setWebUsbStatus(`Detected ${count} connected USB / external audio output device(s).`);
    } else {
      setWebUsbStatus(
        'Audio labels unlocked. No external USB DAC label was advertised by the browser — if your USB-C DAC is plugged in, Android routes audio through it automatically; select a DAC profile below to match its limits.'
      );
    }
  };

  const trackSampleRate = currentTrack?.sampleRateHz ?? 96000;
  const outputSampleRate =
    nativeUsbStatus?.activeOutputRateHz && nativeUsbStatus.activeOutputRateHz > 0
      ? nativeUsbStatus.activeOutputRateHz
      : activeDac.bitPerfectEnabled && activeDac.sampleRateAutoSwitch
      ? Math.min(trackSampleRate, activeDac.maxSampleRateHz)
      : Math.min(48000, activeDac.maxSampleRateHz);

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[34px] items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Now Playing</span>
          </button>
          <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            USB DAC & 100-Step Hardware Volume
          </h1>
          <p className="text-sm text-slate-500 dark:text-zinc-400">
            Direct UAC1/UAC2 isochronous routing, USB Exclusive mode, DSD output, digital filters, and gain stage controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenAbxTest && (
            <button
              type="button"
              onClick={onOpenAbxTest}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-white/85 dark:bg-white/[0.06] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-zinc-100 whitespace-nowrap hover:bg-white dark:hover:bg-white/[0.1]"
            >
              <FlaskConical className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
              <span>ABX Lossless Test</span>
            </button>
          )}
          {hasRedactedAudioOutputs && (
            <button
              type="button"
              onClick={() => void handleUnlockLabels()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-white/85 dark:bg-white/[0.06] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-zinc-100 whitespace-nowrap hover:bg-white dark:hover:bg-white/[0.1]"
            >
              <Unlock className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
              <span>Unlock OS Output Labels</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleProbeWebUsb()}
            style={{ backgroundColor: accentColor, color: accentInkColor }}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 hover:opacity-90"
          >
            <Usb className="h-4 w-4" aria-hidden="true" />
            <span>Probe USB-C Audio Device</span>
          </button>
        </div>
      </div>

      {/* Live Output Engine Diagnostics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.04] px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-zinc-400">Active Audio Engine Path</div>
          <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-zinc-100 truncate">
            {nativeUsbStatus?.mixerModeLabel || diag.signalPath}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.04] px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-zinc-400">OS Output Clock / Bit Depth</div>
          <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
            {nativeUsbStatus?.activeOutputRateHz
              ? `${formatSampleRate(nativeUsbStatus.activeOutputRateHz)}${nativeUsbStatus.activeOutputBitDepth ? ` · ${nativeUsbStatus.activeOutputBitDepth}-bit` : ''}`
              : diag.contextSampleRateHz
              ? `${formatSampleRate(diag.contextSampleRateHz)}`
              : 'Native Track Rate'}
            {diag.outputLatencyMs !== null ? ` · ${diag.outputLatencyMs}ms` : ''}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.04] px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-zinc-400">UAC2 Hardware Volume</div>
          <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {nativeUsbStatus?.uacHardwareActive
              ? `UAC Active (${nativeUsbStatus.minDb.toFixed(0)}..${nativeUsbStatus.maxDb.toFixed(1)} dB)`
              : nativeUsbStatus?.usbConnected && nativeUsbStatus.hasUsbHostPermission === false
              ? 'USB Permission Needed'
              : detectedUsbDacs.length > 0
              ? `Live: ${detectedUsbDacs[0].modelName}`
              : diag.sinkIdSupported
              ? 'Ready (Auto USB Switch)'
              : 'OS Default Route'}
          </div>
        </div>
      </div>

      {detectedUsbDacs.length > 0 ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs"
          style={{ borderColor: `${accentColor}44`, backgroundColor: `${accentColor}12` }}
        >
          <div className="flex items-center gap-2 font-medium text-slate-900 dark:text-zinc-100 min-w-0">
            <Usb className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <span className="truncate">
              {detectedUsbDacs[0].connectionType === 'Bluetooth LDAC'
                ? 'Bluetooth Audio Connected: '
                : 'USB DAC Connected: '}
              <strong>{detectedUsbDacs[0].modelName}</strong>
              {detectedUsbDacs[0].chipsetHint ? ` · ${detectedUsbDacs[0].chipsetHint}` : ''}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {nativeUsbStatus?.usbConnected && nativeUsbStatus.hasUsbHostPermission === false && (
              <button
                type="button"
                onClick={() => {
                  requestNativeUsbHardwareAccess();
                  setTimeout(() => setNativeUsbStatus(getNativeUsbHardwareStatus()), 500);
                }}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              >
                Grant USB Host Access
              </button>
            )}
            <span className="font-mono text-[11px] shrink-0" style={{ color: accentColor }}>
              {nativeUsbStatus?.bitPerfectMixerActive
                ? 'Bit-Perfect OS Mixer Bypass Active'
                : activeDac.usbExclusiveMode && activeDac.bitPerfectEnabled
                ? 'USB Exclusive Route Ready'
                : 'Shared Mixer'}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/75 dark:bg-white/[0.03] px-4 py-3 text-xs text-slate-600 dark:text-zinc-300">
          <span>
            No external USB-C DAC plugged in right now — phone speakers and Bluetooth use your normal Android volume slider.
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400 shrink-0">
            UAC Hardware HUD Standby
          </span>
        </div>
      )}

      {webUsbStatus && (
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.04] px-4 py-3 text-xs text-slate-700 dark:text-zinc-300 leading-relaxed">
          {webUsbStatus}
        </div>
      )}

      <SignalChainMeter
        track={currentTrack}
        activeDac={activeDac}
        dsp={dsp}
        isPlaying={isPlaying}
        accentColor={accentColor}
        nativeActive={Boolean(nativeUsbStatus?.uacHardwareActive || nativeUsbStatus?.bitPerfectMixerActive)}
        bitPerfectMixerActive={Boolean(nativeUsbStatus?.bitPerfectMixerActive)}
        activeOutputRateHz={nativeUsbStatus?.activeOutputRateHz}
        activeOutputBitDepth={nativeUsbStatus?.activeOutputBitDepth}
        mixerModeLabel={nativeUsbStatus?.mixerModeLabel}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Device Profiles List (5 cols) */}
        <div className="min-w-0 lg:col-span-5 rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-5 backdrop-blur-md space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
              Output Devices & Per-DAC Profiles
            </h2>
            <span className="font-mono text-xs text-slate-500 dark:text-zinc-400">{devices.length} saved</span>
          </div>

          <div className="space-y-2">
            {devices.map((dev) => {
              const selected = dev.id === activeDac.id;
              const liveMatch =
                dev.isDetectedLive ||
                detectedUsbDacs.some(
                  (d) =>
                    d.id === dev.id ||
                    (d.sinkDeviceId && dev.sinkDeviceId === d.sinkDeviceId)
                );
              const vidPid =
                dev.usbVendorId !== undefined && dev.usbProductId !== undefined
                  ? ` · VID:PID ${dev.usbVendorId.toString(16).padStart(4, '0')}:${dev.usbProductId.toString(16).padStart(4, '0')}`
                  : '';
              return (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => onSelectDac(dev.id)}
                  style={
                    selected
                      ? { borderColor: `${accentColor}88`, backgroundColor: `${accentColor}15` }
                      : undefined
                  }
                  className={`w-full rounded-2xl border p-4 text-left transition-colors ${
                    selected
                      ? ''
                      : 'border-slate-200 dark:border-white/[0.06] bg-slate-50/70 dark:bg-white/[0.02] hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {dev.name}
                        </span>
                        {liveMatch && (
                          <span
                            className="font-mono text-[10px] font-semibold uppercase tracking-wide shrink-0"
                            style={{ color: accentColor }}
                          >
                            Live USB
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                        {dev.chipset}
                        {vidPid}
                      </div>
                    </div>
                    {selected && <Check className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />}
                  </div>
                  <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
                    {dev.connectionType} · Max {dev.maxBitDepth}bit / {formatSampleRate(dev.maxSampleRateHz)}
                    {dev.hasHardwareVolume ? ' · Hardware Vol' : ' · 64-bit TPDF Dither'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active DAC Controls (7 cols) */}
        <div className="min-w-0 lg:col-span-7 space-y-6">
          {/* 100-Step UAC2 Hardware Volume Control Card */}
          <div className="rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-6 backdrop-blur-md space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Volume2 className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
                    {activeDac.hasHardwareVolume
                      ? '100-Step DAC Hardware Volume'
                      : '100-Step 64-Bit Float Volume (Dithered Fallback)'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {activeDac.hasHardwareVolume
                      ? 'Fine 100-step attenuation mapped directly to UAC SET_CUR registers.'
                      : 'Fixed-gain dongle detected; attenuating in 64-bit float with TPDF dither.'}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <div
                  className="font-mono text-2xl font-semibold tabular-nums"
                  style={{ color: accentColor }}
                  data-testid="dac-volume-readout"
                >
                  Step {activeDac.volumeStep}/100
                </div>
                <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                  {activeDac.currentDb.toFixed(1)} dB
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onStepHardwareVolume(-2)}
                aria-label="Decrease DAC volume by 2 steps"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.05] text-slate-800 dark:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.1] shrink-0"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>

              <div className="min-w-0 flex-1">
                <label htmlFor="dac-hardware-volume-slider" className="sr-only">
                  DAC hardware volume 0 to 100 steps
                </label>
                <input
                  id="dac-hardware-volume-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={activeDac.volumeStep}
                  onChange={(e) => onSetVolumeStep(Number(e.target.value))}
                  className="vesper-slider w-full"
                />
                <div className="mt-1.5 flex justify-between font-mono text-[11px] tabular-nums text-slate-400 dark:text-zinc-500">
                  <span>0 ({activeDac.minDb.toFixed(0)} dB)</span>
                  <span>GET_RES: {activeDac.resDb} dB</span>
                  <span>100 (+{activeDac.maxVolumeBoostDb.toFixed(1)} dB)</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onStepHardwareVolume(2)}
                aria-label="Increase DAC volume by 2 steps"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.05] text-slate-800 dark:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.1] shrink-0"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Max Volume Boost + Gain Mode */}
            <div className="grid gap-4 sm:grid-cols-2 border-t border-slate-200 dark:border-white/[0.06] pt-4">
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <label htmlFor="max-volume-boost" className="font-medium text-slate-700 dark:text-zinc-300">
                    Max Volume Boost
                  </label>
                  <span className="font-mono tabular-nums" style={{ color: accentColor }}>
                    +{activeDac.maxVolumeBoostDb.toFixed(1)} dB
                  </span>
                </div>
                <input
                  id="max-volume-boost"
                  type="range"
                  min={0}
                  max={6}
                  step={0.5}
                  value={activeDac.maxVolumeBoostDb}
                  onChange={(e) => {
                    const boost = Number(e.target.value);
                    onUpdateDac(activeDac.id, {
                      maxVolumeBoostDb: boost,
                      currentDb: volumeStepToDb(activeDac.volumeStep, {
                        ...activeDac,
                        maxVolumeBoostDb: boost,
                      }),
                    });
                  }}
                  className="vesper-slider w-full"
                />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Analog Output Gain
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(['low', 'high'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onUpdateDac(activeDac.id, { gainMode: mode })}
                      style={
                        activeDac.gainMode === mode
                          ? { backgroundColor: accentColor, color: accentInkColor }
                          : undefined
                      }
                      className={`min-h-[36px] rounded-xl text-xs font-semibold capitalize transition-colors ${
                        activeDac.gainMode === mode
                          ? ''
                          : 'border border-slate-200 dark:border-white/[0.08] bg-slate-100 dark:bg-white/[0.05] text-slate-700 dark:text-zinc-300'
                      }`}
                    >
                      {mode === 'high' ? 'High (+3 dB)' : 'Low Gain'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Bit-Perfect Routing, DSD, Digital Filter & USB Buffer */}
          <div className="rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-6 backdrop-blur-md space-y-5">
            <div className="flex items-center gap-2.5">
              <Cpu className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
                Signal Routing, DSD & Digital Filter
              </h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/25 p-4 space-y-2">
                <label htmlFor="dac-driver-path-select" className="block text-xs text-slate-500 dark:text-zinc-400">
                  USB Driver Path
                </label>
                <select
                  id="dac-driver-path-select"
                  value={activeDac.driverPath}
                  onChange={(e) =>
                    onUpdateDac(activeDac.id, {
                      driverPath: e.target.value as DacDeviceProfile['driverPath'],
                    })
                  }
                  className="h-9 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-zinc-900 px-2.5 font-mono text-xs text-slate-900 dark:text-zinc-100"
                >
                  <option value="Path A (Android 14+ Bit-Perfect Mixer)">
                    Path A · Android 14+ Bit-Perfect Mixer
                  </option>
                  <option value="Path B (Custom NDK libusb UAC2)">
                    Path B · Direct UAC2 USB Control + Low-Latency
                  </option>
                  <option value="Android AudioTrack">
                    Android Shared AudioTrack (OS Mixer)
                  </option>
                </select>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/25 p-4">
                <div className="text-xs text-slate-500 dark:text-zinc-400">Clock Rate Status</div>
                <div className="mt-1 font-mono text-xs tabular-nums font-medium" style={{ color: accentColor }}>
                  Source {formatSampleRate(trackSampleRate)} → DAC {formatSampleRate(outputSampleRate)}
                  {nativeUsbStatus?.activeOutputBitDepth ? ` (${nativeUsbStatus.activeOutputBitDepth}-bit)` : ''}
                </div>
                {nativeUsbStatus?.supportedSampleRates && nativeUsbStatus.supportedSampleRates.length > 0 && (
                  <div className="mt-1.5 font-mono text-[10px] text-slate-500 dark:text-zinc-400 truncate">
                    DAC Caps: {nativeUsbStatus.supportedSampleRates.map((r) => `${Math.round(r / 100) / 10}k`).join(' · ')}
                  </div>
                )}
              </div>
            </div>

            {/* DSD Mode + Digital Filter + USB Buffer */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="dsd-mode-select" className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                  DSD Output Mode
                </label>
                <select
                  id="dsd-mode-select"
                  value={activeDac.dsdMode}
                  onChange={(e) =>
                    onUpdateDac(activeDac.id, { dsdMode: e.target.value as DsdOutputMode })
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-zinc-900 px-3 text-xs text-slate-900 dark:text-zinc-100"
                >
                  <option value="native" disabled={!activeDac.supportsNativeDsd}>
                    Native DSD
                  </option>
                  <option value="dop" disabled={!activeDac.supportsDsdDop}>
                    DoP (DSD over PCM)
                  </option>
                  <option value="pcm">DSD → PCM Convert</option>
                </select>
              </div>

              <div>
                <label htmlFor="dac-filter-select" className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                  DAC Digital Filter
                </label>
                <select
                  id="dac-filter-select"
                  value={activeDac.digitalFilter}
                  onChange={(e) =>
                    onUpdateDac(activeDac.id, {
                      digitalFilter: e.target.value as DacDigitalFilter,
                    })
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-zinc-900 px-3 text-xs text-slate-900 dark:text-zinc-100"
                >
                  <option value="fast-linear">Fast Roll-off Linear</option>
                  <option value="slow-linear">Slow Roll-off Linear</option>
                  <option value="minimum-phase">Minimum Phase</option>
                  <option value="nos">NOS (Non-Oversampling)</option>
                </select>
              </div>

              <div>
                <label htmlFor="usb-buffer-select" className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                  USB Buffer Size
                </label>
                <select
                  id="usb-buffer-select"
                  value={activeDac.usbBufferMs}
                  onChange={(e) =>
                    onUpdateDac(activeDac.id, {
                      usbBufferMs: Number(e.target.value) as 10 | 20 | 40 | 80,
                    })
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-zinc-900 px-3 font-mono text-xs text-slate-900 dark:text-zinc-100"
                >
                  <option value={10}>10 ms (Ultra Low)</option>
                  <option value={20}>20 ms (Balanced)</option>
                  <option value={40}>40 ms (Safe)</option>
                  <option value={80}>80 ms (Max Stability)</option>
                </select>
              </div>
            </div>

            {/* Hardware Routing Switches */}
            <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              <div className="flex items-center justify-between py-3 gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">USB Exclusive Mode</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Claim direct UAC2 USB interface access and mute system notifications during playback.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeDac.usbExclusiveMode}
                  onClick={() =>
                    onUpdateDac(activeDac.id, { usbExclusiveMode: !activeDac.usbExclusiveMode })
                  }
                  style={
                    activeDac.usbExclusiveMode
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[38px] min-w-[78px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                    activeDac.usbExclusiveMode
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {activeDac.usbExclusiveMode ? 'Exclusive' : 'Shared'}
                </button>
              </div>

              <div className="flex items-center justify-between py-3 gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Bit-Perfect Mixer Bypass</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Bypass Android 48 kHz AudioFlinger resampler when USB DAC is attached.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeDac.bitPerfectEnabled}
                  onClick={() =>
                    onUpdateDac(activeDac.id, { bitPerfectEnabled: !activeDac.bitPerfectEnabled })
                  }
                  style={
                    activeDac.bitPerfectEnabled
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[38px] min-w-[78px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                    activeDac.bitPerfectEnabled
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {activeDac.bitPerfectEnabled ? 'Enabled' : 'Off'}
                </button>
              </div>

              <div className="flex items-center justify-between py-3 gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Pure Mode (Bypass EQ/MSEB)</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Keep PCM untouched; turn off to enable MSEB, Parametric EQ, and Crossfeed.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={dsp.pureMode}
                  onClick={onTogglePureMode}
                  style={dsp.pureMode ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                  className={`min-h-[38px] min-w-[78px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                    dsp.pureMode ? '' : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {dsp.pureMode ? 'Pure' : 'DSP'}
                </button>
              </div>

              <div className="flex items-center justify-between py-3 gap-4">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">Sample Rate Auto-Switch</div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Match DAC clock dynamically (44.1 / 48 / 88.2 / 96 / 192 / 384 kHz).
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeDac.sampleRateAutoSwitch}
                  onClick={() =>
                    onUpdateDac(activeDac.id, {
                      sampleRateAutoSwitch: !activeDac.sampleRateAutoSwitch,
                    })
                  }
                  style={
                    activeDac.sampleRateAutoSwitch
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[38px] min-w-[78px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                    activeDac.sampleRateAutoSwitch
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {activeDac.sampleRateAutoSwitch ? 'Auto' : 'Fixed'}
                </button>
              </div>
            </div>

            {nativeUsbStatus?.bitPerfectMixerActive ? (
              <div className="flex items-center gap-2 pt-1 text-xs font-medium" style={{ color: accentColor }}>
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Hardware bit-perfect mixer bypass verified ({nativeUsbStatus.mixerModeLabel || 'OS Bit-Perfect'}).
                </span>
              </div>
            ) : activeDac.bitPerfectEnabled && dsp.pureMode ? (
              <div className="flex items-center gap-2 pt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {nativeUsbStatus?.usbConnected
                    ? 'Pure integer PCM route active (Android OS does not advertise MIXER_BEHAVIOR_BIT_PERFECT for this device).'
                    : 'Pure Mode ready — connect a USB-C DAC inside the Android APK to engage direct USB routing.'}
                </span>
              </div>
            ) : null}

            {/* Per-Device DSP & Volume Profile Memory */}
            <div className="border-t border-slate-200 dark:border-white/[0.06] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Per-Device Audio Profile Memory
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Auto-restore EQ, MSEB, Pure Mode &amp; volume when switching headphones or USB DACs
                  </div>
                </div>
                {onToggleAutoSwitchProfile && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoSwitchProfilePerOutput}
                    onClick={onToggleAutoSwitchProfile}
                    style={autoSwitchProfilePerOutput ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                    className={`min-h-[38px] min-w-[78px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                      autoSwitchProfilePerOutput
                        ? ''
                        : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    {autoSwitchProfilePerOutput ? 'Auto-Sync' : 'Manual'}
                  </button>
                )}
              </div>

              {onSaveProfileForDac && (
                <button
                  type="button"
                  onClick={() => onSaveProfileForDac(activeDac)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.09]"
                >
                  <BookmarkPlus className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Save Current DSP &amp; Volume for {activeDac.name}</span>
                </button>
              )}

              {Object.values(savedOutputProfiles).length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {Object.values(savedOutputProfiles).map((prof) => {
                    const activeKey = getOutputProfileKey(activeDac);
                    const isCurrent = prof.deviceKey === activeKey;
                    const limitStep = prof.safeVolumeLimitStep ?? 100;
                    return (
                      <div
                        key={prof.deviceKey}
                        className={`rounded-xl border px-3 py-2.5 text-xs space-y-2 ${
                          isCurrent
                            ? 'border-blue-500/40 bg-blue-500/10'
                            : 'border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-black/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900 dark:text-zinc-100">
                              {prof.deviceName}
                            </div>
                            <div className="truncate text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
                              {prof.dsp.pureMode ? 'Pure Direct' : `${prof.dsp.eqMode.toUpperCase()} DSP`} · Vol{' '}
                              {prof.volumeStep}% · Limit {limitStep}%
                            </div>
                          </div>
                          {onDeleteSavedProfile && (
                            <button
                              type="button"
                              onClick={() => onDeleteSavedProfile(prof.deviceKey)}
                              aria-label={`Delete saved profile for ${prof.deviceName}`}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        {onUpdateSavedProfileLimit && (
                          <div className="flex items-center gap-2.5 pt-0.5">
                            <span className="text-[10px] font-medium text-slate-500 dark:text-zinc-400 shrink-0">
                              Safe Vol Cap
                            </span>
                            <input
                              type="range"
                              min={40}
                              max={100}
                              step={5}
                              aria-label={`Safe volume limit for ${prof.deviceName}`}
                              value={limitStep}
                              onChange={(e) => onUpdateSavedProfileLimit(prof.deviceKey, Number(e.target.value))}
                              className="vesper-slider flex-1 min-w-0"
                            />
                            <span className="font-mono text-[10px] tabular-nums text-slate-700 dark:text-zinc-200 w-8 text-right">
                              {limitStep}%
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});
