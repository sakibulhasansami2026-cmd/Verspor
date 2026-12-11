import type { Track } from './types';

const REFERENCE_LOUDNESS_DB = -18.0;

/**
 * Computes ReplayGain 2.0-aligned track loudness offset (relative to -18 dBFS)
 * and linear sample peak from decoded floating-point PCM channels.
 */
export function computeReplayGainFromSamples(
  channels: Float32Array[],
  sampleRateHz: number
): { trackGainDb: number; trackPeak: number } {
  if (channels.length === 0 || channels[0].length === 0) {
    return { trackGainDb: 0, trackPeak: 1 };
  }

  const len = channels[0].length;
  const blockSize = Math.max(256, Math.round(sampleRateHz * 0.4));
  const step = Math.max(128, Math.floor(blockSize / 2));

  let peak = 0;
  const blockDbValues: number[] = [];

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

  if (blockDbValues.length === 0) {
    return { trackGainDb: 0, trackPeak: Math.round(peak * 10000) / 10000 };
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
    trackPeak: Math.round(Math.max(0.0001, peak) * 10000) / 10000,
  };
}

export async function scanTrackReplayGain(
  track: Track
): Promise<{ trackGainDb: number; trackPeak: number } | null> {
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
