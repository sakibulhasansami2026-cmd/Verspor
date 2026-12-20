import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectAudioEmbedFormat,
  embedTagsInAudioBytes,
  isPermanentFileEmbedSupported,
  parseImageDimensions,
  verifyEmbeddedTags,
} from './tagWriter';
import { parseFlacMetadata, parseId3v2Tags, parseMp4Atoms } from './tagParser';

const ascii = new TextEncoder();

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function u32BE(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function u32LE(n: number): Uint8Array {
  return new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);
}

function syncSafe32(n: number): Uint8Array {
  return new Uint8Array([
    (n >>> 21) & 0x7f,
    (n >>> 14) & 0x7f,
    (n >>> 7) & 0x7f,
    n & 0x7f,
  ]);
}

function makeFakePng(width: number, height: number): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrPayload = concatBytes([
    u32BE(width),
    u32BE(height),
    new Uint8Array([8, 2, 0, 0, 0]),
  ]);
  const ihdrChunk = concatBytes([
    u32BE(ihdrPayload.length),
    ascii.encode('IHDR'),
    ihdrPayload,
    u32BE(0xdeadbeef),
  ]);
  const iendChunk = concatBytes([u32BE(0), ascii.encode('IEND'), u32BE(0xae426082)]);
  return concatBytes([sig, ihdrChunk, iendChunk]);
}

function makeFakeJpeg(width: number, height: number): Uint8Array {
  // Minimal SOI + SOF0 segment + EOI
  return new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xc0, // SOF0
    0x00, 0x0b, // segment length = 11
    0x08, // precision
    (height >>> 8) & 0xff, height & 0xff,
    (width >>> 8) & 0xff, width & 0xff,
    0x01, 0x01, 0x11, 0x00,
    0xff, 0xd9, // EOI
  ]);
}

function makeBox(type: string, body: Uint8Array): Uint8Array {
  return concatBytes([u32BE(8 + body.length), ascii.encode(type), body]);
}

test('format support and image dimension parsing work accurately', () => {
  assert.equal(isPermanentFileEmbedSupported('song.FLAC'), true);
  assert.equal(isPermanentFileEmbedSupported('track.mp3'), true);
  assert.equal(isPermanentFileEmbedSupported('album.m4a'), true);
  assert.equal(isPermanentFileEmbedSupported('lossless.alac'), true);
  assert.equal(isPermanentFileEmbedSupported('audio.wav'), false);

  const png = makeFakePng(640, 480);
  assert.deepEqual(parseImageDimensions(png, 'image/png'), { width: 640, height: 480 });

  const jpg = makeFakeJpeg(1200, 1200);
  assert.deepEqual(parseImageDimensions(jpg, 'image/jpeg'), { width: 1200, height: 1200 });
});

test('FLAC lossless embed writes tags, synced lyrics, and cover while keeping audio frames bit-exact', () => {
  // Build minimal valid FLAC: fLaC + STREAMINFO(34B) + VORBIS_COMMENT(REPLAYGAIN_TRACK_GAIN) + synthetic audio frames
  const streamInfo = new Uint8Array(34);
  // min/max block = 4096
  streamInfo[0] = 0x10;
  streamInfo[1] = 0x00;
  streamInfo[2] = 0x10;
  streamInfo[3] = 0x00;
  // 44100 Hz (20 bits), 2 channels (3 bits), 24-bit (5 bits) -> bytes 10..13
  const sr = 44100;
  const packed = ((sr & 0xfffff) << 12) | ((1 & 0x7) << 9) | ((23 & 0x1f) << 4);
  streamInfo[10] = (packed >>> 24) & 0xff;
  streamInfo[11] = (packed >>> 16) & 0xff;
  streamInfo[12] = (packed >>> 8) & 0xff;
  streamInfo[13] = packed & 0xff;

  const vendor = ascii.encode('reference libFLAC 1.4.0');
  const existingComment = ascii.encode('REPLAYGAIN_TRACK_GAIN=-5.20 dB');
  const vorbisBody = concatBytes([
    u32LE(vendor.length),
    vendor,
    u32LE(1),
    u32LE(existingComment.length),
    existingComment,
  ]);

  const rawFlacFrames = new Uint8Array([0xff, 0xf8, 0xc9, 0x18, 0xde, 0xad, 0xbe, 0xef, 0x11, 0x22, 0x33, 0x44]);

  const block0Hdr = new Uint8Array([0x00, 0, 0, 34]);
  const block4Hdr = new Uint8Array([0x84, (vorbisBody.length >>> 16) & 0xff, (vorbisBody.length >>> 8) & 0xff, vorbisBody.length & 0xff]);
  const sourceFlac = concatBytes([
    ascii.encode('fLaC'),
    block0Hdr,
    streamInfo,
    block4Hdr,
    vorbisBody,
    rawFlacFrames,
  ]);

  assert.equal(detectAudioEmbedFormat(sourceFlac, 'track.flac'), 'flac');

  const pngCover = makeFakePng(512, 512);
  const syncedLrc = '[00:05.10]First lossless line\n[00:12.40]Second lossless line';

  const result = embedTagsInAudioBytes(sourceFlac, 'track.flac', {
    title: 'Midnight Signal',
    artist: 'Vesper Trio',
    album: 'Hi-Res Sessions',
    genre: 'Acoustic',
    year: 2025,
    lyrics: syncedLrc,
    artworkBytes: pngCover,
    artworkMime: 'image/png',
  });

  assert.equal(result.ok, true);
  assert.equal(result.format, 'flac');
  assert.ok(result.bytes);

  const parsed = parseFlacMetadata(result.bytes);
  assert.equal(parsed.title, 'Midnight Signal');
  assert.equal(parsed.artist, 'Vesper Trio');
  assert.equal(parsed.album, 'Hi-Res Sessions');
  assert.equal(parsed.genre, 'Acoustic');
  assert.equal(parsed.year, 2025);
  assert.equal(parsed.lrcLyrics, syncedLrc);
  assert.equal(parsed.replayGainTrackDb, -5.2);
  assert.equal(parsed.artworkMime, 'image/png');
  assert.deepEqual(parsed.artworkBytes, pngCover);

  // Verify raw FLAC audio frames at tail remain 100% untouched
  const outTail = result.bytes.subarray(result.bytes.length - rawFlacFrames.length);
  assert.deepEqual(outTail, rawFlacFrames);
});

test('MP3 lossless ID3v2.3 rewrite preserves unrelated frames and leaves MPEG audio frames untouched', () => {
  // Construct ID3v2.4 header containing TRCK="04/10"
  const trckPayload = concatBytes([new Uint8Array([3]), ascii.encode('04/10')]);
  const trckFrame = concatBytes([
    ascii.encode('TRCK'),
    syncSafe32(trckPayload.length),
    new Uint8Array([0, 0]),
    trckPayload,
  ]);
  const existingId3 = concatBytes([
    ascii.encode('ID3'),
    new Uint8Array([4, 0, 0]),
    syncSafe32(trckFrame.length),
    trckFrame,
  ]);
  const mpegFrames = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
  const sourceMp3 = concatBytes([existingId3, mpegFrames]);

  const jpegCover = makeFakeJpeg(800, 800);
  const plainLyrics = 'Line one without timestamps\nLine two chorus';

  const result = embedTagsInAudioBytes(sourceMp3, 'demo.mp3', {
    title: 'Neon Horizon',
    artist: 'Ayaan',
    album: 'Nocturne',
    genre: 'Electronic',
    year: 2024,
    lyrics: plainLyrics,
    artworkBytes: jpegCover,
    artworkMime: 'image/jpeg',
  });

  assert.equal(result.ok, true);
  assert.equal(result.format, 'mp3');
  assert.ok(result.bytes);

  const parsed = verifyEmbeddedTags(result.bytes, 'mp3');
  assert.equal(parsed.title, 'Neon Horizon');
  assert.equal(parsed.artist, 'Ayaan');
  assert.equal(parsed.album, 'Nocturne');
  assert.equal(parsed.genre, 'Electronic');
  assert.equal(parsed.year, 2024);
  assert.equal(parsed.trackNumber, 4);
  assert.equal(parsed.totalTracks, 10);
  assert.equal(parsed.plainLyrics, plainLyrics);
  assert.equal(parsed.artworkMime, 'image/jpeg');
  assert.deepEqual(parsed.artworkBytes, jpegCover);

  // Also test raw MP3 without prior ID3 tag
  const rawResult = embedTagsInAudioBytes(mpegFrames, 'raw.mp3', {
    title: 'Raw Start',
    lyrics: '[00:01.00]Hello raw MP3',
  });
  assert.equal(rawResult.ok, true);
  assert.ok(rawResult.bytes);
  assert.equal(parseId3v2Tags(rawResult.bytes).title, 'Raw Start');
  assert.equal(parseId3v2Tags(rawResult.bytes).lrcLyrics, '[00:01.00]Hello raw MP3');

  // Verify MPEG frames untouched at end for both files
  assert.deepEqual(
    result.bytes.subarray(result.bytes.length - mpegFrames.length),
    mpegFrames
  );
  assert.deepEqual(
    rawResult.bytes.subarray(rawResult.bytes.length - mpegFrames.length),
    mpegFrames
  );
});

test('MP4/M4A embeds lyrics and cover art and accurately shifts stco chunk offsets before mdat', () => {
  const ftyp = makeBox('ftyp', concatBytes([ascii.encode('M4A '), u32BE(0), ascii.encode('M4A ')]));
  const mvhd = makeBox('mvhd', new Uint8Array(24));
  const mdatPayload = new Uint8Array([0x21, 0x10, 0x05, 0x99, 0x88, 0x77, 0x66, 0x55]);
  const mdat = makeBox('mdat', mdatPayload);

  // Build stbl -> stco initially pointing to the original offset of mdat payload
  const stcoPlaceholder = makeBox('stco', concatBytes([new Uint8Array(4), u32BE(1), u32BE(0)]));
  const stbl = makeBox('stbl', stcoPlaceholder);
  const minf = makeBox('minf', stbl);
  const mdia = makeBox('mdia', minf);
  const trak = makeBox('trak', mdia);
  const moovInitial = makeBox('moov', concatBytes([mvhd, trak]));

  const originalMdatPayloadOffset = ftyp.length + moovInitial.length + 8;
  // Write exact original chunk offset into source buffer
  const stcoOffsetInMoov = moovInitial.length - 4;
  moovInitial[stcoOffsetInMoov] = (originalMdatPayloadOffset >>> 24) & 0xff;
  moovInitial[stcoOffsetInMoov + 1] = (originalMdatPayloadOffset >>> 16) & 0xff;
  moovInitial[stcoOffsetInMoov + 2] = (originalMdatPayloadOffset >>> 8) & 0xff;
  moovInitial[stcoOffsetInMoov + 3] = originalMdatPayloadOffset & 0xff;

  const sourceM4a = concatBytes([ftyp, moovInitial, mdat]);
  const coverJpg = makeFakeJpeg(600, 600);
  const lrc = '[00:10.00]ALAC crystal clear\n[00:20.00]Zero re-encoding';

  const result = embedTagsInAudioBytes(sourceM4a, 'master.m4a', {
    title: 'Crystal ALAC',
    artist: 'Hafiz',
    album: 'Studio 24-bit',
    year: 2026,
    lyrics: lrc,
    artworkBytes: coverJpg,
    artworkMime: 'image/jpeg',
  });

  assert.equal(result.ok, true);
  assert.equal(result.format, 'm4a');
  assert.ok(result.bytes);

  const parsed = parseMp4Atoms(result.bytes);
  assert.equal(parsed.title, 'Crystal ALAC');
  assert.equal(parsed.artist, 'Hafiz');
  assert.equal(parsed.album, 'Studio 24-bit');
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.lrcLyrics, lrc);
  assert.equal(parsed.artworkMime, 'image/jpeg');
  assert.deepEqual(parsed.artworkBytes, coverJpg);

  // Locate stco inside rebuilt bytes and verify its shifted offset lands directly on mdatPayload!
  const bytes = result.bytes;
  let shiftedOffset = -1;
  for (let i = 0; i + 20 <= bytes.length; i++) {
    if (
      bytes[i] === 0x73 &&
      bytes[i + 1] === 0x74 &&
      bytes[i + 2] === 0x63 &&
      bytes[i + 3] === 0x6f
    ) {
      // stco body: 4B fullbox + 4B count + 4B entry0 (stco starts at i-4 size, i is 'stco')
      const o = i + 12;
      shiftedOffset =
        ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
      break;
    }
  }
  assert.ok(shiftedOffset > originalMdatPayloadOffset);
  assert.deepEqual(
    bytes.subarray(shiftedOffset, shiftedOffset + mdatPayload.length),
    mdatPayload
  );
});
