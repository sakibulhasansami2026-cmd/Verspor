import type {
  AnalogWarmthMode,
  AudioCodec,
  BpmBandFilter,
  CodecFilter,
  CueChapter,
  DacDeviceProfile,
  DspSettings,
  FolderAudioPreset,
  FolderNode,
  LyricLine,
  LyricWordToken,
  LyricsAnimationStyle,
  MsebSettings,
  NestedFolderNode,
  OtherAppAudioMode,
  OutputAudioProfile,
  PlayHistoryEntry,
  PlayerLayout,
  RepeatMode,
  ResamplerQuality,
  ReverbPreset,
  SmartDailyMix,
  SortField,
  Track,
} from './types';

export function resolveOtherAppAudioMode(settings?: {
  otherAppAudioMode?: OtherAppAudioMode;
  ignoreAudioFocus?: boolean;
}): OtherAppAudioMode {
  if (
    settings?.otherAppAudioMode === 'pause' ||
    settings?.otherAppAudioMode === 'duck' ||
    settings?.otherAppAudioMode === 'ignore'
  ) {
    return settings.otherAppAudioMode;
  }
  return settings?.ignoreAudioFocus === false ? 'pause' : 'ignore';
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatSampleRate(hz: number): string {
  if (hz >= 1000000) {
    return `${(hz / 1000000).toFixed(2)} MHz`;
  }
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

export function formatTrackSpec(track: Track): string {
  const bits = track.codec === 'DSD' ? '1-bit' : `${track.bitDepth}bit`;
  const rate = formatSampleRate(track.sampleRateHz);
  const kbps = `${track.bitrateKbps.toLocaleString('en-US')} kbps`;
  return `${track.codec} · ${bits} · ${rate} · ${kbps}`;
}

export function formatOutputRoute(track: Track, dac: DacDeviceProfile, dsp: DspSettings): string {
  const bits = track.codec === 'DSD' ? '1-bit' : `${track.bitDepth}bit`;
  const targetRate =
    dac.bitPerfectEnabled && dac.sampleRateAutoSwitch
      ? Math.min(track.sampleRateHz, dac.maxSampleRateHz)
      : Math.min(48000, dac.maxSampleRateHz);
  const modeLabel =
    dac.bitPerfectEnabled && dsp.pureMode
      ? dac.usbExclusiveMode
        ? 'USB Exclusive Bit-Perfect'
        : 'Bit-Perfect'
      : dac.bitPerfectEnabled
      ? 'DAC + DSP'
      : '48kHz Mixer';

  let rateStr = formatSampleRate(targetRate);
  if (track.codec === 'DSD') {
    if (dac.dsdMode === 'native' && dac.supportsNativeDsd) {
      rateStr = 'Native DSD';
    } else if (dac.dsdMode === 'dop' && dac.supportsDsdDop) {
      rateStr = 'DoP';
    } else {
      rateStr = 'DSD→PCM';
    }
  }
  return `${track.codec} ${bits} / ${rateStr} → ${dac.name} (${modeLabel})`;
}

export function isFolderExcluded(folderPath: string, excludedFolders: string[]): boolean {
  const normalized = folderPath.toLowerCase();
  return excludedFolders.some((ex) => {
    const exNorm = ex.toLowerCase().trim();
    return exNorm.length > 0 && (normalized === exNorm || normalized.startsWith(`${exNorm}/`));
  });
}

export function isFolderIncluded(folderPath: string, includedFolders: string[]): boolean {
  if (!includedFolders || includedFolders.length === 0) return true;
  const normalized = folderPath.toLowerCase();
  return includedFolders.some((inc) => {
    const incNorm = inc.toLowerCase().trim();
    return incNorm.length > 0 && (normalized === incNorm || normalized.startsWith(`${incNorm}/`));
  });
}

export function filterActiveLibrary(
  tracks: Track[],
  excludedFolders: string[],
  includedFolders: string[] = []
): Track[] {
  return tracks.filter(
    (t) =>
      !isFolderExcluded(t.folderPath, excludedFolders) &&
      isFolderIncluded(t.folderPath, includedFolders)
  );
}

export function isHiResTrack(track: Track): boolean {
  if (track.codec === 'DSD') return true;
  return track.bitDepth >= 24 || track.sampleRateHz > 48000;
}

export function resolveTrackBpm(track: Track): number | null {
  if (typeof track.bpm === 'number' && Number.isFinite(track.bpm) && track.bpm > 0) {
    return Math.round(track.bpm);
  }
  if (
    track.synthProfile &&
    Number.isFinite(track.synthProfile.tempoBpm) &&
    track.synthProfile.tempoBpm > 0
  ) {
    return Math.round(track.synthProfile.tempoBpm);
  }
  return null;
}

export function filterTracksByBpmBand(tracks: Track[], band: BpmBandFilter): Track[] {
  if (band === 'all') return tracks;
  return tracks.filter((t) => {
    const bpm = resolveTrackBpm(t);
    if (bpm === null) return false;
    if (band === 'chill') return bpm < 95;
    if (band === 'groove') return bpm >= 95 && bpm < 125;
    return bpm >= 125;
  });
}

export function searchTracks(
  tracks: Track[],
  query: string,
  codecFilter: CodecFilter = 'all',
  sortBy: SortField = 'title'
): Track[] {
  const q = query.trim().toLowerCase();
  const filtered = tracks.filter((t) => {
    if (codecFilter === 'flac' && t.codec !== 'FLAC') return false;
    if (codecFilter === 'hires' && !isHiResTrack(t)) return false;
    if (codecFilter === 'dsd' && t.codec !== 'DSD') return false;
    if (codecFilter === 'mp3' && t.codec !== 'MP3') return false;
    if (codecFilter === 'opus' && t.codec !== 'OPUS') return false;
    if (codecFilter === 'aac' && t.codec !== 'AAC') return false;
    if (codecFilter === 'alac' && t.codec !== 'ALAC') return false;
    if (codecFilter === 'wav' && t.codec !== 'WAV') return false;

    if (!q) return true;
    const haystack = `${t.title} ${t.artist} ${t.album} ${t.genre} ${t.codec} ${t.folderPath} ${t.fileName}`.toLowerCase();
    return q.split(/\s+/).every((token) => haystack.includes(token));
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === 'title') return a.title.localeCompare(b.title);
    if (sortBy === 'artist') return a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title);
    if (sortBy === 'sampleRate') return b.sampleRateHz - a.sampleRateHz || b.bitDepth - a.bitDepth;
    return b.addedAt - a.addedAt || b.year - a.year || a.title.localeCompare(b.title);
  });
}

export function buildFolderTree(tracks: Track[]): FolderNode[] {
  const map = new Map<string, FolderNode>();

  for (const track of tracks) {
    const existing = map.get(track.folderPath);
    if (existing) {
      existing.trackCount += 1;
    } else {
      const segments = track.folderPath.split('/').filter(Boolean);
      map.set(track.folderPath, {
        path: track.folderPath,
        name: segments[segments.length - 1] || track.folderPath,
        storageRoot: track.storageRoot,
        trackCount: 1,
        subfolders: [],
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Builds a true multi-level hierarchical directory tree so navigating
 * /Internal Storage -> Music -> BD Band -> Aftermath drills down cleanly.
 */
export function buildNestedFolderTree(tracks: Track[]): NestedFolderNode {
  const root: NestedFolderNode = {
    path: '/',
    name: 'All Storage',
    parentPath: null,
    depth: 0,
    storageRoot: 'Internal Storage',
    directTracks: [],
    subfolders: [],
    totalTrackCount: 0,
  };

  const nodeMap = new Map<string, NestedFolderNode>();
  nodeMap.set('/', root);

  for (const track of tracks) {
    const segments = track.folderPath.split('/').filter(Boolean);
    let current = root;
    let builtPath = '';

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      builtPath += `/${seg}`;
      let child = nodeMap.get(builtPath);
      if (!child) {
        child = {
          path: builtPath,
          name: seg,
          parentPath: current.path,
          depth: i + 1,
          storageRoot: track.storageRoot,
          directTracks: [],
          subfolders: [],
          totalTrackCount: 0,
        };
        nodeMap.set(builtPath, child);
        current.subfolders.push(child);
      }
      current = child;
    }

    current.directTracks.push(track);
  }

  const sortAndCount = (node: NestedFolderNode): number => {
    node.directTracks.sort(
      (a, b) => a.trackNumber - b.trackNumber || a.fileName.localeCompare(b.fileName)
    );
    node.subfolders.sort((a, b) => a.name.localeCompare(b.name));
    let sum = node.directTracks.length;
    for (const sub of node.subfolders) {
      sum += sortAndCount(sub);
    }
    node.totalTrackCount = sum;
    return sum;
  };

  sortAndCount(root);
  return root;
}

export function getFolderNodeAtPath(root: NestedFolderNode, targetPath: string): NestedFolderNode {
  if (!targetPath || targetPath === '/') return root;
  const normalized = targetPath.replace(/\/+$/, '') || '/';
  const queue: NestedFolderNode[] = [root];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.path === normalized) return cur;
    queue.push(...cur.subfolders);
  }
  return root;
}

export function getBreadcrumbsForPath(targetPath: string): { path: string; name: string }[] {
  const crumbs = [{ path: '/', name: 'All Storage' }];
  if (!targetPath || targetPath === '/') return crumbs;
  const segments = targetPath.split('/').filter(Boolean);
  let acc = '';
  for (const seg of segments) {
    acc += `/${seg}`;
    crumbs.push({ path: acc, name: seg });
  }
  return crumbs;
}

export function collectSubtreeTracks(node: NestedFolderNode): Track[] {
  const all: Track[] = [...node.directTracks];
  for (const sub of node.subfolders) {
    all.push(...collectSubtreeTracks(sub));
  }
  return all;
}

export function getOrderedLeafFolders(root: NestedFolderNode): {
  folderPath: string;
  folderName: string;
  tracks: Track[];
}[] {
  const result: { folderPath: string; folderName: string; tracks: Track[] }[] = [];
  const visit = (node: NestedFolderNode) => {
    if (node.directTracks.length > 0) {
      result.push({
        folderPath: node.path,
        folderName: node.name,
        tracks: [...node.directTracks],
      });
    }
    for (const sub of node.subfolders) {
      visit(sub);
    }
  };
  visit(root);
  return result;
}

export function getNextSequentialFolderTracks(
  root: NestedFolderNode,
  currentFolderPath: string
): { folderPath: string; folderName: string; tracks: Track[] } | null {
  const ordered = getOrderedLeafFolders(root);
  if (ordered.length === 0) return null;
  const idx = ordered.findIndex((f) => f.folderPath === currentFolderPath);
  if (idx === -1) return ordered[0];
  if (idx + 1 < ordered.length) return ordered[idx + 1];
  return ordered[0];
}

export function isSingleFolderQueue(queue: Track[]): string | null {
  if (queue.length === 0) return null;
  const firstFolder = (queue[0].folderPath || '').trim();
  if (!firstFolder) return null;
  for (let i = 1; i < queue.length; i++) {
    if ((queue[i].folderPath || '').trim() !== firstFolder) {
      return null;
    }
  }
  return firstFolder;
}

/**
 * Builds a sequential multi-folder playback queue starting with currentQueue
 * and followed by the next leaf folders in tree order (wrapping around once).
 * Used to hand Android native foreground playback a seamless cross-folder queue
 * so advancing to the next folder works even with screen off or app swiped away.
 */
export function buildOrderedFolderPlaybackQueue(
  root: NestedFolderNode,
  currentFolderPath: string,
  currentQueue: Track[],
  maxTracks = 500
): Track[] {
  const result: Track[] = [];
  const seen = new Set<string>();
  const pushTrack = (t: Track) => {
    if (seen.has(t.id) || result.length >= maxTracks) return;
    seen.add(t.id);
    result.push(t);
  };

  for (const t of currentQueue) {
    pushTrack(t);
  }

  const ordered = getOrderedLeafFolders(root);
  if (ordered.length <= 1) return result;

  const idx = ordered.findIndex((f) => f.folderPath === currentFolderPath);
  const startOffset = idx >= 0 ? idx + 1 : 0;
  for (let step = 0; step < ordered.length; step++) {
    const folder = ordered[(startOffset + step) % ordered.length];
    if (folder.folderPath === currentFolderPath) continue;
    for (const t of folder.tracks) {
      pushTrack(t);
      if (result.length >= maxTracks) return result;
    }
  }
  return result;
}

export type PlaybackAdvanceResult =
  | { action: 'stop' }
  | { action: 'restart' }
  | { action: 'play'; track: Track }
  | { action: 'switch-folder'; folderPath: string; folderName: string; tracks: Track[]; track: Track };

export function resolveNextPlaybackAction(params: {
  queue: Track[];
  currentTrack: Track;
  repeatMode: RepeatMode;
  shuffle: boolean;
  folderRoot: NestedFolderNode;
}): PlaybackAdvanceResult {
  const { queue, currentTrack, repeatMode, shuffle, folderRoot } = params;

  if (repeatMode === 'one') {
    return { action: 'restart' };
  }

  if (repeatMode === 'once') {
    return { action: 'stop' };
  }

  if (queue.length === 0) return { action: 'stop' };

  if (shuffle && queue.length > 1) {
    const others = queue.filter((t) => t.id !== currentTrack.id);
    return { action: 'play', track: others[Math.floor(Math.random() * others.length)] };
  }

  const idx = queue.findIndex((t) => t.id === currentTrack.id);
  if (idx >= 0 && idx < queue.length - 1) {
    return { action: 'play', track: queue[idx + 1] };
  }

  const shouldAdvanceFolder =
    repeatMode === 'folder' || (repeatMode === 'all' && isSingleFolderQueue(queue) !== null);

  if (shouldAdvanceFolder) {
    const nextFolder = getNextSequentialFolderTracks(folderRoot, currentTrack.folderPath);
    if (nextFolder && nextFolder.tracks.length > 0 && nextFolder.folderPath !== currentTrack.folderPath) {
      return {
        action: 'switch-folder',
        folderPath: nextFolder.folderPath,
        folderName: nextFolder.folderName,
        tracks: nextFolder.tracks,
        track: nextFolder.tracks[0],
      };
    }
    return { action: 'play', track: queue[0] };
  }

  if (repeatMode === 'all') {
    return { action: 'play', track: queue[0] };
  }

  return { action: 'stop' };
}

// 100-Step HiBy-style UAC2 Hardware Volume Math
export function clampVolumeStep(step: number): number {
  return Math.max(0, Math.min(100, Math.round(step)));
}

export function volumeStepToDb(
  step: number,
  dac: Pick<DacDeviceProfile, 'minDb' | 'maxDb' | 'maxVolumeBoostDb'>
): number {
  const clampedStep = clampVolumeStep(step);
  const topDb = dac.maxDb + (dac.maxVolumeBoostDb || 0);
  const span = topDb - dac.minDb;
  const raw = dac.minDb + (clampedStep / 100) * span;
  return Math.round(raw * 10) / 10;
}

export function dbToVolumeStep(
  db: number,
  dac: Pick<DacDeviceProfile, 'minDb' | 'maxDb' | 'maxVolumeBoostDb'>
): number {
  const topDb = dac.maxDb + (dac.maxVolumeBoostDb || 0);
  const span = topDb - dac.minDb;
  if (span <= 0) return 50;
  return clampVolumeStep(((db - dac.minDb) / span) * 100);
}

export function clampDacVolumeDb(
  db: number,
  dac: Pick<DacDeviceProfile, 'minDb' | 'maxDb' | 'resDb' | 'maxVolumeBoostDb'>
): number {
  const topDb = dac.maxDb + (dac.maxVolumeBoostDb || 0);
  const clamped = Math.min(topDb, Math.max(dac.minDb, db));
  const step = dac.resDb > 0 ? dac.resDb : 0.5;
  return Math.round(Math.round(clamped / step) * step * 10) / 10;
}

export function stepDacVolume100(
  dac: DacDeviceProfile,
  deltaSteps: number
): { volumeStep: number; currentDb: number } {
  const nextStep = clampVolumeStep(dac.volumeStep + deltaSteps);
  return {
    volumeStep: nextStep,
    currentDb: volumeStepToDb(nextStep, dac),
  };
}

export function dbToLinearGain(db: number): number {
  if (db <= -60) return 0;
  return Math.pow(10, db / 20);
}

export interface MsebBiquadBand {
  freqHz: number;
  gainDb: number;
  q: number;
  type: 'lowshelf' | 'peaking' | 'highshelf';
}

export function computeMsebFilters(mseb: MsebSettings): MsebBiquadBand[] {
  if (!mseb.enabled) return [];
  const temp = mseb.overallTemp ?? 0;
  const bassTexture = mseb.bassTexture ?? 0;
  const femaleOvertones = mseb.femaleOvertones ?? 0;
  const sibilanceLf = mseb.sibilanceLf ?? 0;

  return [
    // Overall Temperature tilt (low warm weight vs upper-mid/treble brightness)
    { freqHz: 260, gainDb: Math.round(temp * 0.6 * 100) / 100, q: 0.65, type: 'lowshelf' },
    { freqHz: 4200, gainDb: Math.round(-temp * 0.6 * 100) / 100, q: 0.65, type: 'highshelf' },
    // 8 core MageSound tonal bands scaled for unmistakable audiophile responsiveness
    { freqHz: 55, gainDb: Math.round(mseb.bass * 1.1 * 100) / 100, q: 0.7, type: 'lowshelf' },
    { freqHz: 115, gainDb: Math.round(bassTexture * 0.9 * 100) / 100, q: 0.95, type: 'peaking' },
    { freqHz: 240, gainDb: Math.round(mseb.warmth * 0.85 * 100) / 100, q: 1.0, type: 'peaking' },
    { freqHz: 1450, gainDb: Math.round(mseb.vocal * 0.95 * 100) / 100, q: 1.1, type: 'peaking' },
    { freqHz: 3400, gainDb: Math.round(femaleOvertones * 0.9 * 100) / 100, q: 1.2, type: 'peaking' },
    { freqHz: 5200, gainDb: Math.round(sibilanceLf * 0.85 * 100) / 100, q: 1.9, type: 'peaking' },
    { freqHz: 7800, gainDb: Math.round(mseb.sibilance * 0.9 * 100) / 100, q: 2.1, type: 'peaking' },
    { freqHz: 13000, gainDb: Math.round(mseb.air * 1.1 * 100) / 100, q: 0.7, type: 'highshelf' },
  ];
}

function biquadMagSqAt(
  type: 'lowshelf' | 'highshelf' | 'peaking' | 'highpass' | 'lowpass' | 'notch' | 'bandpass',
  freqHz: number,
  q: number,
  gainDb: number,
  omega: number,
  sampleRateHz: number
): number {
  if (Math.abs(gainDb) < 0.02 && (type === 'peaking' || type === 'lowshelf' || type === 'highshelf')) {
    return 1;
  }
  const f = Math.max(10, Math.min(sampleRateHz * 0.48, freqHz));
  const safeQ = Math.max(0.25, Math.min(12, q));
  const w0 = (2 * Math.PI * f) / sampleRateHz;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * safeQ);
  const A = Math.pow(10, gainDb / 40);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (type === 'peaking') {
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  } else if (type === 'lowshelf') {
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha;
  } else if (type === 'highshelf') {
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
    a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;
  } else {
    return 1;
  }

  const invA0 = 1 / (Math.abs(a0) > 1e-12 ? a0 : 1);
  const nb0 = b0 * invA0;
  const nb1 = b1 * invA0;
  const nb2 = b2 * invA0;
  const na1 = a1 * invA0;
  const na2 = a2 * invA0;

  const cosW = Math.cos(omega);
  const cos2W = Math.cos(2 * omega);
  const num = nb0 * nb0 + nb1 * nb1 + nb2 * nb2 + 2 * (nb0 * nb1 + nb1 * nb2) * cosW + 2 * nb0 * nb2 * cos2W;
  const den = 1 + na1 * na1 + na2 * na2 + 2 * (na1 + na1 * na2) * cosW + 2 * na2 * cos2W;
  return den > 1e-12 ? Math.max(0, num / den) : 1;
}

/**
 * Evaluates the exact worst-case positive frequency-response peak (in dB) across
 * 24 Hz..18 kHz for the full cascaded DSP filter chain (GEQ/PEQ + MSEB + Bass + Loudness).
 * Matches VesperPcmDspEngine.kt's surgical Q=2.15 peaking graphic EQ curve.
 */
export function computeAnalogWarmthSample(
  x: number,
  mode: AnalogWarmthMode
): number {
  if (mode === 'off') return x;
  if (mode === 'tube') {
    // Unity small-signal slope (0 dB gain jump) + zero DC offset warm triode rounding
    const t = Math.tanh(x * 1.65) / 1.65;
    return Math.max(-1, Math.min(1, 0.45 * x + 0.55 * t));
  }
  // Magnetic tape: exact unity small-signal slope (0 dB gain jump) + smooth soft compression
  const t = Math.tanh(x * 1.35) / 1.35;
  return Math.max(-1, Math.min(1, 0.5 * x + 0.5 * t));
}

export function computeAnalogWarmthShelfGains(mode: AnalogWarmthMode): {
  lowDb: number;
  highDb: number;
} {
  if (mode === 'tube') return { lowDb: 1.2, highDb: -1.0 };
  if (mode === 'tape') return { lowDb: 0.9, highDb: -2.0 };
  return { lowDb: 0, highDb: 0 };
}

export function computeDspExtraHeadroomDb(dsp: DspSettings): number {
  let extraCutDb = 0;
  if (!dsp.monoMode) {
    const effVirt = Math.max(
      dsp.virtualizerPct ?? 0,
      dsp.mseb.enabled ? Math.round((dsp.mseb.soundstage ?? 0) * 0.65) : 0
    );
    if (effVirt > 0.5) {
      const sideBoost = 1 + (Math.min(100, effVirt) / 100) * 0.45;
      extraCutDb += 20 * Math.log10(sideBoost) * 0.6;
    }
  }
  if (dsp.reverbPreset && dsp.reverbPreset !== 'off' && (dsp.reverbWetPct ?? 0) > 0.5) {
    extraCutDb += (Math.min(60, dsp.reverbWetPct) / 60) * 1.5;
  }
  return Math.round(extraCutDb * 10) / 10;
}

export function computeCascadedEqPeakDb(dsp: DspSettings, sampleRateHz = 48000): number {
  const sr = Math.max(8000, Number.isFinite(sampleRateHz) ? sampleRateHz : 48000);
  const filters: Array<{
    type: 'lowshelf' | 'highshelf' | 'peaking';
    freqHz: number;
    q: number;
    gainDb: number;
  }> = [];

  if (dsp.eqEnabled) {
    if (dsp.eqMode === 'graphic') {
      const freqs = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
      for (let i = 0; i < freqs.length; i++) {
        const g = dsp.bandGains[i] ?? 0;
        if (Math.abs(g) < 0.05) continue;
        const type = i === 0 ? 'lowshelf' : i === freqs.length - 1 ? 'highshelf' : 'peaking';
        filters.push({
          type,
          freqHz: freqs[i],
          q: type === 'peaking' ? 2.15 : 0.71,
          gainDb: g,
        });
      }
    } else {
      for (const band of dsp.parametricBands) {
        if (!band.enabled || Math.abs(band.gainDb) < 0.05) continue;
        if (band.type === 'lowshelf' || band.type === 'highshelf' || band.type === 'peaking') {
          filters.push({
            type: band.type,
            freqHz: band.freqHz,
            q: band.type === 'peaking' ? band.q : Math.min(0.75, band.q),
            gainDb: band.gainDb,
          });
        }
      }
    }
  }

  if (dsp.mseb.enabled) {
    for (const f of computeMsebFilters(dsp.mseb)) {
      if (Math.abs(f.gainDb) < 0.05) continue;
      filters.push({
        type: f.type,
        freqHz: f.freqHz,
        q: f.type === 'peaking' ? f.q : Math.min(0.75, f.q),
        gainDb: f.gainDb,
      });
    }
  }

  if (dsp.bassBoostDb > 0.05) {
    filters.push({ type: 'lowshelf', freqHz: 85, q: 0.71, gainDb: dsp.bassBoostDb });
  }
  if (dsp.loudnessEnabled) {
    filters.push({ type: 'lowshelf', freqHz: 65, q: 0.71, gainDb: 3.2 });
    filters.push({ type: 'highshelf', freqHz: 12000, q: 0.71, gainDb: 2.2 });
  }

  const warmthShelves = computeAnalogWarmthShelfGains(dsp.analogWarmthMode ?? 'off');
  if (Math.abs(warmthShelves.lowDb) >= 0.05) {
    filters.push({ type: 'lowshelf', freqHz: 140, q: 0.71, gainDb: warmthShelves.lowDb });
  }
  if (Math.abs(warmthShelves.highDb) >= 0.05) {
    filters.push({ type: 'highshelf', freqHz: 11500, q: 0.71, gainDb: warmthShelves.highDb });
  }

  if (filters.length === 0) return 0;

  let maxPeakDb = 0;
  for (let step = 0; step <= 48; step++) {
    const freq = 24 * Math.pow(750, step / 48);
    if (freq >= sr * 0.48) break;
    const omega = (2 * Math.PI * freq) / sr;
    let magSq = 1;
    for (const f of filters) {
      magSq *= biquadMagSqAt(f.type, f.freqHz, f.q, f.gainDb, omega, sr);
    }
    const db = 10 * Math.log10(Math.max(1e-9, magSq));
    if (db > maxPeakDb) maxPeakDb = db;
  }

  return Math.round(maxPeakDb * 100) / 100;
}

export function computeAutoPreampDb(dsp: DspSettings): number {
  const peakDb = computeCascadedEqPeakDb(dsp);
  const extraCutDb = computeDspExtraHeadroomDb(dsp);
  const totalPositiveDb = peakDb + extraCutDb;
  if (totalPositiveDb <= 0.1) return 0;
  // Strictly negative mastering headroom (-0.6 dBFS ceiling) so EQ, MSEB, warmth, and spatial never clip
  return Math.max(-24, -Math.round((totalPositiveDb + 0.6) * 10) / 10);
}

/**
 * Computes true cumulative anti-clipping headroom across overlapping EQ, Bass Boost,
 * Loudness, Analog Warmth, Spatial, Reverb, and MSEB filters so boosts stay clean and clip-free.
 */
export function computeCumulativeHeadroomDb(dsp: DspSettings): number {
  const peakDb = computeCascadedEqPeakDb(dsp);
  const extraCutDb = computeDspExtraHeadroomDb(dsp);
  const totalPositiveDb = peakDb + extraCutDb;
  if (totalPositiveDb <= 0.1) return 0;
  return Math.max(-24, -Math.round((totalPositiveDb + 0.6) * 10) / 10);
}

export interface EffectiveDspChain {
  eqActive: boolean;
  eqMode: 'graphic' | 'parametric';
  effectiveBandGains: number[];
  effectiveBassBoostDb: number;
  effectiveBalance: number;
  effectiveCrossfadeSec: number;
  effectiveReplayGainDb: number;
  effectivePreampDb: number;
  effectiveCrossfeedPct: number;
  effectiveVirtualizerPct: number;
  effectivePitchSemitones: number;
  effectiveReverbPreset: ReverbPreset;
  effectiveReverbWetPct: number;
  effectiveAnalogWarmthMode: AnalogWarmthMode;
  vocalRemoverEnabled: boolean;
  loudnessEnabled: boolean;
  limiterEnabled: boolean;
  msebFilters: MsebBiquadBand[];
  channelSwap: boolean;
  monoMode: boolean;
  nightListeningEnabled: boolean;
  pcmDitherMode: 'off' | 'tpdf';
  effectiveGainStageDb: number;
  effectiveDigitalFilter: DacDeviceProfile['digitalFilter'];
  effectiveResamplerQuality: ResamplerQuality;
  isBitPerfectPath: boolean;
}

export function shouldAutoExitPureMode(patch: Partial<DspSettings>): boolean {
  if (patch.pureMode !== undefined) return false;
  if (typeof patch.playbackSpeed === 'number' && Math.abs(patch.playbackSpeed - 1) > 0.01) {
    return true;
  }
  if (patch.eqEnabled === true) return true;
  if (patch.mseb?.enabled === true) return true;
  if (typeof patch.preampDb === 'number' && Math.abs(patch.preampDb) > 0.05) return true;
  if (typeof patch.bassBoostDb === 'number' && patch.bassBoostDb > 0.05) return true;
  if (typeof patch.crossfeedPct === 'number' && patch.crossfeedPct > 0.5) return true;
  if (typeof patch.virtualizerPct === 'number' && patch.virtualizerPct > 0.5) return true;
  if (typeof patch.balance === 'number' && Math.abs(patch.balance) > 0.02) return true;
  if (patch.replayGainMode === 'track' || patch.replayGainMode === 'album') return true;
  if (patch.analogWarmthMode === 'tube' || patch.analogWarmthMode === 'tape') return true;
  if (patch.reverbPreset && patch.reverbPreset !== 'off') return true;
  if (typeof patch.reverbWetPct === 'number' && patch.reverbWetPct > 0.5) return true;
  if (typeof patch.pitchSemitones === 'number' && Math.abs(patch.pitchSemitones) > 0.05) return true;
  if (patch.loudnessEnabled === true) return true;
  if (patch.monoMode === true) return true;
  if (patch.channelSwap === true) return true;
  if (patch.vocalRemoverEnabled === true) return true;
  if (patch.nightListeningEnabled === true) return true;
  if (patch.pcmDitherMode === 'tpdf') return true;
  if (patch.equalizerEngine === 'system') return true;
  if (patch.smartCrossfadeEnabled === true) return true;
  return false;
}

export function computeDacGainStageDb(
  dac: Pick<DacDeviceProfile, 'gainMode' | 'maxVolumeBoostDb'>,
  isBitPerfectPath: boolean
): number {
  if (isBitPerfectPath) return 0;
  const stageDb = dac.gainMode === 'high' ? 2.5 : 0;
  const boostDb = Math.max(
    0,
    Math.min(6, Number.isFinite(dac.maxVolumeBoostDb) ? dac.maxVolumeBoostDb : 0)
  );
  return Math.min(6, stageDb + boostDb);
}

export function resolveEffectiveDsp(
  track: Track | null,
  dsp: DspSettings,
  dac: DacDeviceProfile
): EffectiveDspChain {
  // Always bypass all software DSP (EQ, ReplayGain, AutoPreamp, Limiter, Warmth, Reverb, Dither)
  // whenever Pure Mode is enabled, even on phone speaker, 3.5mm, or Bluetooth outputs.
  const isBitPerfectPath = Boolean(dsp.pureMode);
  if (isBitPerfectPath) {
    return {
      eqActive: false,
      eqMode: dsp.eqMode,
      effectiveBandGains: new Array(10).fill(0),
      effectiveBassBoostDb: 0,
      effectiveBalance: 0,
      effectiveCrossfadeSec: 0,
      effectiveReplayGainDb: 0,
      effectivePreampDb: 0,
      effectiveCrossfeedPct: 0,
      effectiveVirtualizerPct: 0,
      effectivePitchSemitones: 0,
      effectiveReverbPreset: 'off',
      effectiveReverbWetPct: 0,
      effectiveAnalogWarmthMode: 'off',
      vocalRemoverEnabled: false,
      loudnessEnabled: false,
      limiterEnabled: false,
      msebFilters: [],
      channelSwap: false,
      monoMode: false,
      nightListeningEnabled: false,
      pcmDitherMode: 'off',
      effectiveGainStageDb: 0,
      effectiveDigitalFilter: dac.digitalFilter ?? 'fast-linear',
      effectiveResamplerQuality: dsp.resamplerQuality ?? 'sox-high',
      isBitPerfectPath: true,
    };
  }

  let rgDb = 0;
  if (track && dsp.replayGainMode === 'track') {
    rgDb = track.replayGainTrackDb;
  } else if (track && dsp.replayGainMode === 'album') {
    rgDb = track.replayGainAlbumDb;
  }

  const effectiveGainStageDb = computeDacGainStageDb(dac, false);
  const effectiveDigitalFilter: DacDeviceProfile['digitalFilter'] =
    dac.digitalFilter ?? 'fast-linear';
  const effectiveResamplerQuality: ResamplerQuality = dsp.resamplerQuality ?? 'sox-high';

  const isPhoneEqOnly = (dsp.equalizerEngine ?? 'studio') === 'system' && !dsp.eqEnabled;
  if (isPhoneEqOnly) {
    return {
      eqActive: false,
      eqMode: dsp.eqMode,
      effectiveBandGains: new Array(10).fill(0),
      effectiveBassBoostDb: 0,
      effectiveBalance: dsp.balance,
      effectiveCrossfadeSec: dsp.crossfadeSec,
      effectiveReplayGainDb: rgDb,
      effectivePreampDb: dsp.preampDb,
      effectiveCrossfeedPct: 0,
      effectiveVirtualizerPct: 0,
      effectivePitchSemitones: 0,
      effectiveReverbPreset: 'off',
      effectiveReverbWetPct: 0,
      effectiveAnalogWarmthMode: 'off',
      vocalRemoverEnabled: Boolean(dsp.vocalRemoverEnabled),
      loudnessEnabled: false,
      limiterEnabled: dsp.limiterEnabled,
      msebFilters: [],
      channelSwap: dsp.channelSwap,
      monoMode: dsp.monoMode,
      nightListeningEnabled: Boolean(dsp.nightListeningEnabled),
      pcmDitherMode: dsp.pcmDitherMode === 'tpdf' ? 'tpdf' : 'off',
      effectiveGainStageDb,
      effectiveDigitalFilter,
      effectiveResamplerQuality,
      isBitPerfectPath: false,
    };
  }

  const effectivePreamp = dsp.autoPreamp
    ? Math.min(dsp.preampDb, computeAutoPreampDb(dsp))
    : dsp.preampDb;
  const rawPitch = Number.isFinite(dsp.pitchSemitones) ? dsp.pitchSemitones : 0;
  const effectivePitchSemitones = Math.max(-12, Math.min(12, Math.round(rawPitch * 2) / 2));
  const rawReverbPreset: ReverbPreset = dsp.reverbPreset ?? 'off';
  const rawWet = Number.isFinite(dsp.reverbWetPct) ? dsp.reverbWetPct : 0;
  const effectiveReverbWetPct =
    rawReverbPreset === 'off' ? 0 : Math.max(0, Math.min(60, Math.round(rawWet)));
  const effectiveAnalogWarmthMode: AnalogWarmthMode =
    dsp.analogWarmthMode === 'tube' || dsp.analogWarmthMode === 'tape' ? dsp.analogWarmthMode : 'off';

  return {
    eqActive: dsp.eqEnabled,
    eqMode: dsp.eqMode,
    effectiveBandGains: dsp.eqEnabled && dsp.eqMode === 'graphic' ? dsp.bandGains : new Array(10).fill(0),
    effectiveBassBoostDb: dsp.bassBoostDb,
    effectiveBalance: dsp.balance,
    effectiveCrossfadeSec: dsp.crossfadeSec,
    effectiveReplayGainDb: rgDb,
    effectivePreampDb: effectivePreamp,
    effectiveCrossfeedPct: Math.max(dsp.crossfeedPct, dsp.mseb.enabled ? dsp.mseb.soundstage : 0),
    effectiveVirtualizerPct: Math.max(dsp.virtualizerPct ?? 0, dsp.mseb.enabled ? Math.round((dsp.mseb.soundstage ?? 0) * 0.65) : 0),
    effectivePitchSemitones,
    effectiveReverbPreset: rawReverbPreset,
    effectiveReverbWetPct,
    effectiveAnalogWarmthMode,
    vocalRemoverEnabled: Boolean(dsp.vocalRemoverEnabled),
    loudnessEnabled: dsp.loudnessEnabled,
    limiterEnabled: dsp.limiterEnabled,
    msebFilters: computeMsebFilters(dsp.mseb),
    channelSwap: dsp.channelSwap,
    monoMode: dsp.monoMode,
    nightListeningEnabled: Boolean(dsp.nightListeningEnabled),
    pcmDitherMode: dsp.pcmDitherMode === 'tpdf' ? 'tpdf' : 'off',
    effectiveGainStageDb,
    effectiveDigitalFilter,
    effectiveResamplerQuality,
    isBitPerfectPath: false,
  };
}

export interface NativeDspPayload {
  pureMode: boolean;
  speed: number;
  pitchSemitones: number;
  reverbPreset: ReverbPreset;
  reverbWetPct: number;
  analogWarmthMode: AnalogWarmthMode;
  vocalRemoverEnabled: boolean;
  preampDb: number;
  autoPreamp: boolean;
  replayGainDb: number;
  eqEnabled: boolean;
  eqMode: 'graphic' | 'parametric';
  equalizerEngine: 'studio' | 'system';
  bandGains: number[];
  parametricBands: DspSettings['parametricBands'];
  msebFilters: MsebBiquadBand[];
  bassBoostDb: number;
  virtualizerPct: number;
  crossfeedPct: number;
  monoMode: boolean;
  channelSwap: boolean;
  balance: number;
  loudnessEnabled: boolean;
  limiterEnabled: boolean;
  digitalGainLinear: number;
  usbExclusiveMode: boolean;
  bitPerfectEnabled: boolean;
  sampleRateAutoSwitch: boolean;
  maxSampleRateHz: number;
  maxBitDepth: number;
  driverPath: DacDeviceProfile['driverPath'];
  usbBufferMs: DacDeviceProfile['usbBufferMs'];
  gainMode: DacDeviceProfile['gainMode'];
  maxVolumeBoostDb: number;
  dsdMode: DacDeviceProfile['dsdMode'];
  digitalFilter: DacDeviceProfile['digitalFilter'];
  resamplerQuality: ResamplerQuality;
  nightListeningEnabled?: boolean;
  pcmDitherMode?: 'off' | 'tpdf';
  crossfadeSec?: number;
  gaplessPlayback?: boolean;
  skipSilence?: boolean;
  repeatMode?: string;
  shuffle?: boolean;
  ignoreAudioFocus?: boolean;
  otherAppAudioMode?: OtherAppAudioMode;
}

export function buildNativeDspPayload(params: {
  track: Track | null;
  dsp: DspSettings;
  dac: DacDeviceProfile;
  useHardwareVolume: boolean;
  gaplessPlayback?: boolean;
  skipSilence?: boolean;
  repeatMode?: string;
  shuffle?: boolean;
  ignoreAudioFocus?: boolean;
  otherAppAudioMode?: OtherAppAudioMode;
}): NativeDspPayload {
  const {
    track,
    dsp,
    dac,
    useHardwareVolume,
    gaplessPlayback,
    skipSilence,
    repeatMode,
    shuffle,
    ignoreAudioFocus,
    otherAppAudioMode,
  } = params;
  const effective = resolveEffectiveDsp(track, dsp, dac);
  const digitalGainLinear = useHardwareVolume
    ? 1.0
    : Math.min(1.0, Math.max(0.02, dbToLinearGain(dac.currentDb)));
  const resolvedFocusMode = resolveOtherAppAudioMode({ otherAppAudioMode, ignoreAudioFocus });

  return {
    pureMode: effective.isBitPerfectPath,
    speed: dsp.playbackSpeed,
    pitchSemitones: effective.effectivePitchSemitones,
    reverbPreset: effective.effectiveReverbPreset,
    reverbWetPct: effective.effectiveReverbWetPct,
    analogWarmthMode: effective.effectiveAnalogWarmthMode,
    vocalRemoverEnabled: effective.vocalRemoverEnabled,
    preampDb: effective.effectivePreampDb,
    autoPreamp: dsp.autoPreamp,
    replayGainDb: effective.effectiveReplayGainDb,
    eqEnabled: effective.eqActive,
    eqMode: effective.eqMode,
    equalizerEngine: dsp.equalizerEngine ?? 'studio',
    bandGains: effective.effectiveBandGains,
    parametricBands: dsp.parametricBands,
    msebFilters: effective.msebFilters,
    bassBoostDb: effective.effectiveBassBoostDb,
    virtualizerPct: effective.effectiveVirtualizerPct,
    crossfeedPct: effective.effectiveCrossfeedPct,
    monoMode: effective.monoMode,
    channelSwap: effective.channelSwap,
    balance: effective.effectiveBalance,
    loudnessEnabled: effective.loudnessEnabled,
    limiterEnabled: effective.limiterEnabled,
    digitalGainLinear,
    usbExclusiveMode: dac.usbExclusiveMode,
    bitPerfectEnabled: dac.bitPerfectEnabled,
    sampleRateAutoSwitch: dac.sampleRateAutoSwitch,
    maxSampleRateHz: dac.maxSampleRateHz,
    maxBitDepth: dac.maxBitDepth,
    driverPath: dac.driverPath,
    usbBufferMs: dac.usbBufferMs,
    gainMode: dac.gainMode,
    maxVolumeBoostDb: dac.maxVolumeBoostDb,
    dsdMode: dac.dsdMode,
    digitalFilter: dac.digitalFilter,
    resamplerQuality: dsp.resamplerQuality ?? 'sox-high',
    nightListeningEnabled: effective.nightListeningEnabled,
    pcmDitherMode: effective.pcmDitherMode,
    crossfadeSec: effective.effectiveCrossfadeSec,
    ...(gaplessPlayback !== undefined ? { gaplessPlayback } : {}),
    ...(skipSilence !== undefined ? { skipSilence } : {}),
    ...(repeatMode ? { repeatMode } : {}),
    ...(shuffle !== undefined ? { shuffle } : {}),
    ignoreAudioFocus: resolvedFocusMode === 'ignore',
    otherAppAudioMode: resolvedFocusMode,
  };
}

export const MAX_RECENT_SEARCHES = 12;

export function addRecentSearch(
  history: string[],
  rawQuery: string,
  limit = MAX_RECENT_SEARCHES
): string[] {
  const clean = rawQuery.trim().replace(/\s+/g, ' ');
  if (!clean) return history;
  const key = clean.toLowerCase();
  const next = [clean, ...history.filter((item) => item.trim().toLowerCase() !== key)];
  return next.slice(0, Math.max(1, limit));
}

export function removeRecentSearch(history: string[], target: string): string[] {
  const key = target.trim().toLowerCase();
  if (!key) return history;
  return history.filter((item) => item.trim().toLowerCase() !== key);
}

export function buildQuickSearchQueries(tracks: Track[], maxCount = 5): string[] {
  if (!tracks || tracks.length === 0) {
    return ['FLAC', '24bit', 'WAV', 'MP3'];
  }
  const picks: string[] = [];
  const seen = new Set<string>();
  const add = (val: string | undefined | null) => {
    const clean = (val ?? '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    picks.push(clean);
  };

  const codecCounts = new Map<string, number>();
  const artistCounts = new Map<string, number>();
  let has24Bit = false;
  let has96kOrHigher = false;
  for (const t of tracks) {
    codecCounts.set(t.codec, (codecCounts.get(t.codec) ?? 0) + 1);
    if (t.artist && t.artist.toLowerCase() !== 'unknown artist') {
      artistCounts.set(t.artist, (artistCounts.get(t.artist) ?? 0) + 1);
    }
    if (t.bitDepth >= 24) has24Bit = true;
    if (t.sampleRateHz >= 96000) has96kOrHigher = true;
  }

  for (const [codec] of Array.from(codecCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 2)) {
    add(codec);
  }
  if (has96kOrHigher) add('96');
  else if (has24Bit) add('24bit');

  for (const [artist] of Array.from(artistCounts.entries()).sort((a, b) => b[1] - a[1])) {
    if (picks.length >= maxCount) break;
    add(artist);
  }

  return picks.slice(0, maxCount);
}

export function parseLrc(lrcContent: string | undefined | null, offsetMs = 0): LyricLine[] {
  if (!lrcContent || !lrcContent.trim()) return [];
  const lines: LyricLine[] = [];
  const timestampTagRegex = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const wordRegex = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;
  const offsetSec = offsetMs / 1000;

  for (const raw of lrcContent.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Collect one or more leading [mm:ss.xx] timestamps on the same line
    const timestamps: number[] = [];
    timestampTagRegex.lastIndex = 0;
    let cursor = 0;
    let tsMatch: RegExpExecArray | null;
    while ((tsMatch = timestampTagRegex.exec(trimmed)) !== null) {
      if (tsMatch.index !== cursor) {
        // Ignore leading whitespace between chained timestamps only
        if (trimmed.slice(cursor, tsMatch.index).trim().length > 0) break;
      }
      const minutes = Number(tsMatch[1]);
      const seconds = Number(tsMatch[2]);
      const fracStr = tsMatch[3] || '0';
      const frac = Number(fracStr) / Math.pow(10, fracStr.length);
      timestamps.push(Math.max(0, minutes * 60 + seconds + frac + offsetSec));
      cursor = tsMatch.index + tsMatch[0].length;
    }
    if (timestamps.length === 0) continue;

    const body = trimmed.slice(cursor).trim();
    if (!body) continue;

    const words: LyricWordToken[] = [];
    wordRegex.lastIndex = 0;
    let wordMatch: RegExpExecArray | null;
    while ((wordMatch = wordRegex.exec(body)) !== null) {
      const wm = Number(wordMatch[1]);
      const ws = Number(wordMatch[2]);
      const wfStr = wordMatch[3] || '0';
      const wf = Number(wfStr) / Math.pow(10, wfStr.length);
      const tokenText = wordMatch[4].trim();
      if (tokenText) {
        words.push({ timeSec: Math.max(0, wm * 60 + ws + wf + offsetSec), text: tokenText });
      }
    }

    const cleanText =
      words.length > 0
        ? words.map((w) => w.text).join(' ')
        : body.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '').trim();
    if (!cleanText) continue;

    for (const timeSec of timestamps) {
      const shiftedWords =
        words.length > 0 && timestamps.length === 1 ? words : undefined;
      lines.push({
        timeSec,
        text: cleanText,
        words: shiftedWords,
      });
    }
  }

  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

export function getActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  if (lines.length === 0) return -1;
  let low = 0;
  let high = lines.length - 1;
  let active = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeSec <= currentTimeSec) {
      active = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return active;
}

export function parseCueSheet(cueContent: string): { albumTitle: string; albumPerformer: string; chapters: CueChapter[] } {
  const lines = cueContent.split(/\r?\n/);
  let albumTitle = 'CUE Master Album';
  let albumPerformer = 'Various Artists';
  const chapters: CueChapter[] = [];
  let currentTrack: Partial<CueChapter> | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!currentTrack) {
      const titleMatch = line.match(/^TITLE\s+"(.+)"/i);
      if (titleMatch) albumTitle = titleMatch[1];
      const perfMatch = line.match(/^PERFORMER\s+"(.+)"/i);
      if (perfMatch) albumPerformer = perfMatch[1];
    }

    const trackMatch = line.match(/^TRACK\s+(\d+)\s+AUDIO/i);
    if (trackMatch) {
      currentTrack = {
        trackNumber: Number(trackMatch[1]),
        title: `Track ${trackMatch[1]}`,
        performer: albumPerformer,
        startSec: 0,
      };
      continue;
    }

    if (currentTrack) {
      const tTitle = line.match(/^TITLE\s+"(.+)"/i);
      if (tTitle) currentTrack.title = tTitle[1];
      const tPerf = line.match(/^PERFORMER\s+"(.+)"/i);
      if (tPerf) currentTrack.performer = tPerf[1];
      const idxMatch = line.match(/^INDEX\s+01\s+(\d+):(\d{2}):(\d{2})/i);
      if (idxMatch) {
        const mins = Number(idxMatch[1]);
        const secs = Number(idxMatch[2]);
        const frames = Number(idxMatch[3]);
        currentTrack.startSec = Math.round((mins * 60 + secs + frames / 75) * 10) / 10;
        chapters.push(currentTrack as CueChapter);
        currentTrack = null;
      }
    }
  }

  return { albumTitle, albumPerformer, chapters };
}

export type SmartPlaylistId =
  | 'most-played'
  | 'recently-added'
  | 'never-played'
  | 'hires-flac'
  | 'upbeat-bpm'
  | 'chill-tempo';

export function getSmartPlaylistTracks(tracks: Track[], id: SmartPlaylistId): Track[] {
  switch (id) {
    case 'most-played':
      return [...tracks].filter((t) => t.playCount > 0).sort((a, b) => b.playCount - a.playCount);
    case 'recently-added':
      return [...tracks].sort((a, b) => b.addedAt - a.addedAt);
    case 'never-played':
      return tracks.filter((t) => t.playCount === 0);
    case 'hires-flac':
      return tracks.filter((t) => (t.codec === 'FLAC' || t.codec === 'DSD') && isHiResTrack(t));
    case 'upbeat-bpm':
      return [...tracks]
        .filter((t) => (resolveTrackBpm(t) ?? 0) >= 120)
        .sort((a, b) => (resolveTrackBpm(b) ?? 0) - (resolveTrackBpm(a) ?? 0));
    case 'chill-tempo':
      return [...tracks]
        .filter((t) => {
          const bpm = resolveTrackBpm(t);
          return bpm !== null && bpm < 95;
        })
        .sort((a, b) => (resolveTrackBpm(a) ?? 999) - (resolveTrackBpm(b) ?? 999));
  }
}

export interface DuplicateGroup {
  key: string;
  tracks: Track[];
}

export function findDuplicateTracks(tracks: Track[]): DuplicateGroup[] {
  const groups = new Map<string, Track[]>();
  for (const track of tracks) {
    const cleanTitle = track.title.replace(/\s*\([^)]*\)\s*/g, '').trim().toLowerCase();
    const key = `${cleanTitle}::${track.artist.trim().toLowerCase()}`;
    const list = groups.get(key) ?? [];
    list.push(track);
    groups.set(key, list);
  }
  return Array.from(groups.entries())
    .filter(([, list]) => list.length > 1)
    .map(([key, list]) => ({ key, tracks: list }));
}

export function exportToM3u(playlistName: string, tracks: Track[]): string {
  const header = `#EXTM3U\n#PLAYLIST:${playlistName}`;
  const entries = tracks.map(
    (t) => `#EXTINF:${Math.round(t.durationSec)},${t.artist} - ${t.title}\n${t.folderPath}/${t.fileName}`
  );
  return `${header}\n${entries.join('\n')}\n`;
}

export function parseM3uPaths(m3uContent: string): string[] {
  return m3uContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

export function inferCodecFromFilename(fileName: string): AudioCodec {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'flac') return 'FLAC';
  if (ext === 'wav') return 'WAV';
  if (ext === 'alac' || ext === 'm4a') return 'ALAC';
  if (ext === 'dsf' || ext === 'dff') return 'DSD';
  if (ext === 'opus' || ext === 'ogg') return 'OPUS';
  if (ext === 'aac') return 'AAC';
  return 'MP3';
}

export function getContrastTextColor(hex: string): '#090a0f' | '#ffffff' {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const toLinear = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.36 ? '#090a0f' : '#ffffff';
}

export interface MetadataDisplayRow {
  group: 'Audio Stream' | 'Release & Credits' | 'Embedded Tags';
  label: string;
  value: string;
  mono?: boolean;
}

export function getCompleteTrackMetadataRows(track: Track): MetadataDisplayRow[] {
  const rows: MetadataDisplayRow[] = [];
  const fileMb = (track.fileSizeBytes / (1024 * 1024)).toFixed(2);
  const channelsLabel =
    track.channels === 1 ? '1 (Mono)' : track.channels === 6 ? '5.1 Surround' : `${track.channels ?? 2} (Stereo)`;

  rows.push(
    { group: 'Audio Stream', label: 'Codec / Container', value: track.codec, mono: true },
    { group: 'Audio Stream', label: 'Sample Rate', value: `${track.sampleRateHz.toLocaleString()} Hz`, mono: true },
    { group: 'Audio Stream', label: 'Bit Depth', value: track.bitDepth === 1 ? '1-bit DSD' : `${track.bitDepth}-bit PCM`, mono: true },
    { group: 'Audio Stream', label: 'Channels', value: channelsLabel, mono: true },
    { group: 'Audio Stream', label: 'Bitrate', value: `${track.bitrateKbps.toLocaleString()} kbps`, mono: true },
    { group: 'Audio Stream', label: 'File Size', value: `${fileMb} MB (${track.fileSizeBytes.toLocaleString()} B)`, mono: true },
    { group: 'Audio Stream', label: 'Duration', value: formatDuration(track.durationSec), mono: true },
    { group: 'Audio Stream', label: 'Storage Path', value: `${track.folderPath}/${track.fileName}`, mono: true }
  );

  if (track.totalSamples) {
    rows.push({ group: 'Audio Stream', label: 'Total Samples', value: track.totalSamples.toLocaleString(), mono: true });
  }
  if (track.md5Signature) {
    rows.push({ group: 'Audio Stream', label: 'FLAC Audio MD5', value: track.md5Signature, mono: true });
  }
  if (track.encoder) {
    rows.push({ group: 'Audio Stream', label: 'Encoder / Vendor', value: track.encoder, mono: true });
  }

  rows.push(
    { group: 'Release & Credits', label: 'Title', value: track.title },
    { group: 'Release & Credits', label: 'Artist', value: track.artist },
    { group: 'Release & Credits', label: 'Album', value: track.album },
    { group: 'Release & Credits', label: 'Album Artist', value: track.albumArtist },
    { group: 'Release & Credits', label: 'Genre', value: track.genre },
    { group: 'Release & Credits', label: 'Year', value: String(track.year), mono: true },
    {
      group: 'Release & Credits',
      label: 'Track / Disc',
      value: `Track ${track.trackNumber}${track.totalTracks ? `/${track.totalTracks}` : ''} · Disc ${track.discNumber}${track.totalDiscs ? `/${track.totalDiscs}` : ''}`,
      mono: true,
    },
    {
      group: 'Release & Credits',
      label: 'ReplayGain',
      value: `Track ${track.replayGainTrackDb >= 0 ? '+' : ''}${track.replayGainTrackDb.toFixed(2)} dB · Album ${track.replayGainAlbumDb >= 0 ? '+' : ''}${track.replayGainAlbumDb.toFixed(2)} dB`,
      mono: true,
    }
  );

  if (track.replayGainTrackPeak !== undefined || track.replayGainAlbumPeak !== undefined) {
    rows.push({
      group: 'Release & Credits',
      label: 'ReplayGain Peak',
      value: `Track ${track.replayGainTrackPeak?.toFixed(6) ?? '—'} · Album ${track.replayGainAlbumPeak?.toFixed(6) ?? '—'}`,
      mono: true,
    });
  }
  if (track.composer) rows.push({ group: 'Release & Credits', label: 'Composer', value: track.composer });
  if (track.conductor) rows.push({ group: 'Release & Credits', label: 'Conductor', value: track.conductor });
  if (track.lyricist) rows.push({ group: 'Release & Credits', label: 'Lyricist', value: track.lyricist });
  if (track.performer) rows.push({ group: 'Release & Credits', label: 'Performer', value: track.performer });
  if (track.publisher) rows.push({ group: 'Release & Credits', label: 'Label / Publisher', value: track.publisher });
  if (track.catalogNumber) rows.push({ group: 'Release & Credits', label: 'Catalog #', value: track.catalogNumber, mono: true });
  if (track.isrc) rows.push({ group: 'Release & Credits', label: 'ISRC', value: track.isrc, mono: true });
  if (track.bpm) rows.push({ group: 'Release & Credits', label: 'Tempo (BPM)', value: String(track.bpm), mono: true });
  if (track.language) rows.push({ group: 'Release & Credits', label: 'Language', value: track.language });
  if (track.mood) rows.push({ group: 'Release & Credits', label: 'Mood', value: track.mood });
  if (track.grouping) rows.push({ group: 'Release & Credits', label: 'Grouping', value: track.grouping });
  if (track.copyright) rows.push({ group: 'Release & Credits', label: 'Copyright', value: track.copyright });
  if (track.comment) rows.push({ group: 'Release & Credits', label: 'Comment', value: track.comment });

  if (track.rawTags) {
    const sortedKeys = Object.keys(track.rawTags).sort();
    for (const key of sortedKeys) {
      const vals = track.rawTags[key];
      if (vals && vals.length > 0) {
        rows.push({
          group: 'Embedded Tags',
          label: key,
          value: vals.join(' ; '),
          mono: true,
        });
      }
    }
  }

  return rows;
}

export interface GenreGroup {
  genre: string;
  tracks: Track[];
  hiResCount: number;
  totalDurationSec: number;
}

export function buildGenreGroups(tracks: Track[]): GenreGroup[] {
  const map = new Map<string, Track[]>();
  for (const t of tracks) {
    const key = t.genre?.trim() || 'Unknown Genre';
    const list = map.get(key) ?? [];
    list.push(t);
    map.set(key, list);
  }
  return Array.from(map.entries())
    .map(([genre, list]) => ({
      genre,
      tracks: list.sort((a, b) => a.title.localeCompare(b.title)),
      hiResCount: list.filter((t) => isHiResTrack(t)).length,
      totalDurationSec: list.reduce((sum, t) => sum + t.durationSec, 0),
    }))
    .sort((a, b) => b.tracks.length - a.tracks.length || a.genre.localeCompare(b.genre));
}

export function addTrackNextInQueue(
  queue: Track[],
  currentTrackId: string | null,
  trackToAdd: Track,
  noDuplicates: boolean
): Track[] {
  if (noDuplicates && currentTrackId === trackToAdd.id) {
    return queue;
  }
  const base = noDuplicates ? queue.filter((item) => item.id !== trackToAdd.id) : [...queue];
  const curIdx = base.findIndex((item) => item.id === currentTrackId);
  if (curIdx === -1) {
    return [trackToAdd, ...base];
  }
  const copy = [...base];
  copy.splice(curIdx + 1, 0, trackToAdd);
  return copy;
}

export function shouldConfirmLoudVolume(params: {
  currentStep: number;
  targetStep: number;
  confirmEnabled: boolean;
  thresholdPct: number;
}): boolean {
  const { currentStep, targetStep, confirmEnabled, thresholdPct } = params;
  if (!confirmEnabled) return false;
  return targetStep > thresholdPct && currentStep <= thresholdPct;
}

export function resolveEffectiveThemeMode(
  mode: 'system' | 'dark' | 'amoled' | 'light',
  systemPrefersDark: boolean
): 'dark' | 'amoled' | 'light' {
  if (mode === 'system') {
    return systemPrefersDark ? 'amoled' : 'light';
  }
  return mode;
}

export interface ListeningStatsSummary {
  totalMinutes: number;
  totalPlays: number;
  flacRatioPct: number;
  hiResCount: number;
  topTrack: Track | null;
  topArtist: { name: string; plays: number; tracksCount: number } | null;
  topGenre: string | null;
}

export function computeListeningStats(tracks: Track[]): ListeningStatsSummary {
  if (tracks.length === 0) {
    return {
      totalMinutes: 0,
      totalPlays: 0,
      flacRatioPct: 0,
      hiResCount: 0,
      topTrack: null,
      topArtist: null,
      topGenre: null,
    };
  }
  let totalMinutes = 0;
  let totalPlays = 0;
  let flacCount = 0;
  let hiResCount = 0;
  let topTrack: Track | null = null;
  const artistPlays = new Map<string, { plays: number; tracksCount: number }>();
  const genrePlays = new Map<string, number>();

  for (const t of tracks) {
    totalPlays += t.playCount;
    totalMinutes += t.playCount * (t.durationSec / 60);
    if (t.codec === 'FLAC' || t.codec === 'ALAC' || t.codec === 'WAV') flacCount += 1;
    if (isHiResTrack(t)) hiResCount += 1;
    if (!topTrack || t.playCount > topTrack.playCount) topTrack = t;

    const ar = artistPlays.get(t.artist) ?? { plays: 0, tracksCount: 0 };
    ar.plays += t.playCount;
    ar.tracksCount += 1;
    artistPlays.set(t.artist, ar);

    const gKey = t.genre?.trim() || 'Lossless';
    genrePlays.set(gKey, (genrePlays.get(gKey) ?? 0) + Math.max(1, t.playCount));
  }

  let topArtist: { name: string; plays: number; tracksCount: number } | null = null;
  for (const [name, info] of artistPlays.entries()) {
    if (!topArtist || info.plays > topArtist.plays) {
      topArtist = { name, plays: info.plays, tracksCount: info.tracksCount };
    }
  }

  let topGenre: string | null = null;
  let topGenreScore = -1;
  for (const [g, score] of genrePlays.entries()) {
    if (score > topGenreScore) {
      topGenre = g;
      topGenreScore = score;
    }
  }

  return {
    totalMinutes: Math.round(totalMinutes),
    totalPlays,
    flacRatioPct: Math.round((flacCount / tracks.length) * 100),
    hiResCount,
    topTrack,
    topArtist,
    topGenre,
  };
}

export function clampSeekSec(seconds: number, durationSec: number | null | undefined): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  if (durationSec && Number.isFinite(durationSec) && durationSec > 0.2) {
    return Math.min(seconds, Math.max(0, durationSec - 0.05));
  }
  return seconds;
}

export function shouldUseHardwareVolume(
  dac: Pick<DacDeviceProfile, 'hasHardwareVolume' | 'usbExclusiveMode' | 'connectionType'>,
  hasNativeVolumeBridge: boolean
): boolean {
  if (hasNativeVolumeBridge) return true;
  if (!dac.hasHardwareVolume) return false;
  return dac.usbExclusiveMode || dac.connectionType === 'USB-C OTG';
}

export interface GlassSurfaceTokens {
  topRgba: string;
  midRgba: string;
  bottomRgba: string;
  subtleRgba: string;
  barTopRgba: string;
  barMidRgba: string;
  barBottomRgba: string;
  surfaceAlpha: number;
  blurPx: number;
  subtleBlurPx: number;
  outlineAlpha: number;
}

export function computeGlassSurfaceTokens(params: {
  clarityPct: number;
  mode: 'light' | 'dark' | 'amoled';
  alwaysUseBlur: boolean;
  glassOutlines: boolean;
}): GlassSurfaceTokens {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(params.clarityPct) ? params.clarityPct : 50));
  const clarity = clamped / 100;
  const tint = 1 - clarity;
  // Piecewise curve: old 100% clarity now sits at 50%, new 100% is ultra crystal-clear water glass
  const blurPx = params.alwaysUseBlur
    ? clarity <= 0.5
      ? Math.round(38 - (clarity / 0.5) * 14) // 0%: 38px -> 50%: 24px
      : Math.round(24 - ((clarity - 0.5) / 0.5) * 18) // 50%: 24px -> 100%: 6px
    : 0;
  const subtleBlurPx = params.alwaysUseBlur ? Math.max(4, Math.round(blurPx * 0.85)) : 0;

  if (params.mode === 'light') {
    const surfaceAlpha = params.alwaysUseBlur
      ? clarity <= 0.5
        ? Math.round((0.70 - (clarity / 0.5) * 0.42) * 1000) / 1000 // 0%: 0.70 -> 50%: 0.28
        : Math.round((0.28 - ((clarity - 0.5) / 0.5) * 0.22) * 1000) / 1000 // 50%: 0.28 -> 100%: 0.06
      : Math.round(0.46 * Math.pow(tint, 1.35) * 1000) / 1000;
    const midAlpha = Math.round(surfaceAlpha * (params.alwaysUseBlur ? 0.72 : 0.84) * 1000) / 1000;
    const botAlpha = Math.round(surfaceAlpha * (params.alwaysUseBlur ? 0.88 : 0.96) * 1000) / 1000;
    const subtleAlpha = Math.round((surfaceAlpha * (params.alwaysUseBlur ? 0.78 : 0.86) + (params.alwaysUseBlur ? 0.02 : 0)) * 1000) / 1000;
    const barAlpha = params.alwaysUseBlur ? Math.max(surfaceAlpha, clarity <= 0.5 ? 0.28 : 0.08) : surfaceAlpha;
    const barMidAlpha = Math.round(barAlpha * (params.alwaysUseBlur ? 0.74 : 0.84) * 1000) / 1000;
    const barBotAlpha = Math.round(barAlpha * (params.alwaysUseBlur ? 0.88 : 0.97) * 1000) / 1000;
    const outlineAlpha = params.glassOutlines
      ? Math.round(((params.alwaysUseBlur ? 0.24 : 0.20) + clarity * (params.alwaysUseBlur ? 0.14 : 0.10)) * 1000) / 1000
      : 0;

    return {
      topRgba: `rgba(255, 255, 255, ${surfaceAlpha.toFixed(3)})`,
      midRgba: `rgba(255, 255, 255, ${midAlpha.toFixed(3)})`,
      bottomRgba: `rgba(255, 255, 255, ${botAlpha.toFixed(3)})`,
      subtleRgba: `rgba(255, 255, 255, ${subtleAlpha.toFixed(3)})`,
      barTopRgba: `rgba(255, 255, 255, ${barAlpha.toFixed(3)})`,
      barMidRgba: `rgba(255, 255, 255, ${barMidAlpha.toFixed(3)})`,
      barBottomRgba: `rgba(255, 255, 255, ${barBotAlpha.toFixed(3)})`,
      surfaceAlpha,
      blurPx,
      subtleBlurPx,
      outlineAlpha,
    };
  }

  // Dark & AMOLED iOS 26/27 Liquid Glass:
  // 0%: rich smoky frost (0.52), 50%: balanced crystal (0.14, matches old 100%), 100%: ultra-clear water glass (0.03)
  const r = params.alwaysUseBlur ? Math.round(18 + 26 * tint) : Math.round(12 + 24 * tint);
  const g = params.alwaysUseBlur ? Math.round(22 + 30 * tint) : Math.round(15 + 29 * tint);
  const b = params.alwaysUseBlur ? Math.round(32 + 40 * tint) : Math.round(22 + 40 * tint);
  const surfaceAlpha = params.alwaysUseBlur
    ? clarity <= 0.5
      ? Math.round((0.52 - (clarity / 0.5) * 0.38) * 1000) / 1000 // 0%: 0.52 -> 50%: 0.14
      : Math.round((0.14 - ((clarity - 0.5) / 0.5) * 0.11) * 1000) / 1000 // 50%: 0.14 -> 100%: 0.03
    : Math.round(0.40 * Math.pow(tint, 1.35) * 1000) / 1000;
  const midAlpha = Math.round(surfaceAlpha * (params.alwaysUseBlur ? 0.68 : 0.86) * 1000) / 1000;
  const botAlpha = Math.round(surfaceAlpha * (params.alwaysUseBlur ? 0.86 : 0.96) * 1000) / 1000;
  const subtleAlpha = Math.round((surfaceAlpha * (params.alwaysUseBlur ? 0.74 : 0.86) + (params.alwaysUseBlur ? 0.015 : 0)) * 1000) / 1000;
  const barAlpha = params.alwaysUseBlur ? Math.max(surfaceAlpha, clarity <= 0.5 ? 0.22 : 0.05) : surfaceAlpha;
  const barMidAlpha = Math.round(barAlpha * (params.alwaysUseBlur ? 0.72 : 0.86) * 1000) / 1000;
  const barBotAlpha = Math.round(barAlpha * (params.alwaysUseBlur ? 0.88 : 0.97) * 1000) / 1000;
  const outlineAlpha = params.glassOutlines
    ? Math.round(((params.alwaysUseBlur ? 0.26 : 0.22) + clarity * (params.alwaysUseBlur ? 0.16 : 0.12)) * 1000) / 1000
    : 0;

  return {
    topRgba: `rgba(${r}, ${g}, ${b}, ${surfaceAlpha.toFixed(3)})`,
    midRgba: `rgba(${r}, ${g}, ${b}, ${midAlpha.toFixed(3)})`,
    bottomRgba: `rgba(${r}, ${g}, ${b}, ${botAlpha.toFixed(3)})`,
    subtleRgba: `rgba(${r}, ${g}, ${b}, ${subtleAlpha.toFixed(3)})`,
    barTopRgba: `rgba(${r}, ${g}, ${b}, ${barAlpha.toFixed(3)})`,
    barMidRgba: `rgba(${r}, ${g}, ${b}, ${barMidAlpha.toFixed(3)})`,
    barBottomRgba: `rgba(${r}, ${g}, ${b}, ${barBotAlpha.toFixed(3)})`,
    surfaceAlpha,
    blurPx,
    subtleBlurPx,
    outlineAlpha,
  };
}

export interface LyricsAnimationOption {
  id: LyricsAnimationStyle;
  label: string;
  description: string;
}

export const LYRICS_ANIMATION_OPTIONS: LyricsAnimationOption[] = [
  {
    id: 'apple-flow',
    label: 'Apple Flow',
    description: 'Fluid vertical flow with soft depth blur on distant lines',
  },
  {
    id: 'smooth-fade',
    label: 'Smooth Fade',
    description: 'Silky opacity crossfade with steady line placement',
  },
  {
    id: 'gentle-lift',
    label: 'Gentle Lift',
    description: 'Soft upward glide as each active lyric settles in',
  },
  {
    id: 'focus-scale',
    label: 'Focus Scale',
    description: 'Smooth focal magnification on the active lyric line',
  },
  {
    id: 'instant',
    label: 'Instant',
    description: 'Zero-delay crisp line switching without motion',
  },
];

export type LyricLineVisualState =
  | 'active'
  | 'near-past'
  | 'near-upcoming'
  | 'past'
  | 'upcoming';

export function resolveLyricsAnimationStyle(style: string | undefined | null): LyricsAnimationStyle {
  if (
    style === 'apple-flow' ||
    style === 'smooth-fade' ||
    style === 'gentle-lift' ||
    style === 'focus-scale' ||
    style === 'instant'
  ) {
    return style;
  }
  return 'apple-flow';
}

export function getLyricLineVisualState(
  lineIndex: number,
  activeIndex: number
): LyricLineVisualState {
  if (activeIndex < 0) return 'upcoming';
  if (lineIndex === activeIndex) return 'active';
  const diff = lineIndex - activeIndex;
  if (diff === -1) return 'near-past';
  if (diff === 1) return 'near-upcoming';
  return diff < 0 ? 'past' : 'upcoming';
}

export function shouldScrollMarqueeTitle(
  scrollWidth: number,
  clientWidth: number,
  tolerancePx = 4
): boolean {
  if (!Number.isFinite(scrollWidth) || !Number.isFinite(clientWidth) || clientWidth <= 0) {
    return false;
  }
  return scrollWidth - clientWidth > tolerancePx;
}

export function getOutputProfileKey(
  dac: Pick<DacDeviceProfile, 'id' | 'usbVendorId' | 'usbProductId' | 'connectionType'>
): string {
  if (
    dac.connectionType === 'USB-C OTG' &&
    typeof dac.usbVendorId === 'number' &&
    typeof dac.usbProductId === 'number' &&
    dac.usbVendorId > 0
  ) {
    return `usb:${dac.usbVendorId}:${dac.usbProductId}`;
  }
  return `dac:${dac.id}`;
}

export function createOutputAudioProfile(
  dac: DacDeviceProfile,
  dsp: DspSettings,
  safeVolumeLimitStep?: number
): OutputAudioProfile {
  return {
    deviceKey: getOutputProfileKey(dac),
    deviceName: dac.name,
    connectionType: dac.connectionType,
    dsp: {
      ...dsp,
      bandGains: [...dsp.bandGains],
      parametricBands: dsp.parametricBands.map((b) => ({ ...b })),
      mseb: { ...dsp.mseb },
    },
    volumeStep: clampVolumeStep(dac.volumeStep),
    safeVolumeLimitStep:
      typeof safeVolumeLimitStep === 'number'
        ? Math.max(15, Math.min(100, Math.round(safeVolumeLimitStep)))
        : undefined,
    updatedAt: Date.now(),
  };
}

export function clampProfileVolumeToSafeLimit(
  volumeStep: number,
  safeLimitStep?: number
): number {
  const clamped = clampVolumeStep(volumeStep);
  if (typeof safeLimitStep !== 'number' || !Number.isFinite(safeLimitStep)) {
    return clamped;
  }
  const limit = Math.max(15, Math.min(100, Math.round(safeLimitStep)));
  return Math.min(clamped, limit);
}

export function createFolderAudioPreset(
  folderPath: string,
  dsp: DspSettings
): FolderAudioPreset {
  const parts = folderPath.split('/').filter(Boolean);
  const folderName = parts[parts.length - 1] || folderPath;
  return {
    folderPath,
    folderName,
    dsp: {
      ...dsp,
      bandGains: [...dsp.bandGains],
      parametricBands: dsp.parametricBands.map((b) => ({ ...b })),
      mseb: { ...dsp.mseb },
    },
    updatedAt: Date.now(),
  };
}

export function formatLrcTimestamp(timeSec: number): string {
  const safe = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
  const totalCs = Math.round(safe * 100);
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

export function buildSyncedLrcFromLines(
  lines: { timeSec: number | null; text: string }[]
): string {
  return lines
    .map((line) => ({
      timeSec: line.timeSec,
      text: line.text.trim(),
    }))
    .filter((line) => line.text.length > 0 && line.timeSec !== null)
    .sort((a, b) => (a.timeSec ?? 0) - (b.timeSec ?? 0))
    .map((line) => `${formatLrcTimestamp(line.timeSec ?? 0)}${line.text}`)
    .join('\n');
}

export interface SignalChainStage {
  id: 'source' | 'dsp' | 'mixer' | 'output';
  title: string;
  primary: string;
  secondary: string;
  isBitPerfect: boolean;
}

export function buildSignalChainStages(params: {
  track: Track | null;
  dac: DacDeviceProfile;
  dsp: DspSettings;
  nativeActive?: boolean;
  bitPerfectMixerActive?: boolean;
  activeOutputRateHz?: number;
  activeOutputBitDepth?: number;
  contextSampleRateHz?: number | null;
  mixerModeLabel?: string;
}): SignalChainStage[] {
  const {
    track,
    dac,
    dsp,
    bitPerfectMixerActive = false,
    activeOutputRateHz,
    activeOutputBitDepth,
    contextSampleRateHz,
    mixerModeLabel,
  } = params;

  const effective = resolveEffectiveDsp(track, dsp, dac);
  const srcRate = track?.sampleRateHz ?? 44100;
  const srcBits = track?.bitDepth ?? 16;
  const srcCodec = track?.codec ?? 'FLAC';

  const sourcePrimary = track
    ? `${srcCodec} · ${srcBits === 1 ? '1-bit DSD' : `${srcBits}-bit`} / ${formatSampleRate(srcRate)}`
    : 'No Track Loaded';
  const sourceSecondary = track
    ? `${track.bitrateKbps.toLocaleString()} kbps · ${track.channels === 1 ? 'Mono' : 'Stereo'}`
    : 'Select an audio file to inspect signal path';

  const dspActiveMods: string[] = [];
  if (!effective.isBitPerfectPath) {
    if (effective.eqActive) dspActiveMods.push(effective.eqMode === 'parametric' ? 'PEQ' : '10-EQ');
    if (effective.msebFilters.length > 0) dspActiveMods.push('MSEB');
    if (effective.effectiveBassBoostDb > 0) dspActiveMods.push(`Bass+${effective.effectiveBassBoostDb}`);
    if (effective.effectiveCrossfeedPct > 0) dspActiveMods.push('Crossfeed');
    if (effective.effectiveVirtualizerPct > 0) dspActiveMods.push('Spatial');
    if (effective.effectivePitchSemitones !== 0) {
      dspActiveMods.push(
        `Pitch ${effective.effectivePitchSemitones > 0 ? '+' : ''}${effective.effectivePitchSemitones}st`
      );
    }
    if (effective.effectiveAnalogWarmthMode !== 'off') {
      dspActiveMods.push(effective.effectiveAnalogWarmthMode === 'tube' ? 'Tube' : 'Tape');
    }
    if (effective.vocalRemoverEnabled) {
      dspActiveMods.push('Karaoke');
    }
    if (effective.effectiveReverbPreset !== 'off' && effective.effectiveReverbWetPct > 0) {
      dspActiveMods.push(`Reverb ${effective.effectiveReverbWetPct}%`);
    }
    if (effective.nightListeningEnabled) dspActiveMods.push('Night');
    if (effective.monoMode) dspActiveMods.push('Mono');
    if (effective.channelSwap) dspActiveMods.push('Swap');
    if (effective.effectiveGainStageDb > 0.1) {
      dspActiveMods.push(`+${effective.effectiveGainStageDb.toFixed(1)}dB Gain`);
    }
    if (effective.effectiveDigitalFilter !== 'fast-linear') {
      dspActiveMods.push(effective.effectiveDigitalFilter);
    }
  }

  const dspPrimary = effective.isBitPerfectPath
    ? 'Pure Bit-Perfect Bypass'
    : (dsp.equalizerEngine ?? 'studio') === 'system'
    ? `System Effects${dspActiveMods.length > 0 ? ` + ${dspActiveMods.slice(0, 2).join(' + ')}` : ''}`
    : dspActiveMods.length > 0
    ? `64-bit Float · ${dspActiveMods.slice(0, 3).join(' + ')}`
    : '64-bit Float Studio Pass';
  const dspSecondary = effective.isBitPerfectPath
    ? 'Zero EQ, MSEB, or pitch modification'
    : `Headroom ${effective.effectivePreampDb.toFixed(1)} dB · ${effective.limiterEnabled ? 'Limiter On' : 'No Limiter'}${
        effective.effectiveBalance !== 0
          ? ` · Bal ${effective.effectiveBalance < 0 ? 'L' : 'R'}${Math.round(Math.abs(effective.effectiveBalance) * 100)}`
          : ''
      }`;

  const targetOutRate =
    activeOutputRateHz && activeOutputRateHz > 0
      ? activeOutputRateHz
      : contextSampleRateHz && contextSampleRateHz > 0
      ? contextSampleRateHz
      : dac.bitPerfectEnabled && dac.sampleRateAutoSwitch
      ? Math.min(srcRate, dac.maxSampleRateHz)
      : Math.min(48000, dac.maxSampleRateHz);
  const outBits =
    activeOutputBitDepth && activeOutputBitDepth > 0
      ? activeOutputBitDepth
      : dac.bitPerfectEnabled
      ? Math.min(srcBits === 1 ? 24 : srcBits, dac.maxBitDepth)
      : 16;

  const isDirectClockMatch =
    bitPerfectMixerActive ||
    (dac.bitPerfectEnabled && dac.sampleRateAutoSwitch && targetOutRate === srcRate);

  const mixerPrimary = bitPerfectMixerActive
    ? 'OS Mixer Bypassed (Direct)'
    : mixerModeLabel
    ? mixerModeLabel
    : isDirectClockMatch
    ? `Native Clock Lock (${formatSampleRate(targetOutRate)})`
    : `Resampler → ${formatSampleRate(targetOutRate)}`;

  const resamplerLabel =
    dsp.resamplerQuality === 'ultra-64bit'
      ? '64-bit Lanczos-3'
      : dsp.resamplerQuality === 'standard'
      ? 'Linear 2-tap'
      : 'SoX Hermite-4';
  const ditherTag = effective.pcmDitherMode === 'tpdf' && outBits <= 16 ? ' · TPDF' : '';

  const mixerSecondary = bitPerfectMixerActive
    ? `Android 14+ Bit-Perfect · ${outBits}-bit/${formatSampleRate(targetOutRate)} · ${dac.usbBufferMs}ms`
    : `${resamplerLabel} · ${outBits}-bit PCM · ${dac.usbBufferMs}ms${ditherTag}`;

  const outputPrimary = dac.name;
  const outputSecondary = `${dac.connectionType} · ${
    dac.usbExclusiveMode && dac.connectionType === 'USB-C OTG' ? `Exclusive ${dac.dsdMode.toUpperCase()}` : dac.chipset
  } · ${dac.gainMode.toUpperCase()} · Step ${dac.volumeStep}/100`;

  return [
    {
      id: 'source',
      title: '1. Decoder',
      primary: sourcePrimary,
      secondary: sourceSecondary,
      isBitPerfect: true,
    },
    {
      id: 'dsp',
      title: '2. DSP Core',
      primary: dspPrimary,
      secondary: dspSecondary,
      isBitPerfect: effective.isBitPerfectPath,
    },
    {
      id: 'mixer',
      title: '3. Transport',
      primary: mixerPrimary,
      secondary: mixerSecondary,
      isBitPerfect: isDirectClockMatch,
    },
    {
      id: 'output',
      title: '4. Hardware DAC',
      primary: outputPrimary,
      secondary: outputSecondary,
      isBitPerfect: dac.bitPerfectEnabled && (bitPerfectMixerActive || effective.isBitPerfectPath),
    },
  ];
}

export const COVER_LYRICS_ELIGIBLE_LAYOUTS: PlayerLayout[] = [
  'full-bleed-poster',
  'immersive-blur',
  'vinyl-turntable',
  'compact-split',
  'retro-cassette',
];

export function canTapCoverForLyrics(
  layout: PlayerLayout | undefined | null,
  tapCoverEnabled: boolean | undefined
): boolean {
  if (tapCoverEnabled === false) return false;
  const resolved = layout ?? 'immersive-blur';
  return COVER_LYRICS_ELIGIBLE_LAYOUTS.includes(resolved);
}

/**
 * Generates automatic personal Smart Daily Mixes based on BPM, acoustic/chill genres,
 * play counts, ratings, Hi-Res/DR quality, and listening recency.
 */
export function buildSmartDailyMixes(
  tracks: Track[],
  playHistoryEntries: PlayHistoryEntry[] = [],
  nowMs = Date.now()
): SmartDailyMix[] {
  if (tracks.length === 0) return [];

  const lastPlayedById = new Map<string, number>();
  for (const t of tracks) {
    if (typeof t.lastPlayedAt === 'number' && t.lastPlayedAt > 0) {
      lastPlayedById.set(t.id, t.lastPlayedAt);
    }
  }
  for (const h of playHistoryEntries) {
    const prev = lastPlayedById.get(h.trackId) ?? 0;
    if (h.playedAt > prev) {
      lastPlayedById.set(h.trackId, h.playedAt);
    }
  }

  const chillRegex = /ambient|acoustic|chill|jazz|classical|lofi|lo-fi|folk|soul|ballad|sleep|piano/i;
  const energyRegex = /rock|metal|electronic|edm|dance|hip-hop|hip hop|rap|pop|punk|funk|house|techno|drum/i;

  const chillTracks = [...tracks]
    .filter((t) => {
      const bpm = t.bpm ?? t.synthProfile?.tempoBpm;
      const matchesMood = chillRegex.test(`${t.genre} ${t.mood ?? ''} ${t.album} ${t.title}`);
      return matchesMood || (typeof bpm === 'number' && bpm > 0 && bpm <= 98);
    })
    .sort((a, b) => (a.bpm ?? 95) - (b.bpm ?? 95))
    .slice(0, 20);

  const energyTracks = [...tracks]
    .filter((t) => {
      const bpm = t.bpm ?? t.synthProfile?.tempoBpm;
      const matchesMood = energyRegex.test(`${t.genre} ${t.mood ?? ''} ${t.album} ${t.title}`);
      return matchesMood || (typeof bpm === 'number' && bpm >= 115);
    })
    .sort((a, b) => (b.bpm ?? 110) - (a.bpm ?? 110))
    .slice(0, 20);

  // Forgotten Favorites: high playCount or rating >= 4, but not played within last 7 days (or stale relative to latest history)
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const forgottenStrict = [...tracks]
    .filter((t) => {
      const affinity = t.playCount >= 2 || (t.rating ?? 0) >= 4;
      const last = lastPlayedById.get(t.id) ?? 0;
      const stale = last === 0 || nowMs - last >= sevenDaysMs;
      return affinity && stale;
    })
    .sort((a, b) => (b.playCount + (b.rating ?? 0) * 3) - (a.playCount + (a.rating ?? 0) * 3))
    .slice(0, 20);

  const forgottenFallback =
    forgottenStrict.length > 0
      ? forgottenStrict
      : [...tracks]
          .filter((t) => t.playCount === 0 || (nowMs - (lastPlayedById.get(t.id) ?? t.addedAt) > 24 * 3600 * 1000))
          .slice(0, 15);

  const hiresFocusTracks = [...tracks]
    .filter((t) => t.bitDepth >= 24 || t.sampleRateHz >= 88200 || t.codec === 'FLAC' || t.codec === 'DSD' || (t.drScore ?? 0) >= 11)
    .sort((a, b) => {
      const scoreA = a.sampleRateHz + (a.drScore ?? 8) * 10000 + a.bitDepth * 5000;
      const scoreB = b.sampleRateHz + (b.drScore ?? 8) * 10000 + b.bitDepth * 5000;
      return scoreB - scoreA;
    })
    .slice(0, 20);

  const mixes: SmartDailyMix[] = [];
  if (chillTracks.length > 0) {
    mixes.push({
      id: 'late-night-chill',
      title: 'Late Night Chill',
      subtitle: `${chillTracks.length} mellow & low-BPM tracks`,
      tracks: chillTracks,
      accentTint: '#6366f1',
    });
  }
  if (energyTracks.length > 0) {
    mixes.push({
      id: 'high-energy',
      title: 'High Energy',
      subtitle: `${energyTracks.length} upbeat & driving tracks`,
      tracks: energyTracks,
      accentTint: '#f59e0b',
    });
  }
  if (forgottenFallback.length > 0) {
    mixes.push({
      id: 'forgotten-favorites',
      title: 'Forgotten Favorites',
      subtitle: `${forgottenFallback.length} beloved tracks waiting to return`,
      tracks: forgottenFallback,
      accentTint: '#ec4899',
    });
  }
  if (hiresFocusTracks.length > 0) {
    mixes.push({
      id: 'hires-focus',
      title: 'Hi-Res Audiophile Focus',
      subtitle: `${hiresFocusTracks.length} lossless studio & high-DR masters`,
      tracks: hiresFocusTracks,
      accentTint: '#10b981',
    });
  }

  return mixes;
}

/**
 * Exact one-tailed binomial p-value for ABX test: P(K >= correct | p = 0.5, n = trials).
 * Lower p-value (< 0.05) indicates statistically significant lossless vs lossy discrimination.
 */
export function computeAbxBinomialPValue(correct: number, trials: number): number {
  if (trials <= 0 || correct <= 0) return 1;
  if (correct > trials) return 0;

  let probSum = 0;
  for (let k = correct; k <= trials; k++) {
    let coeff = 1;
    for (let i = 1; i <= k; i++) {
      coeff = (coeff * (trials - (k - i))) / i;
    }
    probSum += coeff * Math.pow(0.5, trials);
  }
  return Math.min(1, Math.max(0, Math.round(probSum * 10000) / 10000));
}

export function filterOutHiddenTracks(tracks: Track[], hiddenTrackIds: string[]): Track[] {
  if (!hiddenTrackIds || hiddenTrackIds.length === 0) return tracks;
  const hiddenSet = new Set(hiddenTrackIds);
  return tracks.filter((t) => !hiddenSet.has(t.id));
}

export function pickBestDuplicateKeeper(group: DuplicateGroup): {
  keep: Track;
  redundant: Track[];
} {
  const codecPriority = (codec: Track['codec']): number => {
    switch (codec) {
      case 'DSD':
        return 7;
      case 'FLAC':
        return 6;
      case 'ALAC':
        return 5;
      case 'WAV':
        return 4;
      case 'OPUS':
        return 3;
      case 'AAC':
        return 2;
      default:
        return 1;
    }
  };
  const ranked = [...group.tracks].sort((a, b) => {
    const rateDiff = b.sampleRateHz - a.sampleRateHz;
    if (rateDiff !== 0) return rateDiff;
    const bitDiff = (b.bitDepth === 1 ? 32 : b.bitDepth) - (a.bitDepth === 1 ? 32 : a.bitDepth);
    if (bitDiff !== 0) return bitDiff;
    const codecDiff = codecPriority(b.codec) - codecPriority(a.codec);
    if (codecDiff !== 0) return codecDiff;
    const bitrateDiff = b.bitrateKbps - a.bitrateKbps;
    if (bitrateDiff !== 0) return bitrateDiff;
    return b.fileSizeBytes - a.fileSizeBytes;
  });
  return {
    keep: ranked[0],
    redundant: ranked.slice(1),
  };
}

export function buildSimilarSongRadio(
  seedTrack: Track,
  tracks: Track[],
  limit = 25
): Track[] {
  const seedGenre = (seedTrack.genre || '').trim().toLowerCase();
  const seedArtist = (seedTrack.artist || '').trim().toLowerCase();
  const seedMood = (seedTrack.mood || '').trim().toLowerCase();
  const seedBpm = resolveTrackBpm(seedTrack);
  const seedHiRes = isHiResTrack(seedTrack);

  const scored = tracks
    .filter((t) => t.id !== seedTrack.id)
    .map((candidate) => {
      let score = 0;
      const candArtist = (candidate.artist || '').trim().toLowerCase();
      const candGenre = (candidate.genre || '').trim().toLowerCase();
      const candMood = (candidate.mood || '').trim().toLowerCase();
      if (seedArtist && candArtist === seedArtist) score += 32;
      if (seedGenre && candGenre === seedGenre) {
        score += 38;
      } else if (
        seedGenre &&
        candGenre &&
        (candGenre.includes(seedGenre) || seedGenre.includes(candGenre))
      ) {
        score += 22;
      }
      if (seedMood && candMood && candMood === seedMood) score += 16;

      const candBpm = resolveTrackBpm(candidate);
      if (seedBpm !== null && candBpm !== null) {
        const diff = Math.abs(seedBpm - candBpm);
        if (diff <= 8) score += 26;
        else if (diff <= 18) score += 16;
        else if (diff <= 30) score += 6;
      }

      if (Math.abs((seedTrack.year || 0) - (candidate.year || 0)) <= 4) {
        score += 8;
      }
      if (seedHiRes && isHiResTrack(candidate)) score += 6;
      if ((candidate.rating ?? 0) >= 4) score += 8;
      score += Math.min(10, candidate.playCount);
      return { candidate, score };
    })
    .sort((a, b) => b.score - a.score || b.candidate.playCount - a.candidate.playCount);

  return [seedTrack, ...scored.slice(0, Math.max(0, limit - 1)).map((s) => s.candidate)];
}

export interface YearRecapStoryData {
  year: number;
  totalMinutes: number;
  totalPlays: number;
  uniqueSongs: number;
  uniqueArtists: number;
  uniqueAlbums: number;
  activeDays: number;
  daysPctOfYear: number;
  monthlyMinutes: {
    monthIndex: number;
    letter: string;
    shortLabel: string;
    fullName: string;
    minutes: number;
    plays: number;
  }[];
  biggestMonth: {
    monthIndex: number;
    shortLabel: string;
    fullName: string;
    minutes: number;
  } | null;
  firstListeningDay: {
    dateLabel: string;
    topTrack: Track | null;
  } | null;
  topArtist: {
    name: string;
    minutes: number;
    sharePct: number;
    artUrl: string | null;
    dominantColor: string;
  } | null;
  topArtists: {
    name: string;
    minutes: number;
    plays: number;
    artUrl: string | null;
    dominantColor: string;
  }[];
  artistOfMonth: {
    monthIndex: number;
    shortLabel: string;
    artist: string;
    artUrl: string | null;
    dominantColor: string;
    minutes: number;
  }[];
  topSong: {
    track: Track;
    plays: number;
    minutes: number;
  } | null;
  topSongs: {
    track: Track;
    plays: number;
    minutes: number;
  }[];
  topAlbum: {
    album: string;
    artist: string;
    minutes: number;
    artUrl: string | null;
    dominantColor: string;
    tracks: Track[];
  } | null;
  biggestDay: {
    dateLabel: string;
    minutes: number;
  } | null;
  favoriteWeekday: string | null;
  longestStreakDays: number;
}

const MONTH_LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const MONTH_SHORTS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function splitArtists(rawArtist: string): string[] {
  const cleaned = rawArtist
    .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (cleaned.length === 0) return [rawArtist.trim() || 'Unknown Artist'];
  return Array.from(new Set(cleaned));
}

function formatMonthDayLabel(d: Date): string {
  return `${MONTH_SHORTS[d.getMonth()]} ${d.getDate()}`;
}

export function computeYearRecapStory(
  tracks: Track[],
  playHistoryEntries: PlayHistoryEntry[] = [],
  targetYear = 2026
): YearRecapStoryData {
  const trackById = new Map<string, Track>();
  for (const t of tracks) {
    trackById.set(t.id, t);
  }

  interface ResolvedPlayEvent {
    trackId: string;
    title: string;
    artist: string;
    album: string;
    durationSec: number;
    playedAt: number;
    artUrl: string | null;
    dominantColor: string;
  }

  const eventsForYear = playHistoryEntries.filter((e) => {
    const yr = new Date(e.playedAt).getFullYear();
    return yr === targetYear;
  });
  const baseHistory = eventsForYear.length > 0 ? eventsForYear : playHistoryEntries;

  const historyCountById = new Map<string, number>();
  const events: ResolvedPlayEvent[] = [];

  for (const h of baseHistory) {
    const matched = trackById.get(h.trackId);
    historyCountById.set(h.trackId, (historyCountById.get(h.trackId) ?? 0) + 1);
    events.push({
      trackId: h.trackId,
      title: matched?.title || h.title,
      artist: matched?.artist || h.artist,
      album: matched?.album || h.album,
      durationSec: matched?.durationSec ?? 210,
      playedAt: h.playedAt,
      artUrl: matched?.artUrl ?? null,
      dominantColor: matched?.dominantColor ?? '#8b5cf6',
    });
  }

  // Reconcile tracks that have higher playCount than recorded in playHistoryEntries
  for (const t of tracks) {
    const recorded = historyCountById.get(t.id) ?? 0;
    const missing = Math.max(0, t.playCount - recorded);
    if (missing > 0) {
      const anchorTs = t.lastPlayedAt && t.lastPlayedAt > 0 ? t.lastPlayedAt : t.addedAt || Date.now();
      for (let k = 0; k < Math.min(missing, 50); k++) {
        events.push({
          trackId: t.id,
          title: t.title,
          artist: t.artist,
          album: t.album,
          durationSec: t.durationSec,
          playedAt: anchorTs,
          artUrl: t.artUrl,
          dominantColor: t.dominantColor,
        });
      }
    }
  }

  events.sort((a, b) => a.playedAt - b.playedAt);

  const monthlySec = new Array<number>(12).fill(0);
  const monthlyPlays = new Array<number>(12).fill(0);
  const monthlyArtistSec = Array.from(
    { length: 12 },
    () => new Map<string, { sec: number; artUrl: string | null; dominantColor: string }>()
  );

  const dayKeyToSec = new Map<string, { sec: number; date: Date; playsByTrack: Map<string, number> }>();
  const weekdaySec = new Array<number>(7).fill(0);
  const artistTotals = new Map<
    string,
    { sec: number; plays: number; artUrl: string | null; dominantColor: string }
  >();
  const songTotals = new Map<string, { track: Track | null; title: string; artist: string; album: string; plays: number; sec: number; artUrl: string | null; dominantColor: string }>();
  const albumTotals = new Map<
    string,
    { album: string; artist: string; sec: number; artUrl: string | null; dominantColor: string; trackIds: Set<string> }
  >();

  let totalSec = 0;
  for (const ev of events) {
    totalSec += ev.durationSec;
    const d = new Date(ev.playedAt);
    const m = d.getMonth();
    const dayKey = `${d.getFullYear()}-${String(m + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    monthlySec[m] += ev.durationSec;
    monthlyPlays[m] += 1;
    weekdaySec[d.getDay()] += ev.durationSec;

    const dayEntry = dayKeyToSec.get(dayKey) ?? {
      sec: 0,
      date: new Date(d.getFullYear(), m, d.getDate()),
      playsByTrack: new Map<string, number>(),
    };
    dayEntry.sec += ev.durationSec;
    dayEntry.playsByTrack.set(ev.trackId, (dayEntry.playsByTrack.get(ev.trackId) ?? 0) + 1);
    dayKeyToSec.set(dayKey, dayEntry);

    for (const artistName of splitArtists(ev.artist)) {
      const aEntry = artistTotals.get(artistName) ?? {
        sec: 0,
        plays: 0,
        artUrl: ev.artUrl,
        dominantColor: ev.dominantColor,
      };
      aEntry.sec += ev.durationSec;
      aEntry.plays += 1;
      if (!aEntry.artUrl && ev.artUrl) aEntry.artUrl = ev.artUrl;
      artistTotals.set(artistName, aEntry);

      const mMap = monthlyArtistSec[m];
      const ma = mMap.get(artistName) ?? {
        sec: 0,
        artUrl: ev.artUrl,
        dominantColor: ev.dominantColor,
      };
      ma.sec += ev.durationSec;
      if (!ma.artUrl && ev.artUrl) ma.artUrl = ev.artUrl;
      mMap.set(artistName, ma);
    }

    const sEntry = songTotals.get(ev.trackId) ?? {
      track: trackById.get(ev.trackId) ?? null,
      title: ev.title,
      artist: ev.artist,
      album: ev.album,
      plays: 0,
      sec: 0,
      artUrl: ev.artUrl,
      dominantColor: ev.dominantColor,
    };
    sEntry.plays += 1;
    sEntry.sec += ev.durationSec;
    songTotals.set(ev.trackId, sEntry);

    const albEntry = albumTotals.get(ev.album) ?? {
      album: ev.album,
      artist: ev.artist,
      sec: 0,
      artUrl: ev.artUrl,
      dominantColor: ev.dominantColor,
      trackIds: new Set<string>(),
    };
    albEntry.sec += ev.durationSec;
    albEntry.trackIds.add(ev.trackId);
    if (!albEntry.artUrl && ev.artUrl) albEntry.artUrl = ev.artUrl;
    albumTotals.set(ev.album, albEntry);
  }

  const totalPlays = events.length;
  const totalMinutes = totalPlays > 0 ? Math.max(1, Math.round(totalSec / 60)) : 0;
  const activeDays = dayKeyToSec.size;
  const isLeap = targetYear % 4 === 0 && (targetYear % 100 !== 0 || targetYear % 400 === 0);
  const daysPctOfYear = activeDays > 0 ? Math.max(1, Math.round((activeDays / (isLeap ? 366 : 365)) * 100)) : 0;

  const monthlyMinutes = MONTH_LETTERS.map((letter, idx) => ({
    monthIndex: idx,
    letter,
    shortLabel: MONTH_SHORTS[idx],
    fullName: MONTH_FULL[idx],
    minutes: monthlyPlays[idx] > 0 ? Math.max(1, Math.round(monthlySec[idx] / 60)) : 0,
    plays: monthlyPlays[idx],
  }));

  const sortedMonths = [...monthlyMinutes].filter((m) => m.plays > 0).sort((a, b) => b.minutes - a.minutes);
  const biggestMonth = sortedMonths[0]
    ? {
        monthIndex: sortedMonths[0].monthIndex,
        shortLabel: sortedMonths[0].shortLabel,
        fullName: sortedMonths[0].fullName,
        minutes: sortedMonths[0].minutes,
      }
    : null;

  // First listening day + its top song
  const dayList = Array.from(dayKeyToSec.values()).sort((a, b) => a.date.getTime() - b.date.getTime());
  let firstListeningDay: YearRecapStoryData['firstListeningDay'] = null;
  if (dayList.length > 0) {
    const firstDay = dayList[0];
    let topFirstId: string | null = null;
    let topFirstCount = -1;
    for (const [tid, count] of firstDay.playsByTrack.entries()) {
      if (count > topFirstCount) {
        topFirstCount = count;
        topFirstId = tid;
      }
    }
    firstListeningDay = {
      dateLabel: formatMonthDayLabel(firstDay.date),
      topTrack: (topFirstId ? trackById.get(topFirstId) : null) ?? tracks[0] ?? null,
    };
  } else if (tracks.length > 0) {
    const oldest = [...tracks].sort((a, b) => a.addedAt - b.addedAt)[0];
    firstListeningDay = {
      dateLabel: formatMonthDayLabel(new Date(oldest.addedAt || Date.now())),
      topTrack: oldest,
    };
  }

  // Top artists
  const rankedArtists = Array.from(artistTotals.entries())
    .map(([name, info]) => ({
      name,
      minutes: Math.max(1, Math.round(info.sec / 60)),
      sec: info.sec,
      plays: info.plays,
      artUrl: info.artUrl,
      dominantColor: info.dominantColor,
    }))
    .sort((a, b) => b.sec - a.sec || b.plays - a.plays);

  const fallbackArtists =
    rankedArtists.length > 0
      ? rankedArtists
      : Array.from(
          tracks.reduce((map, t) => {
            for (const name of splitArtists(t.artist)) {
              if (!map.has(name)) {
                map.set(name, {
                  name,
                  minutes: 0,
                  sec: 0,
                  plays: 0,
                  artUrl: t.artUrl,
                  dominantColor: t.dominantColor,
                });
              }
            }
            return map;
          }, new Map<string, { name: string; minutes: number; sec: number; plays: number; artUrl: string | null; dominantColor: string }>())
            .values()
        ).slice(0, 5);

  const topArtistRaw = fallbackArtists[0] ?? null;
  const topArtist = topArtistRaw
    ? {
        name: topArtistRaw.name,
        minutes: topArtistRaw.minutes,
        sharePct: totalSec > 0 ? Math.min(100, Math.max(1, Math.round((topArtistRaw.sec / totalSec) * 100))) : 0,
        artUrl: topArtistRaw.artUrl,
        dominantColor: topArtistRaw.dominantColor,
      }
    : null;

  const topArtists = fallbackArtists.slice(0, 5).map(({ sec: _sec, ...rest }) => rest);

  // Artist of the month
  const artistOfMonth: YearRecapStoryData['artistOfMonth'] = [];
  for (let m = 0; m < 12; m++) {
    const mMap = monthlyArtistSec[m];
    if (mMap.size === 0) continue;
    const best = Array.from(mMap.entries()).sort((a, b) => b[1].sec - a[1].sec)[0];
    if (best) {
      artistOfMonth.push({
        monthIndex: m,
        shortLabel: MONTH_SHORTS[m],
        artist: best[0],
        artUrl: best[1].artUrl,
        dominantColor: best[1].dominantColor,
        minutes: Math.max(1, Math.round(best[1].sec / 60)),
      });
    }
  }

  // Top songs
  const rankedSongs = Array.from(songTotals.values())
    .filter((s): s is typeof s & { track: Track } => Boolean(s.track))
    .sort((a, b) => b.plays - a.plays || b.sec - a.sec)
    .map((s) => ({
      track: s.track,
      plays: s.plays,
      minutes: Math.max(1, Math.round(s.sec / 60)),
    }));

  const topSongs =
    rankedSongs.length > 0
      ? rankedSongs.slice(0, 5)
      : tracks.slice(0, 5).map((track) => ({ track, plays: 0, minutes: 0 }));

  const topSong = topSongs[0] ?? null;

  // Top album
  const rankedAlbums = Array.from(albumTotals.values()).sort((a, b) => b.sec - a.sec);
  let topAlbum: YearRecapStoryData['topAlbum'] = null;
  if (rankedAlbums.length > 0) {
    const best = rankedAlbums[0];
    topAlbum = {
      album: best.album,
      artist: best.artist,
      minutes: Math.max(1, Math.round(best.sec / 60)),
      artUrl: best.artUrl,
      dominantColor: best.dominantColor,
      tracks: tracks.filter((t) => t.album === best.album),
    };
  } else if (tracks.length > 0) {
    const t = tracks[0];
    topAlbum = {
      album: t.album,
      artist: t.artist,
      minutes: 0,
      artUrl: t.artUrl,
      dominantColor: t.dominantColor,
      tracks: tracks.filter((tr) => tr.album === t.album),
    };
  }

  // Biggest day, favorite weekday, longest streak
  const biggestDayRaw =
    dayList.length > 0 ? [...dayList].sort((a, b) => b.sec - a.sec)[0] : null;
  const biggestDay = biggestDayRaw
    ? {
        dateLabel: formatMonthDayLabel(biggestDayRaw.date),
        minutes: Math.max(1, Math.round(biggestDayRaw.sec / 60)),
      }
    : null;

  let favIdx = -1;
  let favSec = 0;
  weekdaySec.forEach((sec, idx) => {
    if (sec > favSec) {
      favSec = sec;
      favIdx = idx;
    }
  });
  const favoriteWeekday = favIdx >= 0 ? WEEKDAYS[favIdx] : null;

  let longestStreakDays = 0;
  let currentStreak = 0;
  let prevDayEpoch: number | null = null;
  for (const dayItem of dayList) {
    const epochDay = Math.floor(
      Date.UTC(dayItem.date.getFullYear(), dayItem.date.getMonth(), dayItem.date.getDate()) /
        86400000
    );
    if (prevDayEpoch !== null && epochDay - prevDayEpoch === 1) {
      currentStreak += 1;
    } else {
      currentStreak = 1;
    }
    if (currentStreak > longestStreakDays) longestStreakDays = currentStreak;
    prevDayEpoch = epochDay;
  }

  return {
    year: targetYear,
    totalMinutes,
    totalPlays,
    uniqueSongs: totalPlays > 0 ? songTotals.size : tracks.length,
    uniqueArtists: totalPlays > 0 ? artistTotals.size : fallbackArtists.length,
    uniqueAlbums: totalPlays > 0 ? albumTotals.size : new Set(tracks.map((t) => t.album)).size,
    activeDays,
    daysPctOfYear,
    monthlyMinutes,
    biggestMonth,
    firstListeningDay,
    topArtist,
    topArtists,
    artistOfMonth,
    topSong,
    topSongs,
    topAlbum,
    biggestDay,
    favoriteWeekday,
    longestStreakDays,
  };
}


