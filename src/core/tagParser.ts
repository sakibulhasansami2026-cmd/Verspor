/**
 * Pure binary audio metadata, artwork, and embedded lyrics parser.
 * Supports:
 * - MP3 ID3v2.2 / v2.3 / v2.4 (TIT2, TPE1, TALB, TPE2, TCON, TYER/TDRC, TRCK, USLT, SYLT, APIC)
 * - FLAC Metadata Blocks (STREAMINFO, VORBIS_COMMENT including LYRICS/UNSYNCEDLYRICS/SYNCEDLYRICS, METADATA_BLOCK_PICTURE)
 * - MP4 / M4A / ALAC atoms (moov.udta.meta.ilst: ©nam, ©ART, ©alb, aART, ©day, ©gen, ©lyr, covr)
 */

import type { CueChapter } from './types';

export interface ExtractedAudioTags {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  genre?: string;
  year?: number;
  trackNumber?: number;
  totalTracks?: number;
  discNumber?: number;
  totalDiscs?: number;
  composer?: string;
  conductor?: string;
  lyricist?: string;
  performer?: string;
  bpm?: number;
  isrc?: string;
  publisher?: string;
  catalogNumber?: string;
  copyright?: string;
  encoder?: string;
  comment?: string;
  mood?: string;
  language?: string;
  grouping?: string;
  replayGainTrackDb?: number;
  replayGainAlbumDb?: number;
  replayGainTrackPeak?: number;
  replayGainAlbumPeak?: number;
  lrcLyrics?: string;
  plainLyrics?: string;
  artworkBytes?: Uint8Array;
  artworkMime?: string;
  sampleRateHz?: number;
  bitDepth?: 16 | 24 | 32;
  channels?: number;
  totalSamples?: number;
  durationSec?: number;
  md5Signature?: string;
  cueChapters?: CueChapter[];
  rawTags?: Record<string, string[]>;
}

function pushRawTag(tags: ExtractedAudioTags, key: string, value: string): void {
  const cleanKey = key.trim();
  const cleanVal = value.trim();
  if (!cleanKey || !cleanVal) return;
  if (!tags.rawTags) tags.rawTags = {};
  const list = tags.rawTags[cleanKey] ?? [];
  if (!list.includes(cleanVal)) {
    list.push(cleanVal);
  }
  tags.rawTags[cleanKey] = list;
}

function parseSlashPair(raw: string): { num?: number; total?: number } {
  const parts = raw.split('/').map((p) => parseInt(p.trim(), 10));
  return {
    num: !Number.isNaN(parts[0]) && parts[0] > 0 ? parts[0] : undefined,
    total: !Number.isNaN(parts[1]) && parts[1] > 0 ? parts[1] : undefined,
  };
}

function readU16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readU24BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 16) | ((bytes[offset + 1] ?? 0) << 8) | (bytes[offset + 2] ?? 0);
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) >>> 0) +
    ((bytes[offset + 1] ?? 0) << 16) +
    ((bytes[offset + 2] ?? 0) << 8) +
    (bytes[offset + 3] ?? 0)
  );
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) +
    ((bytes[offset + 1] ?? 0) << 8) +
    ((bytes[offset + 2] ?? 0) << 16) +
    (((bytes[offset + 3] ?? 0) << 24) >>> 0)
  );
}

function readSyncSafe32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 21) |
    ((bytes[offset + 1] ?? 0) << 14) |
    ((bytes[offset + 2] ?? 0) << 7) |
    (bytes[offset + 3] ?? 0)
  );
}

function decodeTextBytes(bytes: Uint8Array, encodingByte: number): string {
  if (bytes.length === 0) return '';
  try {
    if (encodingByte === 0) {
      // ISO-8859-1 / Latin1
      let out = '';
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === 0) break;
        out += String.fromCharCode(bytes[i]);
      }
      return out.trim();
    }
    if (encodingByte === 1 || encodingByte === 2) {
      // UTF-16 with or without BOM
      let start = 0;
      let littleEndian = encodingByte === 1;
      if (bytes.length >= 2) {
        if (bytes[0] === 0xff && bytes[1] === 0xfe) {
          littleEndian = true;
          start = 2;
        } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
          littleEndian = false;
          start = 2;
        } else if (encodingByte === 2) {
          littleEndian = false;
        }
      }
      const codeUnits: number[] = [];
      for (let i = start; i + 1 < bytes.length; i += 2) {
        const unit = littleEndian
          ? bytes[i] | (bytes[i + 1] << 8)
          : (bytes[i] << 8) | bytes[i + 1];
        if (unit === 0) break;
        codeUnits.push(unit);
      }
      return String.fromCharCode(...codeUnits).trim();
    }
    // UTF-8 (encoding === 3)
    const sliceEnd = bytes.indexOf(0);
    const view = sliceEnd >= 0 ? bytes.subarray(0, sliceEnd) : bytes;
    return new TextDecoder('utf-8').decode(view).trim();
  } catch {
    return '';
  }
}

function findNullTerminator(bytes: Uint8Array, start: number, encodingByte: number): number {
  if (encodingByte === 1 || encodingByte === 2) {
    for (let i = start; i + 1 < bytes.length; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i++) {
    if (bytes[i] === 0) return i;
  }
  return bytes.length;
}

function nullTerminatorWidth(encodingByte: number): number {
  return encodingByte === 1 || encodingByte === 2 ? 2 : 1;
}

export function classifyLyricsText(rawText: string): { lrcLyrics?: string; plainLyrics?: string } {
  const trimmed = rawText.replace(/\r\n/g, '\n').trim();
  if (!trimmed) return {};
  if (/\[\d{2}:\d{2}(?:\.\d{2,3})?\]/.test(trimmed)) {
    return { lrcLyrics: trimmed };
  }
  return { plainLyrics: trimmed };
}

function formatMsToLrcTimestamp(ms: number): string {
  const safe = Math.max(0, ms);
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const cs = Math.floor((safe % 1000) / 10);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

export function parseId3v2Tags(bytes: Uint8Array): ExtractedAudioTags {
  const tags: ExtractedAudioTags = {};
  if (bytes.length < 10) return tags;
  if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return tags; // "ID3"

  const versionMajor = bytes[3];
  const flags = bytes[5];
  const tagSize = readSyncSafe32(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let pos = 10;
  // Extended header (ID3v2.3/v2.4)
  if ((flags & 0x40) !== 0 && pos + 4 <= tagEnd) {
    const extSize = versionMajor === 4 ? readSyncSafe32(bytes, pos) : readU32BE(bytes, pos) + 4;
    pos += Math.max(4, extSize);
  }

  const ascii = new TextDecoder('ascii');

  while (pos < tagEnd) {
    if (versionMajor === 2) {
      if (pos + 6 > tagEnd) break;
      if (bytes[pos] === 0) break;
      const frameId = ascii.decode(bytes.subarray(pos, pos + 3));
      const frameSize = readU24BE(bytes, pos + 3);
      pos += 6;
      if (frameSize <= 0 || pos + frameSize > tagEnd) break;
      const payload = bytes.subarray(pos, pos + frameSize);
      pos += frameSize;

      const enc = payload[0] ?? 0;
      const text = decodeTextBytes(payload.subarray(1), enc);
      if (frameId === 'TT2' && text) tags.title = text;
      else if (frameId === 'TP1' && text) tags.artist = text;
      else if (frameId === 'TAL' && text) tags.album = text;
      else if (frameId === 'TYE' && text) tags.year = parseInt(text.slice(0, 4), 10) || undefined;
      else if (frameId === 'ULT' && payload.length > 4) {
        const lrcSplit = classifyLyricsText(decodeTextBytes(payload.subarray(5), enc));
        if (lrcSplit.lrcLyrics) tags.lrcLyrics = lrcSplit.lrcLyrics;
        if (lrcSplit.plainLyrics) tags.plainLyrics = lrcSplit.plainLyrics;
      }
      continue;
    }

    if (pos + 10 > tagEnd) break;
    if (bytes[pos] === 0) break;
    const frameId = ascii.decode(bytes.subarray(pos, pos + 4));
    const frameSize = versionMajor === 4 ? readSyncSafe32(bytes, pos + 4) : readU32BE(bytes, pos + 4);
    pos += 10;
    if (frameSize <= 0 || pos + frameSize > tagEnd) break;
    const payload = bytes.subarray(pos, pos + frameSize);
    pos += frameSize;

    if (frameId.startsWith('T') && frameId !== 'TXXX' && payload.length > 1) {
      const enc = payload[0];
      const text = decodeTextBytes(payload.subarray(1), enc);
      if (!text) continue;
      pushRawTag(tags, frameId, text);
      if (frameId === 'TIT2') tags.title = text;
      else if (frameId === 'TPE1') tags.artist = text;
      else if (frameId === 'TALB') tags.album = text;
      else if (frameId === 'TPE2') tags.albumArtist = text;
      else if (frameId === 'TCOM') tags.composer = text;
      else if (frameId === 'TPE3') tags.conductor = text;
      else if (frameId === 'TEXT') tags.lyricist = text;
      else if (frameId === 'TPUB') tags.publisher = text;
      else if (frameId === 'TCOP') tags.copyright = text;
      else if (frameId === 'TENC' || frameId === 'TSSE') tags.encoder = text;
      else if (frameId === 'TLAN') tags.language = text;
      else if (frameId === 'TIT1') tags.grouping = text;
      else if (frameId === 'TMOO') tags.mood = text;
      else if (frameId === 'TSRC') tags.isrc = text;
      else if (frameId === 'TBPM') {
        const bpm = parseFloat(text);
        if (!Number.isNaN(bpm) && bpm > 0) tags.bpm = Math.round(bpm);
      } else if (frameId === 'TCON') tags.genre = text.replace(/^\(\d+\)/, '').trim() || text;
      else if (frameId === 'TYER' || frameId === 'TDRC' || frameId === 'TDOR') {
        const y = parseInt(text.slice(0, 4), 10);
        if (!Number.isNaN(y) && y > 1900 && y < 2100 && !tags.year) tags.year = y;
      } else if (frameId === 'TRCK') {
        const { num, total } = parseSlashPair(text);
        if (num) tags.trackNumber = num;
        if (total) tags.totalTracks = total;
      } else if (frameId === 'TPOS') {
        const { num, total } = parseSlashPair(text);
        if (num) tags.discNumber = num;
        if (total) tags.totalDiscs = total;
      }
    } else if (frameId === 'TXXX' && payload.length > 2) {
      const enc = payload[0];
      const descEnd = findNullTerminator(payload, 1, enc);
      const desc = decodeTextBytes(payload.subarray(1, descEnd), enc).toUpperCase();
      const valStart = Math.min(payload.length, descEnd + nullTerminatorWidth(enc));
      const val = decodeTextBytes(payload.subarray(valStart), enc);
      if (desc && val) {
        pushRawTag(tags, `TXXX:${desc}`, val);
        if (desc === 'REPLAYGAIN_TRACK_GAIN') {
          const g = parseFloat(val);
          if (!Number.isNaN(g)) tags.replayGainTrackDb = g;
        } else if (desc === 'REPLAYGAIN_ALBUM_GAIN') {
          const g = parseFloat(val);
          if (!Number.isNaN(g)) tags.replayGainAlbumDb = g;
        } else if (desc === 'REPLAYGAIN_TRACK_PEAK') {
          const pk = parseFloat(val);
          if (!Number.isNaN(pk)) tags.replayGainTrackPeak = pk;
        } else if (desc === 'REPLAYGAIN_ALBUM_PEAK') {
          const pk = parseFloat(val);
          if (!Number.isNaN(pk)) tags.replayGainAlbumPeak = pk;
        } else if (desc === 'CATALOGNUMBER') {
          tags.catalogNumber = val;
        } else if (desc === 'LYRICS' || desc === 'SYNCEDLYRICS' || desc === 'UNSYNCEDLYRICS') {
          const classified = classifyLyricsText(val);
          if (classified.lrcLyrics) tags.lrcLyrics = classified.lrcLyrics;
          else if (classified.plainLyrics && !tags.plainLyrics) tags.plainLyrics = classified.plainLyrics;
        }
      }
    } else if (frameId === 'COMM' && payload.length > 4) {
      const enc = payload[0];
      const descEnd = findNullTerminator(payload, 4, enc);
      const bodyStart = Math.min(payload.length, descEnd + nullTerminatorWidth(enc));
      const text = decodeTextBytes(payload.subarray(bodyStart), enc);
      if (text) {
        tags.comment = tags.comment ? `${tags.comment}\n${text}` : text;
        pushRawTag(tags, 'COMMENT', text);
      }
    } else if (frameId === 'USLT' && payload.length > 4) {
      const enc = payload[0];
      const descEnd = findNullTerminator(payload, 4, enc);
      const lyricsStart = Math.min(payload.length, descEnd + nullTerminatorWidth(enc));
      const body = decodeTextBytes(payload.subarray(lyricsStart), enc);
      const classified = classifyLyricsText(body);
      if (classified.lrcLyrics) tags.lrcLyrics = classified.lrcLyrics;
      else if (classified.plainLyrics && !tags.plainLyrics) tags.plainLyrics = classified.plainLyrics;
    } else if (frameId === 'SYLT' && payload.length > 6) {
      const enc = payload[0];
      const timestampFormat = payload[4]; // 2 = milliseconds
      const descEnd = findNullTerminator(payload, 6, enc);
      let cursor = Math.min(payload.length, descEnd + nullTerminatorWidth(enc));
      const lrcLines: string[] = [];
      let currentLine = '';
      let currentTs = 0;

      while (cursor < payload.length) {
        const term = findNullTerminator(payload, cursor, enc);
        const textChunk = decodeTextBytes(payload.subarray(cursor, term), enc);
        cursor = term + nullTerminatorWidth(enc);
        if (cursor + 4 > payload.length) break;
        const tsRaw = readU32BE(payload, cursor);
        cursor += 4;
        const tsMs = timestampFormat === 2 ? tsRaw : tsRaw * 26;
        if (!currentLine) currentTs = tsMs;
        currentLine += (currentLine ? ' ' : '') + textChunk;
        if (textChunk.includes('\n') || cursor >= payload.length || textChunk.length > 25) {
          const clean = currentLine.replace(/\r?\n/g, ' ').trim();
          if (clean) lrcLines.push(`${formatMsToLrcTimestamp(currentTs)}${clean}`);
          currentLine = '';
        }
      }
      if (currentLine.trim()) {
        lrcLines.push(`${formatMsToLrcTimestamp(currentTs)}${currentLine.trim()}`);
      }
      if (lrcLines.length > 0) {
        tags.lrcLyrics = lrcLines.join('\n');
      }
    } else if (frameId === 'APIC' && payload.length > 4 && !tags.artworkBytes) {
      const enc = payload[0];
      const mimeEnd = payload.indexOf(0, 1);
      if (mimeEnd > 1) {
        const mime = decodeTextBytes(payload.subarray(1, mimeEnd), 0) || 'image/jpeg';
        const picTypePos = mimeEnd + 1;
        const descStart = picTypePos + 1;
        const descEnd = findNullTerminator(payload, descStart, enc);
        const imgStart = Math.min(payload.length, descEnd + nullTerminatorWidth(enc));
        if (imgStart < payload.length) {
          tags.artworkMime = mime.includes('/') ? mime : 'image/jpeg';
          tags.artworkBytes = payload.slice(imgStart);
        }
      }
    }
  }

  return tags;
}

export function parseFlacMetadata(bytes: Uint8Array): ExtractedAudioTags {
  const tags: ExtractedAudioTags = {};
  if (bytes.length < 42) return tags;
  if (bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43) {
    return tags; // not "fLaC"
  }

  const utf8 = new TextDecoder('utf-8');
  let offset = 4;

  while (offset + 4 <= bytes.length) {
    const header = bytes[offset];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockSize = readU24BE(bytes, offset + 1);
    offset += 4;
    if (offset + blockSize > bytes.length) break;

    const block = bytes.subarray(offset, offset + blockSize);
    offset += blockSize;

    if (blockType === 0 && block.length >= 18) {
      // STREAMINFO
      const b10 = block[10];
      const b11 = block[11];
      const b12 = block[12];
      const b13 = block[13];
      const b14 = block[14];
      const b15 = block[15];
      const b16 = block[16];
      const b17 = block[17];

      const sampleRateHz = (b10 << 12) | (b11 << 4) | (b12 >> 4);
      const channels = ((b12 >> 1) & 0x07) + 1;
      const rawBps = (((b12 & 0x01) << 4) | (b13 >> 4)) + 1;
      const bitDepth: 16 | 24 | 32 = rawBps >= 32 ? 32 : rawBps >= 24 ? 24 : 16;
      const high4 = b13 & 0x0f;
      const low32 = (((b14 << 24) >>> 0) + (b15 << 16) + (b16 << 8) + b17);
      const totalSamples = high4 * 4294967296 + low32;

      if (sampleRateHz > 0) {
        tags.sampleRateHz = sampleRateHz;
        tags.channels = channels;
        tags.bitDepth = bitDepth;
        tags.totalSamples = totalSamples;
        if (totalSamples > 0) {
          tags.durationSec = Math.round(totalSamples / sampleRateHz);
        }
      }
      if (block.length >= 34) {
        let md5Hex = '';
        for (let m = 18; m < 34; m++) {
          md5Hex += block[m].toString(16).padStart(2, '0');
        }
        if (/^[0-9a-f]{32}$/.test(md5Hex) && !/^0+$/.test(md5Hex)) {
          tags.md5Signature = md5Hex;
        }
      }
    } else if (blockType === 4 && block.length >= 8) {
      // VORBIS_COMMENT (little-endian lengths)
      let p = 0;
      const vendorLen = readU32LE(block, p);
      p += 4;
      if (vendorLen > 0 && p + vendorLen <= block.length) {
        const vendor = utf8.decode(block.subarray(p, p + vendorLen)).trim();
        if (vendor) {
          pushRawTag(tags, 'VENDOR', vendor);
          if (!tags.encoder) tags.encoder = vendor;
        }
      }
      p += vendorLen;
      if (p + 4 <= block.length) {
        const count = readU32LE(block, p);
        p += 4;
        for (let i = 0; i < count && p + 4 <= block.length; i++) {
          const len = readU32LE(block, p);
          p += 4;
          if (len <= 0 || p + len > block.length) break;
          const comment = utf8.decode(block.subarray(p, p + len));
          p += len;
          const eq = comment.indexOf('=');
          if (eq <= 0) continue;
          const key = comment.slice(0, eq).toUpperCase().trim();
          const val = comment.slice(eq + 1).trim();
          if (!val) continue;

          if (
            key !== 'LYRICS' &&
            key !== 'SYNCEDLYRICS' &&
            key !== 'UNSYNCEDLYRICS' &&
            key !== 'UNSYNCED LYRICS'
          ) {
            pushRawTag(tags, key, val);
          }

          if (key === 'TITLE') tags.title = tags.title ? `${tags.title}; ${val}` : val;
          else if (key === 'ARTIST') tags.artist = tags.artist ? `${tags.artist}, ${val}` : val;
          else if (key === 'ALBUM') tags.album = val;
          else if (key === 'ALBUMARTIST' || key === 'ALBUM ARTIST') tags.albumArtist = val;
          else if (key === 'GENRE') tags.genre = tags.genre ? `${tags.genre}, ${val}` : val;
          else if (key === 'COMPOSER') tags.composer = tags.composer ? `${tags.composer}, ${val}` : val;
          else if (key === 'CONDUCTOR') tags.conductor = val;
          else if (key === 'LYRICIST' || key === 'WRITER') tags.lyricist = val;
          else if (key === 'PERFORMER') tags.performer = tags.performer ? `${tags.performer}, ${val}` : val;
          else if (key === 'ISRC') tags.isrc = val;
          else if (key === 'LABEL' || key === 'ORGANIZATION' || key === 'PUBLISHER' || key === 'RECORDLABEL') {
            tags.publisher = val;
          } else if (key === 'CATALOGNUMBER' || key === 'CATALOG') {
            tags.catalogNumber = val;
          } else if (key === 'COPYRIGHT') {
            tags.copyright = val;
          } else if (key === 'ENCODER' || key === 'ENCODEDBY' || key === 'ENCODED-BY' || key === 'ENCODING') {
            tags.encoder = val;
          } else if (key === 'COMMENT' || key === 'DESCRIPTION') {
            tags.comment = tags.comment ? `${tags.comment}\n${val}` : val;
          } else if (key === 'MOOD') {
            tags.mood = val;
          } else if (key === 'LANGUAGE') {
            tags.language = val;
          } else if (key === 'GROUPING' || key === 'CONTENTGROUP') {
            tags.grouping = val;
          } else if (key === 'BPM' || key === 'TEMPO') {
            const bpm = parseFloat(val);
            if (!Number.isNaN(bpm) && bpm > 0) tags.bpm = Math.round(bpm);
          } else if (key === 'DATE' || key === 'YEAR' || key === 'ORIGINALDATE') {
            const y = parseInt(val.slice(0, 4), 10);
            if (!Number.isNaN(y) && y > 1900 && y < 2100 && !tags.year) tags.year = y;
          } else if (key === 'TRACKNUMBER') {
            const { num, total } = parseSlashPair(val);
            if (num) tags.trackNumber = num;
            if (total) tags.totalTracks = total;
          } else if (key === 'TRACKTOTAL' || key === 'TOTALTRACKS') {
            const n = parseInt(val, 10);
            if (!Number.isNaN(n) && n > 0) tags.totalTracks = n;
          } else if (key === 'DISCNUMBER') {
            const { num, total } = parseSlashPair(val);
            if (num) tags.discNumber = num;
            if (total) tags.totalDiscs = total;
          } else if (key === 'DISCTOTAL' || key === 'TOTALDISCS') {
            const n = parseInt(val, 10);
            if (!Number.isNaN(n) && n > 0) tags.totalDiscs = n;
          } else if (key === 'REPLAYGAIN_TRACK_GAIN') {
            const g = parseFloat(val);
            if (!Number.isNaN(g)) tags.replayGainTrackDb = g;
          } else if (key === 'REPLAYGAIN_ALBUM_GAIN') {
            const g = parseFloat(val);
            if (!Number.isNaN(g)) tags.replayGainAlbumDb = g;
          } else if (key === 'REPLAYGAIN_TRACK_PEAK') {
            const pk = parseFloat(val);
            if (!Number.isNaN(pk)) tags.replayGainTrackPeak = pk;
          } else if (key === 'REPLAYGAIN_ALBUM_PEAK') {
            const pk = parseFloat(val);
            if (!Number.isNaN(pk)) tags.replayGainAlbumPeak = pk;
          } else if (
            key === 'LYRICS' ||
            key === 'SYNCEDLYRICS' ||
            key === 'UNSYNCEDLYRICS' ||
            key === 'UNSYNCED LYRICS'
          ) {
            const classified = classifyLyricsText(val);
            if (classified.lrcLyrics) tags.lrcLyrics = classified.lrcLyrics;
            else if (classified.plainLyrics && !tags.plainLyrics) tags.plainLyrics = classified.plainLyrics;
          }
        }
      }
    } else if (blockType === 5 && block.length >= 396) {
      // FLAC CUESHEET metadata block
      const sr = tags.sampleRateHz || 44100;
      const trackCount = block[395];
      let p = 396;
      const chapters: CueChapter[] = [];
      for (let t = 0; t < trackCount && p + 36 <= block.length; t++) {
        const hi = readU32BE(block, p);
        const lo = readU32BE(block, p + 4);
        const sampleOffset = hi * 4294967296 + lo;
        const trackNum = block[p + 8];
        const numIndices = block[p + 35];
        p += 36;
        let firstIndexOffset = 0;
        for (let idx = 0; idx < numIndices && p + 12 <= block.length; idx++) {
          const iHi = readU32BE(block, p);
          const iLo = readU32BE(block, p + 4);
          const idxNum = block[p + 8];
          if (idxNum === 1 || idx === 0) {
            firstIndexOffset = iHi * 4294967296 + iLo;
          }
          p += 12;
        }
        // Track 170 (0xAA) is FLAC lead-out
        if (trackNum !== 170 && trackNum > 0) {
          chapters.push({
            trackNumber: trackNum,
            title: `Chapter ${String(trackNum).padStart(2, '0')}`,
            performer: tags.artist || 'Embedded CUE',
            startSec: Math.round(((sampleOffset + firstIndexOffset) / sr) * 10) / 10,
          });
        }
      }
      if (chapters.length > 0) {
        tags.cueChapters = chapters;
      }
    } else if (blockType === 6 && block.length >= 32 && !tags.artworkBytes) {
      // METADATA_BLOCK_PICTURE
      let p = 4; // skip picture type
      const mimeLen = readU32BE(block, p);
      p += 4;
      if (p + mimeLen + 4 <= block.length) {
        const mime = utf8.decode(block.subarray(p, p + mimeLen)) || 'image/jpeg';
        p += mimeLen;
        const descLen = readU32BE(block, p);
        p += 4 + descLen + 16; // skip width, height, depth, colors (4*4)
        if (p + 4 <= block.length) {
          const dataLen = readU32BE(block, p);
          p += 4;
          if (dataLen > 0 && p + dataLen <= block.length) {
            tags.artworkMime = mime.includes('/') ? mime : 'image/jpeg';
            tags.artworkBytes = block.slice(p, p + dataLen);
          }
        }
      }
    }

    if (isLast) break;
  }

  return tags;
}

export function parseMp4Atoms(bytes: Uint8Array): ExtractedAudioTags {
  const tags: ExtractedAudioTags = {};
  if (bytes.length < 16) return tags;

  const ascii = new TextDecoder('ascii');
  const utf8 = new TextDecoder('utf-8');

  const walkAtoms = (start: number, end: number, insideIlst = false) => {
    let pos = start;
    while (pos + 8 <= end) {
      let size = readU32BE(bytes, pos);
      const atomType = ascii.decode(bytes.subarray(pos + 4, pos + 8));
      let headerLen = 8;
      if (size === 1 && pos + 16 <= end) {
        // 64-bit extended size (treat low 32 bits for bounded buffers)
        size = readU32BE(bytes, pos + 12);
        headerLen = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < headerLen || pos + size > end) break;

      const bodyStart = pos + headerLen;
      const bodyEnd = pos + size;

      if (atomType === 'moov' || atomType === 'udta' || atomType === 'trak' || atomType === 'mdia') {
        walkAtoms(bodyStart, bodyEnd, false);
      } else if (atomType === 'meta') {
        // FullBox: 4 bytes version/flags before child atoms
        if (bodyStart + 4 < bodyEnd) walkAtoms(bodyStart + 4, bodyEnd, false);
      } else if (atomType === 'ilst') {
        walkAtoms(bodyStart, bodyEnd, true);
      } else if (insideIlst) {
        // Look inside data sub-atom
        let sub = bodyStart;
        while (sub + 16 <= bodyEnd) {
          const subSize = readU32BE(bytes, sub);
          const subType = ascii.decode(bytes.subarray(sub + 4, sub + 8));
          if (subSize < 16 || sub + subSize > bodyEnd) break;
          if (subType === 'data') {
            const dataType = readU32BE(bytes, sub + 8);
            const valBytes = bytes.subarray(sub + 16, sub + subSize);
            if (atomType === 'covr' && !tags.artworkBytes) {
              tags.artworkMime = dataType === 14 ? 'image/png' : 'image/jpeg';
              tags.artworkBytes = valBytes.slice();
            } else if (dataType === 1) {
              const text = utf8.decode(valBytes).trim();
              pushRawTag(tags, atomType, text);
              if (atomType === '\u00a9nam') tags.title = text;
              else if (atomType === '\u00a9ART') tags.artist = text;
              else if (atomType === '\u00a9alb') tags.album = text;
              else if (atomType === 'aART') tags.albumArtist = text;
              else if (atomType === '\u00a9gen') tags.genre = text;
              else if (atomType === '\u00a9wrt') tags.composer = text;
              else if (atomType === '\u00a9cmt') tags.comment = text;
              else if (atomType === '\u00a9too') tags.encoder = text;
              else if (atomType === '\u00a9grp') tags.grouping = text;
              else if (atomType === 'cprt') tags.copyright = text;
              else if (atomType === '\u00a9day') {
                const y = parseInt(text.slice(0, 4), 10);
                if (!Number.isNaN(y)) tags.year = y;
              } else if (atomType === '\u00a9lyr') {
                const classified = classifyLyricsText(text);
                if (classified.lrcLyrics) tags.lrcLyrics = classified.lrcLyrics;
                else if (classified.plainLyrics) tags.plainLyrics = classified.plainLyrics;
              }
            } else if (atomType === 'trkn' && valBytes.length >= 4) {
              tags.trackNumber = readU16BE(valBytes, 2);
              if (valBytes.length >= 6) {
                const tot = readU16BE(valBytes, 4);
                if (tot > 0) tags.totalTracks = tot;
              }
            } else if (atomType === 'disk' && valBytes.length >= 4) {
              tags.discNumber = readU16BE(valBytes, 2);
              if (valBytes.length >= 6) {
                const tot = readU16BE(valBytes, 4);
                if (tot > 0) tags.totalDiscs = tot;
              }
            } else if (atomType === 'tmpo' && valBytes.length >= 2) {
              tags.bpm = readU16BE(valBytes, 0);
            }
          }
          sub += subSize;
        }
      }

      pos += size;
    }
  };

  walkAtoms(0, bytes.length, false);
  return tags;
}

/**
 * Decodes .lrc / .txt lyric files reliably across UTF-8 (with/without BOM),
 * UTF-16LE BOM, and UTF-16BE BOM (common on Windows/Android lyric editors).
 */
export function decodeLyricsFileText(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  let text = '';
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    text = new TextDecoder('utf-16le').decode(bytes.subarray(2));
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    text = new TextDecoder('utf-16be').decode(bytes.subarray(2));
  } else {
    const start =
      bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
    text = new TextDecoder('utf-8').decode(bytes.subarray(start));
  }
  return text.replace(/\u0000/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

export async function readLyricsTextFromFile(file: File): Promise<string> {
  // Guard against accidental selection of huge non-lyric files (e.g. audio selected under */*)
  const maxBytes = 2 * 1024 * 1024;
  const slice = file.size > maxBytes ? file.slice(0, maxBytes) : file;
  const bytes = new Uint8Array(await slice.arrayBuffer());
  return decodeLyricsFileText(bytes);
}

const MAX_TAG_HEADER_BYTES = 8 * 1024 * 1024;

function findFlacMetadataEndOffset(bytes: Uint8Array): { complete: boolean; endOffset: number } {
  if (bytes.length < 8) return { complete: false, endOffset: 65_536 };
  if (bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43) {
    return { complete: true, endOffset: bytes.length };
  }
  let pos = 4;
  while (pos + 4 <= bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockLen = readU24BE(bytes, pos + 1);
    const nextPos = pos + 4 + blockLen;
    if (isLast) {
      return { complete: nextPos <= bytes.length, endOffset: nextPos };
    }
    if (nextPos > bytes.length) {
      return { complete: false, endOffset: nextPos };
    }
    pos = nextPos;
  }
  return { complete: false, endOffset: Math.max(bytes.length * 2, 262_144) };
}

export function parseWavHeader(bytes: Uint8Array): ExtractedAudioTags {
  const result: ExtractedAudioTags = {};
  if (bytes.length < 44) return result;
  if (
    bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46 || // RIFF
    bytes[8] !== 0x57 || bytes[9] !== 0x41 || bytes[10] !== 0x56 || bytes[11] !== 0x45 // WAVE
  ) {
    return result;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 12;
  let byteRate = 0;
  let dataSize = 0;

  while (pos + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    const chunkSize = view.getUint32(pos + 4, true);
    const bodyStart = pos + 8;

    if (id === 'fmt ' && bodyStart + 16 <= bytes.length) {
      const channels = view.getUint16(bodyStart + 2, true);
      const sampleRateHz = view.getUint32(bodyStart + 4, true);
      byteRate = view.getUint32(bodyStart + 8, true);
      const bitsPerSample = view.getUint16(bodyStart + 14, true);
      if (channels > 0) result.channels = channels;
      if (sampleRateHz > 0) result.sampleRateHz = sampleRateHz;
      if (bitsPerSample === 16 || bitsPerSample === 24 || bitsPerSample === 32) {
        result.bitDepth = bitsPerSample;
      } else if (bitsPerSample > 24) {
        result.bitDepth = 32;
      } else if (bitsPerSample > 16) {
        result.bitDepth = 24;
      } else if (bitsPerSample > 0) {
        result.bitDepth = 16;
      }
    } else if (id === 'data') {
      dataSize = chunkSize;
      break;
    }

    pos = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (byteRate > 0 && dataSize > 0) {
    result.durationSec = Math.max(0.1, dataSize / byteRate);
  }
  return result;
}

export async function extractAudioTagsFromFile(file: File): Promise<ExtractedAudioTags> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  try {
    if (file.size === 0) return {};

    // WAV: read header chunks (typically first 4KB) for exact PCM metadata and duration
    if (ext === 'wav' || ext === 'wave') {
      const headBytes = new Uint8Array(await file.slice(0, Math.min(file.size, 65_536)).arrayBuffer());
      const parsed = parseWavHeader(headBytes);
      return parsed;
    }

    // MP3: read only 10-byte ID3 header first instead of 6MB per file
    if (ext === 'mp3') {
      const probe = new Uint8Array(await file.slice(0, Math.min(file.size, 10)).arrayBuffer());
      if (probe.length >= 10 && probe[0] === 0x49 && probe[1] === 0x44 && probe[2] === 0x33) {
        const tagSize = readSyncSafe32(probe, 6);
        const needBytes = Math.min(file.size, Math.min(MAX_TAG_HEADER_BYTES, 10 + tagSize));
        const fullTagBytes = new Uint8Array(await file.slice(0, needBytes).arrayBuffer());
        return parseId3v2Tags(fullTagBytes);
      }
      return {};
    }

    // FLAC: read 64KB first; only expand if metadata blocks (e.g. cover art) go past 64KB
    if (ext === 'flac') {
      const firstLimit = Math.min(file.size, 65_536);
      const firstBytes = new Uint8Array(await file.slice(0, firstLimit).arrayBuffer());
      const scan = findFlacMetadataEndOffset(firstBytes);
      if (scan.complete || firstLimit >= file.size) {
        return parseFlacMetadata(firstBytes);
      }
      const needBytes = Math.min(file.size, Math.min(MAX_TAG_HEADER_BYTES, scan.endOffset));
      let buf = new Uint8Array(await file.slice(0, needBytes).arrayBuffer());
      // Follow remaining block chain once if multiple huge picture blocks exist
      const scan2 = findFlacMetadataEndOffset(buf);
      if (!scan2.complete && buf.length < file.size && buf.length < MAX_TAG_HEADER_BYTES) {
        const need2 = Math.min(file.size, Math.min(MAX_TAG_HEADER_BYTES, scan2.endOffset));
        if (need2 > buf.length) {
          buf = new Uint8Array(await file.slice(0, need2).arrayBuffer());
        }
      }
      return parseFlacMetadata(buf);
    }

    // M4A / MP4 / ALAC: read 512KB head first, fallback to 512KB tail (then 3MB head if needed)
    if (ext === 'm4a' || ext === 'aac' || ext === 'alac' || ext === 'mp4') {
      const headLimit = Math.min(file.size, 524_288);
      const headBytes = new Uint8Array(await file.slice(0, headLimit).arrayBuffer());
      const headParsed = parseMp4Atoms(headBytes);
      if (headParsed.title || headParsed.lrcLyrics || headParsed.plainLyrics || headParsed.artworkBytes) {
        return headParsed;
      }
      if (file.size > headBytes.length) {
        const tailLen = Math.min(file.size - headBytes.length, 524_288);
        const tailStart = Math.max(0, file.size - tailLen);
        const tailBytes = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
        const tailParsed = parseMp4Atoms(tailBytes);
        if (tailParsed.title || tailParsed.lrcLyrics || tailParsed.plainLyrics || tailParsed.artworkBytes) {
          return tailParsed;
        }
        if (file.size > 1_048_576) {
          const largerLimit = Math.min(file.size, 3_145_728);
          const largerHead = new Uint8Array(await file.slice(0, largerLimit).arrayBuffer());
          return parseMp4Atoms(largerHead);
        }
      }
      return headParsed;
    }

    // Unknown container extension: quick 16-byte sniff for RIFF/fLaC/ID3 magic
    const sniff = new Uint8Array(await file.slice(0, Math.min(file.size, 16)).arrayBuffer());
    if (
      sniff.length >= 12 &&
      sniff[0] === 0x52 && sniff[1] === 0x49 && sniff[2] === 0x46 && sniff[3] === 0x46 &&
      sniff[8] === 0x57 && sniff[9] === 0x41 && sniff[10] === 0x56 && sniff[11] === 0x45
    ) {
      const headBytes = new Uint8Array(await file.slice(0, Math.min(file.size, 65_536)).arrayBuffer());
      return parseWavHeader(headBytes);
    }
    if (sniff[0] === 0x66 && sniff[1] === 0x4c && sniff[2] === 0x61 && sniff[3] === 0x43) {
      const headBytes = new Uint8Array(await file.slice(0, Math.min(file.size, 262_144)).arrayBuffer());
      return parseFlacMetadata(headBytes);
    }
    if (sniff[0] === 0x49 && sniff[1] === 0x44 && sniff[2] === 0x33) {
      const tagSize = sniff.length >= 10 ? readSyncSafe32(sniff, 6) : 0;
      const needBytes = Math.min(file.size, Math.min(MAX_TAG_HEADER_BYTES, 10 + tagSize));
      const fullTagBytes = new Uint8Array(await file.slice(0, needBytes).arrayBuffer());
      return parseId3v2Tags(fullTagBytes);
    }

    return {};
  } catch {
    return {};
  }
}
