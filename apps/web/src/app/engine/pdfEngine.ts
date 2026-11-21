import * as pdfjsLib from 'pdfjs-dist';
import type {
  PageViewport,
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
  RenderTask,
} from 'pdfjs-dist';
import type { DocumentRecord } from '@rulmark/shared';
import { readPdfBytes, readSnapshotBlob, writeSnapshotBlob } from '../storage/opfs.js';
import {
  downloadAndDecryptDocumentBlob,
  getConfiguredSyncServerUrl,
  getSessionBlobPassphrase,
} from '../study/blobSync.js';
import { ImageBitmapLRU } from './ImageBitmapLRU.js';
import { createOpfsRangeTransport, type OpfsRangeTransport } from './opfsRangeTransport.js';

const DEFAULT_SNAPSHOT_BUDGET_BYTES = 45 * 1024 * 1024;
const DEFAULT_SNAPSHOT_MAX_ENTRIES = 30;
const DEFAULT_PAGE_BUDGET_BYTES = 96 * 1024 * 1024;
const DEFAULT_WARM_DOCS = 6;
const CMAP_URL = '/pdfjs/cmaps/';
const STANDARD_FONT_URL = '/pdfjs/standard_fonts/';

let workerConfigured = false;

export function configurePdfjsWorker(): void {
  if (workerConfigured) {
    return;
  }
  if (typeof window !== 'undefined') {
    pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  }
  workerConfigured = true;
}

export interface OutlineNode {
  title: string;
  pageNumber: number | null;
  dest: string | unknown[] | null;
  items: OutlineNode[];
}

export interface PdfSearchMatch {
  pageNumber: number;
  matchIndex: number;
  snippet: string;
  startItemIndex: number;
  startCharOffset: number;
  endItemIndex: number;
  endCharOffset: number;
}

export interface RenderPageOptions {
  maxDpr?: number;
  captureSnapshot?: boolean;
  background?: string;
}

export interface RenderedTextLayerResult {
  textLayer: pdfjsLib.TextLayer;
  textDivs: HTMLElement[];
  textContentItemsStr: string[];
}

interface WarmDocEntry {
  doc: PDFDocumentProxy;
  transport: OpfsRangeTransport | null;
  lastUsedAt: number;
}

interface IndexedPageText {
  items: string[];
  joined: string;
  itemOffsets: Array<{ start: number; end: number }>;
}

function makeSnapshotKey(docId: string, pageNumber: number): string {
  return `${docId}:p${pageNumber}`;
}

function makePageBitmapKey(
  docId: string,
  pageNumber: number,
  scale: number,
  dpr: number,
): string {
  const s = Math.round(scale * 1000);
  const d = Math.round(dpr * 100);
  return `${docId}:p${pageNumber}:s${s}:d${d}`;
}

function isCancelledError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const name = (err as { name?: unknown }).name;
  return name === 'RenderingCancelledException' || name === 'AbortException';
}

class PdfEngine {
  private currentEpoch = 0;
  private activeDocId: string | null = null;
  private maxWarmDocs = DEFAULT_WARM_DOCS;
  private maxCachedPages = 12;
  private maxDpr = 2.5;

  private readonly snapshotLru = new ImageBitmapLRU({
    maxBytes: DEFAULT_SNAPSHOT_BUDGET_BYTES,
    maxEntries: DEFAULT_SNAPSHOT_MAX_ENTRIES,
  });

  private readonly pageBitmapLru = new ImageBitmapLRU({
    maxBytes: DEFAULT_PAGE_BUDGET_BYTES,
  });

  private readonly warmDocs = new Map<string, WarmDocEntry>();
  private readonly inFlightOpens = new Map<string, Promise<PDFDocumentProxy>>();
  private readonly activeRenderTasks = new Map<string, RenderTask>();
  private readonly pageTextCache = new Map<string, IndexedPageText[]>();

  constructor() {
    configurePdfjsWorker();
  }

  getEpoch(): number {
    return this.currentEpoch;
  }

  beginSwitch(docId: string): number {
    this.currentEpoch += 1;
    this.activeDocId = docId;

    for (const [taskKey, task] of this.activeRenderTasks.entries()) {
      try {
        task.cancel();
      } catch {
      }
      this.activeRenderTasks.delete(taskKey);
    }

    return this.currentEpoch;
  }

  configureMemoryBudget(options: {
    ramBudgetMb?: number;
    maxCachedPages?: number;
    textLayerMaxScale?: number;
  }): void {
    if (options.ramBudgetMb !== undefined) {
      const clampedMb = Math.max(24, Math.min(512, options.ramBudgetMb));
      this.pageBitmapLru.setLimits({ maxBytes: clampedMb * 1024 * 1024 });
    }
    if (options.maxCachedPages !== undefined) {
      this.maxCachedPages = Math.max(2, Math.min(64, options.maxCachedPages));
      this.pageBitmapLru.setLimits({ maxEntries: this.maxCachedPages });
    }
    if (options.textLayerMaxScale !== undefined) {
      this.maxDpr = Math.max(1, Math.min(4, options.textLayerMaxScale));
    }
  }

  getCachedSnapshotSync(docId: string, pageNumber: number): ImageBitmap | null {
    return this.snapshotLru.get(makeSnapshotKey(docId, pageNumber)) ?? null;
  }

  async getSnapshotBitmap(docId: string, pageNumber: number): Promise<ImageBitmap | null> {
    const key = makeSnapshotKey(docId, pageNumber);
    const inMem = this.snapshotLru.get(key);
    if (inMem) {
      return inMem;
    }

    if (typeof createImageBitmap !== 'function') {
      return null;
    }

    const blob = await readSnapshotBlob(docId, pageNumber);
    if (!blob) {
      return null;
    }

    try {
      const bitmap = await createImageBitmap(blob);
      this.snapshotLru.set(key, bitmap);
      return bitmap;
    } catch {
      return null;
    }
  }

  getWarmDocument(docId: string): PDFDocumentProxy | null {
    const entry = this.warmDocs.get(docId);
    if (!entry) {
      return null;
    }
    entry.lastUsedAt = Date.now();
    this.warmDocs.delete(docId);
    this.warmDocs.set(docId, entry);
    return entry.doc;
  }

  async openDocument(
    docRecord: DocumentRecord,
    epoch?: number,
  ): Promise<PDFDocumentProxy> {
    configurePdfjsWorker();

    const cached = this.getWarmDocument(docRecord.id);
    if (cached) {
      return cached;
    }

    const existingPromise = this.inFlightOpens.get(docRecord.id);
    if (existingPromise) {
      return existingPromise;
    }

    const openPromise = (async () => {
      let loadingTask: PDFDocumentLoadingTask | null = null;
      let transport: OpfsRangeTransport | null = null;

      try {
        transport = await createOpfsRangeTransport(docRecord);
        if (transport) {
          loadingTask = pdfjsLib.getDocument({
            range: transport,
            disableAutoFetch: true,
            disableStream: true,
            cMapUrl: CMAP_URL,
            cMapPacked: true,
            standardFontDataUrl: STANDARD_FONT_URL,
          });
        } else {
          let bytes = await readPdfBytes(docRecord.localPathOrKey ?? docRecord.id);
          if (!bytes && docRecord.storageMode === 'sample') {
            const response = await fetch(`/samples/${docRecord.originalFilename}`);
            if (response.ok) {
              bytes = new Uint8Array(await response.arrayBuffer());
            }
          }
          if (!bytes && docRecord.storageMode === 'remote_ref') {
            const serverUrl = getConfiguredSyncServerUrl();
            const passphrase = getSessionBlobPassphrase();
            if (!serverUrl || !passphrase) {
              throw new Error(
                'Remote encrypted PDF requires a sync server URL and passphrase in Settings',
              );
            }
            bytes = await downloadAndDecryptDocumentBlob(
              docRecord.id,
              serverUrl,
              passphrase,
            );
          }
          if (!bytes) {
            throw new Error(`PDF binary not found for document ${docRecord.id}`);
          }
          loadingTask = pdfjsLib.getDocument({
            data: bytes,
            cMapUrl: CMAP_URL,
            cMapPacked: true,
            standardFontDataUrl: STANDARD_FONT_URL,
          });
        }

        const pdfDoc = await loadingTask.promise;

        if (epoch !== undefined && epoch !== this.currentEpoch) {
          await pdfDoc.cleanup().catch(() => undefined);
          await pdfDoc.destroy().catch(() => undefined);
          transport?.abort();
          throw new Error('Document switch superseded before open completed');
        }

        this.storeWarmDocument(docRecord.id, pdfDoc, transport);
        return pdfDoc;
      } catch (error) {
        transport?.abort();
        if (loadingTask) {
          await loadingTask.destroy().catch(() => undefined);
        }
        throw error;
      } finally {
        this.inFlightOpens.delete(docRecord.id);
      }
    })();

    this.inFlightOpens.set(docRecord.id, openPromise);
    return openPromise;
  }

  private storeWarmDocument(
    docId: string,
    doc: PDFDocumentProxy,
    transport: OpfsRangeTransport | null,
  ): void {
    const existing = this.warmDocs.get(docId);
    if (existing) {
      this.warmDocs.delete(docId);
    }
    this.warmDocs.set(docId, {
      doc,
      transport,
      lastUsedAt: Date.now(),
    });

    while (this.warmDocs.size > this.maxWarmDocs) {
      const oldestKey = this.warmDocs.keys().next().value;
      if (!oldestKey) {
        break;
      }
      if (oldestKey === this.activeDocId && this.warmDocs.size === 1) {
        break;
      }
      void this.evictWarmDocument(oldestKey);
    }
  }

  async evictWarmDocument(docId: string): Promise<void> {
    const entry = this.warmDocs.get(docId);
    if (!entry) {
      return;
    }
    this.warmDocs.delete(docId);
    this.pageTextCache.delete(docId);
    entry.transport?.abort();
    await entry.doc.cleanup().catch(() => undefined);
    await entry.doc.destroy().catch(() => undefined);
  }

  async getPageViewport(
    docId: string,
    pageNumber: number,
    scale: number,
  ): Promise<PageViewport | null> {
    const doc = this.getWarmDocument(docId);
    if (!doc) {
      return null;
    }
    const clampedPage = Math.max(1, Math.min(doc.numPages, pageNumber));
    const page = await doc.getPage(clampedPage);
    return page.getViewport({ scale });
  }

  async getOutline(docId: string): Promise<OutlineNode[]> {
    const doc = this.getWarmDocument(docId);
    if (!doc) {
      return [];
    }
    const rawOutline = await doc.getOutline().catch(() => null);
    if (!rawOutline) {
      return [];
    }

    const resolveDestPage = async (
      dest: string | unknown[] | null | undefined,
    ): Promise<number | null> => {
      if (!dest) {
        return null;
      }
      try {
        const resolved = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
        if (!Array.isArray(resolved) || resolved.length === 0) {
          return null;
        }
        const ref = resolved[0];
        if (typeof ref === 'number') {
          return ref + 1;
        }
        if (ref && typeof ref === 'object') {
          const idx = await doc.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
          return idx + 1;
        }
      } catch {
        return null;
      }
      return null;
    };

    const convert = async (
      items: NonNullable<Awaited<ReturnType<PDFDocumentProxy['getOutline']>>>,
    ): Promise<OutlineNode[]> => {
      const nodes: OutlineNode[] = [];
      for (const item of items) {
        const pageNumber = await resolveDestPage(item.dest);
        const children = item.items?.length ? await convert(item.items) : [];
        nodes.push({
          title: item.title,
          pageNumber,
          dest: item.dest ?? null,
          items: children,
        });
      }
      return nodes;
    };

    return convert(rawOutline);
  }

  async renderPageToCanvas(
    docId: string,
    pageNumber: number,
    scale: number,
    canvas: HTMLCanvasElement,
    epoch: number,
    options: RenderPageOptions = {},
  ): Promise<PageViewport | null> {
    if (epoch !== this.currentEpoch) {
      return null;
    }

    const doc = this.getWarmDocument(docId);
    if (!doc) {
      return null;
    }

    const clampedPage = Math.max(1, Math.min(doc.numPages, pageNumber));
    const page: PDFPageProxy = await doc.getPage(clampedPage);
    if (epoch !== this.currentEpoch) {
      return null;
    }

    const viewport = page.getViewport({ scale });
    const rawDpr =
      typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
    const dpr = Math.min(rawDpr, options.maxDpr ?? this.maxDpr);

    const pixelWidth = Math.max(1, Math.round(viewport.width * dpr));
    const pixelHeight = Math.max(1, Math.round(viewport.height * dpr));

    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;

    const bitmapKey = makePageBitmapKey(docId, clampedPage, scale, dpr);
    const cachedBitmap = this.pageBitmapLru.get(bitmapKey);
    if (cachedBitmap) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, pixelWidth, pixelHeight);
        ctx.drawImage(cachedBitmap, 0, 0, pixelWidth, pixelHeight);
        return viewport;
      }
    }

    const taskKey = `${docId}:${clampedPage}:${epoch}`;
    const existingTask = this.activeRenderTasks.get(taskKey);
    if (existingTask) {
      existingTask.cancel();
      this.activeRenderTasks.delete(taskKey);
    }

    const renderTask = page.render({
      canvas,
      viewport,
      transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
      background: options.background,
    });
    this.activeRenderTasks.set(taskKey, renderTask);

    try {
      await renderTask.promise;
    } catch (error) {
      if (isCancelledError(error)) {
        return null;
      }
      throw error;
    } finally {
      if (this.activeRenderTasks.get(taskKey) === renderTask) {
        this.activeRenderTasks.delete(taskKey);
      }
    }

    if (epoch !== this.currentEpoch) {
      return null;
    }

    if (typeof createImageBitmap === 'function') {
      try {
        const hiDpiBitmap = await createImageBitmap(canvas);
        if (epoch === this.currentEpoch) {
          this.pageBitmapLru.set(bitmapKey, hiDpiBitmap);
        } else {
          hiDpiBitmap.close();
        }
      } catch {
      }
    }

    if (options.captureSnapshot !== false) {
      void this.capturePageSnapshot(docId, clampedPage, canvas);
    }

    return viewport;
  }

  private async capturePageSnapshot(
    docId: string,
    pageNumber: number,
    sourceCanvas: HTMLCanvasElement,
  ): Promise<void> {
    if (typeof document === 'undefined' || sourceCanvas.width === 0 || sourceCanvas.height === 0) {
      return;
    }
    try {
      const maxDim = 900;
      const ratio = Math.min(1, maxDim / Math.max(sourceCanvas.width, sourceCanvas.height));
      const targetWidth = Math.max(1, Math.round(sourceCanvas.width * ratio));
      const targetHeight = Math.max(1, Math.round(sourceCanvas.height * ratio));

      const snapshotCanvas = document.createElement('canvas');
      snapshotCanvas.width = targetWidth;
      snapshotCanvas.height = targetHeight;
      const ctx = snapshotCanvas.getContext('2d');
      if (!ctx) {
        return;
      }
      ctx.drawImage(sourceCanvas, 0, 0, targetWidth, targetHeight);

      if (typeof createImageBitmap === 'function') {
        const bitmap = await createImageBitmap(snapshotCanvas);
        this.snapshotLru.set(makeSnapshotKey(docId, pageNumber), bitmap);
      }

      const blob = await new Promise<Blob | null>((resolve) => {
        snapshotCanvas.toBlob((res) => resolve(res), 'image/webp', 0.78);
      });
      if (blob) {
        await writeSnapshotBlob(docId, pageNumber, blob);
      }
    } catch {
    }
  }

  async renderTextLayer(
    docId: string,
    pageNumber: number,
    viewport: PageViewport,
    container: HTMLElement,
    epoch?: number,
  ): Promise<RenderedTextLayerResult | null> {
    if (epoch !== undefined && epoch !== this.currentEpoch) {
      return null;
    }
    const doc = this.getWarmDocument(docId);
    if (!doc) {
      return null;
    }

    const clampedPage = Math.max(1, Math.min(doc.numPages, pageNumber));
    const page = await doc.getPage(clampedPage);
    if (epoch !== undefined && epoch !== this.currentEpoch) {
      return null;
    }

    container.replaceChildren();
    container.style.setProperty('--scale-factor', String(viewport.scale));
    container.style.setProperty('--total-scale-factor', String(viewport.scale));
    container.style.setProperty('--user-unit', String(viewport.userUnit ?? 1));
    pdfjsLib.setLayerDimensions(container as HTMLDivElement, viewport);
    container.style.width = `${viewport.width}px`;
    container.style.height = `${viewport.height}px`;

    const textContent = await page.getTextContent();
    if (epoch !== undefined && epoch !== this.currentEpoch) {
      return null;
    }

    const textLayer = new pdfjsLib.TextLayer({
      textContentSource: textContent,
      container,
      viewport,
    });

    await textLayer.render();
    if (epoch !== undefined && epoch !== this.currentEpoch) {
      textLayer.cancel();
      return null;
    }

    const divs = textLayer.textDivs;
    for (let idx = 0; idx < divs.length; idx += 1) {
      const div = divs[idx];
      if (div) {
        div.dataset.itemIdx = String(idx);
      }
    }

    return {
      textLayer,
      textDivs: divs,
      textContentItemsStr: textLayer.textContentItemsStr,
    };
  }

  async prewarmAdjacentPages(
    docId: string,
    pageNumber: number,
    count: number,
    scale: number,
    epoch: number,
  ): Promise<void> {
    if (count <= 0 || epoch !== this.currentEpoch || typeof document === 'undefined') {
      return;
    }
    const doc = this.getWarmDocument(docId);
    if (!doc) {
      return;
    }

    const rawDpr =
      typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
    const dpr = Math.min(rawDpr, this.maxDpr);

    const targets: number[] = [];
    for (let offset = 1; offset <= count; offset += 1) {
      if (pageNumber + offset <= doc.numPages) {
        targets.push(pageNumber + offset);
      }
      if (pageNumber - offset >= 1) {
        targets.push(pageNumber - offset);
      }
    }

    for (const targetPage of targets) {
      if (epoch !== this.currentEpoch) {
        return;
      }
      const key = makePageBitmapKey(docId, targetPage, scale, dpr);
      if (this.pageBitmapLru.has(key)) {
        continue;
      }

      try {
        const page = await doc.getPage(targetPage);
        if (epoch !== this.currentEpoch) {
          return;
        }
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        const task = page.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        await task.promise;
        if (epoch !== this.currentEpoch) {
          return;
        }
        if (typeof createImageBitmap === 'function') {
          const bitmap = await createImageBitmap(canvas);
          if (epoch === this.currentEpoch) {
            this.pageBitmapLru.set(key, bitmap);
          } else {
            bitmap.close();
          }
        }
      } catch {
      }
    }
  }

  async searchInDocument(docId: string, query: string): Promise<PdfSearchMatch[]> {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return [];
    }

    const doc = this.getWarmDocument(docId);
    if (!doc) {
      return [];
    }

    let pages = this.pageTextCache.get(docId);
    if (!pages) {
      pages = [];
      for (let p = 1; p <= doc.numPages; p += 1) {
        const page = await doc.getPage(p);
        const content = await page.getTextContent();
        const items: string[] = [];
        const itemOffsets: Array<{ start: number; end: number }> = [];
        let cursor = 0;

        for (const item of content.items) {
          if ('str' in item) {
            const text = item.str;
            const start = cursor;
            const end = start + text.length;
            items.push(text);
            itemOffsets.push({ start, end });
            cursor = end + (item.hasEOL ? 1 : 0);
          }
        }

        const joined = content.items
          .map((item) => ('str' in item ? `${item.str}${item.hasEOL ? ' ' : ''}` : ''))
          .join('');
        pages.push({ items, joined, itemOffsets });
      }
      this.pageTextCache.set(docId, pages);
    }

    const matches: PdfSearchMatch[] = [];
    for (let pageIdx = 0; pageIdx < pages.length; pageIdx += 1) {
      const pageData = pages[pageIdx]!;
      const haystack = pageData.joined.toLowerCase();
      let from = 0;
      let matchIdx = 0;

      while (from < haystack.length) {
        const hit = haystack.indexOf(normalizedQuery, from);
        if (hit === -1) {
          break;
        }
        const hitEnd = hit + normalizedQuery.length;
        const snippetStart = Math.max(0, hit - 32);
        const snippetEnd = Math.min(pageData.joined.length, hitEnd + 32);
        const snippet = pageData.joined.slice(snippetStart, snippetEnd).trim();

        let startItemIndex = 0;
        let startCharOffset = 0;
        let endItemIndex = Math.max(0, pageData.itemOffsets.length - 1);
        let endCharOffset = 0;

        for (let i = 0; i < pageData.itemOffsets.length; i += 1) {
          const span = pageData.itemOffsets[i]!;
          if (hit >= span.start && hit <= span.end) {
            startItemIndex = i;
            startCharOffset = Math.max(0, hit - span.start);
          }
          if (hitEnd >= span.start && hitEnd <= span.end) {
            endItemIndex = i;
            endCharOffset = Math.max(0, hitEnd - span.start);
            break;
          }
        }

        matches.push({
          pageNumber: pageIdx + 1,
          matchIndex: matchIdx,
          snippet,
          startItemIndex,
          startCharOffset,
          endItemIndex,
          endCharOffset,
        });

        matchIdx += 1;
        from = hit + Math.max(1, normalizedQuery.length);
      }
    }

    return matches;
  }

  clearCaches(): void {
    this.snapshotLru.clear();
    this.pageBitmapLru.clear();
    this.pageTextCache.clear();
  }
}

export const pdfEngine = new PdfEngine();
