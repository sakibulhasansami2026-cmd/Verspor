import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSmartMoodMix,
  computeSmartCrossfadeSec,
  estimateTrackBpmAndEnergy,
  extractActiveLyricLine,
} from './moodMixEngine';
import { DEFAULT_DSP_SETTINGS, DEFAULT_LIBRARY_SETTINGS } from './persistence';
import { SEED_TRACKS } from './seedLibrary';
import type { Track } from './types';

function makeTestTrack(overrides: Partial<Track>): Track {
  const base = SEED_TRACKS[0];
  return {
    ...base,
    id: overrides.id ?? 'test-track',
    title: overrides.title ?? 'Test Track',
    artist: overrides.artist ?? 'Test Artist',
    album: overrides.album ?? 'Test Album',
    genre: overrides.genre ?? 'Electronic',
    trackNumber: overrides.trackNumber ?? 1,
    durationSec: overrides.durationSec ?? 210,
    ...overrides,
  };
}

test('estimateTrackBpmAndEnergy respects explicit BPM and genre energy heuristics', () => {
  const edmTrack = makeTestTrack({
    id: 'edm-1',
    genre: 'Electronic House',
    bpm: 128,
    drScore: 6,
  });
  const pianoTrack = makeTestTrack({
    id: 'piano-1',
    genre: 'Ambient Piano',
    bpm: 72,
    drScore: 14,
  });

  const edmProfile = estimateTrackBpmAndEnergy(edmTrack);
  const pianoProfile = estimateTrackBpmAndEnergy(pianoTrack);

  assert.equal(edmProfile.bpm, 128);
  assert.equal(pianoProfile.bpm, 72);
  assert.ok(edmProfile.energy > pianoProfile.energy + 0.35);
});

test('buildSmartMoodMix produces unique, mood-ordered queues keeping seed track first', () => {
  const pool: Track[] = [
    makeTestTrack({ id: 'chill-1', artist: 'A1', album: 'Alb1', genre: 'Ambient Piano', bpm: 74 }),
    makeTestTrack({ id: 'edm-1', artist: 'A2', album: 'Alb2', genre: 'Electronic Dance', bpm: 128, drScore: 6 }),
    makeTestTrack({ id: 'edm-2', artist: 'A3', album: 'Alb3', genre: 'Techno', bpm: 132, drScore: 6 }),
    makeTestTrack({ id: 'chill-2', artist: 'A4', album: 'Alb4', genre: 'Jazz Acoustic', bpm: 84, drScore: 13 }),
    makeTestTrack({ id: 'focus-1', artist: 'A5', album: 'Alb5', genre: 'Classical Chamber', bpm: 94, bitDepth: 24, sampleRateHz: 96000 }),
  ];

  const energetic = buildSmartMoodMix(pool, { mode: 'energetic' });
  assert.equal(energetic.length, pool.length);
  assert.equal(new Set(energetic.map((t) => t.id)).size, pool.length);
  assert.ok(energetic[0].id.startsWith('edm-'));

  const chill = buildSmartMoodMix(pool, { mode: 'chill' });
  assert.equal(chill[0].id, 'chill-1');

  const seededFlow = buildSmartMoodMix(pool, { mode: 'auto-flow', seedTrack: pool[4] });
  assert.equal(seededFlow[0].id, 'focus-1');
});

test('computeSmartCrossfadeSec enforces Pure Bit-Perfect 0s invariant and short-track safety', () => {
  const t1 = makeTestTrack({ id: 't1', album: 'Alpha', trackNumber: 1, bpm: 124, durationSec: 220 });
  const t2 = makeTestTrack({ id: 't2', album: 'Beta', trackNumber: 1, bpm: 126, durationSec: 240 });

  // Strict Pure Mode = 0s regardless of smartCrossfadeEnabled or autoMixEnabled
  assert.equal(
    computeSmartCrossfadeSec(t1, t2, {
      dsp: { ...DEFAULT_DSP_SETTINGS, pureMode: true, smartCrossfadeEnabled: true, crossfadeSec: 8 },
      librarySettings: { ...DEFAULT_LIBRARY_SETTINGS, autoMixEnabled: true },
    }),
    0
  );

  // Active Smart Crossfade blends compatible BPM tracks cleanly (~6.2s)
  const smartSec = computeSmartCrossfadeSec(t1, t2, {
    dsp: { ...DEFAULT_DSP_SETTINGS, pureMode: false, smartCrossfadeEnabled: true, crossfadeSec: 0 },
    librarySettings: { ...DEFAULT_LIBRARY_SETTINGS, autoMixEnabled: false },
  });
  assert.ok(smartSec >= 5.0 && smartSec <= 7.5);

  // Same-album sequential track respects playAlbumsStraightThrough
  const t1NextSameAlbum = makeTestTrack({ id: 't1-next', album: 'Alpha', trackNumber: 2, bpm: 124, durationSec: 220 });
  assert.equal(
    computeSmartCrossfadeSec(t1, t1NextSameAlbum, {
      dsp: { ...DEFAULT_DSP_SETTINGS, pureMode: false, smartCrossfadeEnabled: true },
      librarySettings: { ...DEFAULT_LIBRARY_SETTINGS, playAlbumsStraightThrough: true },
    }),
    0
  );

  // Very short interlude skips crossfade cleanly
  const shortClip = makeTestTrack({ id: 'short', album: 'Gamma', durationSec: 12 });
  assert.equal(
    computeSmartCrossfadeSec(t1, shortClip, {
      dsp: { ...DEFAULT_DSP_SETTINGS, pureMode: false, smartCrossfadeEnabled: true },
      librarySettings: DEFAULT_LIBRARY_SETTINGS,
    }),
    0
  );
});

test('extractActiveLyricLine parses synced LRC lines, applies offset, and skips blank markers', () => {
  const track = makeTestTrack({
    lrcLyrics: '[00:05.00]•••\n[00:10.00]City lights fade in the rain\n[00:18.50]Hold the frequency\n',
    lyricsOffsetMs: 500,
  });

  assert.equal(extractActiveLyricLine(track, 6.0), null);
  assert.equal(extractActiveLyricLine(track, 10.6), 'City lights fade in the rain');
  assert.equal(extractActiveLyricLine(track, 19.2), 'Hold the frequency');
  assert.equal(extractActiveLyricLine({ lrcLyrics: '', lyricsOffsetMs: 0 }, 12), null);
});

test('extractActiveLyricLine supports multi-timestamp LRC lines and plainLyrics fallback', () => {
  const multi = makeTestTrack({
    lrcLyrics: '[00:10.00][01:05.00]Chorus repeats cleanly\n[00:25.00]Verse line\n',
    lyricsOffsetMs: 0,
  });
  assert.equal(extractActiveLyricLine(multi, 12), 'Chorus repeats cleanly');
  assert.equal(extractActiveLyricLine(multi, 30), 'Verse line');
  assert.equal(extractActiveLyricLine(multi, 66), 'Chorus repeats cleanly');

  const plainOnly = makeTestTrack({
    lrcLyrics: '',
    plainLyrics: '\n   \nFirst plain lyric line\nSecond line\n',
    lyricsOffsetMs: 0,
  });
  assert.equal(extractActiveLyricLine(plainOnly, 0), 'First plain lyric line');
  assert.equal(extractActiveLyricLine(plainOnly, 45), 'First plain lyric line');
});

