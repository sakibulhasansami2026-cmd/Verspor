export interface ScannedFileEntry {
  file: File;
  relativePath: string;
}

export interface DirectoryWalkProgress {
  scannedFolders: number;
  foundFiles: number;
  currentFolder: string;
}

interface WritableFileStreamLike {
  write: (data: Blob | Uint8Array | ArrayBuffer) => Promise<void>;
  close: () => Promise<void>;
}

interface DirectoryHandleLike {
  name: string;
  kind: 'file' | 'directory';
  values?: () => AsyncIterable<DirectoryHandleLike | FileHandleLike>;
  getDirectoryHandle?: (name: string) => Promise<DirectoryHandleLike>;
  getFileHandle?: (name: string) => Promise<FileHandleLike>;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface FileHandleLike {
  name: string;
  kind: 'file';
  getFile: () => Promise<File>;
  createWritable?: (opts?: { keepExistingData?: boolean }) => Promise<WritableFileStreamLike>;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

const DB_NAME = 'vesper_hifi_handles_v1';
const STORE_NAME = 'directory_handles';
const ROOT_KEY = 'primary_music_root';
const IDB_TIMEOUT_MS = 4000;
const MAX_FOLDER_DEPTH = 16;

const RELEVANT_EXTENSIONS = new Set([
  'flac',
  'wav',
  'mp3',
  'ogg',
  'opus',
  'm4a',
  'aac',
  'aiff',
  'dsf',
  'dff',
  'lrc',
  'jpg',
  'jpeg',
  'png',
  'webp',
]);

const SKIPPED_DIR_NAMES = new Set([
  '$recycle.bin',
  'system volume information',
  '.git',
  'node_modules',
  '.thumbnails',
  '.trash',
]);

const scannedFileHandlesByRelPath = new Map<string, FileHandleLike>();
const scannedFileHandlesByFileName = new Map<string, FileHandleLike[]>();

export function isAudioOrSidecarFileName(fileName: string): boolean {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return false;
  const ext = fileName.slice(dot + 1).toLowerCase();
  return RELEVANT_EXTENSIONS.has(ext);
}

function normalizeRelKey(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

function registerScannedFileHandle(relativePath: string, handle: FileHandleLike): void {
  scannedFileHandlesByRelPath.set(normalizeRelKey(relativePath), handle);
  const nameKey = handle.name.toLowerCase();
  const list = scannedFileHandlesByFileName.get(nameKey) ?? [];
  if (!list.includes(handle)) {
    list.push(handle);
    scannedFileHandlesByFileName.set(nameKey, list);
  }
}

function openHandlesDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(db);
    };
    const timer = window.setTimeout(() => finish(null), IDB_TIMEOUT_MS);

    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function saveDirectoryHandle(handle: DirectoryHandleLike): Promise<void> {
  const db = await openHandlesDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, IDB_TIMEOUT_MS);
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, ROOT_KEY);
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

export async function loadSavedDirectoryHandle(): Promise<DirectoryHandleLike | null> {
  const db = await openHandlesDb();
  if (!db) return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: DirectoryHandleLike | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), IDB_TIMEOUT_MS);
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ROOT_KEY);
      req.onsuccess = () => finish((req.result as DirectoryHandleLike) ?? null);
      req.onerror = () => finish(null);
      tx.onabort = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

export async function clearSavedDirectoryHandle(): Promise<void> {
  scannedFileHandlesByRelPath.clear();
  scannedFileHandlesByFileName.clear();
  const db = await openHandlesDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, IDB_TIMEOUT_MS);
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ROOT_KEY);
      tx.oncomplete = finish;
      tx.onerror = finish;
      tx.onabort = finish;
    } catch {
      finish();
    }
  });
}

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export async function pickDirectoryHandle(): Promise<DirectoryHandleLike | null> {
  if (!supportsDirectoryPicker()) return null;
  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandleLike>;
      }
    ).showDirectoryPicker;
    const handle = await picker({ mode: 'readwrite' });
    await saveDirectoryHandle(handle);
    return handle;
  } catch {
    try {
      const picker = (
        window as unknown as {
          showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<DirectoryHandleLike>;
        }
      ).showDirectoryPicker;
      const handle = await picker({ mode: 'read' });
      await saveDirectoryHandle(handle);
      return handle;
    } catch {
      return null;
    }
  }
}

export async function ensureDirectoryPermission(
  handle: DirectoryHandleLike,
  interactive: boolean,
  mode: 'read' | 'readwrite' = 'read'
): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode });
      if (state === 'granted') return true;
      if (interactive && handle.requestPermission) {
        const next = await handle.requestPermission({ mode });
        return next === 'granted';
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Iterative, extension-filtered directory walker with depth cap, system folder
 * skipping, cooperative UI yields, and live progress reporting so large
 * multi-folder selections never freeze or hang the app.
 */
export async function collectEntriesFromDirectoryHandle(
  rootHandle: DirectoryHandleLike,
  options?: {
    onProgress?: (info: DirectoryWalkProgress) => void;
    signal?: AbortSignal;
  }
): Promise<ScannedFileEntry[]> {
  scannedFileHandlesByRelPath.clear();
  scannedFileHandlesByFileName.clear();

  const entries: ScannedFileEntry[] = [];
  const stack: { handle: DirectoryHandleLike; prefix: string; depth: number }[] = [
    { handle: rootHandle, prefix: rootHandle.name, depth: 0 },
  ];
  let scannedFolders = 0;
  let seenSinceYield = 0;

  while (stack.length > 0) {
    if (options?.signal?.aborted) break;
    const current = stack.pop();
    if (!current || !current.handle.values) continue;

    scannedFolders += 1;
    options?.onProgress?.({
      scannedFolders,
      foundFiles: entries.length,
      currentFolder: current.handle.name,
    });

    try {
      for await (const item of current.handle.values()) {
        if (options?.signal?.aborted) break;

        if (item.kind === 'directory') {
          if (
            current.depth < MAX_FOLDER_DEPTH &&
            !SKIPPED_DIR_NAMES.has(item.name.toLowerCase())
          ) {
            stack.push({
              handle: item as DirectoryHandleLike,
              prefix: `${current.prefix}/${item.name}`,
              depth: current.depth + 1,
            });
          }
        } else if (item.kind === 'file') {
          // Skip irrelevant files BEFORE calling getFile() to avoid thousands of slow OS disk reads
          if (!isAudioOrSidecarFileName(item.name)) continue;

          try {
            const fileHandle = item as FileHandleLike;
            const file = await fileHandle.getFile();
            const relPath = `${current.prefix}/${file.name}`;
            registerScannedFileHandle(relPath, fileHandle);
            entries.push({ file, relativePath: relPath });
          } catch {
            // Skip unreadable individual file without aborting folder scan
          }
        }

        seenSinceYield += 1;
        if (seenSinceYield >= 40) {
          seenSinceYield = 0;
          options?.onProgress?.({
            scannedFolders,
            foundFiles: entries.length,
            currentFolder: current.handle.name,
          });
          await new Promise<void>((r) => setTimeout(r, 0));
        }
      }
    } catch {
      // Ignore unreadable subfolders
    }
  }

  return entries;
}

async function resolveFileHandleForTrack(
  folderPath: string,
  fileName: string
): Promise<FileHandleLike | null> {
  const cleanFolder = folderPath.replace(/^\/Local Folder\//, '').replace(/^\/+/, '');
  const candidateRel = cleanFolder ? `${cleanFolder}/${fileName}` : fileName;
  const direct = scannedFileHandlesByRelPath.get(normalizeRelKey(candidateRel));
  if (direct) return direct;

  // Try navigating saved root directory handle if app reloaded since scanning
  const root = await loadSavedDirectoryHandle();
  if (root && root.getDirectoryHandle && root.getFileHandle) {
    try {
      const hasRead = await ensureDirectoryPermission(root, true, 'readwrite');
      if (hasRead) {
        const segs = cleanFolder.split('/').filter(Boolean);
        const relSegs = segs[0]?.toLowerCase() === root.name.toLowerCase() ? segs.slice(1) : segs;
        let cur: DirectoryHandleLike = root;
        for (const seg of relSegs) {
          if (!cur.getDirectoryHandle) break;
          cur = await cur.getDirectoryHandle(seg);
        }
        if (cur.getFileHandle) {
          const fh = await cur.getFileHandle(fileName);
          registerScannedFileHandle(candidateRel, fh);
          return fh;
        }
      }
    } catch {
      // Fallback below
    }
  }

  const byName = scannedFileHandlesByFileName.get(fileName.toLowerCase());
  if (byName && byName.length === 1) {
    return byName[0];
  }
  return null;
}

export async function writeAudioBytesToDesktopHandle(
  folderPath: string,
  fileName: string,
  bytes: Uint8Array
): Promise<{ written: boolean; reason?: string }> {
  const handle = await resolveFileHandleForTrack(folderPath, fileName);
  if (!handle || !handle.createWritable) {
    return { written: false, reason: 'no_writable_handle' };
  }
  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted' && handle.requestPermission) {
        const next = await handle.requestPermission({ mode: 'readwrite' });
        if (next !== 'granted') {
          return { written: false, reason: 'permission_denied' };
        }
      }
    }
    const writable = await handle.createWritable({ keepExistingData: false });
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writable.write(new Blob([copy]));
    await writable.close();
    return { written: true };
  } catch (err) {
    return {
      written: false,
      reason: err instanceof Error ? err.message : 'write_failed',
    };
  }
}
