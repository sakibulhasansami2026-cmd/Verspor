export interface ScannedFileEntry {
  file: File;
  relativePath: string;
}

interface DirectoryHandleLike {
  name: string;
  kind: 'file' | 'directory';
  values?: () => AsyncIterable<DirectoryHandleLike | FileHandleLike>;
  queryPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface FileHandleLike {
  name: string;
  kind: 'file';
  getFile: () => Promise<File>;
}

const DB_NAME = 'vesper_hifi_handles_v1';
const STORE_NAME = 'directory_handles';
const ROOT_KEY = 'primary_music_root';

function openHandlesDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDirectoryHandle(handle: DirectoryHandleLike): Promise<void> {
  const db = await openHandlesDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, ROOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadSavedDirectoryHandle(): Promise<DirectoryHandleLike | null> {
  const db = await openHandlesDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ROOT_KEY);
      req.onsuccess = () => resolve((req.result as DirectoryHandleLike) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function clearSavedDirectoryHandle(): Promise<void> {
  const db = await openHandlesDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ROOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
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
    const handle = await picker({ mode: 'read' });
    await saveDirectoryHandle(handle);
    return handle;
  } catch {
    return null;
  }
}

export async function ensureDirectoryPermission(
  handle: DirectoryHandleLike,
  interactive: boolean
): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const state = await handle.queryPermission({ mode: 'read' });
      if (state === 'granted') return true;
      if (interactive && handle.requestPermission) {
        const next = await handle.requestPermission({ mode: 'read' });
        return next === 'granted';
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function collectEntriesFromDirectoryHandle(
  handle: DirectoryHandleLike,
  prefix = ''
): Promise<ScannedFileEntry[]> {
  const entries: ScannedFileEntry[] = [];
  const currentPrefix = prefix ? `${prefix}/${handle.name}` : handle.name;
  if (!handle.values) return entries;

  try {
    for await (const item of handle.values()) {
      if (item.kind === 'directory') {
        const nested = await collectEntriesFromDirectoryHandle(item as DirectoryHandleLike, currentPrefix);
        entries.push(...nested);
      } else if (item.kind === 'file') {
        const file = await (item as FileHandleLike).getFile();
        entries.push({
          file,
          relativePath: `${currentPrefix}/${file.name}`,
        });
      }
    }
  } catch {
    // Ignore unreadable subfolders
  }

  return entries;
}
