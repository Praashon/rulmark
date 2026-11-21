import { create } from 'zustand';
import {
  getEditorialSwatch,
  type BoardElement,
  type BookmarkRecord,
  type DocumentRecord,
  type HighlightRecord,
  type PageDrawingRecord,
  type PageStrokeElement,
  type SharedBoardSnapshot,
  type StudyBoardRecord,
  type SwatchId,
  type VocabEntryRecord,
  type ZoomMode,
} from '@rulmark/shared';
import { pdfEngine, type PdfSearchMatch } from '../engine/pdfEngine.js';
import { librarySearchIndex } from '../engine/searchIndex.js';
import {
  mergeOverlappingHighlights,
  subtractHighlightRange,
  type EraseRangeInput,
} from '../highlighting/geometry.js';
import { db, enqueueSyncMutation } from '../storage/db.js';
import { defineEngine, type DefineResult } from '../study/defineEngine.js';
import { useSettingsStore } from './useSettingsStore.js';

export type WorkspaceView = 'library' | 'reader';
export type ReaderViewMode = 'continuous' | 'single' | 'dual' | 'zen';
export type LeftSidebarTab = 'toc' | 'thumbs' | 'bookmarks' | 'closed';
export type RightSidebarTab = 'annotations' | 'vocab' | 'closed';
export type StudyBoardMode = 'closed' | 'split' | 'full';
export type PageInkTool =
  | 'none'
  | 'freehand'
  | 'arrow'
  | 'line'
  | 'rect'
  | 'ellipse'
  | 'text'
  | 'eraser';

export interface WorkspaceTab {
  docId: string;
  title: string;
  isPinned: boolean;
  lastAccessedAt: number;
}

export interface DefinePopoverState {
  term: string;
  pageNumber: number;
  anchorX: number;
  anchorY: number;
  loading: boolean;
  result: DefineResult | null;
  error: string | null;
}

export interface ToastItem {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface HighlightUndoEntry {
  docId: string;
  label: string;
  before: HighlightRecord[];
  after: HighlightRecord[];
}

export interface SendToBoardPayload {
  kind: 'highlight_card' | 'vocab_card' | 'note_card' | 'crop_card';
  title?: string;
  quote?: string;
  note?: string;
  text?: string;
  colorPresetId?: SwatchId | null;
  sourceDocId?: string;
  sourcePage?: number;
  sourceHighlightId?: string;
  cropKey?: string;
}

const MAX_UNDO_STEPS = 100;
const BOARD_SPLIT_STORAGE_KEY = 'rulmark.boardSplitRatio';
const DEFAULT_BOARD_SPLIT_RATIO = 0.54;

export function getInkPageKey(docId: string, pageNumber: number): string {
  return `${docId}_p${pageNumber}`;
}

function clampBoardSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_BOARD_SPLIT_RATIO;
  return Math.max(0.24, Math.min(0.78, ratio));
}

function loadSavedBoardSplitRatio(): number {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      const raw = window.localStorage.getItem(BOARD_SPLIT_STORAGE_KEY);
      if (raw !== null) {
        return clampBoardSplitRatio(Number.parseFloat(raw));
      }
    }
  } catch {
  }
  return DEFAULT_BOARD_SPLIT_RATIO;
}

async function persistInkElementsToDb(
  key: string,
  docId: string,
  docFingerprint: string,
  pageNumber: number,
  elements: PageStrokeElement[],
): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }
  const now = nowIso();
  const existing = await db.page_drawings.get(key);
  const record: PageDrawingRecord = {
    id: key,
    userId: null,
    documentId: docId,
    documentFingerprint: docFingerprint,
    pageNumber,
    elements,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deletedAt: null,
    syncVersion: existing?.syncVersion ?? 0,
  };
  await db.page_drawings.put(record);
  await enqueueSyncMutation(
    'page_drawing',
    record.id,
    'upsert',
    record as unknown as Record<string, unknown>,
    record.syncVersion,
  );
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function syncWorkspaceUrl(docId: string | null, page?: number): void {
  if (typeof window === 'undefined' || typeof window.history?.replaceState !== 'function') {
    return;
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has('share') || url.hash.startsWith('#share-snapshot=')) {
    return;
  }
  url.searchParams.delete('open');
  if (docId) {
    url.searchParams.set('doc', docId);
    if (page !== undefined && page >= 1) {
      url.searchParams.set('p', String(page));
    }
  } else {
    url.searchParams.delete('doc');
    url.searchParams.delete('p');
    url.searchParams.delete('hl');
    url.searchParams.delete('board');
  }
  const nextHref = `${url.pathname}${url.search}${url.hash}`;
  if (nextHref !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(null, '', nextHref);
  }
}

function cloneHighlights(list: HighlightRecord[]): HighlightRecord[] {
  return list.map((item) => structuredClone(item));
}

async function persistHighlightDiff(
  before: HighlightRecord[],
  after: HighlightRecord[],
): Promise<void> {
  const beforeMap = new Map(before.map((h) => [h.id, h]));
  const afterMap = new Map(after.map((h) => [h.id, h]));
  const timestamp = nowIso();

  const toPut: HighlightRecord[] = [];
  const mutations: Array<{
    id: string;
    op: 'upsert' | 'delete';
    payload: Record<string, unknown> | null;
    baseVersion: number;
  }> = [];

  for (const nextItem of after) {
    const prevItem = beforeMap.get(nextItem.id);
    if (!prevItem || JSON.stringify(prevItem) !== JSON.stringify(nextItem)) {
      toPut.push(nextItem);
      mutations.push({
        id: nextItem.id,
        op: nextItem.deletedAt ? 'delete' : 'upsert',
        payload: nextItem.deletedAt ? null : (nextItem as unknown as Record<string, unknown>),
        baseVersion: nextItem.syncVersion,
      });
    }
  }

  for (const prevItem of before) {
    if (!afterMap.has(prevItem.id)) {
      const deletedRow: HighlightRecord = {
        ...prevItem,
        deletedAt: timestamp,
        updatedAt: timestamp,
      };
      toPut.push(deletedRow);
      mutations.push({
        id: prevItem.id,
        op: 'delete',
        payload: null,
        baseVersion: prevItem.syncVersion,
      });
    }
  }

  if (toPut.length === 0) {
    return;
  }

  await db.transaction('rw', [db.highlights, db.sync_outbox], async () => {
    await db.highlights.bulkPut(toPut);
    for (const m of mutations) {
      await enqueueSyncMutation('highlight', m.id, m.op, m.payload, m.baseVersion);
    }
  });
}

export interface WorkspaceState {
  view: WorkspaceView;
  tabs: WorkspaceTab[];
  activeDocId: string | null;
  activeDoc: DocumentRecord | null;
  activePage: number;
  pageJumpVersion: number;
  zoomMode: ZoomMode;
  zoomScale: number;
  measuredZoomScale: number;
  viewMode: ReaderViewMode;
  leftSidebar: LeftSidebarTab;
  rightSidebar: RightSidebarTab;
  boardMode: StudyBoardMode;
  activePane: 'reader' | 'board';
  boardSplitRatio: number;
  activeBoardId: string | null;
  boardRevision: number;
  inkTool: PageInkTool;
  inkColor: string;
  inkWidth: number;
  inkSketchy: boolean;
  lastEditDomain: 'highlight' | 'ink';
  inkElementsByPage: Record<string, PageStrokeElement[]>;
  inkHistoryByPage: Record<
    string,
    { past: PageStrokeElement[][]; future: PageStrokeElement[][] }
  >;
  inkMetaByPage: Record<string, { docId: string; docFingerprint: string; pageNumber: number }>;
  activeSwatchId: SwatchId;
  activeCustomHex: string | null;
  zModeActive: boolean;
  zHoldActive: boolean;
  zEraseActive: boolean;
  zAreaActive: boolean;
  peekOriginalColors: boolean;
  focusedHighlightId: string | null;
  editingNoteHighlightId: string | null;
  recentHighlightNotePrompt: { highlightId: string; expiresAt: number } | null;
  definePopover: DefinePopoverState | null;
  docSearchOpen: boolean;
  docSearchQuery: string;
  docSearchMatches: PdfSearchMatch[];
  docSearchIndex: number;
  commandPaletteOpen: boolean;
  settingsOpen: boolean;
  shortcutsOpen: boolean;
  flashcardsOpen: boolean;
  sharedBoardSnapshot: SharedBoardSnapshot | null;
  highlights: HighlightRecord[];
  bookmarks: BookmarkRecord[];
  vocabEntries: VocabEntryRecord[];
  undoStack: HighlightUndoEntry[];
  redoStack: HighlightUndoEntry[];
  toasts: ToastItem[];
  libraryRevision: number;

  setView: (view: WorkspaceView) => void;
  bumpLibraryRevision: () => void;
  syncDocumentMetadata: (
    docId: string,
    patch: Partial<Pick<DocumentRecord, 'pageCount' | 'title' | 'author'>>,
  ) => void;
  openDocument: (
    docId: string,
    options?: { page?: number; highlightId?: string; switchEpoch?: boolean },
  ) => Promise<void>;
  closeTab: (docId: string) => void;
  togglePinTab: (docId: string) => void;
  cycleMruTab: () => void;
  activateTabByIndex: (index: number) => void;
  setActivePage: (page: number, scrollRatio?: number) => void;
  jumpToPage: (page: number, highlightId?: string) => void;
  setZoom: (mode: ZoomMode, scale: number) => void;
  setMeasuredZoomScale: (scale: number) => void;
  setViewMode: (mode: ReaderViewMode) => void;
  setLeftSidebar: (tab: LeftSidebarTab) => void;
  setRightSidebar: (tab: RightSidebarTab) => void;
  setBoardMode: (mode: StudyBoardMode) => void;
  setActivePane: (pane: 'reader' | 'board') => void;
  setBoardSplitRatio: (ratio: number) => void;
  setInkTool: (tool: PageInkTool) => void;
  setInkColor: (color: string) => void;
  setInkWidth: (width: number) => void;
  setInkSketchy: (sketchy: boolean) => void;
  hydrateInkPage: (docId: string, docFingerprint: string, pageNumber: number) => Promise<void>;
  setInkElementsPreview: (
    docId: string,
    pageNumber: number,
    elements: PageStrokeElement[],
  ) => void;
  commitInkElements: (
    docId: string,
    docFingerprint: string,
    pageNumber: number,
    prevElements: PageStrokeElement[],
    nextElements: PageStrokeElement[],
  ) => Promise<void>;
  undoInk: (pageKey: string) => Promise<boolean>;
  redoInk: (pageKey: string) => Promise<boolean>;
  clearInkPage: (docId: string, docFingerprint: string, pageNumber: number) => Promise<void>;
  setActiveSwatch: (swatchId: SwatchId, customHex?: string | null) => void;
  cycleSwatch: (delta: number) => void;
  setZState: (partial: {
    zModeActive?: boolean;
    zHoldActive?: boolean;
    zEraseActive?: boolean;
    zAreaActive?: boolean;
    peekOriginalColors?: boolean;
  }) => void;
  setFocusedHighlight: (highlightId: string | null) => void;
  setEditingNoteHighlight: (highlightId: string | null) => void;
  clearRecentNotePrompt: () => void;

  commitHighlight: (incoming: HighlightRecord) => Promise<HighlightRecord>;
  eraseHighlightRange: (eraseRange: EraseRangeInput) => Promise<boolean>;
  deleteHighlightById: (highlightId: string) => Promise<void>;
  updateHighlightMeta: (
    highlightId: string,
    patch: Partial<
      Pick<HighlightRecord, 'colorPresetId' | 'customHex' | 'semanticLabel' | 'noteMarkdown'>
    >,
  ) => Promise<void>;
  undoHighlights: () => Promise<void>;
  redoHighlights: () => Promise<void>;

  toggleBookmarkForPage: (pageNumber: number, label?: string) => Promise<void>;
  deleteBookmark: (bookmarkId: string) => Promise<void>;

  lookupAndShowDefine: (
    term: string,
    pageNumber: number,
    anchorX: number,
    anchorY: number,
  ) => Promise<void>;
  closeDefinePopover: () => void;
  saveDefineToVocab: (result: DefineResult, pageNumber: number) => Promise<VocabEntryRecord | null>;
  updateVocabEntry: (
    vocabId: string,
    patch: Partial<Pick<VocabEntryRecord, 'masteryLevel' | 'userNote'>>,
  ) => Promise<void>;
  deleteVocabEntry: (vocabId: string) => Promise<void>;

  sendToStudyBoard: (payload: SendToBoardPayload, openSplit?: boolean) => Promise<void>;

  setDocSearchOpen: (open: boolean) => void;
  runDocSearch: (query: string) => Promise<void>;
  stepDocSearchMatch: (delta: number) => void;

  setCommandPaletteOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setFlashcardsOpen: (open: boolean) => void;
  setSharedBoardSnapshot: (snapshot: SharedBoardSnapshot | null) => void;

  pushToast: (message: string, actionLabel?: string, onAction?: () => void) => void;
  dismissToast: (id: string) => void;
}

const SWATCH_ORDER: readonly SwatchId[] = ['amber', 'sage', 'rose', 'slate', 'sand', 'mint'];

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  view: 'library',
  tabs: [],
  activeDocId: null,
  activeDoc: null,
  activePage: 1,
  pageJumpVersion: 0,
  zoomMode: 'fit-width',
  zoomScale: 1.0,
  measuredZoomScale: 1.0,
  viewMode: 'continuous',
  leftSidebar: 'closed',
  rightSidebar: 'closed',
  boardMode: 'closed',
  activePane: 'reader',
  boardSplitRatio: loadSavedBoardSplitRatio(),
  activeBoardId: null,
  boardRevision: 0,
  inkTool: 'none',
  inkColor: '#26251e',
  inkWidth: 2,
  inkSketchy: true,
  lastEditDomain: 'highlight',
  inkElementsByPage: {},
  inkHistoryByPage: {},
  inkMetaByPage: {},
  activeSwatchId: 'amber',
  activeCustomHex: null,
  zModeActive: false,
  zHoldActive: false,
  zEraseActive: false,
  zAreaActive: false,
  peekOriginalColors: false,
  focusedHighlightId: null,
  editingNoteHighlightId: null,
  recentHighlightNotePrompt: null,
  definePopover: null,
  docSearchOpen: false,
  docSearchQuery: '',
  docSearchMatches: [],
  docSearchIndex: 0,
  commandPaletteOpen: false,
  settingsOpen: false,
  shortcutsOpen: false,
  flashcardsOpen: false,
  sharedBoardSnapshot: null,
  highlights: [],
  bookmarks: [],
  vocabEntries: [],
  undoStack: [],
  redoStack: [],
  toasts: [],
  libraryRevision: 0,

  setView: (view) => {
    set({ view });
    if (view === 'library') {
      syncWorkspaceUrl(null);
    } else if (view === 'reader') {
      const { activeDocId, activePage } = get();
      if (activeDocId) {
        syncWorkspaceUrl(activeDocId, activePage);
      }
    }
  },

  bumpLibraryRevision: () => set((s) => ({ libraryRevision: s.libraryRevision + 1 })),

  syncDocumentMetadata: (docId, patch) => {
    const updatedAt = nowIso();
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.docId === docId && patch.title !== undefined
          ? { ...t, title: patch.title }
          : t,
      ),
      activeDoc:
        state.activeDoc && state.activeDoc.id === docId
          ? { ...state.activeDoc, ...patch, updatedAt }
          : state.activeDoc,
      libraryRevision: state.libraryRevision + 1,
    }));
    if (typeof indexedDB !== 'undefined') {
      void db.documents
        .update(docId, { ...patch, updatedAt })
        .then(() => db.documents.get(docId))
        .then((doc) => {
          if (doc) {
            librarySearchIndex.upsertDocument(doc);
          }
        })
        .catch(() => undefined);
    }
  },

  openDocument: async (docId, options = {}) => {
    const settings = useSettingsStore.getState().settings;
    pdfEngine.beginSwitch(docId);

    const doc = await db.documents.get(docId);
    if (!doc || doc.deletedAt !== null) {
      get().pushToast('Document could not be found.');
      return;
    }

    const now = nowIso();
    const targetPage = Math.max(
      1,
      Math.min(
        doc.pageCount,
        options.page ?? (settings.reading.restoreLastPage ? doc.lastPage : 1),
      ),
    );
    const zoomMode = doc.lastZoomMode ?? settings.reading.defaultZoomMode;
    const zoomScale = doc.lastZoomScale ?? settings.reading.defaultZoomScale;

    const [highlights, bookmarks, vocabEntries] = await Promise.all([
      db.highlights
        .where('documentId')
        .equals(docId)
        .filter((h) => h.deletedAt === null)
        .toArray(),
      db.bookmarks
        .where('documentId')
        .equals(docId)
        .filter((b) => b.deletedAt === null)
        .toArray(),
      db.vocab_entries
        .where('documentId')
        .equals(docId)
        .filter((v) => v.deletedAt === null)
        .toArray(),
    ]);

    const prevTabs = get().tabs;
    const exists = prevTabs.some((t) => t.docId === docId);
    const updatedTabs: WorkspaceTab[] = exists
      ? prevTabs.map((t) =>
          t.docId === docId ? { ...t, title: doc.title, lastAccessedAt: Date.now() } : t,
        )
      : [
          ...prevTabs,
          {
            docId,
            title: doc.title,
            isPinned: doc.isPinned,
            lastAccessedAt: Date.now(),
          },
        ];

    const updatedDoc: DocumentRecord = {
      ...doc,
      lastOpenedAt: now,
      readingStatus: doc.readingStatus === 'unread' ? 'reading' : doc.readingStatus,
      updatedAt: now,
    };
    void db.documents.put(updatedDoc).then(() => {
      librarySearchIndex.upsertDocument(updatedDoc);
    });

    set({
      view: 'reader',
      tabs: updatedTabs,
      activeDocId: docId,
      activeDoc: updatedDoc,
      activePage: targetPage,
      pageJumpVersion: get().pageJumpVersion + 1,
      zoomMode,
      zoomScale,
      viewMode: settings.reading.scrollMode === 'single' ? 'single' : 'continuous',
      highlights,
      bookmarks,
      vocabEntries,
      focusedHighlightId: options.highlightId ?? null,
      editingNoteHighlightId: null,
      docSearchMatches: [],
      docSearchIndex: 0,
      activeSwatchId: settings.highlighting.defaultColorPresetId,
      inkSketchy: settings.appearance.boardSketchyStyle,
    });
    syncWorkspaceUrl(docId, targetPage);
  },

  closeTab: (docId) => {
    const { tabs, activeDocId } = get();
    const nextTabs = tabs.filter((t) => t.docId !== docId);
    if (activeDocId !== docId) {
      set({ tabs: nextTabs });
      return;
    }
    if (nextTabs.length === 0) {
      set({
        tabs: [],
        activeDocId: null,
        activeDoc: null,
        view: 'library',
        highlights: [],
        bookmarks: [],
        vocabEntries: [],
      });
      syncWorkspaceUrl(null);
      return;
    }
    const mruNext = nextTabs.slice().sort((a, b) => b.lastAccessedAt - a.lastAccessedAt)[0]!;
    set({ tabs: nextTabs });
    void get().openDocument(mruNext.docId);
  },

  togglePinTab: (docId) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.docId === docId ? { ...t, isPinned: !t.isPinned } : t,
      ),
    }));
    void db.documents.get(docId).then((doc) => {
      if (doc) {
        const next = { ...doc, isPinned: !doc.isPinned, updatedAt: nowIso() };
        void db.documents.put(next);
        if (get().activeDocId === docId) {
          set({ activeDoc: next });
        }
      }
    });
  },

  cycleMruTab: () => {
    const { tabs, activeDocId } = get();
    if (tabs.length < 2) {
      return;
    }
    const sorted = tabs.slice().sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
    const next = sorted.find((t) => t.docId !== activeDocId) ?? sorted[0];
    if (next) {
      void get().openDocument(next.docId);
    }
  },

  activateTabByIndex: (index) => {
    const tab = get().tabs[index];
    if (tab) {
      void get().openDocument(tab.docId);
    }
  },

  setActivePage: (page, scrollRatio) => {
    const { activeDoc, activePage } = get();
    if (!activeDoc) return;
    const clamped = Math.max(1, Math.min(activeDoc.pageCount, page));
    if (clamped !== activePage) {
      set({ activePage: clamped });
      syncWorkspaceUrl(activeDoc.id, clamped);
    }
    void db.documents.update(activeDoc.id, {
      lastPage: clamped,
      ...(scrollRatio !== undefined ? { lastScrollYRatio: Math.max(0, Math.min(1, scrollRatio)) } : {}),
      updatedAt: nowIso(),
    });
  },

  jumpToPage: (page, highlightId) => {
    const { activeDoc } = get();
    if (!activeDoc) return;
    const clamped = Math.max(1, Math.min(activeDoc.pageCount, page));
    set((s) => ({
      activePage: clamped,
      pageJumpVersion: s.pageJumpVersion + 1,
      focusedHighlightId: highlightId ?? s.focusedHighlightId,
    }));
    syncWorkspaceUrl(activeDoc.id, clamped);
    void db.documents.update(activeDoc.id, {
      lastPage: clamped,
      updatedAt: nowIso(),
    });
  },

  setZoom: (mode, scale) => {
    const clampedScale = Math.max(0.35, Math.min(3.5, scale));
    const { activeDocId } = get();
    set({ zoomMode: mode, zoomScale: clampedScale });
    if (activeDocId) {
      void db.documents.update(activeDocId, {
        lastZoomMode: mode,
        lastZoomScale: clampedScale,
        updatedAt: nowIso(),
      });
    }
  },

  setMeasuredZoomScale: (measuredZoomScale) => set({ measuredZoomScale }),
  setViewMode: (viewMode) => set({ viewMode }),
  setLeftSidebar: (leftSidebar) => set({ leftSidebar }),
  setRightSidebar: (rightSidebar) => set({ rightSidebar }),
  setBoardMode: (boardMode) =>
    set((state) => ({
      boardMode,
      activePane:
        boardMode === 'closed'
          ? 'reader'
          : boardMode === 'full'
            ? 'board'
            : state.activePane,
    })),
  setActivePane: (activePane) => set({ activePane }),
  setBoardSplitRatio: (ratio) => {
    const clamped = clampBoardSplitRatio(ratio);
    set({ boardSplitRatio: clamped });
    try {
      if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
        window.localStorage.setItem(BOARD_SPLIT_STORAGE_KEY, String(clamped));
      }
    } catch {
    }
  },
  setInkTool: (inkTool) => set({ inkTool }),
  setInkColor: (inkColor) => set({ inkColor }),
  setInkWidth: (inkWidth) => set({ inkWidth }),
  setInkSketchy: (inkSketchy) => set({ inkSketchy }),

  hydrateInkPage: async (docId, docFingerprint, pageNumber) => {
    const key = getInkPageKey(docId, pageNumber);
    set((s) => ({
      inkMetaByPage: {
        ...s.inkMetaByPage,
        [key]: { docId, docFingerprint, pageNumber },
      },
    }));
    if (get().inkElementsByPage[key] !== undefined) {
      return;
    }
    if (typeof indexedDB === 'undefined') {
      set((s) => ({
        inkElementsByPage: { ...s.inkElementsByPage, [key]: [] },
      }));
      return;
    }
    const rec = await db.page_drawings.get(key);
    const loaded = rec && rec.deletedAt === null ? rec.elements : [];
    set((s) => {
      if (s.inkElementsByPage[key] !== undefined) {
        return s;
      }
      return {
        inkElementsByPage: { ...s.inkElementsByPage, [key]: loaded },
      };
    });
  },

  setInkElementsPreview: (docId, pageNumber, elements) => {
    const key = getInkPageKey(docId, pageNumber);
    set((s) => ({
      inkElementsByPage: { ...s.inkElementsByPage, [key]: elements },
    }));
  },

  commitInkElements: async (docId, docFingerprint, pageNumber, prevElements, nextElements) => {
    if (prevElements === nextElements && JSON.stringify(prevElements) === JSON.stringify(nextElements)) {
      return;
    }
    const key = getInkPageKey(docId, pageNumber);
    const history = get().inkHistoryByPage[key] ?? { past: [], future: [] };
    const nextPast = [...history.past, structuredClone(prevElements)].slice(-MAX_UNDO_STEPS);
    const nextCloned = structuredClone(nextElements);

    set((s) => ({
      lastEditDomain: 'ink',
      inkElementsByPage: { ...s.inkElementsByPage, [key]: nextCloned },
      inkHistoryByPage: {
        ...s.inkHistoryByPage,
        [key]: { past: nextPast, future: [] },
      },
      inkMetaByPage: {
        ...s.inkMetaByPage,
        [key]: { docId, docFingerprint, pageNumber },
      },
    }));

    await persistInkElementsToDb(key, docId, docFingerprint, pageNumber, nextCloned);
  },

  undoInk: async (pageKey) => {
    const history = get().inkHistoryByPage[pageKey];
    if (!history || history.past.length === 0) {
      get().pushToast('Nothing to undo');
      return false;
    }
    const prev = structuredClone(history.past[history.past.length - 1]!);
    const curr = structuredClone(get().inkElementsByPage[pageKey] ?? []);
    const nextPast = history.past.slice(0, -1);
    const nextFuture = [...history.future, curr].slice(-MAX_UNDO_STEPS);

    set((s) => ({
      lastEditDomain: 'ink',
      inkElementsByPage: { ...s.inkElementsByPage, [pageKey]: prev },
      inkHistoryByPage: {
        ...s.inkHistoryByPage,
        [pageKey]: { past: nextPast, future: nextFuture },
      },
    }));

    const meta = get().inkMetaByPage[pageKey];
    if (meta) {
      await persistInkElementsToDb(
        pageKey,
        meta.docId,
        meta.docFingerprint,
        meta.pageNumber,
        prev,
      );
    }
    get().pushToast('Undid drawing');
    return true;
  },

  redoInk: async (pageKey) => {
    const history = get().inkHistoryByPage[pageKey];
    if (!history || history.future.length === 0) {
      get().pushToast('Nothing to redo');
      return false;
    }
    const next = structuredClone(history.future[history.future.length - 1]!);
    const curr = structuredClone(get().inkElementsByPage[pageKey] ?? []);
    const nextFuture = history.future.slice(0, -1);
    const nextPast = [...history.past, curr].slice(-MAX_UNDO_STEPS);

    set((s) => ({
      lastEditDomain: 'ink',
      inkElementsByPage: { ...s.inkElementsByPage, [pageKey]: next },
      inkHistoryByPage: {
        ...s.inkHistoryByPage,
        [pageKey]: { past: nextPast, future: nextFuture },
      },
    }));

    const meta = get().inkMetaByPage[pageKey];
    if (meta) {
      await persistInkElementsToDb(
        pageKey,
        meta.docId,
        meta.docFingerprint,
        meta.pageNumber,
        next,
      );
    }
    get().pushToast('Redid drawing');
    return true;
  },

  clearInkPage: async (docId, docFingerprint, pageNumber) => {
    const key = getInkPageKey(docId, pageNumber);
    const curr = get().inkElementsByPage[key] ?? [];
    if (curr.length === 0) return;
    await get().commitInkElements(docId, docFingerprint, pageNumber, curr, []);
    get().pushToast(`Cleared ink on p. ${pageNumber}`);
  },

  setActiveSwatch: (swatchId, customHex = null) =>
    set({ activeSwatchId: swatchId, activeCustomHex: customHex }),

  cycleSwatch: (delta) => {
    const current = get().activeSwatchId;
    const idx = SWATCH_ORDER.indexOf(current);
    const nextIdx = (idx + delta + SWATCH_ORDER.length) % SWATCH_ORDER.length;
    set({ activeSwatchId: SWATCH_ORDER[nextIdx]!, activeCustomHex: null });
  },

  setZState: (partial) => set(partial),

  setFocusedHighlight: (focusedHighlightId) => set({ focusedHighlightId }),
  setEditingNoteHighlight: (editingNoteHighlightId) => set({ editingNoteHighlightId }),
  clearRecentNotePrompt: () => set({ recentHighlightNotePrompt: null }),

  commitHighlight: async (incoming) => {
    const before = cloneHighlights(get().highlights);
    const merged = mergeOverlappingHighlights(before, incoming, 'replace');
    const savedRecord =
      merged.find((h) => h.id === incoming.id) ?? merged[merged.length - 1] ?? incoming;

    const nextUndo = [
      ...get().undoStack,
      {
        docId: incoming.documentId,
        label: 'Add highlight',
        before,
        after: cloneHighlights(merged),
      },
    ].slice(-MAX_UNDO_STEPS);

    const settings = useSettingsStore.getState().settings;
    set({
      lastEditDomain: 'highlight',
      highlights: merged,
      undoStack: nextUndo,
      redoStack: [],
      focusedHighlightId: null,
      editingNoteHighlightId: settings.highlighting.autoCreateHighlightNote
        ? savedRecord.id
        : null,
      recentHighlightNotePrompt: {
        highlightId: savedRecord.id,
        expiresAt: Date.now() + 3000,
      },
    });

    await persistHighlightDiff(before, merged);
    return savedRecord;
  },

  eraseHighlightRange: async (eraseRange) => {
    const before = cloneHighlights(get().highlights);
    const precision = useSettingsStore.getState().settings.highlighting.erasePrecision;
    const nextList: HighlightRecord[] = [];
    let changed = false;

    for (const existing of before) {
      if (existing.deletedAt !== null) {
        nextList.push(existing);
        continue;
      }
      const remaining = subtractHighlightRange(existing, eraseRange, precision);
      if (remaining.length !== 1 || remaining[0] !== existing) {
        changed = true;
      }
      nextList.push(...remaining);
    }

    if (!changed) {
      return false;
    }

    const docId = get().activeDocId ?? before[0]?.documentId ?? '';
    const nextUndo = [
      ...get().undoStack,
      {
        docId,
        label: 'Peel highlight',
        before,
        after: cloneHighlights(nextList),
      },
    ].slice(-MAX_UNDO_STEPS);

    set({
      lastEditDomain: 'highlight',
      highlights: nextList,
      undoStack: nextUndo,
      redoStack: [],
      focusedHighlightId: null,
    });

    await persistHighlightDiff(before, nextList);
    return true;
  },

  deleteHighlightById: async (highlightId) => {
    const before = cloneHighlights(get().highlights);
    const target = before.find((h) => h.id === highlightId);
    if (!target) return;

    const after = before.filter((h) => h.id !== highlightId);
    const nextUndo = [
      ...get().undoStack,
      {
        docId: target.documentId,
        label: 'Delete highlight',
        before,
        after: cloneHighlights(after),
      },
    ].slice(-MAX_UNDO_STEPS);

    set({
      lastEditDomain: 'highlight',
      highlights: after,
      undoStack: nextUndo,
      redoStack: [],
      focusedHighlightId:
        get().focusedHighlightId === highlightId ? null : get().focusedHighlightId,
      editingNoteHighlightId:
        get().editingNoteHighlightId === highlightId ? null : get().editingNoteHighlightId,
    });

    await persistHighlightDiff(before, after);
  },

  updateHighlightMeta: async (highlightId, patch) => {
    const before = cloneHighlights(get().highlights);
    const idx = before.findIndex((h) => h.id === highlightId);
    if (idx === -1) return;

    const updated: HighlightRecord = {
      ...before[idx]!,
      ...patch,
      updatedAt: nowIso(),
    };
    const after = before.slice();
    after[idx] = updated;

    const nextUndo = [
      ...get().undoStack,
      {
        docId: updated.documentId,
        label: 'Update highlight',
        before,
        after: cloneHighlights(after),
      },
    ].slice(-MAX_UNDO_STEPS);

    set({
      lastEditDomain: 'highlight',
      highlights: after,
      undoStack: nextUndo,
      redoStack: [],
    });

    await persistHighlightDiff(before, after);
  },

  undoHighlights: async () => {
    const { undoStack, redoStack, activeDocId } = get();
    const entry = undoStack[undoStack.length - 1];
    if (!entry) {
      get().pushToast('Nothing to undo');
      return;
    }
    const nextUndo = undoStack.slice(0, -1);
    const nextRedo = [...redoStack, entry].slice(-MAX_UNDO_STEPS);

    if (activeDocId === entry.docId) {
      set({
        lastEditDomain: 'highlight',
        highlights: cloneHighlights(entry.after.length >= 0 ? entry.before : []),
        undoStack: nextUndo,
        redoStack: nextRedo,
      });
    } else {
      set({ lastEditDomain: 'highlight', undoStack: nextUndo, redoStack: nextRedo });
    }

    await persistHighlightDiff(entry.after, entry.before);
    get().pushToast(`Undid: ${entry.label}`);
  },

  redoHighlights: async () => {
    const { undoStack, redoStack, activeDocId } = get();
    const entry = redoStack[redoStack.length - 1];
    if (!entry) {
      get().pushToast('Nothing to redo');
      return;
    }
    const nextRedo = redoStack.slice(0, -1);
    const nextUndo = [...undoStack, entry].slice(-MAX_UNDO_STEPS);

    if (activeDocId === entry.docId) {
      set({
        lastEditDomain: 'highlight',
        highlights: cloneHighlights(entry.after),
        undoStack: nextUndo,
        redoStack: nextRedo,
      });
    } else {
      set({ lastEditDomain: 'highlight', undoStack: nextUndo, redoStack: nextRedo });
    }

    await persistHighlightDiff(entry.before, entry.after);
    get().pushToast(`Redid: ${entry.label}`);
  },

  toggleBookmarkForPage: async (pageNumber, label) => {
    const doc = get().activeDoc;
    if (!doc) return;
    const existing = get().bookmarks.find(
      (b) => b.pageNumber === pageNumber && b.deletedAt === null,
    );
    const timestamp = nowIso();
    if (existing) {
      const deleted: BookmarkRecord = {
        ...existing,
        deletedAt: timestamp,
        updatedAt: timestamp,
      };
      set((s) => ({
        bookmarks: s.bookmarks.filter((b) => b.id !== existing.id),
      }));
      await db.bookmarks.put(deleted);
      await enqueueSyncMutation('bookmark', existing.id, 'delete', null, existing.syncVersion);
      get().pushToast(`Removed bookmark on p. ${pageNumber}`);
      return;
    }

    const record: BookmarkRecord = {
      id: createId('bm'),
      userId: null,
      documentId: doc.id,
      documentFingerprint: doc.contentFingerprint,
      pageNumber,
      scrollYRatio: 0,
      label: label?.trim() || `Page ${pageNumber}`,
      note: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
      syncVersion: 0,
    };
    set((s) => ({
      bookmarks: [...s.bookmarks, record].sort((a, b) => a.pageNumber - b.pageNumber),
    }));
    await db.bookmarks.put(record);
    await enqueueSyncMutation(
      'bookmark',
      record.id,
      'upsert',
      record as unknown as Record<string, unknown>,
      0,
    );
    get().pushToast(`Bookmarked p. ${pageNumber}`);
  },

  deleteBookmark: async (bookmarkId) => {
    const existing = get().bookmarks.find((b) => b.id === bookmarkId);
    if (!existing) return;
    const timestamp = nowIso();
    set((s) => ({
      bookmarks: s.bookmarks.filter((b) => b.id !== bookmarkId),
    }));
    await db.bookmarks.put({ ...existing, deletedAt: timestamp, updatedAt: timestamp });
    await enqueueSyncMutation('bookmark', bookmarkId, 'delete', null, existing.syncVersion);
  },

  lookupAndShowDefine: async (term, pageNumber, anchorX, anchorY) => {
    const clean = term.trim();
    if (!clean) return;

    set({
      definePopover: {
        term: clean,
        pageNumber,
        anchorX,
        anchorY,
        loading: true,
        result: null,
        error: null,
      },
    });

    const onlineFallback = useSettingsStore.getState().settings.highlighting.defineOnlineFallback;
    const isOffline =
      !onlineFallback || (typeof navigator !== 'undefined' && navigator.onLine === false);
    try {
      const result = await defineEngine.lookup(clean, { onlineFallback });
      set((state) => {
        if (!state.definePopover || state.definePopover.term !== clean) {
          return state;
        }
        return {
          definePopover: {
            ...state.definePopover,
            loading: false,
            result,
            error: result
              ? null
              : isOffline
                ? 'Not in offline lexicon (connect online for full lookup)'
                : `No definition found for "${clean}".`,
          },
        };
      });
    } catch {
      set((state) => {
        if (!state.definePopover || state.definePopover.term !== clean) {
          return state;
        }
        return {
          definePopover: {
            ...state.definePopover,
            loading: false,
            result: null,
            error: `Could not resolve definition for "${clean}".`,
          },
        };
      });
    }
  },

  closeDefinePopover: () => set({ definePopover: null }),

  saveDefineToVocab: async (result, pageNumber) => {
    const doc = get().activeDoc;
    if (!doc) return null;

    const existing = get().vocabEntries.find(
      (v) => v.lemma.toLowerCase() === result.lemma.toLowerCase() && v.deletedAt === null,
    );
    const timestamp = nowIso();
    if (existing) {
      get().pushToast(`"${result.term}" is already in this book's vocab deck`);
      return existing;
    }

    const entry: VocabEntryRecord = {
      id: createId('voc'),
      userId: null,
      documentId: doc.id,
      documentFingerprint: doc.contentFingerprint,
      pageNumber,
      term: result.term,
      lemma: result.lemma,
      oneWord: result.oneWord,
      concise: result.concise,
      comprehensive: result.comprehensive,
      partOfSpeech: result.partOfSpeech,
      phonetic: result.phonetic,
      synonyms: result.synonyms,
      example: result.example,
      userNote: null,
      masteryLevel: 'new',
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null,
      syncVersion: 0,
    };

    set((s) => ({
      vocabEntries: [entry, ...s.vocabEntries],
    }));
    await db.vocab_entries.put(entry);
    await enqueueSyncMutation(
      'vocab_entry',
      entry.id,
      'upsert',
      entry as unknown as Record<string, unknown>,
      0,
    );
    get().pushToast(`Saved "${entry.term}" to Vocab Deck`);
    return entry;
  },

  updateVocabEntry: async (vocabId, patch) => {
    const existing = get().vocabEntries.find((v) => v.id === vocabId);
    if (!existing) return;
    const updated: VocabEntryRecord = {
      ...existing,
      ...patch,
      updatedAt: nowIso(),
    };
    set((s) => ({
      vocabEntries: s.vocabEntries.map((v) => (v.id === vocabId ? updated : v)),
    }));
    await db.vocab_entries.put(updated);
    await enqueueSyncMutation(
      'vocab_entry',
      updated.id,
      'upsert',
      updated as unknown as Record<string, unknown>,
      updated.syncVersion,
    );
  },

  deleteVocabEntry: async (vocabId) => {
    const existing = get().vocabEntries.find((v) => v.id === vocabId);
    if (!existing) return;
    const timestamp = nowIso();
    set((s) => ({
      vocabEntries: s.vocabEntries.filter((v) => v.id !== vocabId),
    }));
    await db.vocab_entries.put({ ...existing, deletedAt: timestamp, updatedAt: timestamp });
    await enqueueSyncMutation('vocab_entry', vocabId, 'delete', null, existing.syncVersion);
  },

  sendToStudyBoard: async (payload, openSplit = true) => {
    const doc = get().activeDoc;
    const targetDocId = payload.sourceDocId ?? doc?.id ?? null;
    const timestamp = nowIso();

    let board: StudyBoardRecord | undefined;
    if (get().activeBoardId) {
      board = await db.study_boards.get(get().activeBoardId!);
    }
    if (!board && targetDocId) {
      board = await db.study_boards
        .where('documentId')
        .equals(targetDocId)
        .filter((b) => b.deletedAt === null)
        .first();
    }
    if (!board) {
      board = await db.study_boards.filter((b) => b.deletedAt === null).first();
    }

    if (!board) {
      board = {
        id: createId('board'),
        userId: null,
        documentId: targetDocId,
        documentFingerprint: doc?.contentFingerprint ?? null,
        title: doc ? `${doc.title} Study Board` : 'Workspace Study Board',
        viewport: { x: 40, y: 40, zoom: 1 },
        elements: [],
        createdAt: timestamp,
        updatedAt: timestamp,
        deletedAt: null,
        syncVersion: 0,
      };
    }

    const offsetIdx = board.elements.length;
    const col = offsetIdx % 3;
    const row = Math.floor(offsetIdx / 3);
    const swatchHex = payload.colorPresetId
      ? getEditorialSwatch(payload.colorPresetId).dotHex
      : '#2456d6';

    const newElement: BoardElement = {
      id: createId('el'),
      kind: payload.kind,
      x: 60 + col * 290,
      y: 60 + row * 190,
      w: 260,
      h: payload.kind === 'crop_card' ? 200 : 160,
      strokeColor: swatchHex,
      fillColor: null,
      strokeWidth: 2,
      sketchy: useSettingsStore.getState().settings.appearance.boardSketchyStyle,
      title: payload.title,
      quote: payload.quote,
      note: payload.note,
      text: payload.text,
      colorPresetId: payload.colorPresetId ?? null,
      sourceDocId: targetDocId ?? undefined,
      sourcePage: payload.sourcePage,
      sourceHighlightId: payload.sourceHighlightId,
      cropKey: payload.cropKey,
    };

    const nextBoard: StudyBoardRecord = {
      ...board,
      elements: [...board.elements, newElement],
      updatedAt: timestamp,
    };

    await db.study_boards.put(nextBoard);
    await enqueueSyncMutation(
      'study_board',
      nextBoard.id,
      'upsert',
      nextBoard as unknown as Record<string, unknown>,
      nextBoard.syncVersion,
    );

    set((s) => ({
      activeBoardId: nextBoard.id,
      boardRevision: s.boardRevision + 1,
      boardMode: openSplit && s.boardMode === 'closed' ? 'split' : s.boardMode,
    }));

    get().pushToast('Sent excerpt to Study Board');
  },

  setDocSearchOpen: (open) => {
    if (!open) {
      set({ docSearchOpen: false, docSearchMatches: [], docSearchIndex: 0 });
    } else {
      set({ docSearchOpen: true });
    }
  },

  runDocSearch: async (query) => {
    const docId = get().activeDocId;
    set({ docSearchQuery: query });
    if (!docId || !query.trim()) {
      set({ docSearchMatches: [], docSearchIndex: 0 });
      return;
    }
    const matches = await pdfEngine.searchInDocument(docId, query);
    set({ docSearchMatches: matches, docSearchIndex: 0 });
    if (matches.length > 0) {
      get().jumpToPage(matches[0]!.pageNumber);
    }
  },

  stepDocSearchMatch: (delta) => {
    const { docSearchMatches, docSearchIndex } = get();
    if (docSearchMatches.length === 0) return;
    const nextIdx =
      (docSearchIndex + delta + docSearchMatches.length) % docSearchMatches.length;
    set({ docSearchIndex: nextIdx });
    const match = docSearchMatches[nextIdx];
    if (match) {
      get().jumpToPage(match.pageNumber);
    }
  },

  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setFlashcardsOpen: (flashcardsOpen) => set({ flashcardsOpen }),
  setSharedBoardSnapshot: (sharedBoardSnapshot) => set({ sharedBoardSnapshot }),

  pushToast: (message, actionLabel, onAction) => {
    const id = createId('toast');
    set((s) => ({
      toasts: [...s.toasts.slice(-3), { id, message, actionLabel, onAction }],
    }));
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, 3600);
    }
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
