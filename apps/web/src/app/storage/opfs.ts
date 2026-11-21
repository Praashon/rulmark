import type { StorageMode } from '@rulmark/shared';
import {
  computePartialFingerprintFromBytes,
  computeSha256Hex,
} from '../workers/storageWorker.js';
import { db } from './db.js';

const PARTIAL_CHUNK_SIZE = 64 * 1024;
const PENDING_DROP_FILENAME = 'pending-drop.pdf';

const fallbackLocks = new Map<string, Promise<unknown>>();

export function hasOpfsSupport(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function'
  );
}

async function withStorageLock<T>(
  lockName: string,
  task: () => Promise<T>,
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(`rulmark:${lockName}`, () => task());
  }

  const prev = fallbackLocks.get(lockName) ?? Promise.resolve();
  const next = prev.then(task, task);
  fallbackLocks.set(lockName, next);
  try {
    return await next;
  } finally {
    if (fallbackLocks.get(lockName) === next) {
      fallbackLocks.delete(lockName);
    }
  }
}

function normalizeOpfsPath(rawPath: string): string {
  const segments = rawPath
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
  return `/${segments.join('/')}`;
}

function splitPathSegments(rawPath: string): string[] {
  return rawPath
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function resolveOpfsFileHandle(
  rawPath: string,
  create: boolean,
): Promise<FileSystemFileHandle | null> {
  if (!hasOpfsSupport()) {
    return null;
  }
  const segments = splitPathSegments(rawPath);
  if (segments.length === 0) {
    return null;
  }
  try {
    let dir = await navigator.storage.getDirectory();
    for (let i = 0; i < segments.length - 1; i += 1) {
      dir = await dir.getDirectoryHandle(segments[i]!, { create });
    }
    return await dir.getFileHandle(segments[segments.length - 1]!, { create });
  } catch {
    return null;
  }
}

function pdfOpfsKey(docId: string): string {
  return `/pdfs/${docId}.pdf`;
}

function snapshotOpfsKey(docId: string, pageNumber: number): string {
  return `/snapshots/${docId}_p${pageNumber}.webp`;
}

function thumbOpfsKey(docId: string): string {
  return `/thumbs/${docId}.webp`;
}

function cropOpfsKey(docId: string, highlightId: string): string {
  return `/crops/${docId}_${highlightId}.webp`;
}

export async function computePartialFingerprint(
  bytesOrFile: Uint8Array | ArrayBuffer | Blob | File,
): Promise<string> {
  if (bytesOrFile instanceof Uint8Array) {
    return computePartialFingerprintFromBytes(bytesOrFile);
  }
  if (bytesOrFile instanceof ArrayBuffer) {
    return computePartialFingerprintFromBytes(new Uint8Array(bytesOrFile));
  }

  const total = bytesOrFile.size;
  const headLen = Math.min(PARTIAL_CHUNK_SIZE, total);
  const tailStart = Math.max(0, total - PARTIAL_CHUNK_SIZE);
  const [headBuf, tailBuf] = await Promise.all([
    bytesOrFile.slice(0, headLen).arrayBuffer(),
    bytesOrFile.slice(tailStart, total).arrayBuffer(),
  ]);

  const head = new Uint8Array(headBuf);
  const tail = new Uint8Array(tailBuf);
  const combined = new Uint8Array(head.byteLength + tail.byteLength + 8);
  combined.set(head, 0);
  combined.set(tail, head.byteLength);

  const view = new DataView(combined.buffer);
  view.setUint32(
    head.byteLength + tail.byteLength,
    Math.floor(total / 0x100000000),
    false,
  );
  view.setUint32(head.byteLength + tail.byteLength + 4, total >>> 0, false);

  return computeSha256Hex(combined);
}

async function writeOpfsBytes(
  rawPath: string,
  data: Uint8Array | ArrayBuffer | Blob,
  mimeType = 'application/octet-stream',
): Promise<{ storageMode: StorageMode; key: string }> {
  const key = normalizeOpfsPath(rawPath);
  const bytes =
    data instanceof Uint8Array
      ? data
      : data instanceof ArrayBuffer
        ? new Uint8Array(data)
        : new Uint8Array(await data.arrayBuffer());

  return withStorageLock(key, async () => {
    if (hasOpfsSupport()) {
      const handle = await resolveOpfsFileHandle(key, true);
      if (handle) {
        try {
          const writable = await handle.createWritable();
          try {
            await writable.write(toExactArrayBuffer(bytes));
          } finally {
            await writable.close();
          }
          return { storageMode: 'opfs', key };
        } catch {
        }
      }
    }

    const buffer = toExactArrayBuffer(bytes);
    await db.blob_fallback.put({
      key,
      data: buffer,
      mimeType,
      byteLength: bytes.byteLength,
      updatedAt: new Date().toISOString(),
    });
    return { storageMode: 'idb_blob', key };
  });
}

async function readOpfsBytes(rawPath: string): Promise<Uint8Array | null> {
  const key = normalizeOpfsPath(rawPath);
  return withStorageLock(key, async () => {
    if (hasOpfsSupport()) {
      const handle = await resolveOpfsFileHandle(key, false);
      if (handle) {
        try {
          const file = await handle.getFile();
          const buf = await file.arrayBuffer();
          return new Uint8Array(buf);
        } catch {
        }
      }
    }
    const fallback = await db.blob_fallback.get(key);
    return fallback ? new Uint8Array(fallback.data) : null;
  });
}

async function readOpfsBlob(rawPath: string): Promise<Blob | null> {
  const key = normalizeOpfsPath(rawPath);
  return withStorageLock(key, async () => {
    if (hasOpfsSupport()) {
      const handle = await resolveOpfsFileHandle(key, false);
      if (handle) {
        try {
          return await handle.getFile();
        } catch {
        }
      }
    }
    const fallback = await db.blob_fallback.get(key);
    return fallback
      ? new Blob([fallback.data], { type: fallback.mimeType || 'application/octet-stream' })
      : null;
  });
}

export async function readOpfsRange(
  rawPath: string,
  begin: number,
  end: number,
): Promise<Uint8Array | null> {
  const key = normalizeOpfsPath(rawPath);
  const safeBegin = Math.max(0, begin);
  const safeEnd = Math.max(safeBegin, end);

  if (hasOpfsSupport()) {
    const handle = await resolveOpfsFileHandle(key, false);
    if (handle) {
      try {
        const file = await handle.getFile();
        const sliceEnd = Math.min(file.size, safeEnd);
        const buf = await file.slice(safeBegin, sliceEnd).arrayBuffer();
        return new Uint8Array(buf);
      } catch {
      }
    }
  }

  const fallback = await db.blob_fallback.get(key);
  if (!fallback) {
    return null;
  }
  const view = new Uint8Array(fallback.data);
  return view.slice(safeBegin, Math.min(view.byteLength, safeEnd));
}

async function deleteOpfsPath(rawPath: string): Promise<void> {
  const key = normalizeOpfsPath(rawPath);
  await withStorageLock(key, async () => {
    if (hasOpfsSupport()) {
      const segments = splitPathSegments(key);
      if (segments.length > 0) {
        try {
          let dir = await navigator.storage.getDirectory();
          for (let i = 0; i < segments.length - 1; i += 1) {
            dir = await dir.getDirectoryHandle(segments[i]!, { create: false });
          }
          await dir.removeEntry(segments[segments.length - 1]!, { recursive: false });
        } catch {
        }
      }
    }
    await db.blob_fallback.delete(key);
  });
}

export async function writePdfBytes(
  docId: string,
  bytes: Uint8Array | ArrayBuffer | Blob,
): Promise<{ storageMode: StorageMode; key: string }> {
  return writeOpfsBytes(pdfOpfsKey(docId), bytes, 'application/pdf');
}

export async function readPdfBytes(docIdOrKey: string): Promise<Uint8Array | null> {
  const key = docIdOrKey.startsWith('/') ? docIdOrKey : pdfOpfsKey(docIdOrKey);
  return readOpfsBytes(key);
}

export async function writeSnapshotBlob(
  docId: string,
  pageNumber: number,
  blob: Blob,
): Promise<{ storageMode: StorageMode; key: string }> {
  return writeOpfsBytes(snapshotOpfsKey(docId, pageNumber), blob, blob.type || 'image/webp');
}

export async function readSnapshotBlob(
  docId: string,
  pageNumber: number,
): Promise<Blob | null> {
  return readOpfsBlob(snapshotOpfsKey(docId, pageNumber));
}

export async function writeThumbBlob(
  docId: string,
  blob: Blob,
): Promise<{ storageMode: StorageMode; key: string }> {
  return writeOpfsBytes(thumbOpfsKey(docId), blob, blob.type || 'image/webp');
}

export async function readThumbBlobUrl(docId: string): Promise<string | null> {
  const blob = await readOpfsBlob(thumbOpfsKey(docId));
  if (!blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  return URL.createObjectURL(blob);
}

export async function saveCropBlob(
  docId: string,
  highlightId: string,
  blob: Blob,
): Promise<string> {
  const key = cropOpfsKey(docId, highlightId);
  await writeOpfsBytes(key, blob, blob.type || 'image/webp');
  return key;
}

export async function readCropBlobUrl(cropKey: string): Promise<string | null> {
  const blob = await readOpfsBlob(cropKey);
  if (!blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  return URL.createObjectURL(blob);
}

export async function consumePendingDropFile(): Promise<File | null> {
  const candidates = [PENDING_DROP_FILENAME, `/${PENDING_DROP_FILENAME}`];
  for (const candidate of candidates) {
    if (hasOpfsSupport()) {
      const handle = await resolveOpfsFileHandle(candidate, false);
      if (handle) {
        try {
          const file = await handle.getFile();
          const buffer = await file.arrayBuffer();
          const cloned = new File([buffer], file.name || PENDING_DROP_FILENAME, {
            type: 'application/pdf',
          });
          await deleteOpfsPath(candidate);
          return cloned;
        } catch {
        }
      }
    }

    const fallback = await db.blob_fallback.get(normalizeOpfsPath(candidate));
    if (fallback) {
      await db.blob_fallback.delete(normalizeOpfsPath(candidate));
      return new File([fallback.data], PENDING_DROP_FILENAME, {
        type: 'application/pdf',
      });
    }
  }
  return null;
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    const already = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    if (already) {
      return true;
    }
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export interface StorageUsageSummary {
  usageBytes: number;
  quotaBytes: number;
  persisted: boolean;
  opfsAvailable: boolean;
}

export async function getStorageUsage(): Promise<StorageUsageSummary> {
  const opfsAvailable = hasOpfsSupport();
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return { usageBytes: 0, quotaBytes: 0, persisted: false, opfsAvailable };
  }

  let usageBytes = 0;
  let quotaBytes = 0;
  let persisted = false;

  try {
    if (navigator.storage.estimate) {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage ?? 0;
      quotaBytes = estimate.quota ?? 0;
    }
    if (navigator.storage.persisted) {
      persisted = await navigator.storage.persisted();
    }
  } catch {
  }

  return { usageBytes, quotaBytes, persisted, opfsAvailable };
}

async function clearOpfsDirectory(dirName: string): Promise<void> {
  if (!hasOpfsSupport()) {
    return;
  }
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(dirName, { recursive: true });
    await root.getDirectoryHandle(dirName, { create: true });
  } catch {
  }
}

export async function clearRenderAndThumbnailCache(): Promise<void> {
  await Promise.all([
    clearOpfsDirectory('snapshots'),
    clearOpfsDirectory('thumbs'),
    db.blob_fallback
      .filter((row) => row.key.startsWith('/snapshots/') || row.key.startsWith('/thumbs/'))
      .delete(),
  ]);
}
