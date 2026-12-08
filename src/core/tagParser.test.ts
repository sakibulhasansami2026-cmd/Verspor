import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyLyricsText,
  parseFlacMetadata,
  parseId3v2Tags,
  parseMp4Atoms,
} from './tagParser';

function u32be(val: number): number[] {
  return [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff];
}

function u32le(val: number): number[] {
  return [val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) & 0xff];
}

function asciiBytes(str: string): number[] {
  return Array.from(str).map((c) => c.charCodeAt(0));
}

function id3Frame(id: string, payload: number[]): number[] {
  return [...asciiBytes(id), ...u32be(payload.length), 0, 0, ...payload];
}

test('parseId3v2Tags extracts title, artist, USLT lyrics, and APIC artwork', () => {
  const tit2 = id3Frame('TIT2', [3, ...new TextEncoder().encode('Uthshorgo')]);
  const tpe1 = id3Frame('TPE1', [3, ...new TextEncoder().encode('Aftermath')]);
  const uslt = id3Frame('USLT', [
    3,
    ...asciiBytes('eng'),
    0, // empty descriptor null-terminated
    ...new TextEncoder().encode('[00:01.00]Rater Akash\n[00:05.00]BD Band'),
  ]);
  const apic = id3Frame('APIC', [
    0,
    ...asciiBytes('image/png'),
    0,
    3, // cover front
    0, // empty description
    0x89,
    0x50,
    0x4e,
    0x47,
  ]);

  const body = [...tit2, ...tpe1, ...uslt, ...apic];
  const size = body.length;
  const syncsafe = [
    (size >> 21) & 0x7f,
    (size >> 14) & 0x7f,
    (size >> 7) & 0x7f,
    size & 0x7f,
  ];
  const bytes = new Uint8Array([...asciiBytes('ID3'), 3, 0, 0, ...syncsafe, ...body]);

  const parsed = parseId3v2Tags(bytes);
  assert.equal(parsed.title, 'Uthshorgo');
  assert.equal(parsed.artist, 'Aftermath');
  assert.ok(parsed.lrcLyrics?.includes('[00:01.00]Rater Akash'));
  assert.equal(parsed.artworkMime, 'image/png');
  assert.deepEqual(Array.from(parsed.artworkBytes ?? []), [0x89, 0x50, 0x4e, 0x47]);
});

test('parseFlacMetadata extracts STREAMINFO sampleRate/bitDepth/MD5, extended VORBIS_COMMENT, and CUESHEET', () => {
  // STREAMINFO: 34 bytes; sampleRate = 96000 (0x17700), channels = 2 (stored 1), bps = 24 (stored 23)
  const streamInfo = new Array<number>(34).fill(0);
  streamInfo[10] = 0x17;
  streamInfo[11] = 0x70;
  streamInfo[12] = 0x03;
  streamInfo[13] = 0x70;
  streamInfo[17] = 0x80; // non-zero total samples low byte
  // 16-byte MD5 signature (bytes 18..33)
  for (let i = 0; i < 16; i++) {
    streamInfo[18 + i] = i + 1;
  }

  const comments = [
    'TITLE=Dhushor Shomoy',
    'ARTIST=Aftermath',
    'COMPOSER=Nadia Rahman',
    'PUBLISHER=Studio Dhaka',
    'ISRC=BDAFM2500001',
    'BPM=124',
    'REPLAYGAIN_TRACK_PEAK=0.9125',
    'UNSYNCEDLYRICS=Line one\nLine two',
  ];
  const vendor = asciiBytes('reference libFLAC 1.4.3');
  const vorbisPayload: number[] = [...u32le(vendor.length), ...vendor, ...u32le(comments.length)];
  for (const c of comments) {
    const enc = Array.from(new TextEncoder().encode(c));
    vorbisPayload.push(...u32le(enc.length), ...enc);
  }

  // BLOCK_TYPE 5 (CUESHEET): 128 catalog + 8 leadin + 1 isCD + 258 reserved + 1 numTracks = 396 bytes header
  const cueTrackOffsetSamples = 96000 * 42; // 42s into 96kHz stream
  const cueBlock: number[] = [
    ...new Array<number>(128).fill(0),
    ...new Array<number>(8).fill(0),
    0x00,
    ...new Array<number>(258).fill(0),
    1, // 1 track
    // Track 1 entry (36 bytes + numIndices * 12)
    0, 0, 0, 0, // offset hi 32
    ...u32be(cueTrackOffsetSamples), // offset lo 32
    2, // trackNumber = 2
    ...new Array<number>(12).fill(0), // ISRC
    0x00, // audio + pre-emphasis
    ...new Array<number>(13).fill(0), // reserved
    0, // 0 index points
  ];

  const block0 = [0x00, 0x00, 0x00, 34, ...streamInfo];
  const block4 = [
    0x04, // VORBIS_COMMENT (not last)
    (vorbisPayload.length >> 16) & 0xff,
    (vorbisPayload.length >> 8) & 0xff,
    vorbisPayload.length & 0xff,
    ...vorbisPayload,
  ];
  const block5 = [
    0x85, // isLast + CUESHEET (5)
    (cueBlock.length >> 16) & 0xff,
    (cueBlock.length >> 8) & 0xff,
    cueBlock.length & 0xff,
    ...cueBlock,
  ];

  const flacBytes = new Uint8Array([...asciiBytes('fLaC'), ...block0, ...block4, ...block5]);
  const parsed = parseFlacMetadata(flacBytes);
  assert.equal(parsed.sampleRateHz, 96000);
  assert.equal(parsed.bitDepth, 24);
  assert.equal(parsed.channels, 2);
  assert.equal(parsed.md5Signature, '0102030405060708090a0b0c0d0e0f10');
  assert.equal(parsed.encoder, 'reference libFLAC 1.4.3');
  assert.equal(parsed.title, 'Dhushor Shomoy');
  assert.equal(parsed.artist, 'Aftermath');
  assert.equal(parsed.composer, 'Nadia Rahman');
  assert.equal(parsed.publisher, 'Studio Dhaka');
  assert.equal(parsed.isrc, 'BDAFM2500001');
  assert.equal(parsed.bpm, 124);
  assert.equal(parsed.replayGainTrackPeak, 0.9125);
  assert.equal(parsed.plainLyrics, 'Line one\nLine two');
  assert.deepEqual(parsed.rawTags?.['COMPOSER'], ['Nadia Rahman']);
  assert.equal(parsed.cueChapters?.length, 1);
  assert.equal(parsed.cueChapters?.[0].startSec, 42);
});

test('parseMp4Atoms extracts ilst title, artist, and ©lyr lyrics', () => {
  const makeAtom = (typeBytes: number[], content: number[]) => [
    ...u32be(8 + content.length),
    ...typeBytes,
    ...content,
  ];
  const makeDataAtom = (text: string) => {
    const encoded = Array.from(new TextEncoder().encode(text));
    return makeAtom(asciiBytes('data'), [...u32be(1), ...u32be(0), ...encoded]);
  };

  const nam = makeAtom([0xa9, ...asciiBytes('nam')], makeDataAtom('Aftermath Song'));
  const lyr = makeAtom([0xa9, ...asciiBytes('lyr')], makeDataAtom('[00:02.00]Lyrics inside m4a'));
  const ilst = makeAtom(asciiBytes('ilst'), [...nam, ...lyr]);
  const meta = makeAtom(asciiBytes('meta'), [0, 0, 0, 0, ...ilst]);
  const udta = makeAtom(asciiBytes('udta'), meta);
  const moov = makeAtom(asciiBytes('moov'), udta);

  const parsed = parseMp4Atoms(new Uint8Array(moov));
  assert.equal(parsed.title, 'Aftermath Song');
  assert.equal(parsed.lrcLyrics, '[00:02.00]Lyrics inside m4a');
});

test('classifyLyricsText separates synced LRC from plain unsynced lyrics', () => {
  assert.deepEqual(classifyLyricsText('[00:12.34]Hello'), { lrcLyrics: '[00:12.34]Hello' });
  assert.deepEqual(classifyLyricsText('Just plain text'), { plainLyrics: 'Just plain text' });
});
