import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_EQ_PROFILES,
  buildAutoEqParametricBands,
  filterAutoEqProfiles,
  parseAutoEqParametricTxt,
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
import {
  DEFAULT_DSP_SETTINGS,
  loadPersistedState,
  parseLocalBackup,
  serializeLocalBackup,
} from './persistence';
import { SEED_DAC_DEVICES, SEED_TRACKS } from './seedLibrary';
import {
  buildNativeDspPayload,
  buildSignalChainStages,
  buildSmartDailyMixes,
  buildSyncedLrcFromLines,
  canTapCoverForLyrics,
  clampProfileVolumeToSafeLimit,
  computeAbxBinomialPValue,
  COVER_LYRICS_ELIGIBLE_LAYOUTS,
  createFolderAudioPreset,
  createOutputAudioProfile,
  formatLrcTimestamp,
  getOutputProfileKey,
  resolveEffectiveDsp,
} from './libraryEngine';
import { computeReplayGainFromSamples } from './replayGainScanner';
import { encodeTrimmedWav } from './audioCutter';
import { sanitizeRemoteConfig } from './appUpdates';
import {
  getAppStyleDescriptor,
  isOtherAppStyle,
  OTHER_APP_STYLES,
  resolveRootSurfacePalette,
} from './themeStyles';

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

test('parseAutoEqParametricTxt parses EqualizerAPO AutoEQ preamp and parametric filters', () => {
  const sampleTxt = [
    'Preamp: -4.8 dB',
    'Filter 1: ON LSC Fc 105 Hz Gain 3.6 dB Q 0.71',
    'Filter 2: ON PK Fc 2400 Hz Gain -2.3 dB Q 2.1',
    'Filter 3: OFF PK Fc 5000 Hz Gain 1.5 dB Q 1.4',
    'Filter 4: ON HSC Fc 11000 Hz Gain 2.0 dB Q 0.8',
  ].join('\n');

  const parsed = parseAutoEqParametricTxt(sampleTxt);
  assert.ok(parsed);
  assert.equal(parsed.preampDb, -4.8);
  assert.equal(parsed.bands.length, 4);
  assert.equal(parsed.bands[0].type, 'lowshelf');
  assert.equal(parsed.bands[1].type, 'peaking');
  assert.equal(parsed.bands[2].enabled, false);
  assert.equal(parsed.bands[3].type, 'highshelf');

  assert.equal(parseAutoEqParametricTxt('no filters here'), null);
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

test('getOutputProfileKey, createOutputAudioProfile, safe volume caps, and folder presets clone and clamp cleanly', () => {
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
  const profile = createOutputAudioProfile(usbDac, sourceDsp, 65);
  assert.equal(profile.deviceKey, `usb:${0x152a}:${0x8750}`);
  assert.equal(profile.volumeStep, 76);
  assert.equal(profile.safeVolumeLimitStep, 65);
  assert.equal(clampProfileVolumeToSafeLimit(profile.volumeStep, profile.safeVolumeLimitStep), 65);
  assert.equal(clampProfileVolumeToSafeLimit(52, 65), 52);

  // Mutating original DSP arrays should not mutate snapshot
  sourceDsp.bandGains[0] = -4;
  assert.equal(profile.dsp.bandGains[0], 2);

  const folderPreset = createFolderAudioPreset('/Internal Storage/Music/Rock', sourceDsp);
  assert.equal(folderPreset.folderName, 'Rock');
  assert.equal(folderPreset.dsp.bandGains[0], -4);
  sourceDsp.bandGains[0] = 6;
  assert.equal(folderPreset.dsp.bandGains[0], -4);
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

test('canTapCoverForLyrics restricts cover-click lyrics to 5 specific player layouts and honors global toggle', () => {
  assert.deepEqual(COVER_LYRICS_ELIGIBLE_LAYOUTS, [
    'full-bleed-poster',
    'immersive-blur',
    'vinyl-turntable',
    'compact-split',
    'retro-cassette',
  ]);

  assert.equal(canTapCoverForLyrics('full-bleed-poster', true), true);
  assert.equal(canTapCoverForLyrics('immersive-blur', true), true);
  assert.equal(canTapCoverForLyrics('vinyl-turntable', true), true);
  assert.equal(canTapCoverForLyrics('compact-split', true), true);
  assert.equal(canTapCoverForLyrics('retro-cassette', true), true);

  assert.equal(canTapCoverForLyrics('editorial-cover', true), false);
  assert.equal(canTapCoverForLyrics('visualizer-hero', true), false);

  for (const layout of COVER_LYRICS_ELIGIBLE_LAYOUTS) {
    assert.equal(canTapCoverForLyrics(layout, false), false);
  }
});

test('computeReplayGainFromSamples returns bounded DR score, truePeakDb, and gain offset', () => {
  const sampleRate = 8000;
  const totalSamples = sampleRate * 4;
  const chL = new Float32Array(totalSamples);
  const chR = new Float32Array(totalSamples);

  // Sparse peaks + softer body yields higher dynamic range than square brickwall
  for (let i = 0; i < totalSamples; i++) {
    const base = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.12;
    const transient = i % 2000 < 40 ? 0.85 : 0;
    chL[i] = base + transient;
    chR[i] = base + transient * 0.9;
  }

  const dynamicRes = computeReplayGainFromSamples([chL, chR], sampleRate);
  assert.ok(dynamicRes.drScore >= 1 && dynamicRes.drScore <= 20);
  assert.ok(dynamicRes.truePeakDb <= 0);
  assert.ok(Number.isFinite(dynamicRes.trackGainDb));

  // Compressed brickwall wave has lower DR score
  const loud = new Float32Array(totalSamples).fill(0.95);
  const brickRes = computeReplayGainFromSamples([loud, loud], sampleRate);
  assert.ok(brickRes.drScore <= 4);
  assert.ok(dynamicRes.drScore > brickRes.drScore);
});

test('buildSmartDailyMixes generates Late Night Chill, High Energy, Forgotten Favorites, and Hi-Res Focus mixes', () => {
  const now = 1_750_000_000_000;
  const tenDaysAgo = now - 10 * 24 * 60 * 60 * 1000;

  const sampleTracks = [
    { ...SEED_TRACKS[0], id: 'mix-chill', genre: 'Acoustic Chill', bpm: 78, playCount: 1, lastPlayedAt: now - 1000 },
    { ...SEED_TRACKS[0], id: 'mix-energy', genre: 'Electronic Rock', bpm: 138, playCount: 3, lastPlayedAt: now - 2000 },
    {
      ...SEED_TRACKS[0],
      id: 'mix-forgotten',
      genre: 'Indie Folk',
      bpm: 105,
      playCount: 6,
      rating: 5,
      lastPlayedAt: tenDaysAgo,
    },
  ];

  const mixes = buildSmartDailyMixes(
    sampleTracks,
    [
      {
        id: 'hist-1',
        trackId: 'mix-chill',
        title: 'Chill Track',
        artist: 'Artist',
        album: 'Album',
        playedAt: now - 1000,
      },
    ],
    now
  );
  const ids = mixes.map((m) => m.id);

  assert.ok(ids.includes('late-night-chill'));
  assert.ok(ids.includes('high-energy'));
  assert.ok(ids.includes('forgotten-favorites'));
  assert.ok(ids.includes('hires-focus'));
  assert.ok(mixes.find((m) => m.id === 'forgotten-favorites')?.tracks.some((t) => t.id === 'mix-forgotten'));
});

test('serializeLocalBackup & parseLocalBackup perform complete phone-local-only roundtrip without cloud fields', () => {
  const base = loadPersistedState();
  const modified = {
    ...base,
    dsp: {
      ...base.dsp,
      pureMode: false,
      eqEnabled: true,
      bandGains: [3, 2, 1, 0, -1, 0, 1, 2, 3, 2],
    },
    savedCustomPlaylists: [{ id: 'pl-local', name: 'Midnight Studio', trackIds: ['t1', 't2'] }],
    savedFolderPresets: {
      '/Music/FLAC': createFolderAudioPreset('/Music/FLAC', base.dsp),
    },
  };

  const json = serializeLocalBackup(modified);
  const rawObj = JSON.parse(json) as { storageScope: string; format: string };
  assert.equal(rawObj.format, 'verspor-local-backup');
  assert.equal(rawObj.storageScope, 'phone-local-only');

  const restored = parseLocalBackup(json, base);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(restored.state.dsp.eqEnabled, true);
    assert.deepEqual(restored.state.dsp.bandGains, [3, 2, 1, 0, -1, 0, 1, 2, 3, 2]);
    assert.equal(restored.state.savedCustomPlaylists[0]?.name, 'Midnight Studio');
    assert.ok(restored.state.savedFolderPresets['/Music/FLAC']);
  }

  const bad = parseLocalBackup('{"invalid":true}', base);
  assert.equal(bad.ok, false);
});

test('encodeTrimmedWav generates valid 16-bit PCM RIFF/WAVE bytes with exact trimmed length and fades', () => {
  const rate = 8000;
  const totalSec = 5;
  const ch0 = new Float32Array(rate * totalSec).fill(0.5);
  const ch1 = new Float32Array(rate * totalSec).fill(-0.5);

  const wav = encodeTrimmedWav([ch0, ch1], rate, {
    startSec: 1,
    endSec: 3,
    fadeInSec: 0.5,
    fadeOutSec: 0.5,
  });

  // 2 seconds @ 8kHz stereo 16-bit = 8000 * 2 * 2 * 2 = 64000 bytes + 44 header
  assert.equal(wav.byteLength, 44 + 64000);
  const header = String.fromCharCode(wav[0], wav[1], wav[2], wav[3], wav[8], wav[9], wav[10], wav[11]);
  assert.equal(header, 'RIFFWAVE');

  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  // First sample has sin(0) = 0 fade-in envelope -> 0 PCM
  assert.equal(view.getInt16(44, true), 0);
  // Middle sample (t = 1s inside clip) has full envelope -> ~16384
  assert.ok(view.getInt16(44 + rate * 4, true) > 15000);
});

test('computeAbxBinomialPValue yields statistically small p-value for high scores and 1.0 for 0', () => {
  assert.equal(computeAbxBinomialPValue(0, 8), 1);
  const perfect8 = computeAbxBinomialPValue(8, 8);
  assert.ok(perfect8 < 0.005);
  const chance5of10 = computeAbxBinomialPValue(5, 10);
  assert.ok(chance5of10 > 0.5);
});

test('OTHER_APP_STYLES defines all 5 distinct interface themes with valid descriptors and surfaces', () => {
  const expectedIds = [
    'warm-tube',
    'obsidian-studio',
    'nordic-paper',
    'midnight-matcha',
    'walkman-retro',
  ] as const;

  assert.equal(OTHER_APP_STYLES.length, 5);
  for (const id of expectedIds) {
    assert.equal(isOtherAppStyle(id), true);
    const desc = getAppStyleDescriptor(id);
    assert.equal(desc.id, id);
    assert.equal(desc.group, 'others');
    assert.match(desc.defaultAccent, /^#[0-9a-fA-F]{6}$/);

    for (const mode of ['light', 'dark', 'amoled'] as const) {
      const palette = resolveRootSurfacePalette(id, mode);
      assert.ok(palette);
      assert.ok(palette.bg.length > 0);
      assert.ok(palette.card.length > 0);
      assert.ok(palette.cardAlt.length > 0);
    }
  }

  assert.equal(isOtherAppStyle('mornye'), false);
  assert.equal(isOtherAppStyle('material'), false);
  assert.equal(resolveRootSurfacePalette('mornye', 'dark'), null);
  assert.equal(getAppStyleDescriptor(undefined).id, 'mornye');
});

test('sanitizeRemoteConfig preserves valid Others AppStyle values and rejects unknown styles', () => {
  const valid = sanitizeRemoteConfig({ defaultAppStyle: 'obsidian-studio' });
  assert.equal(valid.defaultAppStyle, 'obsidian-studio');

  const walkman = sanitizeRemoteConfig({ defaultAppStyle: 'walkman-retro' });
  assert.equal(walkman.defaultAppStyle, 'walkman-retro');

  const invalid = sanitizeRemoteConfig({ defaultAppStyle: 'unknown-style' as never });
  assert.equal(invalid.defaultAppStyle, 'mornye');
});



