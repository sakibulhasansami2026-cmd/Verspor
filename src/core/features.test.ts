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
import { SEED_TRACKS } from './seedLibrary';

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
