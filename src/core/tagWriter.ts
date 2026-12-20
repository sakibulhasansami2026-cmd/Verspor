import { parseFlacMetadata, parseId3v2Tags, parseMp4Atoms } from './tagParser';

export type EmbedFormat = 'flac' | 'mp3' | 'm4a';

export interface AudioTagWritePayload {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number;
  lyrics?: string;
  artworkBytes?: Uint8Array;
  artworkMime?: string;
}

export interface EmbedTagsResult {
  ok: boolean;
  format?: EmbedFormat;
  bytes?: Uint8Array;
  error?: string;
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8');
const latinDecoder = new TextDecoder('latin1');
const asciiEncoder = new TextEncoder();

export function isPermanentFileEmbedSupported(fileNameOrCodec?: string | null): boolean {
  const s = (fileNameOrCodec || '').toLowerCase();
  return (
    s.endsWith('.flac') ||
    s.endsWith('.mp3') ||
    s.endsWith('.m4a') ||
    s.endsWith('.mp4') ||
    s.endsWith('.alac') ||
    s === 'flac' ||
    s === 'mp3' ||
    s === 'alac' ||
    s === 'aac'
  );
}

export function detectAudioEmbedFormat(bytes: Uint8Array, fileName?: string): EmbedFormat | null {
  if (bytes.length >= 4 && bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) {
    return 'flac';
  }
  if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return 'mp3';
  }
  if (bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return 'm4a';
  }
  const ext = (fileName || '').split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'flac') return 'flac';
  if (ext === 'mp3') return 'mp3';
  if (ext === 'm4a' || ext === 'mp4' || ext === 'alac' || ext === 'aac') return 'm4a';
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    return 'mp3';
  }
  return null;
}

function readU32BE(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function readU32LE(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function readU24BE(b: Uint8Array, o: number): number {
  return ((b[o] << 16) | (b[o + 1] << 8) | b[o + 2]) >>> 0;
}

function readSyncSafe32(b: Uint8Array, o: number): number {
  return (
    ((b[o] & 0x7f) << 21) |
    ((b[o + 1] & 0x7f) << 14) |
    ((b[o + 2] & 0x7f) << 7) |
    (b[o + 3] & 0x7f)
  ) >>> 0;
}

function writeU32BE(buf: Uint8Array, o: number, val: number): void {
  buf[o] = (val >>> 24) & 0xff;
  buf[o + 1] = (val >>> 16) & 0xff;
  buf[o + 2] = (val >>> 8) & 0xff;
  buf[o + 3] = val & 0xff;
}

function writeU32LE(buf: Uint8Array, o: number, val: number): void {
  buf[o] = val & 0xff;
  buf[o + 1] = (val >>> 8) & 0xff;
  buf[o + 2] = (val >>> 16) & 0xff;
  buf[o + 3] = (val >>> 24) & 0xff;
}

function writeU24BE(buf: Uint8Array, o: number, val: number): void {
  buf[o] = (val >>> 16) & 0xff;
  buf[o + 1] = (val >>> 8) & 0xff;
  buf[o + 2] = val & 0xff;
}

function writeSyncSafe32(buf: Uint8Array, o: number, val: number): void {
  buf[o] = (val >>> 21) & 0x7f;
  buf[o + 1] = (val >>> 14) & 0x7f;
  buf[o + 2] = (val >>> 7) & 0x7f;
  buf[o + 3] = val & 0x7f;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function normalizeImageMime(bytes: Uint8Array, hintMime?: string): string {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (hintMime && (hintMime === 'image/png' || hintMime === 'image/jpeg' || hintMime === 'image/jpg')) {
    return hintMime === 'image/jpg' ? 'image/jpeg' : hintMime;
  }
  return 'image/jpeg';
}

export function parseImageDimensions(bytes: Uint8Array, mime: string): { width: number; height: number } {
  if (mime === 'image/png' && bytes.length >= 24) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52) {
      return {
        width: readU32BE(bytes, 16),
        height: readU32BE(bytes, 20),
      };
    }
  }
  if (mime === 'image/jpeg' && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        i += 2;
        continue;
      }
      if (i + 4 > bytes.length) break;
      const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
      if (segLen < 2 || i + 2 + segLen > bytes.length) break;
      if (
        marker === 0xc0 ||
        marker === 0xc1 ||
        marker === 0xc2 ||
        marker === 0xc3 ||
        marker === 0xc5 ||
        marker === 0xc6 ||
        marker === 0xc7
      ) {
        if (i + 9 <= bytes.length) {
          return {
            height: (bytes[i + 5] << 8) | bytes[i + 6],
            width: (bytes[i + 7] << 8) | bytes[i + 8],
          };
        }
      }
      i += 2 + segLen;
    }
  }
  return { width: 0, height: 0 };
}

function buildFlacPictureBlock(imageBytes: Uint8Array, rawMime?: string): Uint8Array {
  const mime = normalizeImageMime(imageBytes, rawMime);
  const mimeBytes = asciiEncoder.encode(mime);
  const descBytes = asciiEncoder.encode('Front Cover');
  const dims = parseImageDimensions(imageBytes, mime);
  const totalLen = 4 + 4 + mimeBytes.length + 4 + descBytes.length + 16 + 4 + imageBytes.length;
  const out = new Uint8Array(totalLen);
  let p = 0;
  writeU32BE(out, p, 3); // Picture type 3 = Front Cover
  p += 4;
  writeU32BE(out, p, mimeBytes.length);
  p += 4;
  out.set(mimeBytes, p);
  p += mimeBytes.length;
  writeU32BE(out, p, descBytes.length);
  p += 4;
  out.set(descBytes, p);
  p += descBytes.length;
  writeU32BE(out, p, dims.width);
  writeU32BE(out, p + 4, dims.height);
  writeU32BE(out, p + 8, 24);
  writeU32BE(out, p + 12, 0);
  p += 16;
  writeU32BE(out, p, imageBytes.length);
  p += 4;
  out.set(imageBytes, p);
  return out;
}

function readFlacPictureType(block: Uint8Array): number {
  return block.length >= 4 ? readU32BE(block, 0) : 0;
}

function embedFlacTags(bytes: Uint8Array, payload: AudioTagWritePayload): EmbedTagsResult {
  if (bytes.length < 8 || bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43) {
    return { ok: false, error: 'Invalid FLAC header (missing fLaC marker).' };
  }

  let offset = 4;
  let streamInfoBlock: Uint8Array | null = null;
  let existingVorbisBlock: Uint8Array | null = null;
  const otherPreservedBlocks: { type: number; data: Uint8Array }[] = [];
  const existingPictures: Uint8Array[] = [];

  while (offset + 4 <= bytes.length) {
    const header = bytes[offset];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockSize = readU24BE(bytes, offset + 1);
    offset += 4;
    if (offset + blockSize > bytes.length) {
      return { ok: false, error: 'Truncated FLAC metadata block.' };
    }
    const blockData = bytes.subarray(offset, offset + blockSize);
    offset += blockSize;

    if (blockType === 0 && !streamInfoBlock) {
      streamInfoBlock = blockData.slice();
    } else if (blockType === 4 && !existingVorbisBlock) {
      existingVorbisBlock = blockData.slice();
    } else if (blockType === 6) {
      existingPictures.push(blockData.slice());
    } else if (blockType !== 1) {
      // Preserve SEEKTABLE(3), APPLICATION(2), CUESHEET(5); rebuild PADDING(1) cleanly
      otherPreservedBlocks.push({ type: blockType, data: blockData.slice() });
    }

    if (isLast) break;
  }

  if (!streamInfoBlock) {
    return { ok: false, error: 'Invalid FLAC file: missing STREAMINFO block.' };
  }

  const audioFramesOffset = offset;

  // Rebuild Vorbis Comment while preserving vendor string & all unrelated keys (ReplayGain, MBIDs, etc.)
  let vendor = 'Verspor Hi-Fi';
  const existingComments: { keyUpper: string; raw: string }[] = [];
  if (existingVorbisBlock && existingVorbisBlock.length >= 8) {
    let p = 0;
    const vendorLen = readU32LE(existingVorbisBlock, p);
    p += 4;
    if (p + vendorLen + 4 <= existingVorbisBlock.length) {
      vendor = utf8Decoder.decode(existingVorbisBlock.subarray(p, p + vendorLen)) || vendor;
      p += vendorLen;
      const count = readU32LE(existingVorbisBlock, p);
      p += 4;
      for (let i = 0; i < count && p + 4 <= existingVorbisBlock.length; i++) {
        const len = readU32LE(existingVorbisBlock, p);
        p += 4;
        if (len <= 0 || p + len > existingVorbisBlock.length) break;
        const entry = utf8Decoder.decode(existingVorbisBlock.subarray(p, p + len));
        p += len;
        const eq = entry.indexOf('=');
        if (eq > 0) {
          existingComments.push({ keyUpper: entry.slice(0, eq).toUpperCase().trim(), raw: entry });
        }
      }
    }
  }

  const replaceKeys = new Set<string>();
  if (payload.title !== undefined && payload.title.trim()) replaceKeys.add('TITLE');
  if (payload.artist !== undefined && payload.artist.trim()) replaceKeys.add('ARTIST');
  if (payload.album !== undefined && payload.album.trim()) replaceKeys.add('ALBUM');
  if (payload.genre !== undefined && payload.genre.trim()) replaceKeys.add('GENRE');
  if (payload.year !== undefined && payload.year > 1900) {
    replaceKeys.add('DATE');
    replaceKeys.add('YEAR');
  }
  if (payload.lyrics !== undefined) {
    replaceKeys.add('LYRICS');
    replaceKeys.add('SYNCEDLYRICS');
    replaceKeys.add('UNSYNCEDLYRICS');
    replaceKeys.add('UNSYNCED LYRICS');
  }

  const finalCommentStrings: string[] = [];
  for (const item of existingComments) {
    if (!replaceKeys.has(item.keyUpper)) {
      finalCommentStrings.push(item.raw);
    }
  }

  if (payload.title !== undefined && payload.title.trim()) {
    finalCommentStrings.push(`TITLE=${payload.title.trim()}`);
  }
  if (payload.artist !== undefined && payload.artist.trim()) {
    finalCommentStrings.push(`ARTIST=${payload.artist.trim()}`);
  }
  if (payload.album !== undefined && payload.album.trim()) {
    finalCommentStrings.push(`ALBUM=${payload.album.trim()}`);
  }
  if (payload.genre !== undefined && payload.genre.trim()) {
    finalCommentStrings.push(`GENRE=${payload.genre.trim()}`);
  }
  if (payload.year !== undefined && payload.year > 1900 && payload.year < 2100) {
    finalCommentStrings.push(`DATE=${payload.year}`);
  }
  if (payload.lyrics !== undefined && payload.lyrics.trim()) {
    const cleanLyrics = payload.lyrics.replace(/\r\n/g, '\n').trim();
    finalCommentStrings.push(`LYRICS=${cleanLyrics}`);
    finalCommentStrings.push(`UNSYNCEDLYRICS=${cleanLyrics}`);
  }

  const vendorBytes = utf8Encoder.encode(vendor);
  const encodedComments = finalCommentStrings.map((c) => utf8Encoder.encode(c));
  const vorbisLen =
    4 +
    vendorBytes.length +
    4 +
    encodedComments.reduce((acc, c) => acc + 4 + c.length, 0);
  const vorbisBlock = new Uint8Array(vorbisLen);
  let vp = 0;
  writeU32LE(vorbisBlock, vp, vendorBytes.length);
  vp += 4;
  vorbisBlock.set(vendorBytes, vp);
  vp += vendorBytes.length;
  writeU32LE(vorbisBlock, vp, encodedComments.length);
  vp += 4;
  for (const cBytes of encodedComments) {
    writeU32LE(vorbisBlock, vp, cBytes.length);
    vp += 4;
    vorbisBlock.set(cBytes, vp);
    vp += cBytes.length;
  }

  const finalBlocks: { type: number; data: Uint8Array }[] = [
    { type: 0, data: streamInfoBlock },
    ...otherPreservedBlocks,
    { type: 4, data: vorbisBlock },
  ];

  if (payload.artworkBytes && payload.artworkBytes.length > 0) {
    const frontCover = buildFlacPictureBlock(payload.artworkBytes, payload.artworkMime);
    if (frontCover.length > 0xffffff) {
      return { ok: false, error: 'Album artwork exceeds 16 MB FLAC block limit.' };
    }
    finalBlocks.push({ type: 6, data: frontCover });
    for (const pic of existingPictures) {
      if (readFlacPictureType(pic) !== 3) {
        finalBlocks.push({ type: 6, data: pic });
      }
    }
  } else {
    for (const pic of existingPictures) {
      finalBlocks.push({ type: 6, data: pic });
    }
  }

  // Always add a 1024-byte padding block at end for fast future updates
  finalBlocks.push({ type: 1, data: new Uint8Array(1024) });

  const outChunks: Uint8Array[] = [utf8Encoder.encode('fLaC')];
  for (let i = 0; i < finalBlocks.length; i++) {
    const blk = finalBlocks[i];
    if (blk.data.length > 0xffffff) {
      return { ok: false, error: 'FLAC metadata block exceeds 16 MB specification limit.' };
    }
    const hdr = new Uint8Array(4);
    const lastFlag = i === finalBlocks.length - 1 ? 0x80 : 0;
    hdr[0] = lastFlag | (blk.type & 0x7f);
    writeU24BE(hdr, 1, blk.data.length);
    outChunks.push(hdr, blk.data);
  }
  outChunks.push(bytes.subarray(audioFramesOffset));

  return {
    ok: true,
    format: 'flac',
    bytes: concatUint8Arrays(outChunks),
  };
}

function encodeUtf16LeWithBom(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >>> 8) & 0xff;
  }
  return out;
}

function buildId3v23Frame(frameId: string, body: Uint8Array): Uint8Array {
  const frame = new Uint8Array(10 + body.length);
  for (let i = 0; i < 4; i++) {
    frame[i] = frameId.charCodeAt(i) & 0xff;
  }
  writeU32BE(frame, 4, body.length);
  frame[8] = 0;
  frame[9] = 0;
  frame.set(body, 10);
  return frame;
}

function buildId3TextFrame(frameId: string, text: string): Uint8Array {
  const u16 = encodeUtf16LeWithBom(text);
  const body = new Uint8Array(1 + u16.length);
  body[0] = 0x01; // UTF-16 with BOM
  body.set(u16, 1);
  return buildId3v23Frame(frameId, body);
}

function buildId3UsltFrame(lyrics: string): Uint8Array {
  const u16Lyrics = encodeUtf16LeWithBom(lyrics);
  // [enc=0x01]['e','n','g'][empty UTF-16 descriptor: FF FE 00 00][lyrics UTF-16 BOM + text]
  const body = new Uint8Array(1 + 3 + 4 + u16Lyrics.length);
  body[0] = 0x01;
  body[1] = 0x65; // e
  body[2] = 0x6e; // n
  body[3] = 0x67; // g
  body[4] = 0xff;
  body[5] = 0xfe;
  body[6] = 0x00;
  body[7] = 0x00;
  body.set(u16Lyrics, 8);
  return buildId3v23Frame('USLT', body);
}

function buildId3TxxxLyricsFrame(lyrics: string): Uint8Array {
  const u16Desc = encodeUtf16LeWithBom('LYRICS');
  const u16Val = encodeUtf16LeWithBom(lyrics);
  const body = new Uint8Array(1 + u16Desc.length + 2 + u16Val.length);
  let p = 0;
  body[p++] = 0x01;
  body.set(u16Desc, p);
  p += u16Desc.length;
  body[p++] = 0x00;
  body[p++] = 0x00;
  body.set(u16Val, p);
  return buildId3v23Frame('TXXX', body);
}

function buildId3ApicFrame(imageBytes: Uint8Array, rawMime?: string): Uint8Array {
  const mime = normalizeImageMime(imageBytes, rawMime);
  const mimeBytes = asciiEncoder.encode(mime);
  const body = new Uint8Array(1 + mimeBytes.length + 1 + 1 + 1 + imageBytes.length);
  let p = 0;
  body[p++] = 0x00; // ISO-8859-1 MIME & empty description
  body.set(mimeBytes, p);
  p += mimeBytes.length;
  body[p++] = 0x00; // NUL terminate MIME
  body[p++] = 0x03; // Cover (front)
  body[p++] = 0x00; // Empty description
  body.set(imageBytes, p);
  return buildId3v23Frame('APIC', body);
}

function embedMp3Id3Tags(bytes: Uint8Array, payload: AudioTagWritePayload): EmbedTagsResult {
  const hasId3 = bytes.length >= 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
  let audioStartOffset = 0;
  const preservedFrames: Uint8Array[] = [];

  const replaceIds = new Set<string>();
  if (payload.title !== undefined && payload.title.trim()) replaceIds.add('TIT2');
  if (payload.artist !== undefined && payload.artist.trim()) replaceIds.add('TPE1');
  if (payload.album !== undefined && payload.album.trim()) replaceIds.add('TALB');
  if (payload.genre !== undefined && payload.genre.trim()) replaceIds.add('TCON');
  if (payload.year !== undefined && payload.year > 1900) {
    replaceIds.add('TYER');
    replaceIds.add('TDRC');
  }
  if (payload.lyrics !== undefined) {
    replaceIds.add('USLT');
    replaceIds.add('SYLT');
  }

  let preservedTitle = '';
  let preservedArtist = '';
  let preservedAlbum = '';
  let preservedYear = '';

  if (hasId3) {
    const versionMajor = bytes[3];
    const flags = bytes[5];
    const tagSize = readSyncSafe32(bytes, 6);
    const hasFooter = (flags & 0x10) !== 0;
    const tagEnd = Math.min(bytes.length, 10 + tagSize);
    audioStartOffset = Math.min(bytes.length, 10 + tagSize + (hasFooter ? 10 : 0));

    let pos = 10;
    if ((flags & 0x40) !== 0 && pos + 4 <= tagEnd) {
      const extSize = versionMajor === 4 ? readSyncSafe32(bytes, pos) : readU32BE(bytes, pos) + 4;
      pos += Math.max(4, extSize);
    }

    if (versionMajor === 2) {
      // Preserve basic v2.2 fields if not overwritten by payload
      const existingParsed = parseId3v2Tags(bytes.subarray(0, tagEnd));
      preservedTitle = existingParsed.title || '';
      preservedArtist = existingParsed.artist || '';
      preservedAlbum = existingParsed.album || '';
      preservedYear = existingParsed.year ? String(existingParsed.year) : '';
    } else if (versionMajor === 3 || versionMajor === 4) {
      while (pos + 10 <= tagEnd) {
        if (bytes[pos] === 0) break;
        const frameId = latinDecoder.decode(bytes.subarray(pos, pos + 4));
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
        const frameSize = versionMajor === 4 ? readSyncSafe32(bytes, pos + 4) : readU32BE(bytes, pos + 4);
        const frameFlags = (bytes[pos + 8] << 8) | bytes[pos + 9];
        pos += 10;
        if (frameSize <= 0 || pos + frameSize > tagEnd) break;
        const body = bytes.subarray(pos, pos + frameSize);
        pos += frameSize;

        if (replaceIds.has(frameId)) continue;
        if (frameId === 'APIC' && payload.artworkBytes && payload.artworkBytes.length > 0) {
          // Replace front cover (byte after MIME null)
          const mimeEnd = body.indexOf(0, 1);
          const picType = mimeEnd > 0 && mimeEnd + 1 < body.length ? body[mimeEnd + 1] : 3;
          if (picType === 3) continue;
        }
        if (frameId === 'TXXX' && payload.lyrics !== undefined && body.length > 2) {
          // Skip existing TXXX:LYRICS / SYNCEDLYRICS / UNSYNCEDLYRICS
          const lowerRaw = latinDecoder.decode(body.subarray(0, Math.min(body.length, 48))).replace(/\0/g, '').toUpperCase();
          if (lowerRaw.includes('LYRICS')) continue;
        }
        // Skip compressed/encrypted/unsynchronised exotic flags when re-writing ID3v2.3 frames
        if ((frameFlags & 0x0f) !== 0) continue;

        preservedFrames.push(buildId3v23Frame(frameId, body.slice()));
      }
    }
  }

  const outFrames: Uint8Array[] = [...preservedFrames];
  if (payload.title !== undefined && payload.title.trim()) {
    outFrames.push(buildId3TextFrame('TIT2', payload.title.trim()));
  } else if (preservedTitle) {
    outFrames.push(buildId3TextFrame('TIT2', preservedTitle));
  }
  if (payload.artist !== undefined && payload.artist.trim()) {
    outFrames.push(buildId3TextFrame('TPE1', payload.artist.trim()));
  } else if (preservedArtist) {
    outFrames.push(buildId3TextFrame('TPE1', preservedArtist));
  }
  if (payload.album !== undefined && payload.album.trim()) {
    outFrames.push(buildId3TextFrame('TALB', payload.album.trim()));
  } else if (preservedAlbum) {
    outFrames.push(buildId3TextFrame('TALB', preservedAlbum));
  }
  if (payload.genre !== undefined && payload.genre.trim()) {
    outFrames.push(buildId3TextFrame('TCON', payload.genre.trim()));
  }
  if (payload.year !== undefined && payload.year > 1900 && payload.year < 2100) {
    outFrames.push(buildId3TextFrame('TYER', String(payload.year)));
  } else if (preservedYear) {
    outFrames.push(buildId3TextFrame('TYER', preservedYear));
  }
  if (payload.lyrics !== undefined && payload.lyrics.trim()) {
    const cleanLyrics = payload.lyrics.replace(/\r\n/g, '\n').trim();
    outFrames.push(buildId3UsltFrame(cleanLyrics));
    outFrames.push(buildId3TxxxLyricsFrame(cleanLyrics));
  }
  if (payload.artworkBytes && payload.artworkBytes.length > 0) {
    outFrames.push(buildId3ApicFrame(payload.artworkBytes, payload.artworkMime));
  }

  const padding = new Uint8Array(512);
  let tagPayloadSize = padding.length;
  for (const f of outFrames) tagPayloadSize += f.length;

  const header = new Uint8Array(10);
  header[0] = 0x49;
  header[1] = 0x44;
  header[2] = 0x33;
  header[3] = 0x03; // ID3v2.3
  header[4] = 0x00;
  header[5] = 0x00;
  writeSyncSafe32(header, 6, tagPayloadSize);

  return {
    ok: true,
    format: 'mp3',
    bytes: concatUint8Arrays([header, ...outFrames, padding, bytes.subarray(audioStartOffset)]),
  };
}

interface Mp4AtomSlice {
  type: string;
  start: number;
  end: number;
  headerLen: number;
}

function readTopAtoms(bytes: Uint8Array, start: number, end: number): Mp4AtomSlice[] {
  const atoms: Mp4AtomSlice[] = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = readU32BE(bytes, pos);
    const type = latinDecoder.decode(bytes.subarray(pos + 4, pos + 8));
    let headerLen = 8;
    if (size === 1 && pos + 16 <= end) {
      const hi = readU32BE(bytes, pos + 8);
      const lo = readU32BE(bytes, pos + 12);
      if (hi > 0) return []; // >4GB atom unsupported in pure Uint8Array mode
      size = lo;
      headerLen = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < headerLen || pos + size > end) break;
    atoms.push({ type, start: pos, end: pos + size, headerLen });
    pos += size;
  }
  return atoms;
}

function buildMp4Atom(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length);
  writeU32BE(out, 0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i) & 0xff;
  out.set(body, 8);
  return out;
}

function buildMp4IlstDataAtom(atomType: string, dataType: number, valueBytes: Uint8Array): Uint8Array {
  const dataBody = new Uint8Array(8 + valueBytes.length);
  writeU32BE(dataBody, 0, dataType);
  writeU32BE(dataBody, 4, 0);
  dataBody.set(valueBytes, 8);
  const dataAtom = buildMp4Atom('data', dataBody);
  return buildMp4Atom(atomType, dataAtom);
}

function buildDefaultHdlrMdirAtom(): Uint8Array {
  // FullBox version(4)=0, pre_defined(4)=0, handler_type="mdir", manufacturer="appl", flags(4)=0, mask(4)=0, name(1)=0
  const body = new Uint8Array(25);
  body[8] = 0x6d; // m
  body[9] = 0x64; // d
  body[10] = 0x69; // i
  body[11] = 0x72; // r
  body[12] = 0x61; // a
  body[13] = 0x70; // p
  body[14] = 0x70; // p
  body[15] = 0x6c; // l
  return buildMp4Atom('hdlr', body);
}

function shiftMp4ChunkOffsetsInPlace(moovBytes: Uint8Array, delta: number): void {
  if (delta === 0) return;
  const walk = (start: number, end: number) => {
    const children = readTopAtoms(moovBytes, start, end);
    for (const c of children) {
      const bodyStart = c.start + c.headerLen;
      if (
        c.type === 'trak' ||
        c.type === 'mdia' ||
        c.type === 'minf' ||
        c.type === 'stbl'
      ) {
        walk(bodyStart, c.end);
      } else if (c.type === 'stco' && bodyStart + 8 <= c.end) {
        const entryCount = readU32BE(moovBytes, bodyStart + 4);
        for (let i = 0; i < entryCount; i++) {
          const p = bodyStart + 8 + i * 4;
          if (p + 4 > c.end) break;
          const oldOff = readU32BE(moovBytes, p);
          writeU32BE(moovBytes, p, oldOff + delta);
        }
      } else if (c.type === 'co64' && bodyStart + 8 <= c.end) {
        const entryCount = readU32BE(moovBytes, bodyStart + 4);
        for (let i = 0; i < entryCount; i++) {
          const p = bodyStart + 8 + i * 8;
          if (p + 8 > c.end) break;
          const hi = readU32BE(moovBytes, p);
          const lo = readU32BE(moovBytes, p + 4);
          const next = hi * 4294967296 + lo + delta;
          writeU32BE(moovBytes, p, Math.floor(next / 4294967296));
          writeU32BE(moovBytes, p + 4, next >>> 0);
        }
      }
    }
  };
  walk(8, moovBytes.length);
}

function rebuildMp4MetaAtom(existingMeta: Uint8Array | null, payload: AudioTagWritePayload): Uint8Array {
  let hdlrAtom: Uint8Array | null = null;
  const preservedMetaChildren: Uint8Array[] = [];
  const preservedIlstItems: Uint8Array[] = [];

  const replaceAtoms = new Set<string>();
  if (payload.title !== undefined && payload.title.trim()) replaceAtoms.add('\u00a9nam');
  if (payload.artist !== undefined && payload.artist.trim()) replaceAtoms.add('\u00a9ART');
  if (payload.album !== undefined && payload.album.trim()) replaceAtoms.add('\u00a9alb');
  if (payload.genre !== undefined && payload.genre.trim()) replaceAtoms.add('\u00a9gen');
  if (payload.year !== undefined && payload.year > 1900) replaceAtoms.add('\u00a9day');
  if (payload.lyrics !== undefined) replaceAtoms.add('\u00a9lyr');
  if (payload.artworkBytes && payload.artworkBytes.length > 0) replaceAtoms.add('covr');

  if (existingMeta && existingMeta.length >= 12) {
    // existingMeta starts with box header (8 bytes) + 4-byte FullBox version/flags
    const metaChildren = readTopAtoms(existingMeta, 12, existingMeta.length);
    for (const child of metaChildren) {
      if (child.type === 'hdlr') {
        hdlrAtom = existingMeta.subarray(child.start, child.end).slice();
      } else if (child.type === 'ilst') {
        const items = readTopAtoms(existingMeta, child.start + child.headerLen, child.end);
        for (const item of items) {
          if (!replaceAtoms.has(item.type)) {
            preservedIlstItems.push(existingMeta.subarray(item.start, item.end).slice());
          }
        }
      } else if (child.type !== 'free') {
        preservedMetaChildren.push(existingMeta.subarray(child.start, child.end).slice());
      }
    }
  }

  const nextIlstItems: Uint8Array[] = [...preservedIlstItems];
  if (payload.title !== undefined && payload.title.trim()) {
    nextIlstItems.push(buildMp4IlstDataAtom('\u00a9nam', 1, utf8Encoder.encode(payload.title.trim())));
  }
  if (payload.artist !== undefined && payload.artist.trim()) {
    nextIlstItems.push(buildMp4IlstDataAtom('\u00a9ART', 1, utf8Encoder.encode(payload.artist.trim())));
  }
  if (payload.album !== undefined && payload.album.trim()) {
    nextIlstItems.push(buildMp4IlstDataAtom('\u00a9alb', 1, utf8Encoder.encode(payload.album.trim())));
  }
  if (payload.genre !== undefined && payload.genre.trim()) {
    nextIlstItems.push(buildMp4IlstDataAtom('\u00a9gen', 1, utf8Encoder.encode(payload.genre.trim())));
  }
  if (payload.year !== undefined && payload.year > 1900 && payload.year < 2100) {
    nextIlstItems.push(buildMp4IlstDataAtom('\u00a9day', 1, utf8Encoder.encode(String(payload.year))));
  }
  if (payload.lyrics !== undefined && payload.lyrics.trim()) {
    nextIlstItems.push(
      buildMp4IlstDataAtom('\u00a9lyr', 1, utf8Encoder.encode(payload.lyrics.replace(/\r\n/g, '\n').trim()))
    );
  }
  if (payload.artworkBytes && payload.artworkBytes.length > 0) {
    const mime = normalizeImageMime(payload.artworkBytes, payload.artworkMime);
    const dataType = mime === 'image/png' ? 14 : 13;
    nextIlstItems.push(buildMp4IlstDataAtom('covr', dataType, payload.artworkBytes));
  }

  const ilstAtom = buildMp4Atom('ilst', concatUint8Arrays(nextIlstItems));
  const fullBoxHeader = new Uint8Array(4); // version=0, flags=0
  const metaBody = concatUint8Arrays([
    fullBoxHeader,
    hdlrAtom ?? buildDefaultHdlrMdirAtom(),
    ...preservedMetaChildren,
    ilstAtom,
  ]);
  return buildMp4Atom('meta', metaBody);
}

function rebuildMp4UdtaAtom(existingUdta: Uint8Array | null, payload: AudioTagWritePayload): Uint8Array {
  const preservedUdtaChildren: Uint8Array[] = [];
  let existingMeta: Uint8Array | null = null;
  if (existingUdta && existingUdta.length >= 8) {
    const children = readTopAtoms(existingUdta, 8, existingUdta.length);
    for (const c of children) {
      if (c.type === 'meta') {
        existingMeta = existingUdta.subarray(c.start, c.end).slice();
      } else {
        preservedUdtaChildren.push(existingUdta.subarray(c.start, c.end).slice());
      }
    }
  }
  const nextMeta = rebuildMp4MetaAtom(existingMeta, payload);
  return buildMp4Atom('udta', concatUint8Arrays([...preservedUdtaChildren, nextMeta]));
}

function embedMp4Tags(bytes: Uint8Array, payload: AudioTagWritePayload): EmbedTagsResult {
  const topAtoms = readTopAtoms(bytes, 0, bytes.length);
  if (topAtoms.length === 0) {
    return { ok: false, error: 'Invalid MP4/M4A box layout.' };
  }
  const moovIdx = topAtoms.findIndex((a) => a.type === 'moov');
  const mdatIdx = topAtoms.findIndex((a) => a.type === 'mdat');
  if (moovIdx < 0) {
    return { ok: false, error: 'Missing moov container atom in MP4/M4A file.' };
  }
  const moovAtom = topAtoms[moovIdx];
  const moovChildren = readTopAtoms(bytes, moovAtom.start + moovAtom.headerLen, moovAtom.end);
  const nextMoovChildren: Uint8Array[] = [];
  let foundUdta = false;
  for (const child of moovChildren) {
    const slice = bytes.subarray(child.start, child.end);
    if (child.type === 'udta') {
      foundUdta = true;
      nextMoovChildren.push(rebuildMp4UdtaAtom(slice, payload));
    } else {
      nextMoovChildren.push(slice.slice());
    }
  }
  if (!foundUdta) {
    nextMoovChildren.push(rebuildMp4UdtaAtom(null, payload));
  }

  const newMoov = buildMp4Atom('moov', concatUint8Arrays(nextMoovChildren));
  const oldMoovSize = moovAtom.end - moovAtom.start;
  const delta = newMoov.length - oldMoovSize;

  // If moov precedes mdat, adjust chunk offset tables by the exact moov size delta
  if (mdatIdx >= 0 && moovIdx < mdatIdx && delta !== 0) {
    shiftMp4ChunkOffsetsInPlace(newMoov, delta);
  }

  const outChunks: Uint8Array[] = [];
  for (let i = 0; i < topAtoms.length; i++) {
    if (i === moovIdx) {
      outChunks.push(newMoov);
    } else {
      outChunks.push(bytes.subarray(topAtoms[i].start, topAtoms[i].end));
    }
  }

  return {
    ok: true,
    format: 'm4a',
    bytes: concatUint8Arrays(outChunks),
  };
}

export function embedTagsInAudioBytes(
  bytes: Uint8Array,
  fileName: string,
  payload: AudioTagWritePayload
): EmbedTagsResult {
  const fmt = detectAudioEmbedFormat(bytes, fileName);
  if (!fmt) {
    return { ok: false, error: `Permanent file embedding supports FLAC, MP3, and M4A/ALAC (${fileName}).` };
  }
  try {
    if (fmt === 'flac') return embedFlacTags(bytes, payload);
    if (fmt === 'mp3') return embedMp3Id3Tags(bytes, payload);
    return embedMp4Tags(bytes, payload);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to serialize audio metadata.',
    };
  }
}

export function verifyEmbeddedTags(bytes: Uint8Array, format: EmbedFormat) {
  if (format === 'flac') return parseFlacMetadata(bytes);
  if (format === 'mp3') return parseId3v2Tags(bytes);
  return parseMp4Atoms(bytes);
}
