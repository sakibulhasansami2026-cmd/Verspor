import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectEntriesFromDirectoryHandle,
  isAudioOrSidecarFileName,
} from './folderHandles';
import { scanLocalEntries } from './localScanner';
import { decodeLyricsFileText, extractAudioTagsFromFile } from './tagParser';

const utf8 = new TextEncoder();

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

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

test('decodeLyricsFileText handles UTF-8 BOM, UTF-16LE BOM, UTF-16BE BOM, and CRLF cleanly', () => {
  const utf8Bom = concatBytes([
    new Uint8Array([0xef, 0xbb, 0xbf]),
    utf8.encode('[00:01.00]Hello\r\n[00:05.50]World\r\n'),
  ]);
  assert.equal(decodeLyricsFileText(utf8Bom), '[00:01.00]Hello\n[00:05.50]World');

  const str = '[00:02.00]বাংলা লিরিক্স';
  const utf16Le = new Uint8Array(2 + str.length * 2);
  utf16Le[0] = 0xff;
  utf16Le[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    utf16Le[2 + i * 2] = code & 0xff;
    utf16Le[2 + i * 2 + 1] = (code >>> 8) & 0xff;
  }
  assert.equal(decodeLyricsFileText(utf16Le), str);

  const utf16Be = new Uint8Array(2 + str.length * 2);
  utf16Be[0] = 0xfe;
  utf16Be[1] = 0xff;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    utf16Be[2 + i * 2] = (code >>> 8) & 0xff;
    utf16Be[2 + i * 2 + 1] = code & 0xff;
  }
  assert.equal(decodeLyricsFileText(utf16Be), str);
});

test('isAudioOrSidecarFileName skips irrelevant files before reading disk bytes', () => {
  assert.equal(isAudioOrSidecarFileName('track01.FLAC'), true);
  assert.equal(isAudioOrSidecarFileName('track01.lrc'), true);
  assert.equal(isAudioOrSidecarFileName('cover.jpg'), true);
  assert.equal(isAudioOrSidecarFileName('song.dsf'), true);
  assert.equal(isAudioOrSidecarFileName('desktop.ini'), false);
  assert.equal(isAudioOrSidecarFileName('thumbs.db'), false);
  assert.equal(isAudioOrSidecarFileName('movie.mkv'), false);
  assert.equal(isAudioOrSidecarFileName('README'), false);
});

test('extractAudioTagsFromFile uses progressive header slicing on MP3 and FLAC', async () => {
  // MP3 with ID3v2.3 TIT2="Fast Tag" followed by 100KB of MPEG padding
  const tit2Payload = concatBytes([new Uint8Array([3]), utf8.encode('Fast Tag')]);
  const tit2Frame = concatBytes([
    utf8.encode('TIT2'),
    new Uint8Array([0, 0, 0, tit2Payload.length]),
    new Uint8Array([0, 0]),
    tit2Payload,
  ]);
  const id3 = concatBytes([
    utf8.encode('ID3'),
    new Uint8Array([3, 0, 0]),
    syncSafe32(tit2Frame.length),
    tit2Frame,
  ]);
  const mp3File = new File([toArrayBuffer(concatBytes([id3, new Uint8Array(100_000)]))], 'fast.mp3', {
    type: 'audio/mpeg',
  });
  const mp3Tags = await extractAudioTagsFromFile(mp3File);
  assert.equal(mp3Tags.title, 'Fast Tag');

  // FLAC with metadata block ending past 64KB (e.g. padded 70KB VORBIS_COMMENT block)
  const streamInfo = new Uint8Array(34);
  const vendor = utf8.encode('Vesper');
  const titleComment = utf8.encode('TITLE=Large Header FLAC');
  const vorbisBody = concatBytes([
    u32LE(vendor.length),
    vendor,
    u32LE(1),
    u32LE(titleComment.length),
    titleComment,
  ]);
  const padSize = 70_000;
  const flacBytes = concatBytes([
    utf8.encode('fLaC'),
    new Uint8Array([0x00, 0, 0, 34]),
    streamInfo,
    new Uint8Array([0x04, (vorbisBody.length >>> 16) & 0xff, (vorbisBody.length >>> 8) & 0xff, vorbisBody.length & 0xff]),
    vorbisBody,
    new Uint8Array([0x81, (padSize >>> 16) & 0xff, (padSize >>> 8) & 0xff, padSize & 0xff]),
    new Uint8Array(padSize),
    new Uint8Array([0xff, 0xf8, 0xc9, 0x18]),
  ]);
  const flacFile = new File([toArrayBuffer(flacBytes)], 'bighead.flac', { type: 'audio/flac' });
  const flacTags = await extractAudioTagsFromFile(flacFile);
  assert.equal(flacTags.title, 'Large Header FLAC');
});

test('collectEntriesFromDirectoryHandle skips system folders and irrelevant files without calling getFile', async () => {
  let getFileCalls = 0;
  const fakeMusic = {
    name: 'Music',
    kind: 'directory' as const,
    async *values() {
      yield {
        name: 'node_modules',
        kind: 'directory' as const,
        async *values() {
          yield {
            name: 'ignored.mp3',
            kind: 'file' as const,
            async getFile() {
              getFileCalls += 1;
              return new File(['x'], 'ignored.mp3');
            },
          };
        },
      };
      yield {
        name: 'notes.pdf',
        kind: 'file' as const,
        async getFile() {
          getFileCalls += 1;
          return new File(['x'], 'notes.pdf');
        },
      };
      yield {
        name: 'AlbumA',
        kind: 'directory' as const,
        async *values() {
          yield {
            name: '01 - Dawn.flac',
            kind: 'file' as const,
            async getFile() {
              getFileCalls += 1;
              return new File(['fLaC'], '01 - Dawn.flac');
            },
          };
          yield {
            name: '01 - Dawn.lrc',
            kind: 'file' as const,
            async getFile() {
              getFileCalls += 1;
              return new File(['[00:01.00]Rise'], '01 - Dawn.lrc');
            },
          };
        },
      };
    },
  };

  const entries = await collectEntriesFromDirectoryHandle(fakeMusic);
  assert.equal(entries.length, 2);
  assert.equal(getFileCalls, 2);
});

test('scanLocalEntries pairs sidecar .lrc and reports progress across batches without hanging', async () => {
  const entries = [
    {
      file: new File([new Uint8Array(64)], '01 - Horizon.flac', { type: 'audio/flac' }),
      relativePath: 'MyAlbum/01 - Horizon.flac',
    },
    {
      file: new File(['[00:03.00]Sidecar line one\n[00:09.00]Line two'], '01 - Horizon.lrc', {
        type: 'text/plain',
      }),
      relativePath: 'MyAlbum/01 - Horizon.lrc',
    },
    {
      file: new File([new Uint8Array(64)], '02 - Drift.mp3', { type: 'audio/mpeg' }),
      relativePath: 'MyAlbum/02 - Drift.mp3',
    },
  ];

  const progressUpdates: number[] = [];
  const tracks = await scanLocalEntries(entries, {
    skipCache: true,
    concurrency: 2,
    onProgress: (p) => {
      if (p.phase === 'reading') progressUpdates.push(p.completed);
    },
  });

  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].lrcLyrics, '[00:03.00]Sidecar line one\n[00:09.00]Line two');
  assert.equal(tracks[0].lyricsSource, 'sidecar-lrc');
  assert.equal(tracks[1].title, 'Drift');
  assert.ok(progressUpdates.includes(2));
});
