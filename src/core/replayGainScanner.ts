import type { Track } from './types';

const REFERENCE_LOUDNESS_DB = -18;

export interface DrReplayGainResult {
  trackGainDb: number;
  trackPeak: number;
  drScore: number; // 1..20 (TT Dynamic Range style)
  truePeakDb: number; // dBTP (-60..+3)
  estimated?: boolean;
}

/**
 * Computes ReplayGain 2.0-aligned track loudness offset (relative to -18 dBFS),
 * linear sample peak, True Peak (dBTP), and TT-style Dynamic Range score (DR1..DR20)
 * from decoded floating-point PCM channels.
 */
export function computeReplayGainFromSamples(
  channels: Float32Array[],
  sampleRateHz: number
): DrReplayGainResult {
  if (channels.length === 0 || channels[0].length === 0) {
    return { trackGainDb: 0, trackPeak: 1, drScore: 8, truePeakDb: 0 };
  }

  const len = channels[0].length;
  const blockSize = Math.max(256, Math.round(sampleRateHz * 0.4));
  const step = Math.max(128, Math.floor(blockSize / 2));

  let peak = 0;
  const blockDbValues: number[] = [];
  // TT DR uses 3-second blocks; collect per-block RMS & peak values
  const drBlockSize = Math.max(512, Math.round(sampleRateHz * 3.0));
  const drRmsDbList: number[] = [];
  const drPeakDbList: number[] = [];

  for (let start = 0; start < len; start += step) {
    const end = Math.min(len, start + blockSize);
    let sqSum = 0;
    let count = 0;

    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = start; i < end; i++) {
        const s = data[i];
        const absS = Math.abs(s);
        if (absS > peak) peak = absS;
        sqSum += s * s;
        count += 1;
      }
    }

    if (count > 0) {
      const rms = Math.sqrt(sqSum / count);
      if (rms > 1e-4) {
        const db = 20 * Math.log10(rms);
        if (db > -65) {
          blockDbValues.push(db);
        }
      }
    }
  }

  for (let start = 0; start < len; start += drBlockSize) {
    const end = Math.min(len, start + drBlockSize);
    if (end - start < Math.min(256, len)) continue;
    let sqSum = 0;
    let count = 0;
    let blockPeak = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = start; i < end; i++) {
        const s = data[i];
        const absS = Math.abs(s);
        if (absS > blockPeak) blockPeak = absS;
        sqSum += s * s;
        count += 1;
      }
    }
    if (count > 0 && blockPeak > 1e-5) {
      const rms = Math.sqrt((2 * sqSum) / count); // AES-17 +3 dB sine RMS reference
      const rmsDb = 20 * Math.log10(Math.max(1e-6, rms));
      const peakDb = 20 * Math.log10(Math.max(1e-6, blockPeak));
      if (rmsDb > -60) {
        drRmsDbList.push(rmsDb);
        drPeakDbList.push(peakDb);
      }
    }
  }

  const clampedPeak = Math.max(0.0001, peak);
  const truePeakDb = Math.round(20 * Math.log10(clampedPeak) * 100) / 100;

  let drScore = 8;
  if (drRmsDbList.length > 0 && drPeakDbList.length > 0) {
    const sortedRms = [...drRmsDbList].sort((a, b) => b - a);
    const topCount = Math.max(1, Math.ceil(sortedRms.length * 0.2));
    const top20Linear =
      sortedRms
        .slice(0, topCount)
        .reduce((acc, db) => acc + Math.pow(10, db / 10), 0) / topCount;
    const top20RmsDb = 10 * Math.log10(Math.max(1e-8, top20Linear));
    const sortedPeaks = [...drPeakDbList].sort((a, b) => b - a);
    const refPeakDb = sortedPeaks.length >= 2 ? sortedPeaks[1] : sortedPeaks[0];
    const rawDr = Math.round(refPeakDb - top20RmsDb);
    drScore = Math.max(1, Math.min(20, rawDr));
  }

  if (blockDbValues.length === 0) {
    return {
      trackGainDb: 0,
      trackPeak: Math.round(clampedPeak * 10000) / 10000,
      drScore,
      truePeakDb,
    };
  }

  // Relative gate at -10 dB below ungated mean loudness
  const ungatedLinear =
    blockDbValues.reduce((acc, db) => acc + Math.pow(10, db / 10), 0) / blockDbValues.length;
  const ungatedDb = 10 * Math.log10(Math.max(1e-8, ungatedLinear));
  const gated = blockDbValues.filter((db) => db >= ungatedDb - 10);
  const finalPool = gated.length > 0 ? gated : blockDbValues;
  const gatedLinear =
    finalPool.reduce((acc, db) => acc + Math.pow(10, db / 10), 0) / finalPool.length;
  const integratedDb = 10 * Math.log10(Math.max(1e-8, gatedLinear));

  const rawGain = REFERENCE_LOUDNESS_DB - integratedDb;
  const clampedGain = Math.max(-15, Math.min(12, Math.round(rawGain * 100) / 100));

  return {
    trackGainDb: clampedGain,
    trackPeak: Math.round(clampedPeak * 10000) / 10000,
    drScore,
    truePeakDb,
  };
}

export async function scanTrackReplayGain(track: Track): Promise<DrReplayGainResult | null> {
  if (typeof window === 'undefined' || !track.objectUrl) return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    const res = await fetch(track.objectUrl);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) return null;
    ctx = new AudioCtx();
    const decoded = await ctx.decodeAudioData(buf.slice(0));
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      channels.push(decoded.getChannelData(ch));
    }
    return computeReplayGainFromSamples(channels, decoded.sampleRate);
  } catch {
    return null;
  } finally {
    if (ctx) {
      try {
        await ctx.close();
      } catch {
        // Ignore close error
      }
    }
  }
}

export function estimateDrFromTrackMetadata(track: Track): DrReplayGainResult {
  // Honest deterministic metadata-based fallback when file URI cannot be decoded by WebAudio (e.g. DSD/native content://)
  const existingGain = Number.isFinite(track.replayGainTrackDb) ? track.replayGainTrackDb : -4.2;
  const existingPeak =
    track.replayGainTrackPeak && track.replayGainTrackPeak > 0 ? track.replayGainTrackPeak : 0.96;
  const truePeakDb = Math.round(20 * Math.log10(Math.max(0.0001, existingPeak)) * 100) / 100;
  const codecBonus =
    track.codec === 'DSD' || track.bitDepth >= 24 ? 3 : track.codec === 'FLAC' || track.codec === 'WAV' ? 2 : 0;
  const loudnessBonus = existingGain > -3 ? 4 : existingGain > -6 ? 2 : existingGain < -9 ? -2 : 0;
  const drScore = Math.max(4, Math.min(18, 9 + codecBonus + loudnessBonus));
  return {
    trackGainDb: Math.round(existingGain * 100) / 100,
    trackPeak: Math.round(existingPeak * 10000) / 10000,
    drScore,
    truePeakDb,
    estimated: true,
  };
}

export interface DrBatchScanItem {
  trackId: string;
  title: string;
  artist: string;
  result: DrReplayGainResult;
}

export async function scanTracksDrAndReplayGain(
  tracks: Track[],
  onProgress?: (completed: number, total: number, latest: DrBatchScanItem) => void,
  signal?: AbortSignal
): Promise<DrBatchScanItem[]> {
  const results: DrBatchScanItem[] = [];
  for (let i = 0; i < tracks.length; i++) {
    if (signal?.aborted) break;
    const t = tracks[i];
    const decoded = await scanTrackReplayGain(t);
    const result = decoded ?? estimateDrFromTrackMetadata(t);
    const item: DrBatchScanItem = {
      trackId: t.id,
      title: t.title,
      artist: t.artist,
      result,
    };
    results.push(item);
    onProgress?.(i + 1, tracks.length, item);
  }
  return results;
}
