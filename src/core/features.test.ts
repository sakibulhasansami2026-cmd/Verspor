import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_EQ_PROFILES,
  buildAutoEqParametricBands,
  filterAutoEqProfiles,
} from './autoEqProfiles';
import { buildDeterministicWaveform } from './waveformExtractor';
import { classifySpectralMetrics } from './spectrogramAnalyzer';
import {
  buildBatchTagFixes,
  cleanTrackMetadataProposal,
  formatTrackToLrcDocument,
  getLrcDownloadFilename,
} from './tagCleaner';
import { deriveHarmonicPalette, ensureReadableAccentHex, liftLightMeshHex } from './artworkColors';
import { DEFAULT_DSP_SETTINGS } from './persistence';
import { SEED_DAC_DEVICES, SEED_TRACKS } from './seedLibrary';
import {
  buildNativeDspPayload,
  buildSignalChainStages,
  buildSyncedLrcFromLines,
  createOutputAudioProfile,
  formatLrcTimestamp,
  getOutputProfileKey,
  resolveEffectiveDsp,
} from './libraryEngine';

test('AutoEQ catalog includes flagship IEM/Over-Ear/TWS profiles and filters accurately', () => {
  assert.ok(AUTO_EQ_PROFILES.length >= 16);
  const iems = filterAutoEqProfiles('', 'IEM');
  assert.ok(iems.length >= 8);
  assert.ok(iems.every((p) => p.category === 'IEM'));

  const sony = filterAutoEqProfiles('XM5', 'ALL');
  assert.ok(sony.length >= 2);

  const hd600 = AUTO_EQ_PROFILES.find((p) => p.id === 'sennheiser-hd600');
  assert.ok(hd600);
  const bands = buildAutoEqParametricBands(hd600);
  assert.equal(bands.length, hd600.bands.length);
  assert.ok(bands[0].id.startsWith('autoeq-sennheiser-hd600-'));
  assert.equal(bands[0].enabled, true);
});

test('buildDeterministicWaveform produces bounded deterministic amplitude bars', () => {
  const a = buildDeterministicWaveform('track-alpha', 72);
  const b = buildDeterministicWaveform('track-alpha', 72);
  const c = buildDeterministicWaveform('track-beta', 72);

  assert.equal(a.length, 72);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.ok(a.every((v) => v >= 0.14 && v <= 1.0));
});

test('classifySpectralMetrics accurately distinguishes True Hi-Res, True Lossless, and Lossy Upscale', () => {
  const hiresTrack = SEED_TRACKS[0]; // 24bit 96kHz FLAC
  const hiresResult = classifySpectralMetrics({
    track: hiresTrack,
    cutoffKhz: 36.4,
    nyquistKhz: 48.0,
    ultrasonicRatioPct: 28,
    estimatedDynamicRangeDb: 12,
    decodedRealSamples: true,
    heatmapCols: [[0.5]],
  });
  assert.equal(hiresResult.verdict, 'true-hires');

  const cdFlac = { ...SEED_TRACKS[0], sampleRateHz: 44100, bitDepth: 16 as const };
  const trueLossless = classifySpectralMetrics({
    track: cdFlac,
    cutoffKhz: 21.2,
    nyquistKhz: 22.05,
    ultrasonicRatioPct: 0,
    estimatedDynamicRangeDb: 11,
    decodedRealSamples: true,
    heatmapCols: [[0.5]],
  });
  assert.equal(trueLossless.verdict, 'true-lossless');

  const fakeUpscale = classifySpectralMetrics({
    track: cdFlac,
    cutoffKhz: 16.0,
    nyquistKhz: 22.05,
    ultrasonicRatioPct: 0,
    estimatedDynamicRangeDb: 7,
    decodedRealSamples: true,
    heatmapCols: [[0.2]],
  });
  assert.equal(fakeUpscale.verdict, 'lossy-upscale');
});

test('tagCleaner normalizes filename clutter, extracts Artist - Title, and exports valid .lrc documents', () => {
  const messy = {
    ...SEED_TRACKS[0],
    id: 'messy-1',
    fileName: '04 - Miles - Phire_Ele_Na [24bit FLAC].flac',
    title: '04 - Miles - Phire_Ele_Na [24bit FLAC]',
    artist: 'Unknown Artist',
    album: '<unknown>',
  };

  const proposal = cleanTrackMetadataProposal(messy);
  assert.ok(proposal);
  assert.equal(proposal.after.artist, 'Miles');
  assert.equal(proposal.after.title, 'Phire Ele Na');
  assert.equal(proposal.after.album, 'Singles');

  const batch = buildBatchTagFixes([SEED_TRACKS[0], messy]);
  assert.equal(batch.length, 1);
  assert.equal(batch[0].trackId, 'messy-1');

  const lrcDoc = formatTrackToLrcDocument(SEED_TRACKS[0]);
  assert.ok(lrcDoc);
  assert.ok(lrcDoc.includes(`[ti:${SEED_TRACKS[0].title}]`));
  assert.ok(lrcDoc.includes(`[ar:${SEED_TRACKS[0].artist}]`));
  assert.ok(/\[\d{2}:\d{2}\.\d{2}\]/.test(lrcDoc));

  const outName = getLrcDownloadFilename({ ...SEED_TRACKS[0], fileName: 'song:01?.flac' });
  assert.equal(outName, 'song_01_.lrc');
});

test('deriveHarmonicPalette generates distinct 3-color palettes and avoids identical amber placeholders', () => {
  const custom = deriveHarmonicPalette('#3b82f6');
  assert.match(custom.primary, /^#[0-9a-f]{6}$/i);
  assert.match(custom.secondary, /^#[0-9a-f]{6}$/i);
  assert.match(custom.tertiary, /^#[0-9a-f]{6}$/i);
  assert.notEqual(custom.primary, custom.secondary);
  assert.notEqual(custom.primary, custom.tertiary);

  const albumA = deriveHarmonicPalette('#f59e0b', 'Nocturnes::Nadia');
  const albumB = deriveHarmonicPalette('#f59e0b', 'Solaris::Arif');
  assert.notEqual(albumA.primary, albumB.primary);
});

test('resolveEffectiveDsp and buildNativeDspPayload propagate pitch/reverb and bypass under pureMode', () => {
  const dac = SEED_DAC_DEVICES[0];
  const tunedDsp = {
    ...DEFAULT_DSP_SETTINGS,
    pureMode: false,
    pitchSemitones: -2,
    reverbPreset: 'slowed-reverb' as const,
    reverbWetPct: 34,
  };

  const active = resolveEffectiveDsp(SEED_TRACKS[0], tunedDsp, dac);
  assert.equal(active.isBitPerfectPath, false);
  assert.equal(active.effectivePitchSemitones, -2);
  assert.equal(active.effectiveReverbPreset, 'slowed-reverb');
  assert.equal(active.effectiveReverbWetPct, 34);

  const nativePayload = buildNativeDspPayload({
    track: SEED_TRACKS[0],
    dsp: tunedDsp,
    dac,
    useHardwareVolume: true,
  });
  assert.equal(nativePayload.pitchSemitones, -2);
  assert.equal(nativePayload.reverbPreset, 'slowed-reverb');
  assert.equal(nativePayload.reverbWetPct, 34);

  const bypassedDsp = { ...tunedDsp, pureMode: true };
  const bypassed = resolveEffectiveDsp(SEED_TRACKS[0], bypassedDsp, dac);
  assert.equal(bypassed.isBitPerfectPath, true);
  assert.equal(bypassed.effectivePitchSemitones, 0);
  assert.equal(bypassed.effectiveReverbPreset, 'off');
  assert.equal(bypassed.effectiveReverbWetPct, 0);

  const bypassedPayload = buildNativeDspPayload({
    track: SEED_TRACKS[0],
    dsp: bypassedDsp,
    dac,
    useHardwareVolume: true,
  });
  assert.equal(bypassedPayload.pitchSemitones, 0);
  assert.equal(bypassedPayload.reverbPreset, 'off');
  assert.equal(bypassedPayload.reverbWetPct, 0);
});

test('getOutputProfileKey and createOutputAudioProfile key USB DACs stably and deep-clone DSP settings', () => {
  const usbDac = {
    ...SEED_DAC_DEVICES[1],
    id: 'usb-otg-instance-99',
    connectionType: 'USB-C OTG' as const,
    usbVendorId: 0x152a,
    usbProductId: 0x8750,
    volumeStep: 76,
  };
  assert.equal(getOutputProfileKey(usbDac), `usb:${0x152a}:${0x8750}`);
  assert.equal(getOutputProfileKey(SEED_DAC_DEVICES[0]), `dac:${SEED_DAC_DEVICES[0].id}`);

  const sourceDsp = {
    ...DEFAULT_DSP_SETTINGS,
    bandGains: [2, 1, 0, 0, 0, 0, 0, 0, 1, 2],
    pitchSemitones: 1,
  };
  const profile = createOutputAudioProfile(usbDac, sourceDsp);
  assert.equal(profile.deviceKey, `usb:${0x152a}:${0x8750}`);
  assert.equal(profile.volumeStep, 76);

  // Mutating original DSP arrays should not mutate snapshot
  sourceDsp.bandGains[0] = -4;
  assert.equal(profile.dsp.bandGains[0], 2);
});

test('formatLrcTimestamp and buildSyncedLrcFromLines format and sort stamped lyrics accurately', () => {
  assert.equal(formatLrcTimestamp(0), '[00:00.00]');
  assert.equal(formatLrcTimestamp(65.43), '[01:05.43]');

  const out = buildSyncedLrcFromLines([
    { timeSec: 18.25, text: 'Second stamped line' },
    { timeSec: null, text: 'Unstamped draft line' },
    { timeSec: 4.5, text: '  First stamped line  ' },
    { timeSec: 12, text: '   ' },
  ]);

  assert.equal(out, '[00:04.50]First stamped line\n[00:18.25]Second stamped line');
});

test('buildSignalChainStages returns 4 ordered stages reflecting bit-perfect and DSP status', () => {
  const dac = {
    ...SEED_DAC_DEVICES[1],
    bitPerfectEnabled: true,
    sampleRateAutoSwitch: true,
    maxSampleRateHz: 192000,
    maxBitDepth: 32 as const,
  };
  const stages = buildSignalChainStages({
    track: SEED_TRACKS[0],
    dac,
    dsp: { ...DEFAULT_DSP_SETTINGS, pureMode: true },
    bitPerfectMixerActive: true,
    activeOutputRateHz: SEED_TRACKS[0].sampleRateHz,
    activeOutputBitDepth: 24,
  });

  assert.equal(stages.length, 4);
  assert.deepEqual(
    stages.map((s) => s.id),
    ['source', 'dsp', 'mixer', 'output']
  );
  assert.equal(stages[1].isBitPerfect, true);
  assert.equal(stages[2].isBitPerfect, true);
  assert.match(stages[2].primary, /OS Mixer Bypassed/i);

  const modifiedStages = buildSignalChainStages({
    track: SEED_TRACKS[0],
    dac,
    dsp: {
      ...DEFAULT_DSP_SETTINGS,
      pureMode: false,
      pitchSemitones: -2,
      reverbPreset: 'studio',
      reverbWetPct: 20,
    },
    bitPerfectMixerActive: false,
  });
  assert.equal(modifiedStages[1].isBitPerfect, false);
  assert.match(modifiedStages[1].primary, /Pitch -2st/);
  assert.match(modifiedStages[1].primary, /Reverb 20%/);
});

test('ensureReadableAccentHex and liftLightMeshHex keep dark-art accents legible and Light Mesh pastel-clear', () => {
  const muddyBrown = '#3b2112';
  const darkSurfaceAccent = ensureReadableAccentHex(muddyBrown, 'dark');
  const lightSurfaceAccent = ensureReadableAccentHex(muddyBrown, 'light');
  const brightYellowLight = ensureReadableAccentHex('#fde047', 'light');

  const avgChannel = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    return (((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255)) / 3;
  };

  assert.ok(avgChannel(darkSurfaceAccent) > avgChannel(muddyBrown) + 40);
  assert.ok(avgChannel(lightSurfaceAccent) < 160);
  assert.ok(avgChannel(brightYellowLight) < 185);

  const lightMeshOrb = liftLightMeshHex(muddyBrown);
  assert.ok(avgChannel(lightMeshOrb) > 130);
});


