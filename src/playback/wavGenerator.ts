import type { SynthProfile } from '../core/types';

/**
 * Generates an in-memory 16-bit PCM stereo WAV Blob URL for built-in reference tracks.
 * Playing seed tracks through an <audio> element prevents WebAudio setInterval timer stutters
 * on mobile and enables Android Lock Screen & Notification Panel controls (MediaSession).
 */
const wavCache = new Map<string, string>();

export function getOrCreateSeedWavUrl(trackId: string, profile: SynthProfile): string {
  const existing = wavCache.get(trackId);
  if (existing) return existing;

  const sampleRate = 44100;
  const numChannels = 2;
  const beatSec = 60 / Math.max(48, profile.tempoBpm);
  const steps = Math.max(8, profile.scaleIntervals.length * 2);
  // Keep loop phrase seamless (~12-18s) so generation is <15ms and memory footprint ~1.5MB
  const durationSec = Math.min(18, Math.max(8, Math.round(steps * beatSec * 10) / 10));
  const totalSamples = Math.floor(sampleRate * durationSec);
  const dataBytes = totalSamples * numChannels * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  // Standard RIFF/WAVE header
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true); // ByteRate
  view.setUint16(32, numChannels * 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  const root = profile.rootHz;
  const scale = profile.scaleIntervals.length > 0 ? profile.scaleIntervals : [0, 3, 5, 7, 10, 12];
  const harmonicWeight =
    profile.timbre === 'analog-pad' || profile.timbre === 'cello-strings' ? 0.32 : 0.2;
  const fifthWeight = profile.timbre === 'quartz-bell' ? 0.18 : 0.12;
  const fadeSamples = Math.floor(sampleRate * 0.12);

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const stepPos = (t / beatSec) % steps;
    const stepIdx = Math.floor(stepPos);
    const localBeatFrac = stepPos - stepIdx;
    const semitone = scale[stepIdx % scale.length];
    const freq = root * Math.pow(2, semitone / 12) * (stepIdx % 4 === 0 ? 0.5 : 1);

    // Smooth note envelope inside each beat
    const noteAttack = Math.min(1, localBeatFrac / 0.08);
    const noteDecay = Math.exp(-localBeatFrac * (profile.timbre === 'analog-pad' ? 1.1 : 2.1));
    const env = noteAttack * noteDecay;

    // Seamless cross-loop boundary fade at start/end of buffer
    let loopEnv = 1;
    if (i < fadeSamples) loopEnv = i / fadeSamples;
    else if (i > totalSamples - fadeSamples) loopEnv = (totalSamples - i) / fadeSamples;

    const fundL = Math.sin(2 * Math.PI * freq * t);
    const fundR = Math.sin(2 * Math.PI * (freq * 1.0018) * t + 0.12);
    const harm2 = Math.sin(2 * Math.PI * freq * 2 * t) * harmonicWeight;
    const fifth = Math.sin(2 * Math.PI * freq * 1.498 * t) * fifthWeight;
    const padDrone = Math.sin(2 * Math.PI * (root * 0.5) * t) * 0.14;

    const sampleL = (fundL * 0.65 + harm2 + fifth + padDrone) * env * loopEnv * 0.34;
    const sampleR = (fundR * 0.65 + harm2 * 0.92 - fifth * 0.7 + padDrone) * env * loopEnv * 0.34;

    const intL = Math.max(-32767, Math.min(32767, Math.round(sampleL * 32767)));
    const intR = Math.max(-32767, Math.min(32767, Math.round(sampleR * 32767)));

    view.setInt16(offset, intL, true);
    view.setInt16(offset + 2, intR, true);
    offset += 4;
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  wavCache.set(trackId, url);
  return url;
}
