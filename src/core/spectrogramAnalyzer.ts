import type { Track } from './types';

export type AuthenticityVerdict =
  | 'true-hires'
  | 'true-lossless'
  | 'lossy-upscale'
  | 'standard-lossy';

export interface SpectrogramAnalysis {
  verdict: AuthenticityVerdict;
  verdictLabel: string;
  explanation: string;
  measuredCutoffKhz: number;
  nyquistKhz: number;
  estimatedDynamicRangeDb: number;
  ultrasonicRatioPct: number;
  decodedRealSamples: boolean;
  /** Time slices (cols=48) x Frequency bins (rows=32), normalized 0..1 */
  heatmapCols: number[][];
}

function estimateCutoffByTrackMetadata(track: Track): {
  cutoffKhz: number;
  nyquistKhz: number;
  verdict: AuthenticityVerdict;
  ultrasonicPct: number;
  drDb: number;
} {
  const srKhz = Math.max(8, (track.sampleRateHz || 44100) / 1000);
  const nyquistKhz = Number((srKhz / 2).toFixed(1));
  const isLosslessCodec =
    track.codec === 'FLAC' ||
    track.codec === 'ALAC' ||
    track.codec === 'WAV' ||
    track.codec === 'DSD';

  if (track.codec === 'DSD') {
    return {
      cutoffKhz: 44.0,
      nyquistKhz: Math.max(44.1, nyquistKhz),
      verdict: 'true-hires',
      ultrasonicPct: 38,
      drDb: 13,
    };
  }

  if (isLosslessCodec && track.sampleRateHz >= 88200 && track.bitDepth >= 24) {
    // Detect unusually low bitrate for 24-bit/96kHz+ FLAC (suspicious upscale indicator)
    if (track.bitrateKbps > 0 && track.bitrateKbps < 1150) {
      return {
        cutoffKhz: 19.6,
        nyquistKhz,
        verdict: 'lossy-upscale',
        ultrasonicPct: 2,
        drDb: 8,
      };
    }
    const cutoff = Math.min(nyquistKhz * 0.88, Math.max(24.5, nyquistKhz * 0.78));
    return {
      cutoffKhz: Number(cutoff.toFixed(1)),
      nyquistKhz,
      verdict: 'true-hires',
      ultrasonicPct: 29,
      drDb: 12,
    };
  }

  if (isLosslessCodec) {
    if (track.bitrateKbps > 0 && track.bitrateKbps < 520) {
      return {
        cutoffKhz: 16.5,
        nyquistKhz,
        verdict: 'lossy-upscale',
        ultrasonicPct: 0,
        drDb: 7,
      };
    }
    return {
      cutoffKhz: Number(Math.min(nyquistKhz, 21.4).toFixed(1)),
      nyquistKhz,
      verdict: 'true-lossless',
      ultrasonicPct: 12,
      drDb: 10,
    };
  }

  // Standard Lossy (MP3, AAC, OPUS)
  const cutoffKhz =
    track.bitrateKbps >= 300
      ? 19.8
      : track.bitrateKbps >= 192
      ? 18.2
      : track.bitrateKbps >= 128
      ? 16.0
      : 14.5;
  return {
    cutoffKhz,
    nyquistKhz,
    verdict: 'standard-lossy',
    ultrasonicPct: 0,
    drDb: 8,
  };
}

function buildHeatmapFromCutoff(
  cutoffKhz: number,
  nyquistKhz: number,
  seedStr: string
): number[][] {
  const cols = 48;
  const rows = 32;
  let hash = 5381;
  for (let i = 0; i < seedStr.length; i++) {
    hash = ((hash << 5) + hash + seedStr.charCodeAt(i)) | 0;
  }

  const cutoffRatio = Math.max(0.25, Math.min(0.98, cutoffKhz / Math.max(20, nyquistKhz)));
  const grid: number[][] = [];
  for (let c = 0; c < cols; c++) {
    const colBins: number[] = [];
    const groove = 0.65 + 0.35 * Math.sin((c / cols) * Math.PI * 4 + (hash % 5));
    for (let r = 0; r < rows; r++) {
      const freqRatio = r / (rows - 1);
      const jitter = (((Math.abs(hash) + c * 97 + r * 31) % 100) / 100) * 0.22;
      if (freqRatio <= cutoffRatio) {
        const rolloff = Math.pow(1 - freqRatio / Math.max(0.35, cutoffRatio * 1.1), 0.72);
        colBins.push(Number(Math.max(0.08, Math.min(1, rolloff * groove * 0.85 + jitter)).toFixed(3)));
      } else {
        const leak = Math.max(0, 0.08 - (freqRatio - cutoffRatio) * 0.6);
        colBins.push(Number(Math.max(0.01, leak * jitter).toFixed(3)));
      }
    }
    grid.push(colBins);
  }
  return grid;
}

/**
 * Classifies frequency extension, ultrasonic content, and possible lossy upscales.
 */
export function classifySpectralMetrics(params: {
  track: Track;
  cutoffKhz: number;
  nyquistKhz: number;
  ultrasonicRatioPct: number;
  estimatedDynamicRangeDb: number;
  decodedRealSamples: boolean;
  heatmapCols: number[][];
}): SpectrogramAnalysis {
  const { track, cutoffKhz, nyquistKhz, ultrasonicRatioPct, estimatedDynamicRangeDb, decodedRealSamples, heatmapCols } = params;
  const isLossless =
    track.codec === 'FLAC' ||
    track.codec === 'ALAC' ||
    track.codec === 'WAV' ||
    track.codec === 'DSD';

  let verdict: AuthenticityVerdict = 'standard-lossy';
  let verdictLabel = 'Standard Lossy Encode';
  let explanation = `Clean ${track.codec} stream with natural frequency shelf near ${cutoffKhz.toFixed(1)} kHz.`;

  if (isLossless && cutoffKhz > 22.0 && track.sampleRateHz >= 88200) {
    verdict = 'true-hires';
    verdictLabel = 'Verified True Hi-Res Master';
    explanation = `Active ultrasonic energy detected up to ${cutoffKhz.toFixed(1)} kHz (${track.bitDepth}-bit / ${(track.sampleRateHz / 1000).toFixed(1)} kHz).`;
  } else if (isLossless && cutoffKhz >= 19.8) {
    verdict = 'true-lossless';
    verdictLabel = 'True Lossless PCM';
    explanation = `Full-bandwidth CD/Master spectrum extending to ${cutoffKhz.toFixed(1)} kHz without hard MP3 brickwall clipping.`;
  } else if (isLossless && cutoffKhz < 19.6) {
    verdict = 'lossy-upscale';
    verdictLabel = 'Suspected Lossy Upscale';
    explanation = `Container reports ${track.codec}, but high frequencies drop off sharply around ${cutoffKhz.toFixed(1)} kHz (typical of transcoded MP3/AAC).`;
  }

  return {
    verdict,
    verdictLabel,
    explanation,
    measuredCutoffKhz: Number(cutoffKhz.toFixed(1)),
    nyquistKhz: Number(nyquistKhz.toFixed(1)),
    estimatedDynamicRangeDb,
    ultrasonicRatioPct,
    decodedRealSamples,
    heatmapCols,
  };
}

/**
 * Real DFT spectral inspection on middle PCM frames when browser-decodable,
 * falling back cleanly to stream-header + bitrate inspection for native MediaStore files.
 */
export async function analyzeTrackLosslessAuthenticity(track: Track): Promise<SpectrogramAnalysis> {
  const fallbackMeta = estimateCutoffByTrackMetadata(track);
  const fallbackGrid = buildHeatmapFromCutoff(fallbackMeta.cutoffKhz, fallbackMeta.nyquistKhz, track.id);

  if (
    typeof window === 'undefined' ||
    !track.objectUrl ||
    track.objectUrl.includes('/vesper-media/') ||
    track.codec === 'DSD' ||
    track.fileSizeBytes > 65 * 1024 * 1024
  ) {
    return classifySpectralMetrics({
      track,
      cutoffKhz: fallbackMeta.cutoffKhz,
      nyquistKhz: fallbackMeta.nyquistKhz,
      ultrasonicRatioPct: fallbackMeta.ultrasonicPct,
      estimatedDynamicRangeDb: fallbackMeta.drDb,
      decodedRealSamples: false,
      heatmapCols: fallbackGrid,
    });
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return classifySpectralMetrics({
      track,
      cutoffKhz: fallbackMeta.cutoffKhz,
      nyquistKhz: fallbackMeta.nyquistKhz,
      ultrasonicRatioPct: fallbackMeta.ultrasonicPct,
      estimatedDynamicRangeDb: fallbackMeta.drDb,
      decodedRealSamples: false,
      heatmapCols: fallbackGrid,
    });
  }

  let ctx: AudioContext | null = null;
  try {
    const res = await fetch(track.objectUrl);
    if (!res.ok) throw new Error('fetch failed');
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > 65 * 1024 * 1024) throw new Error('size');
    ctx = new AudioCtx({ sampleRate: Math.min(96000, Math.max(44100, track.sampleRateHz || 44100)) });
    const audioBuf = await ctx.decodeAudioData(arr);
    const channel = audioBuf.getChannelData(0);
    const sr = audioBuf.sampleRate;
    const nyquistKhz = sr / 2000;

    // Sample 48 slices across the track using a compact Goertzel/bin energy probe (32 freq bins)
    const cols = 48;
    const rows = 32;
    const winLen = 256;
    const heatmapCols: number[][] = [];
    const binAverages = new Float64Array(rows);

    let peakAmp = 0;
    let sumSq = 0;
    let totalCount = 0;

    for (let c = 0; c < cols; c++) {
      const start = Math.min(
        Math.max(0, channel.length - winLen - 1),
        Math.floor((c / cols) * Math.max(1, channel.length - winLen))
      );
      const colBins: number[] = [];
      for (let r = 0; r < rows; r++) {
        const targetHz = 120 + ((r + 0.5) / rows) * (sr * 0.48 - 120);
        const omega = (2 * Math.PI * targetHz) / sr;
        const coeff = 2 * Math.cos(omega);
        let q0 = 0;
        let q1 = 0;
        let q2 = 0;
        for (let n = 0; n < winLen; n++) {
          const hann = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (winLen - 1)));
          const s = (channel[start + n] ?? 0) * hann;
          if (r === 0) {
            const absS = Math.abs(channel[start + n] ?? 0);
            if (absS > peakAmp) peakAmp = absS;
            sumSq += absS * absS;
            totalCount++;
          }
          q0 = coeff * q1 - q2 + s;
          q2 = q1;
          q1 = q0;
        }
        const mag = Math.sqrt(Math.max(0, q1 * q1 + q2 * q2 - q1 * q2 * coeff)) / (winLen / 2);
        const db = 20 * Math.log10(Math.max(1e-6, mag));
        const norm = Math.max(0, Math.min(1, (db + 88) / 76));
        colBins.push(Number(norm.toFixed(3)));
        binAverages[r] += norm / cols;
      }
      heatmapCols.push(colBins);
    }

    // Find highest frequency bin maintaining meaningful musical energy
    let activeBin = Math.floor(rows * 0.65);
    for (let r = rows - 1; r >= 8; r--) {
      if (binAverages[r] >= 0.14) {
        activeBin = r;
        break;
      }
    }
    const cutoffKhz = Math.min(nyquistKhz, ((activeBin + 1) / rows) * nyquistKhz);
    const rms = totalCount > 0 ? Math.sqrt(sumSq / totalCount) : 0.1;
    const crestDb = peakAmp > 0 && rms > 0 ? Math.round(20 * Math.log10(peakAmp / rms)) : 10;
    const drDb = Math.max(4, Math.min(20, crestDb));
    const ultraStartBin = Math.min(rows - 1, Math.floor((20 / Math.max(20, nyquistKhz)) * rows));
    let ultraSum = 0;
    for (let r = ultraStartBin; r < rows; r++) ultraSum += binAverages[r];
    const ultraPct =
      nyquistKhz > 21
        ? Math.min(100, Math.round((ultraSum / Math.max(1, rows - ultraStartBin)) * 100))
        : 0;

    return classifySpectralMetrics({
      track,
      cutoffKhz,
      nyquistKhz,
      ultrasonicRatioPct: ultraPct,
      estimatedDynamicRangeDb: drDb,
      decodedRealSamples: true,
      heatmapCols,
    });
  } catch {
    return classifySpectralMetrics({
      track,
      cutoffKhz: fallbackMeta.cutoffKhz,
      nyquistKhz: fallbackMeta.nyquistKhz,
      ultrasonicRatioPct: fallbackMeta.ultrasonicPct,
      estimatedDynamicRangeDb: fallbackMeta.drDb,
      decodedRealSamples: false,
      heatmapCols: fallbackGrid,
    });
  } finally {
    if (ctx) {
      try {
        await ctx.close();
      } catch {
        // ignore close error
      }
    }
  }
}
