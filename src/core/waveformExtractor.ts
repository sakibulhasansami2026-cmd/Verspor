import type { Track } from './types';

const waveformCache = new Map<string, number[]>();

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generates a smooth, deterministic musical amplitude envelope for tracks whose
 * raw bytes are handled natively by Android MediaService or exceed safe decode size.
 */
export function buildDeterministicWaveform(trackId: string, barCount = 72): number[] {
  const seed = hashString(trackId || 'vesper-hifi');
  const bars: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const pos = i / Math.max(1, barCount - 1);
    // Intro swell + verse/chorus macro contour + deterministic micro variation
    const macro =
      0.34 +
      0.32 * Math.sin(pos * Math.PI) +
      0.14 * Math.sin(pos * Math.PI * 3.1 + (seed % 7)) +
      0.08 * Math.cos(pos * Math.PI * 7.3 + (seed % 13));
    const micro = (((seed + i * 2654435761) >>> 0) % 1000) / 1000;
    const raw = macro * 0.72 + micro * 0.28;
    const fadeEdge = pos < 0.05 ? pos / 0.05 : pos > 0.94 ? (1 - pos) / 0.06 : 1;
    bars.push(Number(Math.max(0.14, Math.min(1, raw * (0.5 + 0.5 * fadeEdge))).toFixed(3)));
  }
  return bars;
}

function downsampleChannelToPeaks(samples: Float32Array, barCount: number): number[] {
  if (samples.length === 0) return Array.from({ length: barCount }, () => 0.25);
  const blockSize = Math.max(1, Math.floor(samples.length / barCount));
  const rawPeaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    const step = Math.max(1, Math.floor((end - start) / 160));
    let sumSq = 0;
    let count = 0;
    let peak = 0;
    for (let j = start; j < end; j += step) {
      const v = Math.abs(samples[j]);
      if (v > peak) peak = v;
      sumSq += v * v;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    const blended = rms * 0.65 + peak * 0.35;
    if (blended > maxPeak) maxPeak = blended;
    rawPeaks.push(blended);
  }

  return rawPeaks.map((v) =>
    Number(Math.max(0.12, Math.min(1, v / maxPeak)).toFixed(3))
  );
}

export async function extractTrackWaveformPeaks(
  track: Track,
  barCount = 72
): Promise<{ peaks: number[]; decodedFromAudio: boolean }> {
  const cacheKey = `${track.id}:${barCount}`;
  const cached = waveformCache.get(cacheKey);
  if (cached) {
    return { peaks: cached, decodedFromAudio: true };
  }

  const fallback = buildDeterministicWaveform(track.id, barCount);

  if (
    typeof window === 'undefined' ||
    !track.objectUrl ||
    track.objectUrl.includes('/vesper-media/') ||
    track.codec === 'DSD' ||
    track.fileSizeBytes > 85 * 1024 * 1024
  ) {
    return { peaks: fallback, decodedFromAudio: false };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return { peaks: fallback, decodedFromAudio: false };
  }

  let ctx: AudioContext | null = null;
  try {
    const res = await fetch(track.objectUrl);
    if (!res.ok) return { peaks: fallback, decodedFromAudio: false };
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > 85 * 1024 * 1024) {
      return { peaks: fallback, decodedFromAudio: false };
    }
    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(buf);
    const channelData = audioBuffer.getChannelData(0);
    const peaks = downsampleChannelToPeaks(channelData, barCount);
    waveformCache.set(cacheKey, peaks);
    return { peaks, decodedFromAudio: true };
  } catch {
    return { peaks: fallback, decodedFromAudio: false };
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
