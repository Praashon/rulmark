import type { DocumentRecord } from '@rulmark/shared';
import { db, enqueueSyncMutation, type FolderMountRecord } from './db.js';
import {
  computePartialFingerprint,
  writePdfBytes,
  writeThumbBlob,
} from './opfs.js';

export interface IngestOptions {
  collectionId?: string;
  tags?: string[];
  mountId?: string | null;
  storageMode?: 'opfs' | 'fs_handle';
  syncEnqueue?: boolean;
  onPass2Progress?: (completed: number, total: number, doc: DocumentRecord) => void;
}

export interface IngestResult {
  added: DocumentRecord[];
  deduplicated: DocumentRecord[];
  skipped: string[];
  pass1Ms: number;
  backgroundPromise: Promise<void>;
}

interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
}

interface PermissionCapableHandle {
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

interface IterableDirectoryHandle extends FileSystemDirectoryHandle {
  values?: () => AsyncIterableIterator<FileSystemHandle>;
}

const fileHandleCache = new Map<string, FileSystemFileHandle>();

function registerDocumentFileHandle(docId: string, handle: FileSystemFileHandle): void {
  fileHandleCache.set(docId, handle);
}

export async function resolveDocumentFileHandle(
  doc: DocumentRecord,
): Promise<FileSystemFileHandle | null> {
  const cached = fileHandleCache.get(doc.id);
  if (cached) {
    return cached;
  }
  if (doc.storageMode !== 'fs_handle' || !doc.mountId || !doc.localPathOrKey) {
    return null;
  }
  const mount = await db.folder_mounts.get(doc.mountId);
  if (!mount) {
    return null;
  }
  const permHandle = mount.handle as unknown as PermissionCapableHandle;
  if (permHandle.queryPermission) {
    const state = await permHandle.queryPermission({ mode: 'read' });
    if (state !== 'granted') {
      return null;
    }
  }

  const segments = doc.localPathOrKey
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (segments.length === 0) {
    return null;
  }

  try {
    let dir: FileSystemDirectoryHandle = mount.handle;
    for (let i = 0; i < segments.length - 1; i += 1) {
      dir = await dir.getDirectoryHandle(segments[i]!, { create: false });
    }
    const fileHandle = await dir.getFileHandle(segments[segments.length - 1]!, {
      create: false,
    });
    fileHandleCache.set(doc.id, fileHandle);
    return fileHandle;
  } catch {
    return null;
  }
}

function createDocId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function stripPdfExtension(filename: string): string {
  return filename.replace(/\.pdf$/i, '').trim() || 'Untitled Document';
}

function isPdfFile(file: File): boolean {
  return (
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  );
}

function extractMaxPdfCount(text: string): number {
  let best = 0;
  for (const match of text.matchAll(/\/Count\s+(\d+)/g)) {
    const value = Number.parseInt(match[1] ?? '0', 10);
    if (Number.isFinite(value) && value > best && value < 50000) {
      best = value;
    }
  }
  for (const match of text.matchAll(/\/Linearized[\s\S]{0,240}?\/N\s+(\d+)/g)) {
    const value = Number.parseInt(match[1] ?? '0', 10);
    if (Number.isFinite(value) && value > best && value < 50000) {
      best = value;
    }
  }
  return best;
}

async function inflateDeflateBytes(chunk: Uint8Array): Promise<string | null> {
  if (typeof DecompressionStream === 'undefined' || chunk.byteLength === 0) {
    return null;
  }
  try {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    const copy = new Uint8Array(chunk.byteLength);
    copy.set(chunk);
    void writer.write(copy).catch(() => undefined);
    void writer.close().catch(() => undefined);
    return await new Response(ds.readable).text();
  } catch {
    return null;
  }
}

async function extractCountFromObjStmSlice(bytes: Uint8Array): Promise<number> {
  if (typeof DecompressionStream === 'undefined' || bytes.byteLength === 0) {
    return 0;
  }
  const latin1 = new TextDecoder('latin1').decode(bytes);
  let best = 0;
  const streamRegex = /stream(?:\r\n|\r|\n)/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(latin1)) !== null) {
    const headerStart = Math.max(0, match.index - 400);
    const header = latin1.slice(headerStart, match.index);
    if (!header.includes('/ObjStm')) {
      continue;
    }
    const dataStart = match.index + match[0].length;
    const endIdx = latin1.indexOf('endstream', dataStart);
    if (endIdx === -1 || endIdx - dataStart > 512 * 1024) {
      continue;
    }
    let dataEnd = endIdx;
    if (dataEnd > dataStart && latin1[dataEnd - 1] === '\n') dataEnd -= 1;
    if (dataEnd > dataStart && latin1[dataEnd - 1] === '\r') dataEnd -= 1;
    if (dataEnd <= dataStart) {
      continue;
    }
    const inflated = await inflateDeflateBytes(bytes.subarray(dataStart, dataEnd));
    if (inflated) {
      const count = extractMaxPdfCount(inflated);
      if (count > best) {
        best = count;
      }
    }
  }
  return best;
}

async function readPdfNumPagesViaRange(file: File): Promise<number | null> {
  if (typeof window === 'undefined' || file.size <= 0) {
    return null;
  }
  try {
    const [pdfjsLib, { OpfsRangeTransport }] = await Promise.all([
      import('pdfjs-dist'),
      import('../engine/opfsRangeTransport.js'),
    ]);
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';

    const cMapUrl = '/pdfjs/cmaps/';
    const standardFontDataUrl = '/pdfjs/standard_fonts/';

    if (file.size <= 131072) {
      const data = new Uint8Array(await file.arrayBuffer());
      const loadingTask = pdfjsLib.getDocument({
        data,
        cMapUrl,
        cMapPacked: true,
        standardFontDataUrl,
      });
      const pdfDoc = await loadingTask.promise;
      try {
        return Math.max(1, pdfDoc.numPages);
      } finally {
        await pdfDoc.cleanup().catch(() => undefined);
        await pdfDoc.destroy().catch(() => undefined);
      }
    }

    const initialLen = Math.min(65536, file.size);
    const initialBuf = new Uint8Array(await file.slice(0, initialLen).arrayBuffer());
    const transport = new OpfsRangeTransport(
      file.size,
      async (begin, end) => {
        const buf = await file.slice(begin, Math.min(file.size, end)).arrayBuffer();
        return new Uint8Array(buf);
      },
      initialBuf,
      file.name,
    );

    try {
      const loadingTask = pdfjsLib.getDocument({
        range: transport,
        disableAutoFetch: true,
        disableStream: true,
        cMapUrl,
        cMapPacked: true,
        standardFontDataUrl,
      });
      const pdfDoc = await loadingTask.promise;
      try {
        return Math.max(1, pdfDoc.numPages);
      } finally {
        await pdfDoc.cleanup().catch(() => undefined);
        await pdfDoc.destroy().catch(() => undefined);
      }
    } finally {
      transport.abort();
    }
  } catch {
    return null;
  }
}

async function estimatePdfPageCountQuick(file: File): Promise<number> {
  try {
    const headEnd = Math.min(file.size, 65536);
    const headBytes = new Uint8Array(await file.slice(0, headEnd).arrayBuffer());
    const decoder = new TextDecoder('latin1');
    const headText = decoder.decode(headBytes);

    let tailBytes: Uint8Array | null = null;
    let tailText = '';
    if (file.size > headEnd) {
      const tailStart = Math.max(0, file.size - 65536);
      tailBytes = new Uint8Array(await file.slice(tailStart, file.size).arrayBuffer());
      tailText = decoder.decode(tailBytes);
    }

    const combined = tailText ? `${headText}\n${tailText}` : headText;
    const uncompressedBest = extractMaxPdfCount(combined);
    if (uncompressedBest > 0) {
      return uncompressedBest;
    }

    const headObjStmBest = await extractCountFromObjStmSlice(headBytes);
    const tailObjStmBest = tailBytes ? await extractCountFromObjStmSlice(tailBytes) : 0;
    const objStmBest = Math.max(headObjStmBest, tailObjStmBest);
    if (objStmBest > 0) {
      return objStmBest;
    }

    const rangePages = await readPdfNumPagesViaRange(file);
    if (rangePages !== null && rangePages > 0) {
      return rangePages;
    }
  } catch {
  }
  return 1;
}

async function runPass2Enrichment(
  docs: DocumentRecord[],
  onProgress?: (completed: number, total: number, doc: DocumentRecord) => void,
): Promise<void> {
  if (docs.length === 0) {
    return;
  }

  let pdfjsLib: typeof import('pdfjs-dist') | null = null;
  try {
    pdfjsLib = await import('pdfjs-dist');
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  } catch {
    return;
  }

  const { createOpfsRangeTransport } = await import('../engine/opfsRangeTransport.js');

  let completed = 0;
  for (const doc of docs) {
    await new Promise<void>((r) => setTimeout(r, 0));
    let transport: Awaited<ReturnType<typeof createOpfsRangeTransport>> = null;
    try {
      transport = await createOpfsRangeTransport(doc);
      let loadingTask: ReturnType<typeof pdfjsLib.getDocument>;

      if (transport) {
        loadingTask = pdfjsLib.getDocument({
          range: transport,
          disableAutoFetch: true,
          disableStream: true,
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
        });
      } else {
        let bytes: Uint8Array | null = null;
        if (doc.storageMode === 'fs_handle') {
          const handle = await resolveDocumentFileHandle(doc);
          if (handle) {
            const file = await handle.getFile();
            bytes = new Uint8Array(await file.arrayBuffer());
          }
        } else {
          const { readPdfBytes } = await import('./opfs.js');
          bytes = await readPdfBytes(doc.localPathOrKey ?? doc.id);
        }

        if (!bytes) {
          completed += 1;
          continue;
        }

        loadingTask = pdfjsLib.getDocument({
          data: bytes,
          cMapUrl: '/pdfjs/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/standard_fonts/',
        });
      }

      const pdfDoc = await loadingTask.promise;

      try {
        const meta = await pdfDoc.getMetadata().catch(() => null);
        const info = (meta?.info ?? {}) as Record<string, unknown>;
        const rawTitle = typeof info.Title === 'string' ? info.Title.trim() : '';
        const rawAuthor = typeof info.Author === 'string' ? info.Author.trim() : '';

        const latest = (await db.documents.get(doc.id)) ?? doc;
        const updatedDoc: DocumentRecord = {
          ...latest,
          pageCount: Math.max(1, pdfDoc.numPages),
          title: rawTitle.length > 0 ? rawTitle : latest.title,
          author: rawAuthor.length > 0 ? rawAuthor : latest.author,
          updatedAt: new Date().toISOString(),
        };

        if (typeof document !== 'undefined') {
          try {
            const page = await pdfDoc.getPage(1);
            const baseViewport = page.getViewport({ scale: 1 });
            const targetWidth = 240;
            const scale = targetWidth / Math.max(1, baseViewport.width);
            const viewport = page.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(viewport.width));
            canvas.height = Math.max(1, Math.round(viewport.height));
            await page.render({ canvas, viewport }).promise;
            const blob = await new Promise<Blob | null>((resolve) => {
              canvas.toBlob((result) => resolve(result), 'image/webp', 0.78);
            });
            if (blob) {
              await writeThumbBlob(doc.id, blob);
            }
            page.cleanup();
          } catch {
          }
        }

        await db.documents.put(updatedDoc);
        completed += 1;
        onProgress?.(completed, docs.length, updatedDoc);
      } finally {
        await pdfDoc.cleanup().catch(() => undefined);
        await pdfDoc.destroy().catch(() => undefined);
      }
    } catch {
      completed += 1;
    } finally {
      transport?.abort();
    }
  }
}

export interface FileWithOptionalHandle {
  file: File;
  handle?: FileSystemFileHandle;
  relativePath?: string;
}

export async function ingestFiles(
  fileListOrFiles: FileList | File[] | FileWithOptionalHandle[],
  options: IngestOptions = {},
): Promise<IngestResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const items: FileWithOptionalHandle[] = [];
  if ('length' in fileListOrFiles && typeof (fileListOrFiles as FileList).item === 'function') {
    const list = fileListOrFiles as FileList;
    for (let i = 0; i < list.length; i += 1) {
      const f = list.item(i);
      if (f) items.push({ file: f });
    }
  } else if (Array.isArray(fileListOrFiles)) {
    for (const entry of fileListOrFiles) {
      if (entry instanceof File) {
        items.push({ file: entry });
      } else {
        items.push(entry);
      }
    }
  }

  const added: DocumentRecord[] = [];
  const deduplicated: DocumentRecord[] = [];
  const skipped: string[] = [];

  const existingDocs = await db.documents.filter((d) => d.deletedAt === null).toArray();
  const byFingerprint = new Map<string, DocumentRecord>();
  for (const doc of existingDocs) {
    byFingerprint.set(doc.contentFingerprint, doc);
  }

  const now = new Date().toISOString();
  const tags = options.tags ?? [];

  for (const entry of items) {
    const { file, handle, relativePath } = entry;
    if (!isPdfFile(file)) {
      skipped.push(file.name);
      continue;
    }

    const fingerprint = await computePartialFingerprint(file);
    const existing = byFingerprint.get(fingerprint);
    if (existing) {
      if (handle) {
        registerDocumentFileHandle(existing.id, handle);
      }
      deduplicated.push(existing);
      continue;
    }

    const docId = createDocId();
    const estimatedPages = await estimatePdfPageCountQuick(file);

    let storageMode: DocumentRecord['storageMode'] = 'opfs';
    let localPathOrKey: string | null = null;

    if (options.storageMode === 'fs_handle' && handle) {
      storageMode = 'fs_handle';
      localPathOrKey = relativePath ?? file.name;
      registerDocumentFileHandle(docId, handle);
    } else {
      const stored = await writePdfBytes(docId, file);
      storageMode = stored.storageMode;
      localPathOrKey = stored.key;
    }

    const record: DocumentRecord = {
      id: docId,
      userId: null,
      contentFingerprint: fingerprint,
      fileSizeBytes: file.size,
      title: stripPdfExtension(file.name),
      originalFilename: file.name,
      author: null,
      pageCount: estimatedPages,
      storageMode,
      localPathOrKey,
      mountId: options.mountId ?? null,
      readingStatus: 'unread',
      isPinned: false,
      lastPage: 1,
      lastScrollYRatio: 0,
      lastZoomMode: 'fit-width',
      lastZoomScale: 1,
      tags: [...tags],
      lastOpenedAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncVersion: 0,
    };

    await db.documents.put(record);
    byFingerprint.set(fingerprint, record);
    added.push(record);

    if (options.collectionId) {
      await db.document_collections.put({
        id: createDocId(),
        userId: null,
        documentId: docId,
        collectionId: options.collectionId,
        addedAt: now,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncVersion: 0,
      });
    }

    if (options.syncEnqueue !== false) {
      await enqueueSyncMutation('document', docId, 'upsert', record);
    }
  }

  const finishedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const backgroundPromise = runPass2Enrichment(added, options.onPass2Progress);

  return {
    added,
    deduplicated,
    skipped,
    pass1Ms: Math.max(0, finishedAt - startedAt),
    backgroundPromise,
  };
}

async function collectPdfHandlesFromDirectory(
  dir: FileSystemDirectoryHandle,
  prefix = '',
): Promise<FileWithOptionalHandle[]> {
  const results: FileWithOptionalHandle[] = [];
  const iterable = dir as IterableDirectoryHandle;
  if (typeof iterable.values !== 'function') {
    return results;
  }

  for await (const entry of iterable.values()) {
    const entryPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'file') {
      if (entry.name.toLowerCase().endsWith('.pdf')) {
        const fileHandle = entry as FileSystemFileHandle;
        const file = await fileHandle.getFile();
        results.push({
          file,
          handle: fileHandle,
          relativePath: entryPath,
        });
      }
    } else if (entry.kind === 'directory') {
      const subDir = entry as FileSystemDirectoryHandle;
      const nested = await collectPdfHandlesFromDirectory(subDir, entryPath);
      results.push(...nested);
    }
  }
  return results;
}

export async function mountLibraryFolder(): Promise<{
  mount: FolderMountRecord;
  ingest: IngestResult;
}> {
  const pickerWindow =
    typeof window !== 'undefined' ? (window as DirectoryPickerWindow) : null;
  if (!pickerWindow?.showDirectoryPicker) {
    throw new Error('File System Access directory picker is not supported in this browser');
  }

  const handle = await pickerWindow.showDirectoryPicker({ mode: 'read' });
  const now = new Date().toISOString();
  const mountId = createDocId();

  const mount: FolderMountRecord = {
    id: mountId,
    name: handle.name,
    handle,
    permissionState: 'granted',
    lastScannedAt: now,
    documentCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await db.folder_mounts.put(mount);
  const ingest = await rescanMount(mountId);
  const updatedMount = (await db.folder_mounts.get(mountId)) ?? mount;

  return { mount: updatedMount, ingest };
}

export async function rescanMount(mountId: string): Promise<IngestResult> {
  const mount = await db.folder_mounts.get(mountId);
  if (!mount) {
    throw new Error(`Folder mount not found: ${mountId}`);
  }

  const permHandle = mount.handle as unknown as PermissionCapableHandle;
  if (permHandle.queryPermission) {
    const state = await permHandle.queryPermission({ mode: 'read' });
    if (state !== 'granted') {
      await db.folder_mounts.update(mountId, {
        permissionState: state,
        updatedAt: new Date().toISOString(),
      });
      throw new Error(`Read permission required for mounted folder "${mount.name}"`);
    }
  }

  const collected = await collectPdfHandlesFromDirectory(mount.handle);
  const ingest = await ingestFiles(collected, {
    mountId,
    storageMode: 'fs_handle',
  });

  const totalCount = await db.documents
    .filter((doc) => doc.mountId === mountId && doc.deletedAt === null)
    .count();

  const now = new Date().toISOString();
  await db.folder_mounts.update(mountId, {
    permissionState: 'granted',
    lastScannedAt: now,
    documentCount: totalCount,
    updatedAt: now,
  });

  return ingest;
}

export async function reconnectMountPermission(mountId: string): Promise<PermissionState> {
  const mount = await db.folder_mounts.get(mountId);
  if (!mount) {
    throw new Error(`Folder mount not found: ${mountId}`);
  }

  const permHandle = mount.handle as unknown as PermissionCapableHandle;
  let state: PermissionState = 'denied';

  if (permHandle.requestPermission) {
    state = await permHandle.requestPermission({ mode: 'read' });
  } else if (permHandle.queryPermission) {
    state = await permHandle.queryPermission({ mode: 'read' });
  }

  await db.folder_mounts.update(mountId, {
    permissionState: state,
    updatedAt: new Date().toISOString(),
  });

  if (state === 'granted') {
    await rescanMount(mountId);
  }

  return state;
}
