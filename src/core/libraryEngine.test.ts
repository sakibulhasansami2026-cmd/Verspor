import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addRecentSearch,
  addTrackNextInQueue,
  buildFolderTree,
  buildGenreGroups,
  buildNativeDspPayload,
  buildNestedFolderTree,
  buildOrderedFolderPlaybackQueue,
  buildSignalChainStages,
  buildSimilarSongRadio,
  clampDacVolumeDb,
  clampSeekSec,
  computeAnalogWarmthSample,
  computeAutoPreampDb,
  computeCascadedEqPeakDb,
  computeCumulativeHeadroomDb,
  computeDacGainStageDb,
  computeDspExtraHeadroomDb,
  computeGlassSurfaceTokens,
  computeListeningStats,
  computeMsebFilters,
  computeYearRecapStory,
  dbToLinearGain,
  exportToM3u,
  filterActiveLibrary,
  filterOutHiddenTracks,
  findDuplicateTracks,
  formatOutputRoute,
  formatTrackSpec,
  getActiveLyricIndex,
  getBreadcrumbsForPath,
  getCompleteTrackMetadataRows,
  getContrastTextColor,
  getFolderNodeAtPath,
  getLyricLineVisualState,
  getNextSequentialFolderTracks,
  getSmartPlaylistTracks,
  isSingleFolderQueue,
  LYRICS_ANIMATION_OPTIONS,
  parseCueSheet,
  parseLrc,
  parseM3uPaths,
  pickBestDuplicateKeeper,
  removeRecentSearch,
  resolveEffectiveDsp,
  resolveEffectiveThemeMode,
  resolveLyricsAnimationStyle,
  resolveNextPlaybackAction,
  resolveOtherAppAudioMode,
  searchTracks,
  shouldAutoExitPureMode,
  shouldConfirmLoudVolume,
  shouldScrollMarqueeTitle,
  shouldUseHardwareVolume,
  stepDacVolume100,
  volumeStepToDb,
} from './libraryEngine';
import { DEFAULT_EQ_PRESETS, DEFAULT_EXCLUDED_FOLDERS, DEFAULT_PARAMETRIC_BANDS, SEED_DAC_DEVICES, SEED_TRACKS } from './seedLibrary';
import { DEFAULT_DSP_SETTINGS, DEFAULT_LIBRARY_SETTINGS, DEFAULT_LOCK_SCREEN_CONFIG, loadPersistedState, parseLocalBackup, sanitizeDspSettings, sanitizeLockScreenConfig, sanitizeMeshSyncOffsetMs, type PersistedState } from './persistence';
import { inferDacCapabilities, isLikelyExternalUsbAudioLabel, isSameDetectedUsbDevice } from './usbDetector';
import { mergeScannedTracks } from './localScanner';
import { resolveAbsoluteArtworkUrl } from '../playback/mediaSession';
import { pickBestLrclibCandidate, sanitizeTrackMetadataForLyrics } from './lyricsOnline';
import type { DspSettings, PlayHistoryEntry, Track } from './types';

const baseDsp: DspSettings = {
  pureMode: false,
  eqEnabled: true,
  eqMode: 'graphic',
  activePresetId: 'harman',
  bandGains: [3, 2, 0, -1, 0, 1, 2, 3, 2, 1],
  parametricBands: DEFAULT_PARAMETRIC_BANDS,
  mseb: {
    enabled: false,
    overallTemp: 0,
    bass: 0,
    bassTexture: 0,
    warmth: 0,
    vocal: 0,
    femaleOvertones: 0,
    sibilanceLf: 0,
    sibilance: 0,
    air: 0,
    soundstage: 0,
  },
  preampDb: 0,
  autoPreamp: true,
  bassBoostDb: 4,
  virtualizerPct: 25,
  crossfeedPct: 20,
  channelSwap: false,
  monoMode: false,
  loudnessEnabled: false,
  limiterEnabled: true,
  balance: -0.2,
  replayGainMode: 'track',
  resamplerQuality: 'ultra-64bit',
  crossfadeSec: 4,
  playbackSpeed: 1,
  pitchSemitones: 0,
  reverbPreset: 'off',
  reverbWetPct: 0,
};

test('filterActiveLibrary excludes WhatsApp and Call Recordings folders and supports whitelist inclusion', () => {
  const active = filterActiveLibrary(SEED_TRACKS, DEFAULT_EXCLUDED_FOLDERS);
  assert.equal(active.some((t) => t.folderPath.includes('WhatsApp Audio')), false);
  assert.equal(active.some((t) => t.folderPath.includes('Recordings/Call')), false);
  assert.ok(active.length >= 10);

  const focused = filterActiveLibrary(
    SEED_TRACKS,
    DEFAULT_EXCLUDED_FOLDERS,
    ['/Internal Storage/Music/BD Band']
  );
  assert.equal(focused.length, 3);
  assert.ok(focused.every((t) => t.folderPath.includes('/BD Band/')));
});

test('searchTracks matches multi-token queries and supports MP3, OPUS, AAC, ALAC, WAV filters', () => {
  const results = searchTracks(SEED_TRACKS, 'nadia flac', 'flac', 'sampleRate');
  assert.equal(results.length, 2);
  assert.equal(results[0].artist, 'Nadia Rahman');

  const sampleMixed = [
    { ...SEED_TRACKS[0], id: 'm1', codec: 'MP3' as const },
    { ...SEED_TRACKS[0], id: 'm2', codec: 'OPUS' as const },
    { ...SEED_TRACKS[0], id: 'm3', codec: 'AAC' as const },
    { ...SEED_TRACKS[0], id: 'm4', codec: 'ALAC' as const },
    { ...SEED_TRACKS[0], id: 'm5', codec: 'WAV' as const },
  ];
  assert.equal(searchTracks(sampleMixed, '', 'mp3')[0]?.id, 'm1');
  assert.equal(searchTracks(sampleMixed, '', 'opus')[0]?.id, 'm2');
  assert.equal(searchTracks(sampleMixed, '', 'aac')[0]?.id, 'm3');
  assert.equal(searchTracks(sampleMixed, '', 'alac')[0]?.id, 'm4');
  assert.equal(searchTracks(sampleMixed, '', 'wav')[0]?.id, 'm5');
});

test('buildFolderTree groups tracks by exact storage folder path', () => {
  const active = filterActiveLibrary(SEED_TRACKS, DEFAULT_EXCLUDED_FOLDERS);
  const folders = buildFolderTree(active);
  const obsidian = folders.find((f) => f.name === 'Obsidian Resonance');
  assert.ok(obsidian);
  assert.equal(obsidian.trackCount, 2);
  assert.equal(obsidian.storageRoot, 'SD Card');
});

test('buildNestedFolderTree supports hierarchical drill-down and auto-next folder sequence', () => {
  const active = filterActiveLibrary(SEED_TRACKS, DEFAULT_EXCLUDED_FOLDERS);
  const root = buildNestedFolderTree(active);

  const bdBand = getFolderNodeAtPath(root, '/Internal Storage/Music/BD Band');
  assert.equal(bdBand.name, 'BD Band');
  assert.equal(bdBand.subfolders.length, 2);
  assert.equal(bdBand.totalTrackCount, 3);

  const aftermath = getFolderNodeAtPath(root, '/Internal Storage/Music/BD Band/Aftermath');
  assert.equal(aftermath.directTracks.length, 2);

  const crumbs = getBreadcrumbsForPath(aftermath.path);
  assert.equal(crumbs[crumbs.length - 1].name, 'Aftermath');
  assert.equal(crumbs[crumbs.length - 2].name, 'BD Band');

  const nextFolder = getNextSequentialFolderTracks(root, aftermath.path);
  assert.ok(nextFolder);
  assert.equal(nextFolder.folderName, 'Nemesis');
});

test('resolveNextPlaybackAction honors Play Once, Repeat One, and Folder Auto-Next', () => {
  const active = filterActiveLibrary(SEED_TRACKS, DEFAULT_EXCLUDED_FOLDERS);
  const root = buildNestedFolderTree(active);
  const aftermath = getFolderNodeAtPath(root, '/Internal Storage/Music/BD Band/Aftermath');
  const lastInAftermath = aftermath.directTracks[aftermath.directTracks.length - 1];

  // Play Once stops cleanly
  const onceRes = resolveNextPlaybackAction({
    queue: aftermath.directTracks,
    currentTrack: aftermath.directTracks[0],
    repeatMode: 'once',
    shuffle: false,
    folderRoot: root,
  });
  assert.equal(onceRes.action, 'stop');

  // Repeat One restarts same track
  const oneRes = resolveNextPlaybackAction({
    queue: aftermath.directTracks,
    currentTrack: aftermath.directTracks[0],
    repeatMode: 'one',
    shuffle: false,
    folderRoot: root,
  });
  assert.equal(oneRes.action, 'restart');

  // Folder mode auto-advances from end of Aftermath to Nemesis
  const folderRes = resolveNextPlaybackAction({
    queue: aftermath.directTracks,
    currentTrack: lastInAftermath,
    repeatMode: 'folder',
    shuffle: false,
    folderRoot: root,
  });
  assert.equal(folderRes.action, 'switch-folder');
  if (folderRes.action === 'switch-folder') {
    assert.equal(folderRes.folderName, 'Nemesis');
    assert.equal(folderRes.track.artist, 'Nemesis');
  }
});

test('resolveEffectiveDsp bypasses EQ, MSEB, Crossfeed, ReplayGain, and crossfade in Pure Bit-Perfect Mode', () => {
  const dac = SEED_DAC_DEVICES[0];
  const track = SEED_TRACKS[0];

  const pureResult = resolveEffectiveDsp(track, { ...baseDsp, pureMode: true }, dac);
  assert.equal(pureResult.isBitPerfectPath, true);
  assert.equal(pureResult.eqActive, false);
  assert.deepEqual(pureResult.effectiveBandGains, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(pureResult.effectiveCrossfadeSec, 0);
  assert.equal(pureResult.effectiveReplayGainDb, 0);
  assert.equal(pureResult.effectiveCrossfeedPct, 0);
  assert.equal(pureResult.msebFilters.length, 0);

  const dspResult = resolveEffectiveDsp(track, { ...baseDsp, pureMode: false }, dac);
  assert.equal(dspResult.isBitPerfectPath, false);
  assert.equal(dspResult.eqActive, true);
  assert.equal(dspResult.effectiveCrossfadeSec, 4);
  assert.equal(dspResult.effectiveCrossfeedPct, 20);
  assert.ok(dspResult.effectivePreampDb < 0); // autoPreamp guards headroom
});

test('100-step DAC volume math maps linearly to dB and clamps cleanly', () => {
  const dac = SEED_DAC_DEVICES[0]; // min -60, max 0, volumeStep 70 => -18.0 dB
  assert.equal(volumeStepToDb(0, dac), -60);
  assert.equal(volumeStepToDb(100, dac), 0);
  assert.equal(volumeStepToDb(70, dac), -18.0);

  const stepped = stepDacVolume100(dac, 5);
  assert.equal(stepped.volumeStep, 75);
  assert.equal(stepped.currentDb, -15.0);

  assert.equal(clampDacVolumeDb(5, dac), 0);
  assert.equal(clampDacVolumeDb(-100, dac), -60);
  assert.equal(dbToLinearGain(0), 1);
  assert.equal(dbToLinearGain(-60), 0);
});

test('MSEB filters and Auto Pre-amp calculate expected 10 MageSound biquad bands and headroom', () => {
  const filters = computeMsebFilters({
    enabled: true,
    overallTemp: 4,
    bass: 5,
    bassTexture: 3,
    warmth: 2,
    vocal: 3,
    femaleOvertones: 2,
    sibilanceLf: -1,
    sibilance: -2,
    air: 4,
    soundstage: 40,
  });
  assert.equal(filters.length, 10);
  // Overall temperature shelves (260 Hz warm lowshelf + 4200 Hz opposing highshelf)
  assert.equal(filters[0].freqHz, 260);
  assert.equal(filters[0].gainDb, 2.4);
  assert.equal(filters[1].freqHz, 4200);
  assert.equal(filters[1].gainDb, -2.4);
  // Bass extension (55 Hz), Bass Texture (115 Hz), Vocal (1450 Hz), Air (13000 Hz)
  assert.equal(filters[2].freqHz, 55);
  assert.equal(filters[2].gainDb, 5.5);
  assert.equal(filters[3].freqHz, 115);
  assert.equal(filters[3].gainDb, 2.7);
  assert.equal(filters[5].freqHz, 1450);
  assert.equal(filters[5].gainDb, 2.85);
  assert.equal(filters[9].freqHz, 13000);
  assert.equal(filters[9].gainDb, 4.4);
  const baseAuto = computeAutoPreampDb(baseDsp);
  const basePeak = computeCascadedEqPeakDb(baseDsp);
  assert.ok(baseAuto <= 0 && basePeak + baseAuto <= 1.2, `expected safe base headroom, peak=${basePeak}, auto=${baseAuto}`);

  const stackedBassDsp = {
    ...baseDsp,
    bassBoostDb: 8,
    bandGains: [6, 5, 2, 0, 0, 0, 0, 0, 0, 0],
    mseb: { ...baseDsp.mseb, enabled: true, bass: 6, bassTexture: 4, warmth: 4 },
  };
  const stackedBassHeadroom = computeCumulativeHeadroomDb(stackedBassDsp);
  const stackedPeak = computeCascadedEqPeakDb(stackedBassDsp);
  assert.ok(
    stackedBassHeadroom < -8 && stackedBassHeadroom >= -22,
    `expected accurate stacked headroom between -22 and -8, got ${stackedBassHeadroom}`
  );
  assert.ok(
    stackedPeak + stackedBassHeadroom <= 2.2,
    `expected residual peak <= 2.2 dB for transparent limiter, got ${stackedPeak + stackedBassHeadroom}`
  );

  // Full +12 dB all-band EQ + bass boost must never leave massive digital overload
  const maxedDsp = {
    ...baseDsp,
    bandGains: [12, 12, 12, 12, 12, 12, 12, 12, 12, 12],
    bassBoostDb: 6,
  };
  const maxedPeak = computeCascadedEqPeakDb(maxedDsp);
  const maxedHeadroom = computeCumulativeHeadroomDb(maxedDsp);
  assert.ok(
    maxedPeak + maxedHeadroom <= 2.0,
    `expected maxed EQ residual peak <= 2.0 dB, got peak=${maxedPeak} headroom=${maxedHeadroom}`
  );
});

test('liquidGlassStrengthPct defaults to 50 and preserves 0..100 values across backup restore', () => {
  assert.equal(DEFAULT_LIBRARY_SETTINGS.theme.liquidGlassStrengthPct, 50);
  const baseState = loadPersistedState();
  const backupZero = JSON.stringify({
    format: 'verspor-local-backup',
    version: 1,
    payload: {
      librarySettings: {
        ...DEFAULT_LIBRARY_SETTINGS,
        theme: { ...DEFAULT_LIBRARY_SETTINGS.theme, liquidGlassStrengthPct: 0 },
      },
    },
  });
  const resZero = parseLocalBackup(backupZero, baseState);
  assert.equal(resZero.ok, true);
  if (resZero.ok) {
    assert.equal(resZero.state.librarySettings.theme.liquidGlassStrengthPct, 0);
  }

  const backupOver = JSON.stringify({
    format: 'verspor-local-backup',
    version: 1,
    payload: {
      librarySettings: {
        ...DEFAULT_LIBRARY_SETTINGS,
        theme: { ...DEFAULT_LIBRARY_SETTINGS.theme, liquidGlassStrengthPct: 140 },
      },
    },
  });
  const resOver = parseLocalBackup(backupOver, baseState);
  assert.equal(resOver.ok, true);
  if (resOver.ok) {
    assert.equal(resOver.state.librarySettings.theme.liquidGlassStrengthPct, 100);
  }
});

test('formatTrackSpec and formatOutputRoute include USB Exclusive and DSD mode', () => {
  const track = SEED_TRACKS[0];
  const dac = SEED_DAC_DEVICES[0];
  assert.equal(formatTrackSpec(track), 'FLAC · 24bit · 96 kHz · 2,840 kbps');
  assert.equal(
    formatOutputRoute(track, dac, { ...baseDsp, pureMode: true }),
    'FLAC 24bit / 96 kHz → FiiO KA17 Desktop Mode (USB Exclusive Bit-Perfect)'
  );
});

test('parseLrc supports word-level karaoke tokens, timing offset, and binary search', () => {
  assert.deepEqual(parseLrc(undefined), []);
  assert.deepEqual(parseLrc(null), []);
  const lines = parseLrc(SEED_TRACKS[0].lrcLyrics, 500);
  assert.equal(lines.length, 7);
  assert.ok(lines[0].words && lines[0].words.length >= 5);
  assert.equal(lines[0].timeSec, 0.5);
  assert.equal(getActiveLyricIndex(lines, 18.0), 2);
});

test('parseCueSheet extracts multi-track album chapters from CUE text', () => {
  const cue = `
PERFORMER "Nadia Rahman"
TITLE "Nocturnes Live"
FILE "nocturnes.flac" WAVE
  TRACK 01 AUDIO
    TITLE "Opening Glass"
    INDEX 01 00:00:00
  TRACK 02 AUDIO
    TITLE "Midnight Brass"
    INDEX 01 02:15:37
`;
  const parsed = parseCueSheet(cue);
  assert.equal(parsed.albumTitle, 'Nocturnes Live');
  assert.equal(parsed.chapters.length, 2);
  assert.equal(parsed.chapters[1].title, 'Midnight Brass');
  assert.ok(parsed.chapters[1].startSec >= 135 && parsed.chapters[1].startSec <= 136);
});

test('smart playlists, duplicate detection, and M3U roundtrip work reliably', () => {
  const active = filterActiveLibrary(SEED_TRACKS, DEFAULT_EXCLUDED_FOLDERS);
  const hires = getSmartPlaylistTracks(active, 'hires-flac');
  assert.ok(hires.every((t) => t.bitDepth >= 24 || t.codec === 'DSD'));

  const dupes = findDuplicateTracks(active);
  assert.equal(dupes.length, 1);

  const m3u = exportToM3u('Hi-Res Favorites', active.slice(0, 2));
  const paths = parseM3uPaths(m3u);
  assert.equal(paths.length, 2);
});

test('getContrastTextColor guarantees high-contrast button text for bright and dark accents', () => {
  assert.equal(getContrastTextColor('#f59e0b'), '#090a0f');
  assert.equal(getContrastTextColor('#eab308'), '#090a0f');
  assert.equal(getContrastTextColor('#6366f1'), '#ffffff');
  assert.equal(getContrastTextColor('#10b981'), '#090a0f');
});

test('getCompleteTrackMetadataRows groups stream specs, release credits, and embedded tags', () => {
  const rows = getCompleteTrackMetadataRows(SEED_TRACKS[0]);
  assert.ok(rows.some((r) => r.group === 'Audio Stream' && r.label === 'FLAC Audio MD5'));
  assert.ok(rows.some((r) => r.group === 'Release & Credits' && r.label === 'Composer' && r.value === 'Nadia Rahman'));
  assert.ok(rows.some((r) => r.group === 'Embedded Tags' && r.label === 'ISRC'));
});

test('usbDetector identifies external USB DAC models, rejects Bluetooth audio, and keeps honest PCM caps', () => {
  assert.equal(isLikelyExternalUsbAudioLabel('FiiO KA17 USB Audio'), true);
  assert.equal(isLikelyExternalUsbAudioLabel('Built-in Speaker'), false);
  assert.equal(isLikelyExternalUsbAudioLabel('Sony WH-1000XM5 Bluetooth LDAC'), false);
  assert.equal(isLikelyExternalUsbAudioLabel('AirPods Pro Wireless Headset'), false);

  const fiio = inferDacCapabilities('FiiO KA17', 'FiiO', 0x2972, undefined);
  assert.equal(fiio.maxSampleRateHz, 768000);
  assert.equal(fiio.maxBitDepth, 32);
  assert.equal(fiio.supportsNativeDsd, false);

  const dongle = inferDacCapabilities('Apple USB-C to 3.5mm Headphone Jack Adapter', 'Apple', 0x05ac);
  assert.equal(dongle.maxSampleRateHz, 48000);
  assert.equal(dongle.hasHardwareVolume, false);
});

test('mergeScannedTracks preserves existing folders while updating matching track IDs', () => {
  const trackA = { ...SEED_TRACKS[0], id: 'local::/BandA::01.flac', title: 'Old Title' };
  const trackB = { ...SEED_TRACKS[1], id: 'local::/BandB::02.flac', title: 'Band B Track' };
  const trackAUpdated = { ...trackA, title: 'Updated Title' };

  const merged = mergeScannedTracks([trackA], [trackAUpdated, trackB]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((t) => t.id === trackA.id)?.title, 'Updated Title');
  assert.equal(merged.find((t) => t.id === trackB.id)?.title, 'Band B Track');
});

test('resolveAbsoluteArtworkUrl falls back cleanly to embedded SVG data URI when album art is null', () => {
  const art = resolveAbsoluteArtworkUrl({ ...SEED_TRACKS[0], artUrl: null });
  assert.ok(art.startsWith('data:image/svg+xml;charset=utf-8,'));
});

test('buildGenreGroups groups tracks by genre with hi-res counts', () => {
  const active = filterActiveLibrary(SEED_TRACKS, DEFAULT_EXCLUDED_FOLDERS);
  const groups = buildGenreGroups(active);
  const banglaRock = groups.find((g) => g.genre === 'Bangla Rock');
  assert.ok(banglaRock);
  assert.equal(banglaRock.tracks.length, 3);
  assert.equal(banglaRock.hiResCount, 2);
});

test('addTrackNextInQueue respects noDuplicates flag and inserts right after active track', () => {
  const q = [SEED_TRACKS[0], SEED_TRACKS[1], SEED_TRACKS[2]];
  const deduped = addTrackNextInQueue(q, SEED_TRACKS[0].id, SEED_TRACKS[2], true);
  assert.equal(deduped.length, 3);
  assert.equal(deduped[1].id, SEED_TRACKS[2].id);

  const duped = addTrackNextInQueue(q, SEED_TRACKS[0].id, SEED_TRACKS[2], false);
  assert.equal(duped.length, 4);
  assert.equal(duped[1].id, SEED_TRACKS[2].id);
});

test('shouldConfirmLoudVolume triggers only when crossing above threshold', () => {
  assert.equal(
    shouldConfirmLoudVolume({ currentStep: 78, targetStep: 84, confirmEnabled: true, thresholdPct: 80 }),
    true
  );
  assert.equal(
    shouldConfirmLoudVolume({ currentStep: 82, targetStep: 86, confirmEnabled: true, thresholdPct: 80 }),
    false
  );
  assert.equal(
    shouldConfirmLoudVolume({ currentStep: 78, targetStep: 84, confirmEnabled: false, thresholdPct: 80 }),
    false
  );
});

test('resolveEffectiveThemeMode and computeListeningStats return accurate outputs', () => {
  assert.equal(resolveEffectiveThemeMode('system', true), 'amoled');
  assert.equal(resolveEffectiveThemeMode('system', false), 'light');
  assert.equal(resolveEffectiveThemeMode('dark', false), 'dark');

  const active = filterActiveLibrary(SEED_TRACKS, DEFAULT_EXCLUDED_FOLDERS);
  const stats = computeListeningStats(active);
  assert.ok(stats.totalPlays > 0);
  assert.ok(stats.flacRatioPct >= 60);
  assert.ok(stats.topTrack);
  assert.ok(stats.topArtist);
});

test('clampSeekSec allows seeking cleanly to 0:00 and bounds invalid/overshoot positions', () => {
  assert.equal(clampSeekSec(0, 240), 0);
  assert.equal(clampSeekSec(-5, 240), 0);
  assert.equal(clampSeekSec(Number.NaN, 240), 0);
  assert.equal(clampSeekSec(125.5, 240), 125.5);
  assert.equal(clampSeekSec(240, 240), 239.95);
  assert.equal(clampSeekSec(10, null), 10);
});

test('shouldUseHardwareVolume routes USB DACs and native Android volume through hardware controls', () => {
  const hwDac = SEED_DAC_DEVICES[0]; // hasHardwareVolume: true
  const fixedDongle = { ...SEED_DAC_DEVICES[0], hasHardwareVolume: false, usbExclusiveMode: false };
  const usbDongle = { ...SEED_DAC_DEVICES[0], hasHardwareVolume: false, usbExclusiveMode: true };

  assert.equal(shouldUseHardwareVolume(hwDac, false), true);
  assert.equal(shouldUseHardwareVolume(usbDongle, false), false);
  assert.equal(shouldUseHardwareVolume(usbDongle, true), true);
  assert.equal(shouldUseHardwareVolume(fixedDongle, true), true);
  assert.equal(shouldUseHardwareVolume(fixedDongle, false), false);
});

test('computeGlassSurfaceTokens scales transparency monotonically from frosted 0% to pure clear 100%', () => {
  const frostedAmoled = computeGlassSurfaceTokens({
    clarityPct: 0,
    mode: 'amoled',
    alwaysUseBlur: true,
    glassOutlines: true,
  });
  const balancedAmoled = computeGlassSurfaceTokens({
    clarityPct: 50,
    mode: 'amoled',
    alwaysUseBlur: true,
    glassOutlines: true,
  });
  const clearAmoled = computeGlassSurfaceTokens({
    clarityPct: 100,
    mode: 'amoled',
    alwaysUseBlur: true,
    glassOutlines: true,
  });

  assert.ok(frostedAmoled.surfaceAlpha > balancedAmoled.surfaceAlpha);
  assert.ok(balancedAmoled.surfaceAlpha > clearAmoled.surfaceAlpha);
  assert.equal(balancedAmoled.surfaceAlpha, 0.14);
  assert.equal(balancedAmoled.blurPx, 24);
  assert.equal(clearAmoled.surfaceAlpha, 0.03);
  assert.ok(clearAmoled.blurPx <= 8 && clearAmoled.subtleBlurPx >= 4 && clearAmoled.outlineAlpha >= 0.22);

  const clearLight = computeGlassSurfaceTokens({
    clarityPct: 100,
    mode: 'light',
    alwaysUseBlur: true,
    glassOutlines: true,
  });
  const balancedLight = computeGlassSurfaceTokens({
    clarityPct: 50,
    mode: 'light',
    alwaysUseBlur: true,
    glassOutlines: true,
  });
  const frostedLight = computeGlassSurfaceTokens({
    clarityPct: 0,
    mode: 'light',
    alwaysUseBlur: true,
    glassOutlines: false,
  });
  assert.ok(frostedLight.surfaceAlpha > balancedLight.surfaceAlpha);
  assert.ok(balancedLight.surfaceAlpha > clearLight.surfaceAlpha);
  assert.equal(balancedLight.surfaceAlpha, 0.28);
  assert.equal(clearLight.surfaceAlpha, 0.06);
  assert.equal(frostedLight.outlineAlpha, 0);

  const noBlurTinted = computeGlassSurfaceTokens({
    clarityPct: 30,
    mode: 'dark',
    alwaysUseBlur: false,
    glassOutlines: true,
  });
  const noBlurClear = computeGlassSurfaceTokens({
    clarityPct: 100,
    mode: 'dark',
    alwaysUseBlur: false,
    glassOutlines: true,
  });
  assert.equal(noBlurTinted.blurPx, 0);
  assert.equal(noBlurTinted.subtleBlurPx, 0);
  assert.ok(noBlurTinted.surfaceAlpha > 0);
  assert.ok(noBlurTinted.outlineAlpha > 0);
  assert.equal(noBlurClear.blurPx, 0);
  assert.equal(noBlurClear.subtleBlurPx, 0);
  assert.equal(noBlurClear.surfaceAlpha, 0);
  assert.equal(noBlurClear.topRgba, 'rgba(12, 15, 22, 0.000)');
  assert.equal(noBlurClear.subtleRgba, 'rgba(12, 15, 22, 0.000)');
  assert.ok(noBlurClear.outlineAlpha > 0);
});

test('lyrics animation options include all 5 presets and compute line states cleanly', () => {
  assert.deepEqual(
    LYRICS_ANIMATION_OPTIONS.map((o) => o.id),
    ['apple-flow', 'smooth-fade', 'gentle-lift', 'focus-scale', 'instant']
  );
  assert.equal(resolveLyricsAnimationStyle('gentle-lift'), 'gentle-lift');
  assert.equal(resolveLyricsAnimationStyle('unknown-mode'), 'apple-flow');

  assert.equal(getLyricLineVisualState(2, 2), 'active');
  assert.equal(getLyricLineVisualState(1, 2), 'near-past');
  assert.equal(getLyricLineVisualState(3, 2), 'near-upcoming');
  assert.equal(getLyricLineVisualState(0, 2), 'past');
  assert.equal(getLyricLineVisualState(5, 2), 'upcoming');
  assert.equal(getLyricLineVisualState(0, -1), 'upcoming');
});

test('shouldScrollMarqueeTitle activates only when title overflows container beyond tolerance', () => {
  assert.equal(shouldScrollMarqueeTitle(200, 200), false);
  assert.equal(shouldScrollMarqueeTitle(203, 200), false);
  assert.equal(shouldScrollMarqueeTitle(205, 200), true);
  assert.equal(shouldScrollMarqueeTitle(360, 240), true);
  assert.equal(shouldScrollMarqueeTitle(180, 0), false);
});

test('resolveEffectiveDsp and buildNativeDspPayload forward Mono, Swap, Balance, Virtualizer, Loudness, Limiter, and hardware volume bypass', () => {
  const track = SEED_TRACKS[0];
  const dac = { ...SEED_DAC_DEVICES[0], usbExclusiveMode: true, currentDb: -18 };
  const customDsp: DspSettings = {
    ...baseDsp,
    pureMode: false,
    monoMode: true,
    channelSwap: true,
    balance: 0.45,
    virtualizerPct: 60,
    loudnessEnabled: true,
    limiterEnabled: false,
    playbackSpeed: 1.15,
    mseb: { ...baseDsp.mseb, enabled: true, bass: 3, air: 2, soundstage: 10 },
  };

  const eff = resolveEffectiveDsp(track, customDsp, dac);
  assert.equal(eff.monoMode, true);
  assert.equal(eff.channelSwap, true);
  assert.equal(eff.effectiveBalance, 0.45);
  assert.equal(eff.effectiveVirtualizerPct, 60);
  assert.equal(eff.loudnessEnabled, true);
  assert.equal(eff.limiterEnabled, false);

  const pureEff = resolveEffectiveDsp(track, { ...customDsp, pureMode: true }, dac);
  assert.equal(pureEff.isBitPerfectPath, true);
  assert.equal(pureEff.monoMode, false);
  assert.equal(pureEff.channelSwap, false);
  assert.equal(pureEff.effectiveBalance, 0);
  assert.equal(pureEff.effectiveVirtualizerPct, 0);
  assert.equal(pureEff.loudnessEnabled, false);

  const hwPayload = buildNativeDspPayload({
    track,
    dsp: customDsp,
    dac,
    useHardwareVolume: true,
    repeatMode: 'folder',
    shuffle: true,
  });
  assert.equal(hwPayload.digitalGainLinear, 1.0);
  assert.equal(hwPayload.usbExclusiveMode, true);
  assert.equal(hwPayload.monoMode, true);
  assert.equal(hwPayload.channelSwap, true);
  assert.equal(hwPayload.balance, 0.45);
  assert.equal(hwPayload.virtualizerPct, 60);
  assert.equal(hwPayload.loudnessEnabled, true);
  assert.equal(hwPayload.limiterEnabled, false);
  assert.equal(hwPayload.speed, 1.15);
  assert.equal(hwPayload.parametricBands.length, customDsp.parametricBands.length);
  assert.equal(hwPayload.msebFilters.length, 10);
  assert.equal(hwPayload.driverPath, dac.driverPath);
  assert.equal(hwPayload.bitPerfectEnabled, dac.bitPerfectEnabled);
  assert.equal(hwPayload.sampleRateAutoSwitch, dac.sampleRateAutoSwitch);
  assert.equal(hwPayload.usbBufferMs, dac.usbBufferMs);
  assert.equal(hwPayload.maxSampleRateHz, dac.maxSampleRateHz);
  assert.equal(hwPayload.maxBitDepth, dac.maxBitDepth);
  assert.equal(hwPayload.repeatMode, 'folder');
  assert.equal(hwPayload.shuffle, true);
  assert.equal(hwPayload.ignoreAudioFocus, true);

  const swPayload = buildNativeDspPayload({
    track,
    dsp: { ...customDsp, equalizerEngine: 'system' },
    dac,
    useHardwareVolume: false,
    gaplessPlayback: false,
    skipSilence: true,
    ignoreAudioFocus: false,
  });
  assert.ok(swPayload.digitalGainLinear < 0.2);
  assert.equal(swPayload.equalizerEngine, 'system');
  assert.equal(swPayload.autoPreamp, true);
  assert.equal(swPayload.gaplessPlayback, false);
  assert.equal(swPayload.skipSilence, true);
  assert.equal(swPayload.ignoreAudioFocus, false);
  assert.equal(swPayload.otherAppAudioMode, 'pause');

  const duckPayload = buildNativeDspPayload({
    track,
    dsp: customDsp,
    dac,
    useHardwareVolume: true,
    otherAppAudioMode: 'duck',
  });
  assert.equal(duckPayload.otherAppAudioMode, 'duck');
  assert.equal(duckPayload.ignoreAudioFocus, false);
});

test('resolveOtherAppAudioMode and parseLocalBackup normalize duck/pause/ignore settings consistently', () => {
  assert.equal(resolveOtherAppAudioMode(undefined), 'ignore');
  assert.equal(resolveOtherAppAudioMode({ ignoreAudioFocus: true }), 'ignore');
  assert.equal(resolveOtherAppAudioMode({ ignoreAudioFocus: false }), 'pause');
  assert.equal(resolveOtherAppAudioMode({ otherAppAudioMode: 'duck', ignoreAudioFocus: true }), 'duck');
  assert.equal(resolveOtherAppAudioMode({ otherAppAudioMode: 'pause', ignoreAudioFocus: true }), 'pause');

  const currentState: PersistedState = {
    dsp: DEFAULT_DSP_SETTINGS,
    eqPresets: DEFAULT_EQ_PRESETS,
    dacProfiles: SEED_DAC_DEVICES,
    activeDacId: SEED_DAC_DEVICES[0].id,
    librarySettings: DEFAULT_LIBRARY_SETTINGS,
    repeatMode: 'folder',
    recentlyPlayedIds: [],
    playHistoryEntries: [],
    trackOverrides: {},
    savedCustomPlaylists: [],
    savedOutputProfiles: {},
    savedFolderPresets: {},
    diagnosticLogs: [],
  };

  const legacyPauseJson = JSON.stringify({
    format: 'verspor-local-backup',
    version: 1,
    payload: {
      dsp: DEFAULT_DSP_SETTINGS,
      librarySettings: { ignoreAudioFocus: false },
    },
  });
  const legacyRestored = parseLocalBackup(legacyPauseJson, currentState);
  assert.equal(legacyRestored.ok, true);
  if (legacyRestored.ok) {
    assert.equal(legacyRestored.state.librarySettings.otherAppAudioMode, 'pause');
    assert.equal(legacyRestored.state.librarySettings.ignoreAudioFocus, false);
  }

  const duckJson = JSON.stringify({
    format: 'verspor-local-backup',
    version: 1,
    payload: {
      dsp: DEFAULT_DSP_SETTINGS,
      librarySettings: { otherAppAudioMode: 'duck', ignoreAudioFocus: false },
    },
  });
  const duckRestored = parseLocalBackup(duckJson, currentState);
  assert.equal(duckRestored.ok, true);
  if (duckRestored.ok) {
    assert.equal(duckRestored.state.librarySettings.otherAppAudioMode, 'duck');
    assert.equal(duckRestored.state.librarySettings.ignoreAudioFocus, false);
  }
});

test('sanitizeTrackMetadataForLyrics strips filenames, track prefixes, and splits Artist - Title cleanly', () => {
  const cleaned = sanitizeTrackMetadataForLyrics({
    title: '03. Artcell - Oniket Prantor (Official Audio) [24bit FLAC].flac',
    artist: 'Unknown Artist',
    album: 'Download',
    durationSec: 980,
  });
  assert.equal(cleaned.artist, 'Artcell');
  assert.equal(cleaned.primaryArtist, 'Artcell');
  assert.equal(cleaned.title, 'Oniket Prantor');
  assert.equal(cleaned.album, '');

  const featCleaned = sanitizeTrackMetadataForLyrics({
    title: 'Midnight City (feat. M83 Crew) [Remastered 2024]',
    artist: 'M83 ft. Anthony Gonzalez',
    album: 'Hurry Up, Were Dreaming',
    durationSec: 243,
  });
  assert.equal(featCleaned.title, 'Midnight City');
  assert.equal(featCleaned.primaryArtist, 'M83');
  assert.equal(featCleaned.album, 'Hurry Up, Were Dreaming');
});

test('pickBestLrclibCandidate prefers synced lyrics and closer duration matches', () => {
  const cleaned = sanitizeTrackMetadataForLyrics({
    title: 'Dhushor Shomoy',
    artist: 'Artcell',
    album: '',
    durationSec: 250,
  });
  const best = pickBestLrclibCandidate(
    [
      {
        trackName: 'Dhushor Shomoy',
        artistName: 'Artcell',
        duration: 249,
        plainLyrics: 'Plain only text',
      },
      {
        trackName: 'Dhushor Shomoy',
        artistName: 'Artcell',
        duration: 251,
        syncedLyrics: '[00:12.40] Line one\n[00:18.00] Line two',
      },
      {
        trackName: 'Completely Different Song',
        artistName: 'Other Band',
        duration: 250,
        syncedLyrics: '[00:01.00] Wrong',
      },
    ],
    cleaned.title,
    cleaned.artist,
    250
  );
  assert.ok(best?.syncedLyrics?.includes('Line one'));
});

test('parseLrc supports 1-digit minutes, colon ms, and skips metadata header tags cleanly', () => {
  const parsed = parseLrc('[ar:Artcell]\n[0:05.5] First line\n[01:10:25] Second line');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].text, 'First line');
  assert.ok(Math.abs(parsed[0].timeSec - 5.5) < 0.01);
  assert.equal(parsed[1].text, 'Second line');
  assert.ok(Math.abs(parsed[1].timeSec - 70.25) < 0.01);
});

test('parseLocalBackup preserves per-track timestamp bookmarks', () => {
  const currentState: PersistedState = {
    dsp: DEFAULT_DSP_SETTINGS,
    eqPresets: DEFAULT_EQ_PRESETS,
    dacProfiles: SEED_DAC_DEVICES,
    activeDacId: SEED_DAC_DEVICES[0].id,
    librarySettings: DEFAULT_LIBRARY_SETTINGS,
    repeatMode: 'folder',
    recentlyPlayedIds: [],
    playHistoryEntries: [],
    trackOverrides: {},
    trackBookmarks: {},
    savedCustomPlaylists: [],
    savedOutputProfiles: {},
    savedFolderPresets: {},
    diagnosticLogs: [],
  };

  const backupJson = JSON.stringify({
    format: 'verspor-local-backup',
    version: 1,
    payload: {
      dsp: DEFAULT_DSP_SETTINGS,
      trackBookmarks: {
        'track-1': [
          { id: 'bm-1', timeSec: 42.5, label: 'Solo start', createdAt: 1765843200000 },
        ],
      },
    },
  });

  const restored = parseLocalBackup(backupJson, currentState);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    const restoredBookmarks = restored.state.trackBookmarks?.['track-1'];
    assert.equal(restoredBookmarks?.length, 1);
    assert.equal(restoredBookmarks?.[0].timeSec, 42.5);
    assert.equal(restoredBookmarks?.[0].label, 'Solo start');
  }
});

test('filterOutHiddenTracks, pickBestDuplicateKeeper, and buildSimilarSongRadio behave deterministically', () => {
  const lowMp3: Track = {
    ...SEED_TRACKS[0],
    id: 'dup-mp3',
    codec: 'MP3',
    bitDepth: 16,
    sampleRateHz: 44100,
    bitrateKbps: 320,
  };
  const hiResFlac: Track = {
    ...SEED_TRACKS[0],
    id: 'dup-flac',
    codec: 'FLAC',
    bitDepth: 24,
    sampleRateHz: 96000,
    bitrateKbps: 3100,
  };

  assert.equal(pickBestDuplicateKeeper({ key: 'dup', tracks: [lowMp3, hiResFlac] }).keep.id, 'dup-flac');

  const visible = filterOutHiddenTracks([lowMp3, hiResFlac], ['dup-mp3']);
  assert.deepEqual(
    visible.map((t) => t.id),
    ['dup-flac']
  );

  const seed = SEED_TRACKS[0];
  const radio = buildSimilarSongRadio(seed, SEED_TRACKS, 6);
  assert.equal(radio[0].id, seed.id);
  assert.ok(radio.length <= 6 && radio.length >= 1);
});

test('resolveEffectiveDsp and buildNativeDspPayload forward analogWarmthMode and vocalRemoverEnabled unless pureMode is active', () => {
  const track = SEED_TRACKS[0];
  const dac = SEED_DAC_DEVICES[0];
  const studioDsp: DspSettings = {
    ...baseDsp,
    pureMode: false,
    analogWarmthMode: 'tube',
    vocalRemoverEnabled: true,
  };

  const eff = resolveEffectiveDsp(track, studioDsp, dac);
  assert.equal(eff.effectiveAnalogWarmthMode, 'tube');
  assert.equal(eff.vocalRemoverEnabled, true);

  const payload = buildNativeDspPayload({
    track,
    dsp: studioDsp,
    dac,
    useHardwareVolume: false,
  });
  assert.equal(payload.analogWarmthMode, 'tube');
  assert.equal(payload.vocalRemoverEnabled, true);

  const pureEff = resolveEffectiveDsp(track, { ...studioDsp, pureMode: true }, dac);
  assert.equal(pureEff.effectiveAnalogWarmthMode, 'off');
  assert.equal(pureEff.vocalRemoverEnabled, false);
});

test('parseLocalBackup preserves hiddenTrackIds blacklist cleanly', () => {
  const currentState: PersistedState = {
    dsp: DEFAULT_DSP_SETTINGS,
    eqPresets: DEFAULT_EQ_PRESETS,
    dacProfiles: SEED_DAC_DEVICES,
    activeDacId: SEED_DAC_DEVICES[0].id,
    librarySettings: DEFAULT_LIBRARY_SETTINGS,
    repeatMode: 'folder',
    recentlyPlayedIds: [],
    playHistoryEntries: [],
    trackOverrides: {},
    trackBookmarks: {},
    hiddenTrackIds: [],
    savedCustomPlaylists: [],
    savedOutputProfiles: {},
    savedFolderPresets: {},
    diagnosticLogs: [],
  };

  const backupJson = JSON.stringify({
    format: 'verspor-local-backup',
    version: 1,
    payload: {
      dsp: DEFAULT_DSP_SETTINGS,
      hiddenTrackIds: ['dup-1', 'dup-2'],
    },
  });

  const restored = parseLocalBackup(backupJson, currentState);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.deepEqual(restored.state.hiddenTrackIds, ['dup-1', 'dup-2']);
  }
});

test('Phone EQ Only bypasses app EQ/MSEB/spatial and parseLocalBackup preserves meshBeatPulse toggle', () => {
  const track = SEED_TRACKS[0];
  const dac = SEED_DAC_DEVICES[0];
  const phoneEqDsp: DspSettings = {
    ...baseDsp,
    pureMode: false,
    equalizerEngine: 'system',
    eqEnabled: false,
    bandGains: [6, 4, 2, 0, -2, 0, 2, 4, 5, 6],
    virtualizerPct: 75,
    crossfeedPct: 40,
    loudnessEnabled: true,
    analogWarmthMode: 'tube',
    mseb: { ...baseDsp.mseb, enabled: true, bass: 5, air: 4 },
  };

  const eff = resolveEffectiveDsp(track, phoneEqDsp, dac);
  assert.equal(eff.eqActive, false);
  assert.equal(eff.msebFilters.length, 0);
  assert.equal(eff.effectiveVirtualizerPct, 0);
  assert.equal(eff.effectiveCrossfeedPct, 0);
  assert.equal(eff.loudnessEnabled, false);
  assert.equal(eff.effectiveAnalogWarmthMode, 'off');

  const currentState: PersistedState = {
    dsp: DEFAULT_DSP_SETTINGS,
    eqPresets: DEFAULT_EQ_PRESETS,
    dacProfiles: SEED_DAC_DEVICES,
    activeDacId: SEED_DAC_DEVICES[0].id,
    librarySettings: DEFAULT_LIBRARY_SETTINGS,
    repeatMode: 'folder',
    recentlyPlayedIds: [],
    playHistoryEntries: [],
    trackOverrides: {},
    trackBookmarks: {},
    hiddenTrackIds: [],
    savedCustomPlaylists: [],
    savedOutputProfiles: {},
    savedFolderPresets: {},
    diagnosticLogs: [],
  };

  const backupJson = JSON.stringify({
    format: 'verspor-local-backup',
    version: 1,
    payload: {
      dsp: DEFAULT_DSP_SETTINGS,
      librarySettings: {
        theme: { ...DEFAULT_LIBRARY_SETTINGS.theme, meshBeatPulse: false },
      },
    },
  });

  const restored = parseLocalBackup(backupJson, currentState);
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(restored.state.librarySettings.theme.meshBeatPulse, false);
  }
});

test('sanitizeDspSettings and parseLocalBackup keep invalid playbackSpeed/pitchSemitones safe at 1.0x / 0', () => {
  const fallback = loadPersistedState();
  assert.equal(fallback.dsp.playbackSpeed, 1.0);
  assert.equal(fallback.dsp.pitchSemitones, 0);

  const zeroOrNaN = sanitizeDspSettings({
    playbackSpeed: 0,
    pitchSemitones: Number.NaN,
  });
  assert.equal(zeroOrNaN.playbackSpeed, 1.0);
  assert.equal(zeroOrNaN.pitchSemitones, 0);

  const tooHigh = sanitizeDspSettings({
    playbackSpeed: 8.5,
    pitchSemitones: 30,
  });
  assert.equal(tooHigh.playbackSpeed, 2.0);
  assert.equal(tooHigh.pitchSemitones, 12);

  const tooLow = sanitizeDspSettings({
    playbackSpeed: 0.1,
    pitchSemitones: -25,
  });
  assert.equal(tooLow.playbackSpeed, 0.5);
  assert.equal(tooLow.pitchSemitones, -12);

  const valid = sanitizeDspSettings({
    playbackSpeed: 1.25,
    pitchSemitones: -2,
  });
  assert.equal(valid.playbackSpeed, 1.25);
  assert.equal(valid.pitchSemitones, -2);

  const restored = parseLocalBackup(
    JSON.stringify({
      format: 'verspor-local-backup',
      version: 1,
      payload: {
        dsp: {
          ...DEFAULT_DSP_SETTINGS,
          playbackSpeed: 99,
          pitchSemitones: -40,
        },
      },
    }),
    fallback
  );
  assert.equal(restored.ok, true);
  if (restored.ok) {
    assert.equal(restored.state.dsp.playbackSpeed, 2.0);
    assert.equal(restored.state.dsp.pitchSemitones, -12);
  }
});

test('sanitizeMeshSyncOffsetMs and backup restore preserve negative/zero values and clamp -150..350', () => {
  assert.equal(sanitizeMeshSyncOffsetMs(undefined), 0);
  assert.equal(sanitizeMeshSyncOffsetMs(null), 0);
  assert.equal(sanitizeMeshSyncOffsetMs(NaN), 0);
  assert.equal(sanitizeMeshSyncOffsetMs(0), 0);
  assert.equal(sanitizeMeshSyncOffsetMs(-90), -90);
  assert.equal(sanitizeMeshSyncOffsetMs(180), 180);
  assert.equal(sanitizeMeshSyncOffsetMs(-400), -150);
  assert.equal(sanitizeMeshSyncOffsetMs(999), 350);

  const fallback = loadPersistedState();
  const negBackup = parseLocalBackup(
    JSON.stringify({
      format: 'verspor-local-backup',
      version: 1,
      payload: {
        librarySettings: {
          ...DEFAULT_LIBRARY_SETTINGS,
          theme: {
            ...DEFAULT_LIBRARY_SETTINGS.theme,
            meshSyncOffsetMs: -80,
          },
        },
      },
    }),
    fallback
  );
  assert.equal(negBackup.ok, true);
  if (negBackup.ok) {
    assert.equal(negBackup.state.librarySettings.theme.meshSyncOffsetMs, -80);
  }

  const clampedBackup = parseLocalBackup(
    JSON.stringify({
      format: 'verspor-local-backup',
      version: 1,
      payload: {
        librarySettings: {
          ...DEFAULT_LIBRARY_SETTINGS,
          theme: {
            ...DEFAULT_LIBRARY_SETTINGS.theme,
            meshSyncOffsetMs: 600,
          },
        },
      },
    }),
    fallback
  );
  assert.equal(clampedBackup.ok, true);
  if (clampedBackup.ok) {
    assert.equal(clampedBackup.state.librarySettings.theme.meshSyncOffsetMs, 350);
  }
});

test('computeYearRecapStory aggregates 2026 story slides accurately and addedAt sorts newest first', () => {
  const trackOlder: Track = {
    ...SEED_TRACKS[0],
    id: 'story-old',
    title: 'Oldest Inserted Track',
    artist: 'Belal Khan, Liza',
    album: 'Pakhi',
    durationSec: 240,
    addedAt: 1700000000000,
    playCount: 0,
  };
  const trackNewer: Track = {
    ...SEED_TRACKS[1],
    id: 'story-new',
    title: 'Newest Inserted Track',
    artist: 'Sanjay Leela Bhansali, Shreya Ghoshal',
    album: 'Ram-Leela',
    durationSec: 180,
    addedAt: 1765000000000,
    playCount: 0,
  };

  const sortedByInserted = searchTracks([trackOlder, trackNewer], '', 'all', 'addedAt');
  assert.equal(sortedByInserted[0].id, 'story-new');
  assert.equal(sortedByInserted[1].id, 'story-old');

  const history: PlayHistoryEntry[] = [
    {
      id: 'h1',
      trackId: 'story-new',
      title: trackNewer.title,
      artist: trackNewer.artist,
      album: trackNewer.album,
      playedAt: new Date(2026, 10, 6, 10, 0).getTime(), // Nov 6
    },
    {
      id: 'h2',
      trackId: 'story-old',
      title: trackOlder.title,
      artist: trackOlder.artist,
      album: trackOlder.album,
      playedAt: new Date(2026, 11, 2, 12, 0).getTime(), // Dec 2
    },
    {
      id: 'h3',
      trackId: 'story-old',
      title: trackOlder.title,
      artist: trackOlder.artist,
      album: trackOlder.album,
      playedAt: new Date(2026, 11, 3, 14, 0).getTime(), // Dec 3 (streak = 2 days)
    },
  ];

  const story = computeYearRecapStory([trackOlder, trackNewer], history, 2026);
  assert.equal(story.totalPlays, 3);
  assert.equal(story.totalMinutes, 11);
  assert.equal(story.activeDays, 3);
  assert.equal(story.biggestMonth?.fullName, 'December');
  assert.equal(story.firstListeningDay?.dateLabel, 'Nov 6');
  assert.equal(story.firstListeningDay?.topTrack?.id, 'story-new');
  assert.equal(story.topArtist?.name, 'Belal Khan');
  assert.equal(story.topSong?.track.id, 'story-old');
  assert.equal(story.topAlbum?.album, 'Pakhi');
  assert.equal(story.longestStreakDays, 2);
});

test('shouldAutoExitPureMode and computeDacGainStageDb enforce honest Pure bypass and Developer Option gains', () => {
  assert.equal(shouldAutoExitPureMode({ eqEnabled: true }), true);
  assert.equal(shouldAutoExitPureMode({ mseb: { ...baseDsp.mseb, enabled: true } }), true);
  assert.equal(shouldAutoExitPureMode({ replayGainMode: 'track' }), true);
  assert.equal(shouldAutoExitPureMode({ replayGainMode: 'album' }), true);
  assert.equal(shouldAutoExitPureMode({ balance: -0.25 }), true);
  assert.equal(shouldAutoExitPureMode({ nightListeningEnabled: true }), true);
  assert.equal(shouldAutoExitPureMode({ pcmDitherMode: 'tpdf' }), true);
  assert.equal(shouldAutoExitPureMode({ equalizerEngine: 'system' }), true);
  assert.equal(shouldAutoExitPureMode({ analogWarmthMode: 'tube' }), true);
  assert.equal(shouldAutoExitPureMode({ replayGainMode: 'off', balance: 0, preampDb: 0 }), false);
  assert.equal(shouldAutoExitPureMode({ eqEnabled: false, equalizerEngine: 'studio' }), false);

  assert.equal(computeDacGainStageDb({ gainMode: 'high', maxVolumeBoostDb: 4 }, true), 0);
  assert.equal(computeDacGainStageDb({ gainMode: 'low', maxVolumeBoostDb: 3.5 }, false), 3.5);
  assert.equal(computeDacGainStageDb({ gainMode: 'high', maxVolumeBoostDb: 0 }, false), 2.5);
  assert.equal(computeDacGainStageDb({ gainMode: 'high', maxVolumeBoostDb: 6 }, false), 6);
});

test('Phone EQ Only preserves balance, ReplayGain, and gain stage while buildSignalChainStages exposes buffer, filter, and Lanczos-3 telemetry', () => {
  const track = SEED_TRACKS[0];
  const dac = {
    ...SEED_DAC_DEVICES[0],
    usbBufferMs: 10 as const,
    digitalFilter: 'nos' as const,
    gainMode: 'high' as const,
    maxVolumeBoostDb: 2,
    dsdMode: 'dop' as const,
  };
  const phoneEqOnlyDsp: DspSettings = {
    ...baseDsp,
    pureMode: false,
    equalizerEngine: 'system',
    eqEnabled: false,
    replayGainMode: 'track',
    balance: 0.3,
    mseb: { ...baseDsp.mseb, enabled: true, bass: 4 },
    resamplerQuality: 'ultra-64bit',
    pcmDitherMode: 'tpdf',
  };

  const phoneEff = resolveEffectiveDsp(track, phoneEqOnlyDsp, dac);
  assert.equal(phoneEff.effectiveBalance, 0.3);
  assert.equal(phoneEff.effectiveReplayGainDb, track.replayGainTrackDb);
  assert.equal(phoneEff.msebFilters.length, 0);
  assert.equal(phoneEff.effectiveGainStageDb, 4.5);
  assert.equal(phoneEff.effectiveDigitalFilter, 'nos');

  const studioDsp: DspSettings = {
    ...phoneEqOnlyDsp,
    equalizerEngine: 'studio',
  };
  const stages = buildSignalChainStages({
    track,
    dac,
    dsp: studioDsp,
    activeOutputBitDepth: 16,
  });
  const dspStage = stages.find((s) => s.id === 'dsp');
  const mixerStage = stages.find((s) => s.id === 'mixer');
  const outStage = stages.find((s) => s.id === 'output');

  assert.ok(dspStage?.primary.includes('MSEB'));
  assert.ok(dspStage?.secondary.includes('Bal R30'));
  assert.ok(mixerStage?.secondary.includes('64-bit Lanczos-3'));
  assert.ok(mixerStage?.secondary.includes('10ms'));
  assert.ok(mixerStage?.secondary.includes('TPDF'));
  assert.ok(outStage?.secondary.includes('HIGH'));
});

test('resolveEffectiveDsp bypasses all DSP and limiter in Pure Mode even on non-USB internal/Bluetooth output', () => {
  const internalDac = SEED_DAC_DEVICES.find((d) => !d.bitPerfectEnabled) ?? {
    ...SEED_DAC_DEVICES[0],
    id: 'internal-ldac',
    bitPerfectEnabled: false,
  };
  const track = SEED_TRACKS[0];
  const heavyDsp: DspSettings = {
    ...baseDsp,
    pureMode: true,
    eqEnabled: true,
    bassBoostDb: 6,
    virtualizerPct: 45,
    crossfeedPct: 30,
    replayGainMode: 'track',
    autoPreamp: true,
    preampDb: -3,
    limiterEnabled: true,
    loudnessEnabled: true,
    nightListeningEnabled: true,
    analogWarmthMode: 'tube',
    reverbPreset: 'concert-hall',
    reverbWetPct: 25,
    pcmDitherMode: 'tpdf',
    vocalRemoverEnabled: true,
  };

  const eff = resolveEffectiveDsp(track, heavyDsp, internalDac);
  assert.equal(eff.isBitPerfectPath, true);
  assert.equal(eff.eqActive, false);
  assert.equal(eff.effectiveReplayGainDb, 0);
  assert.equal(eff.effectivePreampDb, 0);
  assert.equal(eff.effectiveBassBoostDb, 0);
  assert.equal(eff.effectiveVirtualizerPct, 0);
  assert.equal(eff.effectiveCrossfeedPct, 0);
  assert.equal(eff.effectiveAnalogWarmthMode, 'off');
  assert.equal(eff.effectiveReverbPreset, 'off');
  assert.equal(eff.effectiveReverbWetPct, 0);
  assert.equal(eff.nightListeningEnabled, false);
  assert.equal(eff.vocalRemoverEnabled, false);
  assert.equal(eff.loudnessEnabled, false);
  assert.equal(eff.limiterEnabled, false);
  assert.equal(eff.pcmDitherMode, 'off');

  const payload = buildNativeDspPayload({
    track,
    dsp: heavyDsp,
    dac: internalDac,
    useHardwareVolume: false,
    repeatMode: 'all',
    shuffle: false,
  });
  assert.equal(payload.pureMode, true);
  assert.equal(payload.limiterEnabled, false);
  assert.equal(payload.bitPerfectEnabled, false);

  const stages = buildSignalChainStages({
    track,
    dac: internalDac,
    dsp: heavyDsp,
    activeOutputBitDepth: 24,
  });
  const outStage = stages.find((s) => s.id === 'output');
  assert.equal(outStage?.isBitPerfect, false);
});

test('liquidGlassColorDistortionPct defaults to 50 and clamps 0..100 on backup restore', () => {
  const fallback = loadPersistedState();
  assert.equal(fallback.librarySettings.theme.liquidGlassColorDistortionPct, 50);

  const neutralBackup = parseLocalBackup(
    JSON.stringify({
      format: 'verspor-local-backup',
      version: 1,
      payload: {
        librarySettings: {
          ...DEFAULT_LIBRARY_SETTINGS,
          theme: {
            ...DEFAULT_LIBRARY_SETTINGS.theme,
            liquidGlassColorDistortionPct: 0,
          },
        },
      },
    }),
    fallback
  );
  assert.equal(neutralBackup.ok, true);
  if (neutralBackup.ok) {
    assert.equal(neutralBackup.state.librarySettings.theme.liquidGlassColorDistortionPct, 0);
  }

  const clampedHigh = parseLocalBackup(
    JSON.stringify({
      format: 'verspor-local-backup',
      version: 1,
      payload: {
        librarySettings: {
          ...DEFAULT_LIBRARY_SETTINGS,
          theme: {
            ...DEFAULT_LIBRARY_SETTINGS.theme,
            liquidGlassColorDistortionPct: 180,
          },
        },
      },
    }),
    fallback
  );
  assert.equal(clampedHigh.ok, true);
  if (clampedHigh.ok) {
    assert.equal(clampedHigh.state.librarySettings.theme.liquidGlassColorDistortionPct, 100);
  }

  const clampedLow = parseLocalBackup(
    JSON.stringify({
      format: 'verspor-local-backup',
      version: 1,
      payload: {
        librarySettings: {
          ...DEFAULT_LIBRARY_SETTINGS,
          theme: {
            ...DEFAULT_LIBRARY_SETTINGS.theme,
            liquidGlassColorDistortionPct: -25,
          },
        },
      },
    }),
    fallback
  );
  assert.equal(clampedLow.ok, true);
  if (clampedLow.ok) {
    assert.equal(clampedLow.state.librarySettings.theme.liquidGlassColorDistortionPct, 0);
  }
});

test('sanitizeLockScreenConfig defaults cleanly and validates unlockMode and booleans', () => {
  assert.deepEqual(sanitizeLockScreenConfig(undefined), DEFAULT_LOCK_SCREEN_CONFIG);
  assert.deepEqual(sanitizeLockScreenConfig(null), DEFAULT_LOCK_SCREEN_CONFIG);

  const custom = sanitizeLockScreenConfig({
    showClock: false,
    use24HourClock: true,
    showDate: false,
    showBattery: true,
    showTrackInfo: false,
    showProgress: false,
    showControls: true,
    showLyrics: true,
    unlockMode: 'hold',
  });
  assert.deepEqual(custom, {
    showClock: false,
    use24HourClock: true,
    showDate: false,
    showBattery: true,
    showTrackInfo: false,
    showProgress: false,
    showControls: true,
    showLyrics: true,
    unlockMode: 'hold',
  });

  const invalid = sanitizeLockScreenConfig({
    showClock: 'yes',
    unlockMode: 'swipe-up',
  });
  assert.equal(invalid.showClock, true);
  assert.equal(invalid.unlockMode, 'slide');
});

test('isSameDetectedUsbDevice prevents false USB DAC re-activation across ALSA/libusb ID transitions', () => {
  const active = {
    id: 'android-usb-14',
    name: 'FiiO KA17',
    usbVendorId: 0x2972,
    usbProductId: 0x0088,
  };
  assert.equal(
    isSameDetectedUsbDevice(null, active, {
      id: 'usb-10610-136',
      modelName: 'FiiO KA17',
      vendorId: 0x2972,
      productId: 0x0088,
    }),
    false
  );
  assert.equal(
    isSameDetectedUsbDevice('android-usb-14', active, {
      id: 'usb-10610-136',
      modelName: 'FiiO KA17',
      vendorId: 0x2972,
      productId: 0x0088,
    }),
    true
  );
  assert.equal(
    isSameDetectedUsbDevice('usb-10610-136', { name: 'Moondrop Dawn Pro' }, {
      id: 'android-usb-19',
      modelName: 'Moondrop Dawn Pro',
    }),
    true
  );
  assert.equal(
    isSameDetectedUsbDevice('usb-10610-136', active, {
      id: 'usb-1478-40',
      modelName: 'Apple USB-C Dongle',
      vendorId: 0x05ac,
      productId: 0x110a,
    }),
    false
  );
});

test('EQ presets, MSEB, Analog Warmth, and Spatial tuning keep strictly negative headroom and unity small-signal warmth', () => {
  // Default FiiO KA17 seed profile uses low gain (0 dB) so disabling Pure Mode never surprises with +2.5 dB
  const ka17 = SEED_DAC_DEVICES.find((d) => d.id === 'fiio-ka17');
  assert.equal(ka17?.gainMode, 'low');

  // Every EQ preset stays strictly below 0 dBFS net peak under auto-preamp
  for (const preset of DEFAULT_EQ_PRESETS) {
    const dsp = {
      ...DEFAULT_DSP_SETTINGS,
      pureMode: false,
      eqEnabled: true,
      eqMode: 'graphic' as const,
      bandGains: preset.gains,
      autoPreamp: true,
    };
    const peak = computeCascadedEqPeakDb(dsp);
    const auto = computeAutoPreampDb(dsp);
    if (peak > 0.1) {
      assert.ok(
        peak + auto <= -0.4,
        `Preset ${preset.id} clipped: peak=${peak}, auto=${auto}, net=${(peak + auto).toFixed(2)}`
      );
    } else {
      assert.equal(auto, 0);
    }
  }

  // MSEB +5 and +10 stay strictly below 0 dBFS net peak
  const mseb5 = {
    ...DEFAULT_DSP_SETTINGS,
    pureMode: false,
    autoPreamp: true,
    mseb: {
      enabled: true,
      overallTemp: 5,
      bass: 5,
      bassTexture: 5,
      warmth: 5,
      vocal: 3,
      femaleOvertones: 2,
      sibilanceLf: 0,
      sibilance: 0,
      air: 4,
      soundstage: 50,
    },
  };
  assert.ok(computeCascadedEqPeakDb(mseb5) + computeAutoPreampDb(mseb5) <= -0.5);
  assert.ok(computeDspExtraHeadroomDb(mseb5) > 0);

  const mseb10 = {
    ...mseb5,
    mseb: {
      enabled: true,
      overallTemp: 10,
      bass: 10,
      bassTexture: 10,
      warmth: 10,
      vocal: 10,
      femaleOvertones: 10,
      sibilanceLf: 10,
      sibilance: 10,
      air: 10,
      soundstage: 100,
    },
  };
  assert.ok(computeCascadedEqPeakDb(mseb10) + computeAutoPreampDb(mseb10) <= -0.5);

  // Analog warmth shelves count in peak response
  const tubePeak = computeCascadedEqPeakDb({
    ...DEFAULT_DSP_SETTINGS,
    pureMode: false,
    analogWarmthMode: 'tube',
  });
  assert.ok(tubePeak >= 1.0 && tubePeak <= 1.5, `expected tube shelf peak ~1.2 dB, got ${tubePeak}`);

  // Analog warmth waveshaper has exact unity small-signal slope (0 dB jump) and zero DC offset
  for (const mode of ['tube', 'tape'] as const) {
    const eps = 1e-4;
    const slope = computeAnalogWarmthSample(eps, mode) / eps;
    assert.ok(Math.abs(slope - 1.0) < 0.01, `expected ${mode} unity slope ~1.0, got ${slope}`);
    let dc = 0;
    const n = 1024;
    for (let i = 0; i < n; i++) {
      dc += computeAnalogWarmthSample(0.75 * Math.sin((2 * Math.PI * i) / n), mode);
    }
    assert.ok(Math.abs(dc / n) < 1e-5, `expected zero DC offset for ${mode}, got ${dc / n}`);
  }
});

test('single-folder playback auto-advances to next folder in folder/all modes and builds ordered cross-folder queue', () => {
  const active = filterActiveLibrary(SEED_TRACKS, DEFAULT_EXCLUDED_FOLDERS);
  const root = buildNestedFolderTree(active);
  const aftermath = getFolderNodeAtPath(root, '/Internal Storage/Music/BD Band/Aftermath');
  const nemesis = getFolderNodeAtPath(root, '/Internal Storage/Music/BD Band/Nemesis');
  const lastInAftermath = aftermath.directTracks[aftermath.directTracks.length - 1];

  assert.equal(isSingleFolderQueue(aftermath.directTracks), aftermath.path);
  assert.equal(isSingleFolderQueue([...aftermath.directTracks, nemesis.directTracks[0]]), null);

  // Even under repeatMode='all', finishing a single-folder queue advances to the next folder instead of restarting
  const allSingleRes = resolveNextPlaybackAction({
    queue: aftermath.directTracks,
    currentTrack: lastInAftermath,
    repeatMode: 'all',
    shuffle: false,
    folderRoot: root,
  });
  assert.equal(allSingleRes.action, 'switch-folder');
  if (allSingleRes.action === 'switch-folder') {
    assert.equal(allSingleRes.folderName, 'Nemesis');
  }

  // Multi-folder queue under repeatMode='all' still loops back to index 0
  const mixedQueue = [...aftermath.directTracks, nemesis.directTracks[0]];
  const allMixedRes = resolveNextPlaybackAction({
    queue: mixedQueue,
    currentTrack: mixedQueue[mixedQueue.length - 1],
    repeatMode: 'all',
    shuffle: false,
    folderRoot: root,
  });
  assert.equal(allMixedRes.action, 'play');
  if (allMixedRes.action === 'play') {
    assert.equal(allMixedRes.track.id, mixedQueue[0].id);
  }

  // Ordered cross-folder queue starts with current folder and immediately continues into Nemesis without duplicates
  const orderedQueue = buildOrderedFolderPlaybackQueue(root, aftermath.path, aftermath.directTracks);
  assert.equal(orderedQueue[0].folderPath, aftermath.path);
  assert.equal(orderedQueue[aftermath.directTracks.length].folderPath, nemesis.path);
  assert.equal(new Set(orderedQueue.map((t) => t.id)).size, orderedQueue.length);
});

test('addRecentSearch and removeRecentSearch normalize, dedupe case-insensitively, cap, and delete entries', () => {
  let history: string[] = [];
  history = addRecentSearch(history, '  FLAC  ');
  history = addRecentSearch(history, 'Nemesis');
  history = addRecentSearch(history, '   ');
  history = addRecentSearch(history, 'flac');
  assert.deepEqual(history, ['flac', 'Nemesis']);

  history = removeRecentSearch(history, 'NEMESIS');
  assert.deepEqual(history, ['flac']);

  let capped: string[] = [];
  for (let i = 1; i <= 15; i++) {
    capped = addRecentSearch(capped, `query-${i}`, 12);
  }
  assert.equal(capped.length, 12);
  assert.equal(capped[0], 'query-15');
  assert.equal(capped[11], 'query-4');
});


