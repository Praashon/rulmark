import * as pdfjsLib from 'pdfjs-dist';
import type { DocumentRecord } from '@rulmark/shared';
import { resolveDocumentFileHandle } from '../storage/ingest.js';
import { hasOpfsSupport, readOpfsRange } from '../storage/opfs.js';

export type RangeSliceReader = (begin: number, end: number) => Promise<Uint8Array | null>;

export class OpfsRangeTransport extends pdfjsLib.PDFDataRangeTransport {
  private readonly readSlice: RangeSliceReader;
  private isAborted = false;

  constructor(
    length: number,
    readSlice: RangeSliceReader,
    initialData: Uint8Array | null = null,
    filename?: string,
  ) {
    super(length, initialData, false, filename);
    this.readSlice = readSlice;
  }

  override requestDataRange(begin: number, end: number): void {
    if (this.isAborted) {
      return;
    }

    const clampedBegin = Math.max(0, Math.min(begin, this.length));
    const clampedEnd = Math.max(clampedBegin, Math.min(end, this.length));

    void this.readSlice(clampedBegin, clampedEnd)
      .then((chunk) => {
        if (this.isAborted || !chunk) {
          return;
        }
        this.onDataRange(clampedBegin, chunk);
      })
      .catch(() => {
      });
  }

  override abort(): void {
    this.isAborted = true;
    super.abort();
  }
}

async function getOpfsFileLength(rawPath: string): Promise<number | null> {
  if (!hasOpfsSupport()) {
    return null;
  }
  const segments = rawPath
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.' && s !== '..');
  if (segments.length === 0) {
    return null;
  }
  try {
    let dir = await navigator.storage.getDirectory();
    for (let i = 0; i < segments.length - 1; i += 1) {
      dir = await dir.getDirectoryHandle(segments[i]!, { create: false });
    }
    const handle = await dir.getFileHandle(segments[segments.length - 1]!, {
      create: false,
    });
    const file = await handle.getFile();
    return file.size;
  } catch {
    return null;
  }
}

export async function createOpfsRangeTransport(
  doc: DocumentRecord,
): Promise<OpfsRangeTransport | null> {
  if (doc.storageMode === 'fs_handle') {
    const fileHandle = await resolveDocumentFileHandle(doc);
    if (!fileHandle) {
      return null;
    }
    const file = await fileHandle.getFile();
    const initialLen = Math.min(64 * 1024, file.size);
    const initialBuf = await file.slice(0, initialLen).arrayBuffer();
    return new OpfsRangeTransport(
      file.size,
      async (begin, end) => {
        const currentFile = await fileHandle.getFile();
        const buf = await currentFile.slice(begin, Math.min(currentFile.size, end)).arrayBuffer();
        return new Uint8Array(buf);
      },
      new Uint8Array(initialBuf),
      doc.originalFilename,
    );
  }

  if (doc.storageMode === 'opfs' && doc.localPathOrKey) {
    const opfsKey = doc.localPathOrKey;
    const totalLength = await getOpfsFileLength(opfsKey);
    if (totalLength === null || totalLength <= 0) {
      return null;
    }
    const initialLen = Math.min(64 * 1024, totalLength);
    const initialData = await readOpfsRange(opfsKey, 0, initialLen);
    return new OpfsRangeTransport(
      totalLength,
      (begin, end) => readOpfsRange(opfsKey, begin, end),
      initialData,
      doc.originalFilename,
    );
  }

  return null;
}
