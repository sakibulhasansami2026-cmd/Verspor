import { useMemo, useState } from 'react';
import { Check, ChevronRight, Copy, Search, X } from 'lucide-react';
import {
  getNativeHardwareVolume,
  getNativeUsbHardwareStatus,
  getSystemAudioEffectsInfo,
  hasNativePlaybackEngine,
} from '../core/androidBridge';
import { formatDuration } from '../core/libraryEngine';
import {
  analyzeTrackLosslessAuthenticity,
  type SpectrogramAnalysis,
} from '../core/spectrogramAnalyzer';
import type {
  DacDeviceProfile,
  DspSettings,
  LibrarySettings,
  Track,
} from '../core/types';

interface AudioInfoSheetProps {
  open: boolean;
  track: Track;
  dac: DacDeviceProfile;
  dsp: DspSettings;
  settings: LibrarySettings;
  usbDacConnected: boolean;
  onClose: () => void;
  onOpenSpectrumAnalysis: () => void;
}

export function getTrackQualityLabel(track: Track): {
  label: string;
  isLossless: boolean;
  isHiRes: boolean;
} {
  const isLosslessCodec =
    track.codec === 'FLAC' ||
    track.codec === 'ALAC' ||
    track.codec === 'WAV' ||
    track.codec === 'DSD';
  const isHiRes =
    isLosslessCodec &&
    (track.codec === 'DSD' || track.sampleRateHz > 48000 || track.bitDepth > 16);
  if (isHiRes) {
    return { label: 'Hi-Res Lossless', isLossless: true, isHiRes: true };
  }
  if (isLosslessCodec) {
    return { label: 'Lossless', isLossless: true, isHiRes: false };
  }
  if (track.codec === 'AAC' || track.codec === 'OPUS' || track.codec === 'MP3') {
    return { label: `${track.codec} Lossy`, isLossless: false, isHiRes: false };
  }
  return { label: track.codec, isLossless: false, isHiRes: false };
}

function formatSampleRateKhz(hz: number): string {
  if (!hz || hz <= 0) return 'Unknown';
  if (hz >= 1_000_000) return `${(hz / 1_000_000).toFixed(2)} MHz`;
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

function formatFileSizeMb(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Not reported';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function InfoRow({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3 text-[15px] leading-snug">
      <span className="shrink-0 text-white/90">{label}</span>
      <span
        className={`text-right break-words min-w-0 ${
          highlight ? 'font-medium' : 'text-white/55'
        }`}
        style={highlight ? { color: 'var(--lg-accent, #0a84ff)' } : undefined}
      >
        {value}
      </span>
    </div>
  );
}

export function AudioInfoSheet({
  open,
  track,
  dac,
  dsp,
  settings,
  usbDacConnected,
  onClose,
  onOpenSpectrumAnalysis,
}: AudioInfoSheetProps) {
  const [checking, setChecking] = useState(false);
  const [analysis, setAnalysis] = useState<SpectrogramAnalysis | null>(null);
  const [copied, setCopied] = useState(false);

  const info = useMemo(() => {
    const quality = getTrackQualityLabel(track);
    const channels = track.channels ?? 2;
    const channelLabel =
      channels === 1 ? 'Mono' : channels === 2 ? 'Stereo' : `${channels} ch`;
    const sampleRateHz = track.sampleRateHz || 44100;
    const bitDepth = track.codec === 'DSD' ? 1 : track.bitDepth || 16;
    const sampleRateStr = formatSampleRateKhz(sampleRateHz);
    const bitDepthStr = `${bitDepth}-bit`;

    const uncompressedKbps =
      track.codec === 'DSD'
        ? Math.round(sampleRateHz / 1000) * channels
        : Math.round((sampleRateHz * bitDepth * channels) / 1000);

    const compressionPct =
      track.codec === 'WAV'
        ? 'Uncompressed (100%)'
        : quality.isLossless && track.bitrateKbps > 0 && uncompressedKbps > 0
        ? `${Math.min(100, Math.round((track.bitrateKbps / uncompressedKbps) * 100))}% of uncompressed size`
        : 'Lossy compressed';

    const nyquistKhz = (sampleRateHz / 2000).toFixed(sampleRateHz % 2000 === 0 ? 0 : 2);
    const dynamicRangeDb =
      track.codec === 'DSD' ? '120 dB (shaped)' : `${Math.round(bitDepth * 6.02)} dB`;

    const hasReplayGain =
      Math.abs(track.replayGainTrackDb ?? 0) > 0.01 ||
      Math.abs(track.replayGainAlbumDb ?? 0) > 0.01;
    const trackGainLabel = hasReplayGain
      ? `${track.replayGainTrackDb >= 0 ? '+' : ''}${track.replayGainTrackDb.toFixed(2)} dB`
      : 'No ReplayGain tags';
    const normalizationLabel =
      dsp.pureMode || dsp.replayGainMode === 'off'
        ? 'No gain adjustment (0 dB)'
        : `${dsp.replayGainMode === 'album' ? 'Album' : 'Track'} · Preamp ${dsp.preampDb >= 0 ? '+' : ''}${dsp.preampDb.toFixed(1)} dB`;

    const isNative = hasNativePlaybackEngine();
    const usbStatus = isNative ? getNativeUsbHardwareStatus() : null;
    const sysEffects = isNative ? getSystemAudioEffectsInfo() : null;
    const nativeVol = isNative ? getNativeHardwareVolume() : null;

    const bitPerfectActive = Boolean(
      usbStatus?.bitPerfectMixerActive || (dsp.pureMode && (usbDacConnected || dac.bitPerfectEnabled))
    );
    const signalPathLabel = bitPerfectActive
      ? usbStatus?.mixerModeLabel ||
        (usbDacConnected ? 'Bit-perfect direct USB' : 'Direct PCM passthrough')
      : 'System mixer';

    const codecLine =
      track.codec === 'FLAC'
        ? 'FLAC · audio/raw'
        : track.codec === 'ALAC'
        ? 'ALAC · Apple Lossless'
        : track.codec === 'WAV'
        ? 'PCM · audio/wav'
        : track.codec === 'DSD'
        ? 'DSD · 1-bit PDM'
        : `${track.codec} · compressed`;

    const decoderLabel = isNative
      ? bitPerfectActive
        ? `Verspor Native PCM · ${track.codec}`
        : `Android MediaCodec · ${track.codec}`
      : `Web Audio API · ${track.codec}`;

    const eqLabel = dsp.pureMode
      ? 'Bypassed (Bit-Perfect)'
      : dsp.eqEnabled
      ? `On · 10 bands · Preamp ${dsp.preampDb >= 0 ? '+' : ''}${dsp.preampDb.toFixed(2)} dB`
      : 'Off';

    const deviceLabel = usbDacConnected
      ? dac.name
      : usbStatus?.usbConnected && usbStatus.driverPath
      ? `USB DAC · ${usbStatus.driverPath}`
      : isNative
      ? 'Phone output · Android'
      : 'Browser audio output';

    const outputRateLabel = usbStatus?.activeOutputRateHz
      ? formatSampleRateKhz(usbStatus.activeOutputRateHz)
      : usbDacConnected
      ? formatSampleRateKhz(Math.min(sampleRateHz, dac.maxSampleRateHz || sampleRateHz))
      : isNative
      ? 'Not reported by Android'
      : 'Not reported by browser';

    const deviceSampleRatesLabel =
      usbStatus?.supportedSampleRates && usbStatus.supportedSampleRates.length > 0
        ? usbStatus.supportedSampleRates.map((r) => formatSampleRateKhz(r)).join(', ')
        : usbDacConnected
        ? `Up to ${formatSampleRateKhz(dac.maxSampleRateHz)}`
        : '48 kHz';

    const deviceFormatsLabel = usbStatus?.activeOutputBitDepth
      ? `${usbStatus.activeOutputBitDepth}-bit PCM`
      : bitPerfectActive
      ? `${bitDepthStr} PCM`
      : '32-bit float';

    const sysDefaultRate = isNative ? '48 kHz' : 'System default (48 kHz)';
    const locationLabel = track.isLocalFile
      ? track.folderPath
        ? track.folderPath.split('/').slice(-1)[0] || 'Shared folder'
        : 'Shared folder'
      : track.storageRoot || 'Library';

    return {
      quality,
      subtitle: `${track.codec} · ${bitDepthStr} · ${sampleRateStr}`,
      sourceRows: [
        { label: 'Quality', value: quality.label, highlight: quality.isLossless },
        { label: 'Format', value: track.codec },
        { label: 'Codec', value: codecLine },
        { label: 'Sample rate', value: sampleRateStr },
        { label: 'Bit depth', value: bitDepthStr },
        { label: 'Channels', value: channelLabel },
        { label: 'Bitrate', value: track.bitrateKbps > 0 ? `${track.bitrateKbps.toLocaleString()} kbps` : 'Unknown' },
        { label: 'Duration', value: formatDuration(track.durationSec) },
        { label: 'File size', value: formatFileSizeMb(track.fileSizeBytes) },
        { label: 'Compression', value: compressionPct },
        { label: 'Location', value: locationLabel },
      ],
      signalRows: [
        { label: 'Uncompressed data rate', value: `${uncompressedKbps.toLocaleString()} kbps` },
        { label: 'Frequency range', value: `Up to ${nyquistKhz} kHz (Nyquist)` },
        { label: 'Theoretical dynamic range', value: dynamicRangeDb },
      ],
      loudnessRows: [
        { label: 'Track gain', value: trackGainLabel },
        { label: 'Volume normalization', value: normalizationLabel },
      ],
      processingRows: [
        { label: 'Player', value: 'Verspor built-in player' },
        { label: 'Signal path', value: signalPathLabel },
        { label: 'Decoder', value: decoderLabel },
        { label: 'Equalizer', value: eqLabel },
        { label: 'AutoMix', value: settings.autoMixEnabled ? 'On' : 'Off' },
        {
          label: 'Resampling',
          value: bitPerfectActive
            ? 'None (source rate locked)'
            : isNative
            ? 'Not reported by Android'
            : 'Browser SRC',
        },
        {
          label: 'Bit-perfect',
          value: bitPerfectActive
            ? 'Yes, direct path'
            : 'No, mixed by the system',
        },
      ],
      outputRows: [
        { label: 'Device', value: deviceLabel },
        { label: 'Output sample rate', value: outputRateLabel },
        { label: 'System default sample rate', value: sysDefaultRate },
        {
          label: 'Device sample rates',
          value: deviceSampleRatesLabel,
        },
        {
          label: 'Device formats',
          value: deviceFormatsLabel,
        },
        {
          label: 'Mixer buffer',
          value: isNative ? '4.0 ms · 192 frames' : 'Auto (Web Audio)',
        },
        {
          label: 'Low-latency audio',
          value: isNative ? 'Supported' : 'Browser managed',
        },
        {
          label: 'Pro audio',
          value: isNative ? (usbDacConnected ? 'Active' : 'Supported') : 'Web Audio',
        },
        {
          label: 'Spatial audio',
          value:
            settings.spatialAudio && !dsp.pureMode
              ? 'Enabled'
              : sysEffects?.supported
              ? 'Available'
              : 'Unavailable',
        },
        {
          label: 'Volume',
          value:
            nativeVol !== null
              ? `${nativeVol} / 100`
              : `${dac.volumeStep} / 100`,
        },
      ],
    };
  }, [track, dac, dsp, settings, usbDacConnected]);

  if (!open) return null;

  const handleCheckAuthenticity = async () => {
    setChecking(true);
    try {
      const result = await analyzeTrackLosslessAuthenticity(track);
      setAnalysis(result);
    } finally {
      setChecking(false);
    }
  };

  const handleCopyReport = async () => {
    const lines = [
      `Verspor Hi-Fi — Audio info`,
      `${track.title} — ${track.artist}`,
      info.subtitle,
      '',
      '[Source file]',
      ...info.sourceRows.map((r) => `${r.label}: ${r.value}`),
      '',
      '[Signal]',
      ...info.signalRows.map((r) => `${r.label}: ${r.value}`),
      '',
      '[Loudness]',
      ...info.loudnessRows.map((r) => `${r.label}: ${r.value}`),
      '',
      '[Processing]',
      ...info.processingRows.map((r) => `${r.label}: ${r.value}`),
      '',
      '[Output]',
      ...info.outputRows.map((r) => `${r.label}: ${r.value}`),
    ];
    if (analysis) {
      lines.push(
        '',
        '[Hi-Res Authenticity]',
        `Verdict: ${analysis.verdictLabel}`,
        `Measured cutoff: ${analysis.measuredCutoffKhz} kHz (Nyquist ${analysis.nyquistKhz} kHz)`,
        `Dynamic range: DR${analysis.estimatedDynamicRangeDb}`
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  return (
    <div
      className="vesper-glass-backdrop fixed inset-0 z-[80] flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Audio info"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="vesper-glass-dark relative flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[32px] border-t"
      >
        {/* Subtle blurred album art bleed behind the translucent glass sheet */}
        {track.artUrl && (
          <img
            src={track.artUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-[0.18] blur-3xl"
          />
        )}

        {/* Top Grab Handle & Header */}
        <div className="relative z-10 shrink-0 px-5 pt-2.5 pb-3">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/30" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[19px] font-semibold tracking-tight text-white">
                Audio info
              </h2>
              <p className="mt-0.5 text-[13px] font-medium text-white/55 tabular-nums">
                {info.subtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close audio info"
              className="vesper-liquid-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/90"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Grouped Liquid Glass Cards */}
        <div className="relative z-10 flex-1 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-5">
          {/* Source file */}
          <div className="space-y-1.5">
            <div className="px-2 text-[13px] font-medium text-white/55">Source file</div>
            <div className="overflow-hidden rounded-[22px] bg-white/[0.06] divide-y divide-white/[0.07]">
              {info.sourceRows.map((row) => (
                <InfoRow
                  key={row.label}
                  label={row.label}
                  value={row.value}
                  highlight={row.highlight}
                />
              ))}
            </div>
          </div>

          {/* Signal */}
          <div className="space-y-1.5">
            <div className="px-2 text-[13px] font-medium text-white/55">Signal</div>
            <div className="overflow-hidden rounded-[22px] bg-white/[0.06] divide-y divide-white/[0.07]">
              {info.signalRows.map((row) => (
                <InfoRow key={row.label} label={row.label} value={row.value} />
              ))}
            </div>
          </div>

          {/* Loudness */}
          <div className="space-y-1.5">
            <div className="px-2 text-[13px] font-medium text-white/55">Loudness</div>
            <div className="overflow-hidden rounded-[22px] bg-white/[0.06] divide-y divide-white/[0.07]">
              {info.loudnessRows.map((row) => (
                <InfoRow key={row.label} label={row.label} value={row.value} />
              ))}
            </div>
          </div>

          {/* Processing */}
          <div className="space-y-1.5">
            <div className="px-2 text-[13px] font-medium text-white/55">Processing</div>
            <div className="overflow-hidden rounded-[22px] bg-white/[0.06] divide-y divide-white/[0.07]">
              {info.processingRows.map((row) => (
                <InfoRow key={row.label} label={row.label} value={row.value} />
              ))}
            </div>
          </div>

          {/* Output */}
          <div className="space-y-1.5">
            <div className="px-2 text-[13px] font-medium text-white/55">Output</div>
            <div className="overflow-hidden rounded-[22px] bg-white/[0.06] divide-y divide-white/[0.07]">
              {info.outputRows.map((row) => (
                <InfoRow key={row.label} label={row.label} value={row.value} />
              ))}
            </div>
          </div>

          {/* Spectrum and level analysis */}
          <div className="space-y-2.5">
            <div className="px-2 text-[13px] font-medium text-white/55">
              Spectrum and level analysis
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSpectrumAnalysis();
              }}
              className="flex w-full items-center justify-between gap-3 rounded-[22px] bg-white/[0.06] px-4 py-3.5 text-left transition-colors hover:bg-white/[0.1]"
            >
              <div className="min-w-0">
                <div className="text-[15px] font-medium text-white">
                  Audio Quality Analysis
                </div>
                <div className="mt-0.5 text-[13px] text-white/55">
                  Verify lossless quality with spectrum analysis
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-white/40" aria-hidden="true" />
            </button>

            <div className="rounded-[22px] bg-white/[0.06] p-4 space-y-3.5">
              <div>
                <div className="text-[15px] font-medium text-white">
                  Hi-Res Authenticity
                </div>
                <p className="mt-1 text-[13px] leading-snug text-white/55">
                  Reads the whole file and checks its integrity, real bit depth, frequency range and traces of lossy compression.
                </p>
              </div>

              {analysis && (
                <div className="rounded-2xl bg-black/30 p-3 space-y-1 text-[13px]">
                  <div
                    className="font-semibold"
                    style={{ color: 'var(--lg-accent, #0a84ff)' }}
                  >
                    {analysis.verdictLabel}
                  </div>
                  <div className="text-white/75">{analysis.explanation}</div>
                  <div className="pt-0.5 font-mono text-[12px] text-white/55 tabular-nums">
                    Cutoff {analysis.measuredCutoffKhz} kHz · Nyquist {analysis.nyquistKhz} kHz · DR
                    {analysis.estimatedDynamicRangeDb}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={checking}
                onClick={() => void handleCheckAuthenticity()}
                style={{ color: 'var(--lg-accent, #0a84ff)' }}
                className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-full bg-white/[0.10] text-[15px] font-semibold transition-colors hover:bg-white/[0.16] disabled:opacity-60"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                <span>{checking ? 'Checking…' : analysis ? 'Check again' : 'Check'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleCopyReport()}
              style={{ color: 'var(--lg-accent, #0a84ff)' }}
              className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-full bg-white/[0.08] text-[15px] font-semibold transition-colors hover:bg-white/[0.14]"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Report copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copy report</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
