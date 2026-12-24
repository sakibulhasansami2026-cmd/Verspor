import { getActiveLyricIndex, parseLrc } from './libraryEngine';
import type { DspSettings, LibrarySettings, MoodMixMode, Track } from './types';

export interface MoodMixModeDescriptor {
  id: MoodMixMode;
  label: string;
  subtitle: string;
}

export const MOOD_MIX_MODES: MoodMixModeDescriptor[] = [
  { id: 'auto-flow', label: 'Flow', subtitle: 'BPM & energy arc around your queue' },
  { id: 'energetic', label: 'Energetic', subtitle: 'Upbeat tempo & high drive progression' },
  { id: 'chill', label: 'Chill', subtitle: 'Warm relaxed groove & smooth fades' },
  { id: 'focus', label: 'Focus', subtitle: 'Steady hi-res acoustic cadence' },
];

export interface TrackMoodProfile {
  bpm: number;
  energy: number; // 0.08..0.98
}

function stableHash01(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

export function estimateTrackBpmAndEnergy(track: Track): TrackMoodProfile {
  const hay = `${track.genre} ${track.mood ?? ''} ${track.title} ${track.album}`.toLowerCase();

  let baseBpm = 104;
  let energy = 0.54;

  if (/(drum.?bass|dnb|hardstyle|psy|speed|thrash|metal)/.test(hay)) {
    baseBpm = 148;
    energy = 0.88;
  } else if (/(edm|dance|house|techno|trance|club|electronic|synthpop|electro)/.test(hay)) {
    baseBpm = 124;
    energy = 0.82;
  } else if (/(rock|punk|funk|disco|pop|afro|hip.?hop|rap|trap|indie)/.test(hay)) {
    baseBpm = 112;
    energy = 0.72;
  } else if (/(jazz|soul|r&b|rnb|blues|folk|bossa|lofi|lo-fi)/.test(hay)) {
    baseBpm = 88;
    energy = 0.44;
  } else if (/(ambient|classical|chamber|piano|acoustic|ballad|sleep|chill|meditat|instrumental|soundtrack|score)/.test(hay)) {
    baseBpm = 76;
    energy = 0.28;
  } else if (/(acoustic|live)/.test(hay)) {
    baseBpm = 94;
    energy = 0.48;
  }

  // Prefer explicit BPM tag or synthProfile tempo when present and valid
  let bpm = baseBpm;
  if (typeof track.bpm === 'number' && Number.isFinite(track.bpm) && track.bpm >= 45 && track.bpm <= 220) {
    bpm = Math.round(track.bpm);
    const bpmEnergyShift = Math.max(-0.18, Math.min(0.24, (bpm - 102) / 180));
    energy = Math.max(0.1, Math.min(0.96, energy + bpmEnergyShift));
  } else if (
    track.synthProfile &&
    Number.isFinite(track.synthProfile.tempoBpm) &&
    track.synthProfile.tempoBpm >= 45
  ) {
    bpm = Math.round(track.synthProfile.tempoBpm);
    energy = Math.max(0.1, Math.min(0.94, energy + (bpm - 100) / 200));
  } else {
    // Small deterministic micro-offset so unknown genres still differentiate smoothly
    const jitter = (stableHash01(track.id || track.title) - 0.5) * 14;
    bpm = Math.round(Math.max(58, Math.min(176, baseBpm + jitter)));
  }

  // Dynamic range & loudness clue: lower DR often signals modern high-energy mastering
  if (typeof track.drScore === 'number' && Number.isFinite(track.drScore)) {
    if (track.drScore <= 7) energy = Math.min(0.98, energy + 0.1);
    else if (track.drScore >= 13) energy = Math.max(0.12, energy - 0.08);
  }

  // Hi-res acoustic / classical nuance boost toward clean dynamic energy
  if ((track.bitDepth >= 24 || track.sampleRateHz >= 88200) && energy < 0.65) {
    energy = Math.max(0.12, energy - 0.03);
  }

  return {
    bpm: Math.max(52, Math.min(196, bpm)),
    energy: Math.round(Math.max(0.08, Math.min(0.98, energy)) * 1000) / 1000,
  };
}

function getBpmAffinity(bpmA: number, bpmB: number): number {
  const direct = Math.abs(bpmA - bpmB);
  const halfA = Math.abs(bpmA * 0.5 - bpmB);
  const doubleA = Math.abs(bpmA * 2 - bpmB);
  return Math.min(direct, halfA, doubleA);
}

function scoreTrackForMoodMode(
  track: Track,
  profile: TrackMoodProfile,
  mode: MoodMixMode,
  seedProfile: TrackMoodProfile | null
): number {
  switch (mode) {
    case 'energetic': {
      const bpmScore = Math.max(0, 1 - Math.abs(profile.bpm - 128) / 80);
      return profile.energy * 0.68 + bpmScore * 0.32;
    }
    case 'chill': {
      const bpmScore = Math.max(0, 1 - Math.abs(profile.bpm - 84) / 70);
      return (1 - profile.energy) * 0.65 + bpmScore * 0.35;
    }
    case 'focus': {
      const steadyMidTempo = Math.max(0, 1 - Math.abs(profile.bpm - 96) / 65);
      const hiresBonus = track.sampleRateHz >= 88200 || track.bitDepth >= 24 ? 0.14 : 0;
      const moderateEnergy = 1 - Math.abs(profile.energy - 0.44) * 1.1;
      return Math.max(0, steadyMidTempo * 0.46 + moderateEnergy * 0.4 + hiresBonus);
    }
    case 'auto-flow':
    default: {
      if (!seedProfile) {
        return 0.6 + (track.playCount > 0 ? 0.12 : 0) + (track.rating ? track.rating * 0.03 : 0);
      }
      const bpmDiff = getBpmAffinity(seedProfile.bpm, profile.bpm);
      const energyDiff = Math.abs(seedProfile.energy - profile.energy);
      const bpmCloseness = Math.max(0, 1 - bpmDiff / 45);
      const energyCloseness = Math.max(0, 1 - energyDiff);
      return bpmCloseness * 0.55 + energyCloseness * 0.45;
    }
  }
}

export function buildSmartMoodMix(
  tracks: Track[],
  options: {
    mode: MoodMixMode;
    seedTrack?: Track | null;
    limit?: number;
  }
): Track[] {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];
  const uniqueMap = new Map<string, Track>();
  for (const t of tracks) {
    if (t && t.id && !uniqueMap.has(t.id)) uniqueMap.set(t.id, t);
  }
  const pool = Array.from(uniqueMap.values());
  if (pool.length <= 1) return pool;

  const targetLimit = Math.max(
    1,
    Math.min(pool.length, options.limit ?? Math.min(40, pool.length))
  );
  const profiles = new Map<string, TrackMoodProfile>();
  for (const t of pool) {
    profiles.set(t.id, estimateTrackBpmAndEnergy(t));
  }

  const seed = options.seedTrack && uniqueMap.has(options.seedTrack.id) ? options.seedTrack : null;
  const seedProfile = seed ? profiles.get(seed.id) ?? estimateTrackBpmAndEnergy(seed) : null;

  // Rank candidates by affinity to the selected mood mode
  const scored = pool.map((track) => {
    const profile = profiles.get(track.id)!;
    return {
      track,
      profile,
      modeScore: scoreTrackForMoodMode(track, profile, options.mode, seedProfile),
    };
  });

  scored.sort((a, b) => b.modeScore - a.modeScore);

  const chosen: Track[] = [];
  const remaining = new Map<string, { track: Track; profile: TrackMoodProfile; modeScore: number }>();
  for (const item of scored) {
    remaining.set(item.track.id, item);
  }

  const first = seed ? remaining.get(seed.id)! : scored[0];
  chosen.push(first.track);
  remaining.delete(first.track.id);

  let current = first;

  while (chosen.length < targetLimit && remaining.size > 0) {
    let bestNext: typeof current | null = null;
    let bestCost = Number.POSITIVE_INFINITY;

    for (const candidate of remaining.values()) {
      const bpmDelta = getBpmAffinity(current.profile.bpm, candidate.profile.bpm);
      const energyDelta = Math.abs(current.profile.energy - candidate.profile.energy);
      const sameArtistPenalty =
        current.track.artist &&
        candidate.track.artist &&
        current.track.artist.toLowerCase() === candidate.track.artist.toLowerCase()
          ? 0.28
          : 0;
      const sameAlbumPenalty =
        current.track.album &&
        candidate.track.album &&
        current.track.album.toLowerCase() === candidate.track.album.toLowerCase()
          ? 0.12
          : 0;

      // Mode penalty pulls the progression gently toward the requested mood archetype
      const modePenalty = (1 - candidate.modeScore) * (options.mode === 'auto-flow' ? 0.55 : 0.72);

      // Directional flow curve preference
      let trajectoryPenalty = 0;
      if (options.mode === 'energetic' && candidate.profile.energy < current.profile.energy - 0.18) {
        trajectoryPenalty = 0.14;
      } else if (options.mode === 'chill' && candidate.profile.energy > current.profile.energy + 0.18) {
        trajectoryPenalty = 0.14;
      }

      const cost =
        (bpmDelta / 50) * 0.45 +
        energyDelta * 0.4 +
        modePenalty +
        sameArtistPenalty +
        sameAlbumPenalty +
        trajectoryPenalty;

      if (cost < bestCost) {
        bestCost = cost;
        bestNext = candidate;
      }
    }

    if (!bestNext) break;
    chosen.push(bestNext.track);
    remaining.delete(bestNext.track.id);
    current = bestNext;
  }

  return chosen;
}

export function computeSmartCrossfadeSec(
  currentTrack: Track | null | undefined,
  nextTrack: Track | null | undefined,
  options: {
    dsp: Pick<DspSettings, 'pureMode' | 'crossfadeSec' | 'smartCrossfadeEnabled'>;
    librarySettings: Pick<
      LibrarySettings,
      'autoMixEnabled' | 'autoMixAutoDuration' | 'playAlbumsStraightThrough'
    >;
  }
): number {
  // Strict Pure Bit-Perfect invariant: never alter samples or overlap when Pure Mode is active
  if (options.dsp.pureMode) return 0;
  if (!currentTrack || !nextTrack || currentTrack.id === nextTrack.id) return 0;

  // Respect album continuity if same album sequential playback is requested
  const sameAlbum =
    Boolean(currentTrack.album) &&
    Boolean(nextTrack.album) &&
    currentTrack.album.trim().toLowerCase() === nextTrack.album.trim().toLowerCase() &&
    Math.abs((nextTrack.trackNumber || 0) - (currentTrack.trackNumber || 0)) === 1;
  if (sameAlbum && options.librarySettings.playAlbumsStraightThrough !== false) {
    return 0;
  }

  const shorterDuration = Math.min(
    Number.isFinite(currentTrack.durationSec) ? currentTrack.durationSec : 0,
    Number.isFinite(nextTrack.durationSec) ? nextTrack.durationSec : 0
  );
  // Protect jingles, interludes, and tiny clips from overlapping themselves away
  if (shorterDuration <= 18) return 0;

  const maxSafeSec = Math.min(7.5, Math.max(0, shorterDuration * 0.25));
  const smartActive =
    Boolean(options.dsp.smartCrossfadeEnabled) || Boolean(options.librarySettings.autoMixEnabled);
  const manualCrossfade = Math.max(0, Number(options.dsp.crossfadeSec) || 0);

  if (!smartActive) {
    if (manualCrossfade <= 0) return 0;
    return Math.round(Math.min(manualCrossfade, maxSafeSec) * 10) / 10;
  }

  const curProfile = estimateTrackBpmAndEnergy(currentTrack);
  const nextProfile = estimateTrackBpmAndEnergy(nextTrack);
  const bpmDelta = getBpmAffinity(curProfile.bpm, nextProfile.bpm);
  const energyDelta = Math.abs(curProfile.energy - nextProfile.energy);

  // Beat-aligned smart overlap: smooth wide blend when BPM & energy are compatible, tighter fade on stark shifts
  let smartSec = 4.2;
  if (bpmDelta <= 8 && energyDelta <= 0.22) {
    smartSec = 6.2;
  } else if (bpmDelta <= 16) {
    smartSec = 4.8;
  } else if (bpmDelta >= 32) {
    smartSec = 2.6;
  } else {
    smartSec = 3.6;
  }

  if (options.librarySettings.autoMixAutoDuration === false && manualCrossfade > 0) {
    smartSec = manualCrossfade;
  } else if (manualCrossfade > 0) {
    smartSec = smartSec * 0.6 + manualCrossfade * 0.4;
  }

  const clamped = Math.max(2.0, Math.min(maxSafeSec, smartSec));
  return Math.round(Math.min(clamped, maxSafeSec) * 10) / 10;
}

function cleanDisplayLyricLine(raw: string): string | null {
  const cleaned = raw
    .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
    .replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) return null;
  if (/^\[(ti|ar|al|au|by|offset|length|re|ve):/i.test(cleaned)) return null;
  if (/^[•·.\-_*~\s♪♫]+$/.test(cleaned)) return null;
  return cleaned;
}

export function extractActiveLyricLine(
  track: Pick<Track, 'lrcLyrics' | 'lyricsOffsetMs'> & { plainLyrics?: string } | null | undefined,
  currentTimeSec: number
): string | null {
  if (!track) return null;

  if (track.lrcLyrics && track.lrcLyrics.trim()) {
    const parsed = parseLrc(track.lrcLyrics, track.lyricsOffsetMs ?? 0);
    if (parsed.length > 0) {
      const idx = getActiveLyricIndex(parsed, Math.max(0, currentTimeSec));
      if (idx < 0 || idx >= parsed.length) return null;
      return cleanDisplayLyricLine(parsed[idx].text);
    }
  }

  // Fallback for plain / unsynced lyrics when no synced timestamps exist
  const untimedSource = track.plainLyrics?.trim() || track.lrcLyrics?.trim() || '';
  if (!untimedSource) return null;
  for (const line of untimedSource.split(/\r?\n/)) {
    const cleaned = cleanDisplayLyricLine(line);
    if (cleaned) return cleaned;
  }
  return null;
}
