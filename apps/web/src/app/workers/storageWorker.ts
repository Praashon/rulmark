export type StorageWorkerAction =
  | 'writeFile'
  | 'readFile'
  | 'readRange'
  | 'deleteFile'
  | 'exists'
  | 'listDir'
  | 'clearDir'
  | 'computeFingerprint';

export interface StorageWorkerRequest {
  id: string;
  action: StorageWorkerAction;
  path?: string;
  data?: ArrayBuffer;
  offset?: number;
  length?: number;
}

export interface StorageWorkerResponse {
  id: string;
  ok: boolean;
  data?: ArrayBuffer | boolean | string[] | string | null;
  error?: string;
}

const PARTIAL_CHUNK_SIZE = 64 * 1024;

interface SyncAccessHandleLike {
  getSize(): number;
  read(buffer: ArrayBufferView, options?: { at?: number }): number;
  write(buffer: ArrayBufferView, options?: { at?: number }): number;
  truncate(newSize: number): void;
  flush(): void;
  close(): void;
}

interface FileHandleWithSync extends FileSystemFileHandle {
  createSyncAccessHandle?: () => Promise<SyncAccessHandleLike>;
}

function splitPathSegments(rawPath: string): string[] {
  return rawPath
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

async function getRootDir(): Promise<FileSystemDirectoryHandle> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    throw new Error('OPFS is not supported in this environment');
  }
  return navigator.storage.getDirectory();
}

async function resolveParentAndName(
  rawPath: string,
  createDirs: boolean,
): Promise<{ parent: FileSystemDirectoryHandle; name: string }> {
  const segments = splitPathSegments(rawPath);
  if (segments.length === 0) {
    throw new Error(`Invalid OPFS path: ${rawPath}`);
  }
  let dir = await getRootDir();
  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i]!;
    dir = await dir.getDirectoryHandle(segment, { create: createDirs });
  }
  return {
    parent: dir,
    name: segments[segments.length - 1]!,
  };
}

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function computeSha256Hex(buffer: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', toExactArrayBuffer(buffer));
    const view = new Uint8Array(digest);
    return Array.from(view, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let hashA = 0x811c9dc5;
  let hashB = 0x01000193;
  for (let i = 0; i < buffer.byteLength; i += 1) {
    const byte = buffer[i] ?? 0;
    hashA ^= byte;
    hashA = Math.imul(hashA, 0x01000193) >>> 0;
    hashB = (Math.imul(hashB, 33) ^ byte) >>> 0;
  }
  return `${hashA.toString(16).padStart(8, '0')}${hashB.toString(16).padStart(8, '0')}${buffer.byteLength.toString(16).padStart(8, '0')}`;
}

export async function computePartialFingerprintFromBytes(bytes: Uint8Array): Promise<string> {
  const total = bytes.byteLength;
  const headLen = Math.min(PARTIAL_CHUNK_SIZE, total);
  const tailStart = Math.max(0, total - PARTIAL_CHUNK_SIZE);
  const tailLen = total - tailStart;

  const combined = new Uint8Array(headLen + tailLen + 8);
  combined.set(bytes.subarray(0, headLen), 0);
  combined.set(bytes.subarray(tailStart, total), headLen);

  const view = new DataView(combined.buffer);
  view.setUint32(headLen + tailLen, Math.floor(total / 0x100000000), false);
  view.setUint32(headLen + tailLen + 4, total >>> 0, false);

  return computeSha256Hex(combined);
}

async function handleWriteFile(path: string, data: ArrayBuffer): Promise<boolean> {
  const { parent, name } = await resolveParentAndName(path, true);
  const handle = (await parent.getFileHandle(name, { create: true })) as FileHandleWithSync;
  const bytes = new Uint8Array(data);

  if (typeof handle.createSyncAccessHandle === 'function') {
    const access = await handle.createSyncAccessHandle();
    try {
      access.truncate(0);
      access.write(bytes, { at: 0 });
      access.flush();
      return true;
    } finally {
      access.close();
    }
  }

  const writable = await handle.createWritable();
  try {
    await writable.write(toExactArrayBuffer(bytes));
  } finally {
    await writable.close();
  }
  return true;
}

async function handleReadFile(path: string): Promise<ArrayBuffer | null> {
  try {
    const { parent, name } = await resolveParentAndName(path, false);
    const handle = (await parent.getFileHandle(name, { create: false })) as FileHandleWithSync;
    if (typeof handle.createSyncAccessHandle === 'function') {
      const access = await handle.createSyncAccessHandle();
      try {
        const size = access.getSize();
        const out = new Uint8Array(size);
        access.read(out, { at: 0 });
        return out.buffer;
      } finally {
        access.close();
      }
    }
    const file = await handle.getFile();
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}

async function handleReadRange(
  path: string,
  offset: number,
  length: number,
): Promise<ArrayBuffer | null> {
  try {
    const { parent, name } = await resolveParentAndName(path, false);
    const handle = (await parent.getFileHandle(name, { create: false })) as FileHandleWithSync;
    const safeOffset = Math.max(0, offset);
    const safeLength = Math.max(0, length);

    if (typeof handle.createSyncAccessHandle === 'function') {
      const access = await handle.createSyncAccessHandle();
      try {
        const size = access.getSize();
        if (safeOffset >= size) {
          return new ArrayBuffer(0);
        }
        const readLen = Math.min(safeLength, size - safeOffset);
        const out = new Uint8Array(readLen);
        access.read(out, { at: safeOffset });
        return out.buffer;
      } finally {
        access.close();
      }
    }

    const file = await handle.getFile();
    const end = Math.min(file.size, safeOffset + safeLength);
    return await file.slice(safeOffset, end).arrayBuffer();
  } catch {
    return null;
  }
}

async function handleDeleteFile(path: string): Promise<boolean> {
  try {
    const { parent, name } = await resolveParentAndName(path, false);
    await parent.removeEntry(name, { recursive: false });
    return true;
  } catch {
    return false;
  }
}

async function handleExists(path: string): Promise<boolean> {
  try {
    const { parent, name } = await resolveParentAndName(path, false);
    await parent.getFileHandle(name, { create: false });
    return true;
  } catch {
    return false;
  }
}

interface DirIteratorHandle extends FileSystemDirectoryHandle {
  keys?: () => AsyncIterableIterator<string>;
}

async function handleListDir(path: string): Promise<string[]> {
  try {
    const segments = splitPathSegments(path);
    let dir = (await getRootDir()) as DirIteratorHandle;
    for (const segment of segments) {
      dir = (await dir.getDirectoryHandle(segment, { create: false })) as DirIteratorHandle;
    }
    const names: string[] = [];
    if (typeof dir.keys === 'function') {
      for await (const key of dir.keys()) {
        names.push(key);
      }
    }
    return names;
  } catch {
    return [];
  }
}

async function handleClearDir(path: string): Promise<boolean> {
  try {
    const segments = splitPathSegments(path);
    if (segments.length === 0) {
      return false;
    }
    let parent = await getRootDir();
    for (let i = 0; i < segments.length - 1; i += 1) {
      parent = await parent.getDirectoryHandle(segments[i]!, { create: false });
    }
    const targetName = segments[segments.length - 1]!;
    await parent.removeEntry(targetName, { recursive: true });
    await parent.getDirectoryHandle(targetName, { create: true });
    return true;
  } catch {
    return false;
  }
}

async function processStorageWorkerRequest(
  req: StorageWorkerRequest,
): Promise<StorageWorkerResponse> {
  try {
    switch (req.action) {
      case 'writeFile': {
        if (!req.path || !req.data) {
          throw new Error('writeFile requires path and data');
        }
        const ok = await handleWriteFile(req.path, req.data);
        return { id: req.id, ok: true, data: ok };
      }
      case 'readFile': {
        if (!req.path) {
          throw new Error('readFile requires path');
        }
        const buf = await handleReadFile(req.path);
        return { id: req.id, ok: true, data: buf };
      }
      case 'readRange': {
        if (!req.path) {
          throw new Error('readRange requires path');
        }
        const buf = await handleReadRange(req.path, req.offset ?? 0, req.length ?? 0);
        return { id: req.id, ok: true, data: buf };
      }
      case 'deleteFile': {
        if (!req.path) {
          throw new Error('deleteFile requires path');
        }
        const deleted = await handleDeleteFile(req.path);
        return { id: req.id, ok: true, data: deleted };
      }
      case 'exists': {
        if (!req.path) {
          throw new Error('exists requires path');
        }
        const found = await handleExists(req.path);
        return { id: req.id, ok: true, data: found };
      }
      case 'listDir': {
        const list = await handleListDir(req.path ?? '');
        return { id: req.id, ok: true, data: list };
      }
      case 'clearDir': {
        if (!req.path) {
          throw new Error('clearDir requires path');
        }
        const cleared = await handleClearDir(req.path);
        return { id: req.id, ok: true, data: cleared };
      }
      case 'computeFingerprint': {
        if (!req.data) {
          throw new Error('computeFingerprint requires data');
        }
        const fp = await computePartialFingerprintFromBytes(new Uint8Array(req.data));
        return { id: req.id, ok: true, data: fp };
      }
      default:
        return { id: req.id, ok: false, error: 'Unsupported storage worker action' };
    }
  } catch (error) {
    return {
      id: req.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

interface WorkerSelfLike {
  addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<StorageWorkerRequest>) => void,
  ) => void;
  postMessage: (message: StorageWorkerResponse, options?: { transfer?: Transferable[] }) => void;
}

const isWorkerScope =
  typeof window === 'undefined' &&
  typeof self !== 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function';

if (isWorkerScope) {
  const workerSelf = self as unknown as WorkerSelfLike;
  workerSelf.addEventListener('message', async (event: MessageEvent<StorageWorkerRequest>) => {
    const req = event.data;
    const response = await processStorageWorkerRequest(req);
    if (response.data instanceof ArrayBuffer) {
      workerSelf.postMessage(response, { transfer: [response.data] });
    } else {
      workerSelf.postMessage(response);
    }
  });
}
