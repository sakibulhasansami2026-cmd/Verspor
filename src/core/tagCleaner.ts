import { parseLrc } from './libraryEngine';
import type { Track } from './types';

export interface ProposedTagFix {
  trackId: string;
  fileName: string;
  before: {
    title: string;
    artist: string;
    album: string;
  };
  after: {
    title: string;
    artist: string;
    album: string;
  };
  reasons: string[];
}

function cleanSpacesAndNoise(raw: string): string {
  return raw
    .replace(/_/g, ' ')
    .replace(/\[(?:FLAC|24[- ]?bit|16[- ]?bit|Hi-Res|Master|MQA|DSD|320kbps|WEB|CD|Lossless)[^\]]*\]/gi, '')
    .replace(/\((?:Official\s*(?:Audio|Video|Lyric\s*Video)|HQ|HD|Hi-Res|24bit[-\s/\d]*kHz)\)/gi, '')
    .replace(/\b(?:www\.[a-z0-9.-]+\.[a-z]{2,}|flacattack\.org|lossless-club)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function stripLeadingTrackNumber(title: string): string {
  return title.replace(/^\d{1,3}\s*[-._)]\s+/, '').trim();
}

export function cleanTrackMetadataProposal(track: Track): ProposedTagFix | null {
  const reasons: string[] = [];
  let nextTitle = cleanSpacesAndNoise(track.title || '');
  let nextArtist = cleanSpacesAndNoise(track.artist || '');
  let nextAlbum = cleanSpacesAndNoise(track.album || '');

  const stripped = stripLeadingTrackNumber(nextTitle);
  if (stripped && stripped !== nextTitle) {
    nextTitle = stripped;
    reasons.push('Removed leading track number');
  }

  // Split "Artist - Title" if artist is missing/unknown or title holds delimiter
  const isUnknownArtist =
    !nextArtist || /^(unknown(\s+artist)?|<unknown>|various)$/i.test(nextArtist);
  if (isUnknownArtist && nextTitle.includes(' - ')) {
    const [left, ...rest] = nextTitle.split(' - ');
    const candidateArtist = left.trim();
    const candidateTitle = rest.join(' - ').trim();
    if (candidateArtist && candidateTitle) {
      nextArtist = candidateArtist;
      nextTitle = candidateTitle;
      reasons.push('Extracted Artist & Title');
    }
  }

  if (nextTitle !== track.title && !reasons.includes('Removed leading track number')) {
    reasons.push('Cleaned filename clutter');
  }
  if (nextArtist !== track.artist && !reasons.includes('Extracted Artist & Title')) {
    reasons.push('Normalized Artist tag');
  }
  if (nextAlbum !== track.album) {
    reasons.push('Normalized Album tag');
  }
  if (!nextArtist) {
    nextArtist = track.artist || 'Unknown Artist';
  }
  if (!nextAlbum || /^<unknown>$/i.test(nextAlbum)) {
    nextAlbum = 'Singles';
    if (nextAlbum !== track.album) reasons.push('Replaced <unknown> album');
  }
  if (!nextTitle) {
    nextTitle = track.title;
  }

  const changed =
    nextTitle !== track.title || nextArtist !== track.artist || nextAlbum !== track.album;
  if (!changed) return null;

  return {
    trackId: track.id,
    fileName: track.fileName,
    before: {
      title: track.title,
      artist: track.artist,
      album: track.album,
    },
    after: {
      title: nextTitle,
      artist: nextArtist,
      album: nextAlbum,
    },
    reasons: reasons.length > 0 ? reasons : ['Cleaned metadata formatting'],
  };
}

export function buildBatchTagFixes(tracks: Track[]): ProposedTagFix[] {
  const proposals: ProposedTagFix[] = [];
  for (const t of tracks) {
    const fix = cleanTrackMetadataProposal(t);
    if (fix) proposals.push(fix);
  }
  return proposals;
}

function formatLrcTimestamp(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const hundredths = Math.min(99, Math.round((clamped - Math.floor(clamped)) * 100));
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}]`;
}

export function formatTrackToLrcDocument(track: Track): string | null {
  const offsetMs = track.lyricsOffsetMs ?? 0;
  const parsed = parseLrc(track.lrcLyrics || '', offsetMs);
  const headerLines = [
    `[ti:${track.title}]`,
    `[ar:${track.artist}]`,
    `[al:${track.album}]`,
  ];

  if (parsed.length > 0) {
    const body = parsed.map((line) => `${formatLrcTimestamp(line.timeSec)}${line.text}`);
    return [...headerLines, '', ...body, ''].join('\n');
  }

  const plain = track.plainLyrics?.trim() || track.lrcLyrics?.trim();
  if (!plain) return null;

  return [...headerLines, '', plain, ''].join('\n');
}

export function getLrcDownloadFilename(track: Track): string {
  const baseName = track.fileName
    ? track.fileName.replace(/\.[^.]+$/, '')
    : `${track.artist} - ${track.title}`;
  const safe = baseName.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'lyrics';
  return `${safe}.lrc`;
}
