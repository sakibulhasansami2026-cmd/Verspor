import type { Track } from './types';
import { getOrCreateSeedWavUrl } from '../playback/wavGenerator';

export interface CutClipOptions {
  startSec: number;
  endSec: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  maxClipDurationSec?: number;
}

export interface CutClipResult {
  wavBytes: Uint8Array;
  base64Wav: string;
  blobUrl: string;
  durationSec: number;
  sampleRateHz: number;
  suggestedFileName: string;
}

/**
 * Encodes stereo/mono Float32 PCM channels into a standard 16-bit PCM RIFF/WAVE file,
 * applying linear-or-sine-curve fade-in & fade-out envelopes.
 */
export function encodeTrimmedWav(
  channels: Float32Array[],
  sampleRateHz: number,
  options: CutClipOptions
): Uint8Array {
  const numChannels = Math.min(2, Math.max(1, channels.length));
  const totalLen = channels[0]?.length ?? 0;
  const maxDur = options.maxClipDurationSec ?? 45;
  const rawStart = Math.max(0, options.startSec);
  const rawEnd = Math.min(totalLen / Math.max(1, sampleRateHz), Math.max(rawStart + 1, options.endSec));
  const clampedEnd = Math.min(rawEnd, rawStart + maxDur);

  const startIdx = Math.max(0, Math.min(totalLen - 1, Math.floor(rawStart * sampleRateHz)));
  const endIdx = Math.max(startIdx + 1, Math.min(totalLen, Math.floor(clampedEnd * sampleRateHz)));
  const outSamples = Math.max(1, endIdx - startIdx);

  const fadeInSamples = Math.min(
    Math.floor(outSamples * 0.4),
    Math.max(0, Math.floor((options.fadeInSec ?? 0) * sampleRateHz))
  );
  const fadeOutSamples = Math.min(
    Math.floor(outSamples * 0.4),
    Math.max(0, Math.floor((options.fadeOutSec ?? 0) * sampleRateHz))
  );

  const outputChannels = 2;
  const dataBytes = outSamples * outputChannels * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, outputChannels, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, sampleRateHz * outputChannels * 2, true);
  view.setUint16(32, outputChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  const ch0 = channels[0];
  const ch1 = numChannels > 1 ? channels[1] : channels[0];

  let offset = 44;
  for (let i = 0; i < outSamples; i++) {
    const srcIdx = startIdx + i;
    let env = 1;
    if (fadeInSamples > 0 && i < fadeInSamples) {
      env *= Math.sin(((i / fadeInSamples) * Math.PI) / 2);
    }
    if (fadeOutSamples > 0 && i >= outSamples - fadeOutSamples) {
      const rem = Math.max(0, outSamples - 1 - i);
      env *= Math.sin(((rem / fadeOutSamples) * Math.PI) / 2);
    }

    const l = Math.max(-1, Math.min(1, (ch0[srcIdx] ?? 0) * env));
    const r = Math.max(-1, Math.min(1, (ch1[srcIdx] ?? 0) * env));

    view.setInt16(offset, Math.round(l * 32767), true);
    view.setInt16(offset + 2, Math.round(r * 32767), true);
    offset += 4;
  }

  return new Uint8Array(buffer);
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

function sanitizeFileSlug(input: string): string {
  return (
    input
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 42) || 'verspor_clip'
  );
}

export async function cutTrackAudioClip(
  track: Track,
  options: CutClipOptions
): Promise<CutClipResult> {
  if (typeof window === 'undefined') {
    throw new Error('Audio cutting requires browser audio decoder.');
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('WebAudio decoder is unavailable on this device.');
  }

  let sourceUrl = track.objectUrl;
  if (!sourceUrl && track.synthProfile) {
    sourceUrl = getOrCreateSeedWavUrl(track.id, track.synthProfile);
  }
  if (!sourceUrl) {
    throw new Error('Audio source URI is unavailable for trimming.');
  }

  const ctx = new AudioCtx();
  try {
    const res = await fetch(sourceUrl);
    if (!res.ok) {
      throw new Error('Could not read audio bytes for trimming.');
    }
    const raw = await res.arrayBuffer();
    const decoded = await ctx.decodeAudioData(raw.slice(0));
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < Math.min(2, decoded.numberOfChannels); ch++) {
      channels.push(decoded.getChannelData(ch));
    }

    const totalDur = decoded.duration;
    // Clamp into actual decoded duration (handles looped reference WAVs cleanly too)
    const effectiveStart = Math.min(Math.max(0, options.startSec), Math.max(0, totalDur - 1.5));
    const desiredLen = Math.max(1.5, Math.min(options.maxClipDurationSec ?? 45, options.endSec - options.startSec));
    const effectiveEnd = Math.min(totalDur, effectiveStart + desiredLen);

    const wavBytes = encodeTrimmedWav(channels, decoded.sampleRate, {
      ...options,
      startSec: effectiveStart,
      endSec: effectiveEnd,
    });
    const base64Wav = uint8ToBase64(wavBytes);
    const blob = new Blob([wavBytes.slice().buffer], { type: 'audio/wav' });
    const blobUrl = URL.createObjectURL(blob);
    const suggestedFileName = `${sanitizeFileSlug(track.title)}_${Math.round(effectiveStart)}s-${Math.round(effectiveEnd)}s.wav`;

    return {
      wavBytes,
      base64Wav,
      blobUrl,
      durationSec: Math.round((effectiveEnd - effectiveStart) * 10) / 10,
      sampleRateHz: decoded.sampleRate,
      suggestedFileName,
    };
  } finally {
    try {
      await ctx.close();
    } catch {
      // Ignore close errors
    }
  }
}
