import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BookMarked,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Crop,
  Download,
  Eraser,
  FileJson,
  FileText,
  GripVertical,
  Highlighter,
  Layers,
  ListTree,
  Maximize2,
  MessageSquarePlus,
  Minus,
  PenTool,
  Redo2,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  EDITORIAL_SWATCHES,
  getEditorialSwatch,
  type HighlightRecord,
  type SwatchId,
} from '@rulmark/shared';
import { StudyBoard } from '../board/StudyBoard.js';
import { pdfEngine, type OutlineNode } from '../engine/pdfEngine.js';
import {
  exportHighlightsJson,
  exportHighlightsMarkdown,
} from '../highlighting/geometry.js';
import { commitSelectionAsHighlight, extractSelectionFromDom, useZKeyMachine, type ExtractedSelection } from '../highlighting/useZKeyMachine.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import {
  getInkPageKey,
  useWorkspaceStore,
  type PageInkTool,
  type ReaderViewMode,
} from '../store/useWorkspaceStore.js';
import { MinimapRail } from './MinimapRail.js';
import { PdfPageCanvas } from './PdfPageCanvas.js';
import {
  captureContinuousAnchor,
  restoreContinuousAnchor,
  type ContinuousZoomAnchor,
} from './readerZoomMath.js';
import { VocabSidebar } from './VocabSidebar.js';

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const INK_COLORS = ['#26251e', '#2456d6', '#c85a53', '#4f8a5b', '#d4941e'] as const;
const INK_WIDTH_PRESETS = [2, 3.5, 5] as const;

export const ReaderView: React.FC = () => {
  const activeDoc = useWorkspaceStore((s) => s.activeDoc);
  const activeDocId = useWorkspaceStore((s) => s.activeDocId);
  const activePage = useWorkspaceStore((s) => s.activePage);
  const pageJumpVersion = useWorkspaceStore((s) => s.pageJumpVersion);
  const zoomMode = useWorkspaceStore((s) => s.zoomMode);
  const zoomScale = useWorkspaceStore((s) => s.zoomScale);
  const viewMode = useWorkspaceStore((s) => s.viewMode);
  const leftSidebar = useWorkspaceStore((s) => s.leftSidebar);
  const rightSidebar = useWorkspaceStore((s) => s.rightSidebar);
  const boardMode = useWorkspaceStore((s) => s.boardMode);
  const activePane = useWorkspaceStore((s) => s.activePane);
  const boardSplitRatio = useWorkspaceStore((s) => s.boardSplitRatio);
  const inkTool = useWorkspaceStore((s) => s.inkTool);
  const inkColor = useWorkspaceStore((s) => s.inkColor);
  const inkWidth = useWorkspaceStore((s) => s.inkWidth);
  const inkSketchy = useWorkspaceStore((s) => s.inkSketchy);
  const activeSwatchId = useWorkspaceStore((s) => s.activeSwatchId);
  const zModeActive = useWorkspaceStore((s) => s.zModeActive);
  const zHoldActive = useWorkspaceStore((s) => s.zHoldActive);
  const zEraseActive = useWorkspaceStore((s) => s.zEraseActive);
  const zAreaActive = useWorkspaceStore((s) => s.zAreaActive);
  const highlights = useWorkspaceStore((s) => s.highlights);
  const bookmarks = useWorkspaceStore((s) => s.bookmarks);
  const vocabEntries = useWorkspaceStore((s) => s.vocabEntries);
  const editingNoteHighlightId = useWorkspaceStore((s) => s.editingNoteHighlightId);
  const docSearchOpen = useWorkspaceStore((s) => s.docSearchOpen);
  const docSearchQuery = useWorkspaceStore((s) => s.docSearchQuery);
  const docSearchMatches = useWorkspaceStore((s) => s.docSearchMatches);
  const docSearchIndex = useWorkspaceStore((s) => s.docSearchIndex);

  const setActivePage = useWorkspaceStore((s) => s.setActivePage);
  const jumpToPage = useWorkspaceStore((s) => s.jumpToPage);
  const setZoom = useWorkspaceStore((s) => s.setZoom);
  const setMeasuredZoomScale = useWorkspaceStore((s) => s.setMeasuredZoomScale);
  const setViewMode = useWorkspaceStore((s) => s.setViewMode);
  const setLeftSidebar = useWorkspaceStore((s) => s.setLeftSidebar);
  const setRightSidebar = useWorkspaceStore((s) => s.setRightSidebar);
  const setActivePane = useWorkspaceStore((s) => s.setActivePane);
  const setBoardSplitRatio = useWorkspaceStore((s) => s.setBoardSplitRatio);
  const setInkTool = useWorkspaceStore((s) => s.setInkTool);
  const setInkColor = useWorkspaceStore((s) => s.setInkColor);
  const setInkWidth = useWorkspaceStore((s) => s.setInkWidth);
  const setInkSketchy = useWorkspaceStore((s) => s.setInkSketchy);
  const undoInk = useWorkspaceStore((s) => s.undoInk);
  const redoInk = useWorkspaceStore((s) => s.redoInk);
  const clearInkPage = useWorkspaceStore((s) => s.clearInkPage);

  const activeInkKey = activeDoc ? getInkPageKey(activeDoc.id, activePage) : '';
  const activeInkElements = useWorkspaceStore((s) =>
    activeInkKey ? s.inkElementsByPage[activeInkKey] : undefined,
  );
  const activeInkHistory = useWorkspaceStore((s) =>
    activeInkKey ? s.inkHistoryByPage[activeInkKey] : undefined,
  );
  const canUndoInk = (activeInkHistory?.past.length ?? 0) > 0;
  const canRedoInk = (activeInkHistory?.future.length ?? 0) > 0;
  const hasActiveInk = (activeInkElements?.length ?? 0) > 0;
  const setActiveSwatch = useWorkspaceStore((s) => s.setActiveSwatch);
  const setZState = useWorkspaceStore((s) => s.setZState);
  const setFocusedHighlight = useWorkspaceStore((s) => s.setFocusedHighlight);
  const setEditingNoteHighlight = useWorkspaceStore((s) => s.setEditingNoteHighlight);
  const updateHighlightMeta = useWorkspaceStore((s) => s.updateHighlightMeta);
  const deleteHighlightById = useWorkspaceStore((s) => s.deleteHighlightById);
  const toggleBookmarkForPage = useWorkspaceStore((s) => s.toggleBookmarkForPage);
  const deleteBookmark = useWorkspaceStore((s) => s.deleteBookmark);
  const sendToStudyBoard = useWorkspaceStore((s) => s.sendToStudyBoard);
  const lookupAndShowDefine = useWorkspaceStore((s) => s.lookupAndShowDefine);
  const setDocSearchOpen = useWorkspaceStore((s) => s.setDocSearchOpen);
  const runDocSearch = useWorkspaceStore((s) => s.runDocSearch);
  const stepDocSearchMatch = useWorkspaceStore((s) => s.stepDocSearchMatch);
  const syncDocumentMetadata = useWorkspaceStore((s) => s.syncDocumentMetadata);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const settings = useSettingsStore((s) => s.settings);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const noteInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const effectiveScaleRef = useRef<number>(1);
  const [isResizingSplit, setIsResizingSplit] = useState(false);

  const [docEpoch, setDocEpoch] = useState<number>(() => pdfEngine.getEpoch());
  const [docReady, setDocReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [basePageSize, setBasePageSize] = useState<{ w: number; h: number }>({ w: 612, h: 792 });
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 860,
  );
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight : 720,
  );
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 768px)').matches
      : false,
  );
  const [isCompactSidebar, setIsCompactSidebar] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 900px)').matches
      : false,
  );
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [pinnedDragPage, setPinnedDragPage] = useState<number | null>(null);
  const [pageInput, setPageInput] = useState(String(activePage));
  const [annotationFilter, setAnnotationFilter] = useState('');
  const [swatchFilter, setSwatchFilter] = useState<SwatchId | 'all'>('all');

  const [microPopover, setMicroPopover] = useState<{
    highlight: HighlightRecord;
    x: number;
    y: number;
  } | null>(null);
  const [selectionBar, setSelectionBar] = useState<{
    extracted: ExtractedSelection;
    rect: { left: number; top: number; bottom: number; width: number };
  } | null>(null);
  const selectionBarRef = useRef<HTMLDivElement | null>(null);

  useZKeyMachine({
    onFocusSearchInput: () => {
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    },
    onFocusHighlightNote: (hlId) => {
      window.setTimeout(() => {
        noteInputRefs.current.get(hlId)?.focus();
      }, 40);
    },
  });

  useEffect(() => {
    setPageInput(String(activePage));
  }, [activePage]);

  useEffect(() => {
    if (editingNoteHighlightId) {
      const el = noteInputRefs.current.get(editingNoteHighlightId);
      if (el) {
        el.focus();
      }
    }
  }, [editingNoteHighlightId]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mobileMq = window.matchMedia('(max-width: 768px)');
    const sidebarMq = window.matchMedia('(max-width: 900px)');
    const updateMedia = () => {
      setIsMobile(mobileMq.matches);
      setIsCompactSidebar(sidebarMq.matches);
    };
    updateMedia();
    mobileMq.addEventListener('change', updateMedia);
    sidebarMq.addEventListener('change', updateMedia);
    return () => {
      mobileMq.removeEventListener('change', updateMedia);
      sidebarMq.removeEventListener('change', updateMedia);
    };
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setViewportWidth(entry.contentRect.width);
        setViewportHeight(entry.contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [boardMode, isMobile]);

  useEffect(() => {
    if (!activeDoc) return;
    let cancelled = false;
    const epoch = pdfEngine.getEpoch();
    setDocEpoch(epoch);
    setDocReady(false);
    setLoadError(null);
    setMicroPopover(null);

    void (async () => {
      try {
        const pdfDoc = await pdfEngine.openDocument(activeDoc, epoch);
        if (cancelled) return;
        const actualPages = Math.max(1, pdfDoc.numPages);
        if (actualPages !== activeDoc.pageCount) {
          syncDocumentMetadata(activeDoc.id, { pageCount: actualPages });
        }
        const vp = await pdfEngine.getPageViewport(activeDoc.id, 1, 1);
        if (cancelled) return;
        if (vp) {
          setBasePageSize({ w: vp.width, h: vp.height });
        }
        setDocReady(true);
        const toc = await pdfEngine.getOutline(activeDoc.id);
        if (!cancelled) {
          setOutline(toc);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Unable to load PDF');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeDocId]);

  const isNarrowViewport = viewportWidth < 600;

  const effectiveScale = useMemo(() => {
    if (zoomMode === 'fit-width') {
      const effectiveDual = viewMode === 'dual' && !isNarrowViewport;
      const gutter = isNarrowViewport ? 4 : effectiveDual ? 92 : 68;
      const avail = Math.max(200, viewportWidth - gutter);
      const targetW = effectiveDual ? avail / 2 : avail;
      return Math.max(0.4, Math.min(2.6, targetW / Math.max(1, basePageSize.w)));
    }
    if (zoomMode === 'fit-page') {
      const availH = Math.max(220, viewportHeight - (isNarrowViewport ? 20 : 40));
      const availW = Math.max(200, viewportWidth - (isNarrowViewport ? 4 : 68));
      return Math.max(
        0.4,
        Math.min(2.6, Math.min(availH / Math.max(1, basePageSize.h), availW / Math.max(1, basePageSize.w))),
      );
    }
    return zoomScale;
  }, [zoomMode, zoomScale, viewportWidth, viewportHeight, basePageSize, viewMode, isNarrowViewport]);

  const pageWidth = Math.max(1, Math.floor(basePageSize.w * effectiveScale));
  const exactScale = pageWidth / Math.max(1, basePageSize.w);
  const pageHeight = Math.max(1, Math.floor(basePageSize.h * exactScale));
  const pageGap = settings.reading.pageGapPx;
  const pageCount = activeDoc?.pageCount ?? 1;
  const virtualInnerWidth = Math.max(
    Math.max(0, viewportWidth - (isNarrowViewport ? 0 : 48)),
    pageWidth + (isNarrowViewport ? 0 : 24),
  );
  const scrollPadTop = isNarrowViewport ? 10 : 18;
  const scrollPadHoriz = isNarrowViewport ? 16 : 48;

  const [settledRenderScale, setSettledRenderScale] = useState(exactScale);
  const wheelZoomActiveRef = useRef(false);
  const renderSettleTimerRef = useRef<number | null>(null);
  const pendingWheelDeltaRef = useRef(0);
  const wheelAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const wheelRafRef = useRef<number | null>(null);
  const pendingZoomAnchorRef = useRef<ContinuousZoomAnchor | null>(null);
  const suppressScrollSyncRef = useRef(false);
  const prevLayoutRef = useRef({
    pageWidth,
    pageHeight,
    pageGap,
    docId: activeDocId,
  });

  useEffect(() => {
    if (renderSettleTimerRef.current !== null) {
      window.clearTimeout(renderSettleTimerRef.current);
      renderSettleTimerRef.current = null;
    }
    if (!wheelZoomActiveRef.current) {
      setSettledRenderScale(exactScale);
      return;
    }
    renderSettleTimerRef.current = window.setTimeout(() => {
      wheelZoomActiveRef.current = false;
      renderSettleTimerRef.current = null;
      setSettledRenderScale(exactScale);
    }, 140);
    return () => {
      if (renderSettleTimerRef.current !== null) {
        window.clearTimeout(renderSettleTimerRef.current);
        renderSettleTimerRef.current = null;
      }
    };
  }, [exactScale]);

  useEffect(() => {
    effectiveScaleRef.current = effectiveScale;
    setMeasuredZoomScale(effectiveScale);
  }, [effectiveScale, setMeasuredZoomScale]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();

      const lineScale =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(100, el.clientHeight) : 1;
      const clampedDelta = Math.max(-120, Math.min(120, e.deltaY * lineScale));
      pendingWheelDeltaRef.current += clampedDelta;

      const box = el.getBoundingClientRect();
      wheelAnchorRef.current = {
        x: Math.max(0, Math.min(el.clientWidth, e.clientX - box.left)),
        y: Math.max(0, Math.min(el.clientHeight, e.clientY - box.top)),
      };

      if (wheelRafRef.current !== null) {
        return;
      }

      wheelRafRef.current = window.requestAnimationFrame(() => {
        wheelRafRef.current = null;
        const delta = pendingWheelDeltaRef.current;
        pendingWheelDeltaRef.current = 0;
        if (Math.abs(delta) < 0.01) return;

        const prevScale = effectiveScaleRef.current;
        const factor = Math.exp(-delta * 0.0022);
        const nextScale = Math.max(0.35, Math.min(3.5, prevScale * factor));
        if (Math.abs(nextScale - prevScale) < 0.0005) return;

        const anchor = wheelAnchorRef.current ?? {
          x: el.clientWidth / 2,
          y: el.clientHeight / 2,
        };
        const prevLayout = prevLayoutRef.current;
        pendingZoomAnchorRef.current = captureContinuousAnchor(
          el.scrollTop,
          el.scrollLeft,
          el.scrollWidth,
          el.clientWidth,
          scrollPadTop,
          prevLayout.pageWidth,
          prevLayout.pageHeight,
          prevLayout.pageGap,
          pageCount,
          anchor.x,
          anchor.y,
        );

        wheelZoomActiveRef.current = true;
        setZoom('custom', nextScale);
      });
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
      if (wheelRafRef.current !== null) {
        window.cancelAnimationFrame(wheelRafRef.current);
        wheelRafRef.current = null;
      }
    };
  }, [activeDocId, boardMode, pageCount, setZoom]);

  useEffect(() => {
    if (!isResizingSplit) return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = isMobile ? 'row-resize' : 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };
  }, [isResizingSplit, isMobile]);

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !splitContainerRef.current) return;
    e.preventDefault();
    const rect = splitContainerRef.current.getBoundingClientRect();
    setIsResizingSplit(true);

    const onMove = (ev: PointerEvent) => {
      const ratio = isMobile
        ? (ev.clientY - rect.top) / Math.max(1, rect.height)
        : (ev.clientX - rect.left) / Math.max(1, rect.width);
      setBoardSplitRatio(ratio);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsResizingSplit(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  useEffect(() => {
    if (!docReady || !activeDocId) return;
    void pdfEngine.prewarmAdjacentPages(
      activeDocId,
      activePage,
      settings.libraryPerformance.prefetchAdjacentPages,
      settledRenderScale,
      docEpoch,
    );
  }, [
    docReady,
    activeDocId,
    activePage,
    settledRenderScale,
    docEpoch,
    settings.libraryPerformance.prefetchAdjacentPages,
  ]);

  const rangeExtractor = useCallback(
    (range: Range) => {
      const indices = defaultRangeExtractor(range);
      if (pinnedDragPage !== null) {
        const pinnedIndex = Math.max(0, Math.min(pageCount - 1, pinnedDragPage - 1));
        if (!indices.includes(pinnedIndex)) {
          indices.push(pinnedIndex);
          indices.sort((a, b) => a - b);
        }
      }
      return indices;
    },
    [pinnedDragPage, pageCount],
  );

  const pageVirtualizer = useVirtualizer({
    count: pageCount,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => pageHeight + pageGap,
    overscan: 2,
    rangeExtractor,
  });

  useLayoutEffect(() => {
    pageVirtualizer.measure();
    const el = scrollContainerRef.current;
    const prev = prevLayoutRef.current;
    if (
      el &&
      prev.docId === activeDocId &&
      (prev.pageWidth !== pageWidth || prev.pageHeight !== pageHeight || prev.pageGap !== pageGap) &&
      (viewMode === 'continuous' || viewMode === 'zen')
    ) {
      const anchor =
        pendingZoomAnchorRef.current ??
        captureContinuousAnchor(
          el.scrollTop,
          el.scrollLeft,
          el.scrollWidth,
          el.clientWidth,
          scrollPadTop,
          prev.pageWidth,
          prev.pageHeight,
          prev.pageGap,
          pageCount,
          el.clientWidth / 2,
          el.clientHeight / 2,
        );
      pendingZoomAnchorRef.current = null;

      const newTotalHeight = pageCount * (pageHeight + pageGap);
      const newScrollWidth = Math.max(el.clientWidth, virtualInnerWidth + scrollPadHoriz);
      const { scrollTop, scrollLeft } = restoreContinuousAnchor(
        anchor,
        pageWidth,
        pageHeight,
        pageGap,
        scrollPadTop,
        newScrollWidth,
        el.clientWidth,
        el.clientHeight,
        newTotalHeight,
      );

      suppressScrollSyncRef.current = true;
      el.scrollTop = scrollTop;
      el.scrollLeft = scrollLeft;
      window.requestAnimationFrame(() => {
        suppressScrollSyncRef.current = false;
      });
    } else {
      pendingZoomAnchorRef.current = null;
    }

    prevLayoutRef.current = {
      pageWidth,
      pageHeight,
      pageGap,
      docId: activeDocId,
    };
  }, [pageWidth, pageHeight, pageGap, viewMode, activeDocId, pageCount, virtualInnerWidth, pageVirtualizer]);

  useEffect(() => {
    if (viewMode === 'continuous' || viewMode === 'zen') {
      pageVirtualizer.scrollToIndex(Math.max(0, activePage - 1), {
        align: 'start',
      });
    }
  }, [pageJumpVersion]);

  useEffect(() => {
    const evaluateSelection = (target?: EventTarget | null) => {
      if (
        target instanceof Element &&
        (target.closest('.rm-selection-bar') ||
          target.closest('.rm-micro-popover') ||
          target.closest('.rm-popover'))
      ) {
        return;
      }

      const ws = useWorkspaceStore.getState();
      if (
        ws.zHoldActive ||
        ws.zModeActive ||
        ws.zEraseActive ||
        ws.zAreaActive ||
        ws.inkTool !== 'none'
      ) {
        setSelectionBar(null);
        return;
      }

      const sel = window.getSelection();
      const extracted = extractSelectionFromDom(sel);
      if (!extracted || !sel || sel.rangeCount === 0) {
        setSelectionBar(null);
        return;
      }

      const rangeRect = sel.getRangeAt(0).getBoundingClientRect();
      if (rangeRect.width <= 0 && rangeRect.height <= 0) {
        setSelectionBar(null);
        return;
      }

      setMicroPopover(null);
      setSelectionBar({
        extracted,
        rect: {
          left: rangeRect.left,
          top: rangeRect.top,
          bottom: rangeRect.bottom,
          width: rangeRect.width,
        },
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      const target = e.target;
      window.requestAnimationFrame(() => evaluateSelection(target));
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.shiftKey || e.key.startsWith('Arrow')) {
        window.requestAnimationFrame(() => evaluateSelection(e.target));
      }
    };

    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) {
        setSelectionBar(null);
      }
    };

    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, []);

  useEffect(() => {
    const onDismissPopovers = () => {
      setSelectionBar(null);
      setMicroPopover(null);
    };
    window.addEventListener('rulmark:dismiss-popovers', onDismissPopovers);
    return () => window.removeEventListener('rulmark:dismiss-popovers', onDismissPopovers);
  }, []);

  useEffect(() => {
    if (selectionBar === null && microPopover === null) {
      return;
    }
    const onOutsidePointerDown = (e: PointerEvent) => {
      const targetEl = e.target instanceof Element ? e.target : null;

      if (selectionBar !== null && !targetEl?.closest('.rm-selection-bar')) {
        setSelectionBar(null);
        if (!targetEl?.closest('.rm-popover') && !targetEl?.closest('.rm-micro-popover')) {
          window.getSelection()?.removeAllRanges();
        }
      }

      if (microPopover !== null && !targetEl?.closest('.rm-micro-popover')) {
        setMicroPopover(null);
        setFocusedHighlight(null);
      }
    };

    document.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    };
  }, [selectionBar !== null, microPopover !== null, setFocusedHighlight]);

  const handleScroll = () => {
    setSelectionBar(null);
    if (suppressScrollSyncRef.current) return;
    if (viewMode !== 'continuous' && viewMode !== 'zen') return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const scrollTop = container.scrollTop;
    const estimatedIdx = Math.floor((scrollTop + pageHeight * 0.35) / (pageHeight + pageGap));
    const nextPage = Math.max(1, Math.min(pageCount, estimatedIdx + 1));
    if (nextPage !== activePage) {
      const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
      setActivePage(nextPage, scrollTop / maxScroll);
    }
  };

  const filteredAnnotations = useMemo(() => {
    const q = annotationFilter.trim().toLowerCase();
    return highlights
      .filter((h) => h.deletedAt === null)
      .filter((h) => (swatchFilter === 'all' ? true : h.colorPresetId === swatchFilter))
      .filter((h) => {
        if (!q) return true;
        return (
          (h.textAnchor?.exactQuote ?? '').toLowerCase().includes(q) ||
          (h.noteMarkdown ?? '').toLowerCase().includes(q) ||
          (h.semanticLabel ?? '').toLowerCase().includes(q)
        );
      })
      .slice()
      .sort((a, b) => a.startPage - b.startPage || a.createdAt.localeCompare(b.createdAt));
  }, [highlights, annotationFilter, swatchFilter]);

  const isCurrentPageBookmarked = bookmarks.some(
    (b) => b.pageNumber === activePage && b.deletedAt === null,
  );

  if (!activeDoc) {
    return (
      <div style={{ padding: 32, color: 'var(--rm-muted)' }}>
        Select a document from the Library to begin reading.
      </div>
    );
  }

  if (boardMode === 'full') {
    return (
      <div className="rm-reader-shell">
        <StudyBoard />
      </div>
    );
  }

  const handleExportMarkdown = () => {
    const md = exportHighlightsMarkdown(activeDoc, highlights, vocabEntries, {
      includeNotes: settings.syncExport.exportIncludeNotes,
      includeVocab: settings.syncExport.exportIncludeVocab,
    });
    downloadTextFile(`${activeDoc.title}-annotations.md`, md, 'text/markdown;charset=utf-8');
    pushToast('Exported Markdown annotations');
  };

  const handleExportJson = () => {
    const json = exportHighlightsJson(activeDoc, highlights, vocabEntries, {
      includeNotes: settings.syncExport.exportIncludeNotes,
      includeVocab: settings.syncExport.exportIncludeVocab,
    });
    downloadTextFile(`${activeDoc.title}-annotations.json`, json, 'application/json');
    pushToast('Exported JSON annotations');
  };

  const copyHighlightDeepLink = async (hl: HighlightRecord) => {
    const url = `${window.location.origin}/app/?doc=${encodeURIComponent(activeDoc.id)}&p=${hl.startPage}&hl=${encodeURIComponent(hl.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast('Copied highlight deep link');
    } catch {
      pushToast(url);
    }
  };

  const renderOutlineTree = (nodes: OutlineNode[], depth = 0): React.ReactNode => {
    return nodes.map((node, i) => (
      <div key={`${depth}-${i}-${node.title}`} style={{ paddingLeft: depth * 12 }}>
        <button
          type="button"
          className="rm-btn rm-btn--ghost rm-btn--sm"
          style={{
            width: '100%',
            justifyContent: 'space-between',
            height: 'auto',
            padding: '5px 6px',
            textAlign: 'left',
          }}
          onClick={() => {
            if (node.pageNumber) {
              jumpToPage(node.pageNumber);
            }
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {node.title}
          </span>
          {node.pageNumber && (
            <span className="rm-mono" style={{ fontSize: 11, color: 'var(--rm-muted)' }}>
              {node.pageNumber}
            </span>
          )}
        </button>
        {node.items.length > 0 && renderOutlineTree(node.items, depth + 1)}
      </div>
    ));
  };

  const renderSidebarLeft = () => {
    if (leftSidebar === 'closed' || viewMode === 'zen') return null;
    return (
      <aside className="rm-sidebar" aria-label="Document navigation sidebar">
        <div className="rm-sidebar__tabs">
          <button
            type="button"
            className={`rm-btn rm-btn--sm ${leftSidebar === 'toc' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => setLeftSidebar('toc')}
          >
            <ListTree size={13} />
            <span>TOC</span>
          </button>
          <button
            type="button"
            className={`rm-btn rm-btn--sm ${leftSidebar === 'thumbs' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => setLeftSidebar('thumbs')}
          >
            <Layers size={13} />
            <span>Pages</span>
          </button>
          <button
            type="button"
            className={`rm-btn rm-btn--sm ${leftSidebar === 'bookmarks' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => setLeftSidebar('bookmarks')}
          >
            <Bookmark size={13} />
            <span>Marks ({bookmarks.length})</span>
          </button>
          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            style={{ marginLeft: 'auto' }}
            onClick={() => setLeftSidebar('closed')}
            aria-label="Close left sidebar"
          >
            <X size={13} />
          </button>
        </div>

        <div className="rm-sidebar__content">
          {leftSidebar === 'toc' && (
            outline.length === 0 ? (
              <p style={{ fontSize: 12.5, color: 'var(--rm-muted)' }}>
                This PDF has no embedded table of contents. Switch to Pages for quick navigation.
              </p>
            ) : (
              renderOutlineTree(outline)
            )
          )}

          {leftSidebar === 'thumbs' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => {
                const countOnPage = highlights.filter(
                  (h) => h.deletedAt === null && p >= h.startPage && p <= h.endPage,
                ).length;
                return (
                  <button
                    key={p}
                    type="button"
                    className={`rm-btn ${p === activePage ? 'rm-btn--active' : ''}`}
                    style={{
                      height: 54,
                      flexDirection: 'column',
                      gap: 2,
                    }}
                    onClick={() => jumpToPage(p)}
                  >
                    <span className="rm-mono" style={{ fontSize: 12.5 }}>
                      p.{p}
                    </span>
                    {countOnPage > 0 && (
                      <span style={{ fontSize: 10, opacity: 0.78 }}>{countOnPage} hl</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {leftSidebar === 'bookmarks' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                className="rm-btn rm-btn--sm rm-btn--primary"
                onClick={() => void toggleBookmarkForPage(activePage)}
              >
                <BookMarked size={13} />
                <span>
                  {isCurrentPageBookmarked
                    ? `Remove Bookmark (p. ${activePage})`
                    : `Bookmark Page ${activePage}`}
                </span>
              </button>
              {bookmarks.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--rm-muted)' }}>
                  No bookmarks yet for this PDF.
                </p>
              ) : (
                bookmarks.map((b) => (
                  <div
                    key={b.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '7px 8px',
                      borderRadius: 6,
                      border: '1px solid var(--rm-border)',
                      background: 'var(--rm-paper)',
                    }}
                  >
                    <button
                      type="button"
                      className="rm-btn rm-btn--ghost rm-btn--sm"
                      style={{ flex: 1, justifyContent: 'flex-start' }}
                      onClick={() => jumpToPage(b.pageNumber)}
                    >
                      <span className="rm-mono">p.{b.pageNumber}</span>
                      <span>{b.label}</span>
                    </button>
                    <button
                      type="button"
                      className="rm-tab__action"
                      onClick={() => void deleteBookmark(b.id)}
                      aria-label="Delete bookmark"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    );
  };

  const renderSidebarRight = () => {
    if (rightSidebar === 'closed' || viewMode === 'zen') return null;
    return (
      <aside className="rm-sidebar rm-sidebar--right" aria-label="Annotations and vocabulary">
        <div className="rm-sidebar__tabs">
          <button
            type="button"
            className={`rm-btn rm-btn--sm ${rightSidebar === 'annotations' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => setRightSidebar('annotations')}
          >
            <Highlighter size={13} />
            <span>Highlights ({highlights.filter((h) => h.deletedAt === null).length})</span>
          </button>
          <button
            type="button"
            className={`rm-btn rm-btn--sm ${rightSidebar === 'vocab' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => setRightSidebar('vocab')}
          >
            <Sparkles size={13} />
            <span>Vocab ({vocabEntries.length})</span>
          </button>
          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            style={{ marginLeft: 'auto' }}
            onClick={() => setRightSidebar('closed')}
            aria-label="Close right sidebar"
          >
            <X size={13} />
          </button>
        </div>

        {rightSidebar === 'vocab' ? (
          <VocabSidebar />
        ) : (
          <div className="rm-sidebar__content" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                type="search"
                className="rm-input"
                style={{ flex: 1, fontSize: 12, padding: '5px 8px' }}
                placeholder="Filter highlights or notes..."
                value={annotationFilter}
                onChange={(e) => setAnnotationFilter(e.target.value)}
              />
              <button
                type="button"
                className="rm-btn rm-btn--icon"
                onClick={handleExportMarkdown}
                title="Export Markdown"
              >
                <Download size={13} />
              </button>
              <button
                type="button"
                className="rm-btn rm-btn--icon"
                onClick={handleExportJson}
                title="Export JSON"
              >
                <FileJson size={13} />
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                className={`rm-chip ${swatchFilter === 'all' ? 'rm-chip--accent' : ''}`}
                onClick={() => setSwatchFilter('all')}
              >
                All
              </button>
              {EDITORIAL_SWATCHES.map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  className={`rm-swatch-dot ${swatchFilter === sw.id ? 'is-active' : ''}`}
                  style={{ background: sw.dotHex, width: 14, height: 14 }}
                  onClick={() => setSwatchFilter((prev) => (prev === sw.id ? 'all' : sw.id))}
                  title={`Filter: ${sw.name}`}
                />
              ))}
            </div>

            {filteredAnnotations.length === 0 ? (
              <p style={{ fontSize: 12.5, color: 'var(--rm-muted)' }}>
                Hold <kbd className="rm-kbd">Z</kbd> and drag across text to paint a highlight, or sweep over a mark to peel it.
              </p>
            ) : (
              filteredAnnotations.map((hl) => {
                const sw = getEditorialSwatch(hl.colorPresetId ?? 'amber');
                const isEditing = editingNoteHighlightId === hl.id;
                return (
                  <div
                    key={hl.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        'application/x-rulmark-item',
                        JSON.stringify({
                          kind: hl.kind === 'area_highlight' && hl.cropKey ? 'crop_card' : 'highlight_card',
                          title: `${activeDoc.title} (p. ${hl.startPage})`,
                          quote: hl.textAnchor?.exactQuote ?? '[Area Excerpt]',
                          note: hl.noteMarkdown ?? undefined,
                          colorPresetId: hl.colorPresetId,
                          sourceDocId: hl.documentId,
                          sourcePage: hl.startPage,
                          sourceHighlightId: hl.id,
                          cropKey: hl.cropKey ?? undefined,
                        }),
                      );
                    }}
                    style={{
                      border: '1px solid var(--rm-border)',
                      borderLeft: `4px solid ${hl.customHex ?? sw.dotHex}`,
                      borderRadius: 7,
                      padding: 9,
                      background: 'var(--rm-paper)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <GripVertical size={12} style={{ color: 'var(--rm-muted)', cursor: 'grab' }} />
                      <button
                        type="button"
                        className="rm-chip"
                        onClick={() => jumpToPage(hl.startPage, hl.id)}
                      >
                        p. {hl.startPage}
                      </button>
                      <span style={{ fontSize: 11, color: 'var(--rm-muted)' }}>
                        {hl.semanticLabel ?? sw.defaultLabel}
                      </span>
                      <div style={{ marginLeft: 'auto', display: 'flex', gap: 3 }}>
                        <button
                          type="button"
                          className="rm-tab__action"
                          title="Add or edit note [N]"
                          onClick={() => setEditingNoteHighlight(isEditing ? null : hl.id)}
                        >
                          <MessageSquarePlus size={12} />
                        </button>
                        <button
                          type="button"
                          className="rm-tab__action"
                          title="Send to Study Board"
                          onClick={() =>
                            void sendToStudyBoard({
                              kind:
                                hl.kind === 'area_highlight' && hl.cropKey
                                  ? 'crop_card'
                                  : 'highlight_card',
                              title: `${activeDoc.title} (p. ${hl.startPage})`,
                              quote: hl.textAnchor?.exactQuote ?? '[Area Excerpt]',
                              note: hl.noteMarkdown ?? undefined,
                              colorPresetId: hl.colorPresetId,
                              sourceDocId: hl.documentId,
                              sourcePage: hl.startPage,
                              sourceHighlightId: hl.id,
                              cropKey: hl.cropKey ?? undefined,
                            })
                          }
                        >
                          <Send size={12} />
                        </button>
                        <button
                          type="button"
                          className="rm-tab__action"
                          title="Delete highlight"
                          onClick={() => void deleteHighlightById(hl.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    <div
                      style={{ fontSize: 12.5, lineHeight: 1.45, cursor: 'pointer' }}
                      onClick={() => jumpToPage(hl.startPage, hl.id)}
                    >
                      {hl.textAnchor?.exactQuote || '[Area Highlight Crop]'}
                    </div>

                    {(isEditing || (hl.noteMarkdown && hl.noteMarkdown.length > 0)) && (
                      <textarea
                        ref={(node) => {
                          if (node) noteInputRefs.current.set(hl.id, node);
                          else noteInputRefs.current.delete(hl.id);
                        }}
                        className="rm-textarea"
                        rows={2}
                        style={{ width: '100%', fontSize: 12, resize: 'vertical' }}
                        placeholder="Write margin note..."
                        defaultValue={hl.noteMarkdown ?? ''}
                        onBlur={(e) => {
                          const val = e.target.value.trim();
                          if (val !== (hl.noteMarkdown ?? '')) {
                            void updateHighlightMeta(hl.id, {
                              noteMarkdown: val.length > 0 ? val : null,
                            });
                          }
                        }}
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </aside>
    );
  };

  const renderPages = () => {
    if (loadError) {
      return (
        <div style={{ padding: 32, maxWidth: 520, margin: '40px auto' }} className="rm-banner">
          <div>
            <strong>Could not open PDF</strong>
            <div style={{ fontSize: 12, color: 'var(--rm-muted)', marginTop: 4 }}>{loadError}</div>
          </div>
        </div>
      );
    }

    if (viewMode === 'single' || viewMode === 'dual') {
      const pagesToShow =
        viewMode === 'dual' && !isNarrowViewport && activePage + 1 <= pageCount
          ? [activePage, activePage + 1]
          : [activePage];

      return (
        <div
          style={{
            width: 'max-content',
            minWidth: '100%',
            margin: '0 auto',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'flex-start',
            gap: 18,
            minHeight: '100%',
            paddingBottom: 24,
          }}
        >
          {pagesToShow.map((pNum) => (
            <PdfPageCanvas
              key={`${activeDoc.id}-${pNum}`}
              docId={activeDoc.id}
              docFingerprint={activeDoc.contentFingerprint}
              docReady={docReady}
              pageNumber={pNum}
              width={pageWidth}
              height={pageHeight}
              scale={exactScale}
              renderScale={settledRenderScale}
              epoch={docEpoch}
              highlights={highlights}
              searchMatches={docSearchMatches.filter((m) => m.pageNumber === pNum)}
              onDragStartPage={setPinnedDragPage}
              onHighlightClick={(hl, x, y) => setMicroPopover({ highlight: hl, x, y })}
            />
          ))}
        </div>
      );
    }

    const virtualItems = pageVirtualizer.getVirtualItems();
    return (
      <div
        style={{
          height: `${pageVirtualizer.getTotalSize()}px`,
          width: virtualInnerWidth,
          minWidth: '100%',
          margin: '0 auto',
          position: 'relative',
        }}
      >
        {virtualItems.map((vItem) => {
          const pageNum = vItem.index + 1;
          return (
            <div
              key={vItem.key}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${vItem.start}px)`,
              }}
            >
              <PdfPageCanvas
                docId={activeDoc.id}
                docFingerprint={activeDoc.contentFingerprint}
                docReady={docReady}
                pageNumber={pageNum}
                width={pageWidth}
                height={pageHeight}
                scale={exactScale}
                renderScale={settledRenderScale}
                epoch={docEpoch}
                highlights={highlights}
                searchMatches={docSearchMatches.filter((m) => m.pageNumber === pageNum)}
                onDragStartPage={setPinnedDragPage}
                onHighlightClick={(hl, x, y) => setMicroPopover({ highlight: hl, x, y })}
              />
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="rm-reader-shell">
      <div className="rm-doc-title-bar" title={activeDoc.originalFilename}>
        <FileText size={13} className="rm-doc-title-bar__icon" />
        <span className="rm-doc-title-bar__title">{activeDoc.title}</span>
        {activeDoc.originalFilename && activeDoc.originalFilename !== activeDoc.title && (
          <span className="rm-doc-title-bar__filename">{activeDoc.originalFilename}</span>
        )}
        <span className="rm-doc-title-bar__meta rm-mono">
          p. {activePage} / {pageCount}
        </span>
      </div>

      <div className="rm-reader-toolbar">
        <div className="rm-reader-toolbar__group">
          <button
            type="button"
            className={`rm-btn rm-btn--sm ${leftSidebar !== 'closed' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => {
              const next = leftSidebar === 'closed' ? 'toc' : 'closed';
              if (next !== 'closed' && isCompactSidebar) {
                setRightSidebar('closed');
              }
              setLeftSidebar(next);
            }}
            title="Toggle Navigation Sidebar [T]"
            aria-label="Toggle Navigation Sidebar [T]"
          >
            <ListTree size={14} />
          </button>

          <span className="rm-toolbar-sep" aria-hidden="true" />

          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            onClick={() => jumpToPage(activePage - 1)}
            disabled={activePage <= 1}
            title="Previous Page"
          >
            <ArrowLeft size={14} />
          </button>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Number.parseInt(pageInput, 10);
              if (Number.isFinite(parsed)) {
                jumpToPage(parsed);
              }
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <input
              className="rm-input rm-mono"
              style={{ width: 46, padding: '2px 6px', fontSize: 12, textAlign: 'center' }}
              value={pageInput}
              onChange={(e) => setPageInput(e.target.value)}
              aria-label="Current page number"
            />
            <span className="rm-mono" style={{ fontSize: 12, color: 'var(--rm-muted)' }}>
              / {pageCount}
            </span>
          </form>

          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            onClick={() => jumpToPage(activePage + 1)}
            disabled={activePage >= pageCount}
            title="Next Page"
          >
            <ArrowRight size={14} />
          </button>

          <span className="rm-toolbar-sep" aria-hidden="true" />

          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            onClick={() => setZoom('custom', effectiveScale - 0.15)}
            title="Zoom Out [-]"
          >
            <ZoomOut size={14} />
          </button>
          <span className="rm-mono" style={{ fontSize: 11.5, minWidth: 42, textAlign: 'center' }}>
            {Math.round(effectiveScale * 100)}%
          </span>
          <button
            type="button"
            className="rm-btn rm-btn--icon rm-btn--ghost"
            onClick={() => setZoom('custom', effectiveScale + 0.15)}
            title="Zoom In [=]"
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className={`rm-btn rm-btn--sm ${zoomMode === 'fit-width' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => setZoom('fit-width', 1)}
            title="Fit Width [0]"
          >
            Fit W
          </button>
          <button
            type="button"
            className={`rm-btn rm-btn--sm rm-reader-toolbar__fit-page ${zoomMode === 'fit-page' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => setZoom('fit-page', 1)}
            title="Fit Page"
          >
            Fit P
          </button>
        </div>

        <div className="rm-reader-toolbar__group">
          <div className="rm-swatch-bar" role="group" aria-label="Highlight swatches 1 to 6">
            {EDITORIAL_SWATCHES.map((sw, idx) => (
              <button
                key={sw.id}
                type="button"
                className={`rm-swatch-dot ${activeSwatchId === sw.id ? 'is-active' : ''}`}
                style={{ background: sw.dotHex }}
                onClick={() => setActiveSwatch(sw.id, null)}
                title={`${idx + 1}: ${sw.name} (${sw.defaultLabel})`}
                aria-label={`${idx + 1}: ${sw.name}`}
              />
            ))}
          </div>

          <button
            type="button"
            className={`rm-btn rm-btn--sm ${zModeActive || zHoldActive ? 'rm-btn--highlight-active' : ''}`}
            aria-pressed={zModeActive || zHoldActive}
            onClick={() => {
              const nextMode = !zModeActive;
              if (nextMode && inkTool !== 'none') {
                setInkTool('none');
              }
              setZState({
                zModeActive: nextMode,
                zEraseActive: false,
                zAreaActive: false,
              });
            }}
            title="Toggle Highlight Mode (or hold Z while dragging)"
            aria-label="Toggle Highlight Mode"
          >
            <Highlighter size={13} />
            <span className="rm-reader-toolbar__label">
              {zEraseActive ? 'Peel' : zModeActive || zHoldActive ? 'Highlighting' : 'Highlight'}
            </span>
            <kbd className="rm-kbd">Z</kbd>
          </button>

          <button
            type="button"
            className={`rm-btn rm-btn--sm ${zAreaActive ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => {
              const nextArea = !zAreaActive;
              if (nextArea && inkTool !== 'none') {
                setInkTool('none');
              }
              setZState({ zAreaActive: nextArea, zModeActive: nextArea, zEraseActive: false });
            }}
            title="Area Box Highlight [A]"
            aria-label="Area Box Highlight [A]"
          >
            <Crop size={13} />
            <span className="rm-reader-toolbar__label">Area</span>
          </button>

          <button
            type="button"
            className={`rm-btn rm-btn--sm ${zEraseActive ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => {
              const nextErase = !zEraseActive;
              if (nextErase && inkTool !== 'none') {
                setInkTool('none');
              }
              setZState({ zEraseActive: nextErase, zAreaActive: false });
            }}
            title="Erase / Peel Brush [E]"
          >
            <Eraser size={13} />
          </button>
        </div>

        <div className="rm-reader-toolbar__group">
          <select
            className="rm-select rm-reader-toolbar__view-select"
            style={{ padding: '3px 6px', fontSize: 12 }}
            value={viewMode}
            onChange={(e) => setViewMode(e.target.value as ReaderViewMode)}
            aria-label="Reader view mode"
          >
            <option value="continuous">Continuous</option>
            <option value="single">Single Page</option>
            <option value="dual">Dual Spread</option>
            <option value="zen">Zen Mode (F)</option>
          </select>

          <span className="rm-toolbar-sep" aria-hidden="true" />

          <button
            type="button"
            className={`rm-btn rm-btn--icon ${isCurrentPageBookmarked ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => void toggleBookmarkForPage(activePage)}
            title="Bookmark this page"
            aria-label="Bookmark this page"
          >
            <Bookmark size={14} />
          </button>

          <button
            type="button"
            className={`rm-btn rm-btn--icon ${docSearchOpen ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => {
              setDocSearchOpen(!docSearchOpen);
              window.setTimeout(() => searchInputRef.current?.focus(), 20);
            }}
            title="Search inside PDF (Ctrl+F)"
            aria-label="Search inside PDF"
          >
            <Search size={14} />
          </button>

          <button
            type="button"
            className={`rm-btn rm-btn--sm ${rightSidebar !== 'closed' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
            onClick={() => {
              const next = rightSidebar === 'closed' ? 'annotations' : 'closed';
              if (next !== 'closed' && isCompactSidebar) {
                setLeftSidebar('closed');
              }
              setRightSidebar(next);
            }}
            title="Toggle Highlights & Vocab Sidebar"
            aria-label="Toggle Highlights & Vocab Sidebar"
          >
            <FileText size={13} />
            <span className="rm-reader-toolbar__label">Notes</span>
            <span className="rm-mono">
              ({highlights.filter((h) => h.deletedAt === null).length})
            </span>
          </button>
        </div>
      </div>

      <div className="rm-reader-body">
        {(leftSidebar !== 'closed' || rightSidebar !== 'closed') && viewMode !== 'zen' && (
          <div
            className="rm-mobile-backdrop rm-reader-sidebar-backdrop"
            onClick={() => {
              setLeftSidebar('closed');
              setRightSidebar('closed');
            }}
            aria-hidden="true"
          />
        )}
        {renderSidebarLeft()}

        <div ref={splitContainerRef} className="rm-board-split">
          <div
            className={`rm-viewport-wrap ${boardMode === 'split' && activePane === 'reader' ? 'is-active-pane' : ''}`}
            onPointerDown={() => setActivePane('reader')}
            onPointerEnter={() => setActivePane('reader')}
            style={
              boardMode === 'split'
                ? isMobile
                  ? {
                      flex: `0 0 ${Math.round(boardSplitRatio * 1000) / 10}%`,
                      minHeight: 160,
                      minWidth: 0,
                    }
                  : { flex: `0 0 ${Math.round(boardSplitRatio * 1000) / 10}%`, minWidth: 260 }
                : undefined
            }
          >
            {docSearchOpen && (
              <div className="rm-doc-search">
                <Search size={13} style={{ color: 'var(--rm-muted)', flexShrink: 0 }} />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="rm-input rm-doc-search__input"
                  placeholder="Find in PDF..."
                  value={docSearchQuery}
                  onChange={(e) => void runDocSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      stepDocSearchMatch(e.shiftKey ? -1 : 1);
                    }
                  }}
                />
                <span className="rm-mono" style={{ fontSize: 11.5, color: 'var(--rm-muted)' }}>
                  {docSearchMatches.length > 0
                    ? `${docSearchIndex + 1}/${docSearchMatches.length}`
                    : '0'}
                </span>
                <button
                  type="button"
                  className="rm-btn rm-btn--icon rm-btn--ghost"
                  onClick={() => stepDocSearchMatch(-1)}
                  aria-label="Previous match"
                >
                  <ChevronUp size={13} />
                </button>
                <button
                  type="button"
                  className="rm-btn rm-btn--icon rm-btn--ghost"
                  onClick={() => stepDocSearchMatch(1)}
                  aria-label="Next match"
                >
                  <ChevronDown size={13} />
                </button>
                <button
                  type="button"
                  className="rm-btn rm-btn--icon rm-btn--ghost"
                  onClick={() => setDocSearchOpen(false)}
                  aria-label="Close search"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            <div
              ref={scrollContainerRef}
              className="rm-pdf-scroll"
              onScroll={handleScroll}
            >
              {renderPages()}
            </div>

            {inkTool !== 'none' && (
              <div
                className="rm-ink-dock"
                role="toolbar"
                aria-label="Page Ink Drawing Tools"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {(
                  [
                    ['freehand', PenTool, 'Pen (P)'],
                    ['arrow', ArrowUpRight, 'Arrow (A)'],
                    ['line', Minus, 'Line (L)'],
                    ['rect', Square, 'Rect (R)'],
                    ['ellipse', Circle, 'Oval (O)'],
                    ['text', Type, 'Text (T)'],
                    ['eraser', Eraser, 'Eraser (E)'],
                  ] as Array<[PageInkTool, React.FC<{ size?: number }>, string]>
                ).map(([tool, Icon, label]) => (
                  <button
                    key={tool}
                    type="button"
                    className={`rm-btn rm-btn--icon ${inkTool === tool ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                    onClick={() => setInkTool(tool)}
                    title={label}
                    aria-label={label}
                    aria-pressed={inkTool === tool}
                  >
                    <Icon size={14} />
                  </button>
                ))}

                <span className="rm-toolbar-sep" aria-hidden="true" />

                <div className="rm-ink-dock__swatches" role="group" aria-label="Ink colors">
                  {INK_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`rm-swatch-dot ${inkColor === c ? 'is-active' : ''}`}
                      style={{ background: c, width: 16, height: 16 }}
                      onClick={() => setInkColor(c)}
                      title={`Ink color ${c}`}
                      aria-label={`Ink color ${c}`}
                    />
                  ))}
                </div>

                <span className="rm-toolbar-sep" aria-hidden="true" />

                <div className="rm-ink-dock__widths" role="group" aria-label="Stroke width">
                  {INK_WIDTH_PRESETS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      className={`rm-btn rm-btn--icon ${inkWidth === w ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                      onClick={() => setInkWidth(w)}
                      title={`Stroke width ${w}px`}
                      aria-label={`Stroke width ${w}px`}
                      aria-pressed={inkWidth === w}
                    >
                      <span
                        className="rm-ink-width-dot"
                        style={{ width: w + 4, height: w + 4 }}
                      />
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className={`rm-btn rm-btn--sm ${inkSketchy ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                  onClick={() => setInkSketchy(!inkSketchy)}
                  title="Toggle Rough.js sketchy strokes"
                  aria-pressed={inkSketchy}
                >
                  Sketch
                </button>

                <span className="rm-toolbar-sep" aria-hidden="true" />

                <button
                  type="button"
                  className="rm-btn rm-btn--icon rm-btn--ghost"
                  disabled={!canUndoInk}
                  onClick={() => activeInkKey && void undoInk(activeInkKey)}
                  title="Undo drawing (Ctrl/Cmd+Z)"
                  aria-label="Undo drawing"
                >
                  <Undo2 size={14} />
                </button>
                <button
                  type="button"
                  className="rm-btn rm-btn--icon rm-btn--ghost"
                  disabled={!canRedoInk}
                  onClick={() => activeInkKey && void redoInk(activeInkKey)}
                  title="Redo drawing (Ctrl/Cmd+Shift+Z)"
                  aria-label="Redo drawing"
                >
                  <Redo2 size={14} />
                </button>
                <button
                  type="button"
                  className="rm-btn rm-btn--sm rm-btn--ghost"
                  disabled={!hasActiveInk}
                  onClick={() =>
                    void clearInkPage(activeDoc.id, activeDoc.contentFingerprint, activePage)
                  }
                  title={`Clear all ink on page ${activePage}`}
                >
                  <Trash2 size={13} />
                  <span>Clear Page</span>
                </button>

                <button
                  type="button"
                  className="rm-btn rm-btn--sm rm-btn--primary"
                  onClick={() => setInkTool('none')}
                  title="Exit Drawing Mode (Esc)"
                >
                  <span>Done</span>
                  <kbd
                    className="rm-kbd"
                    style={{
                      background: 'rgba(255, 255, 255, 0.2)',
                      color: 'inherit',
                      borderColor: 'rgba(255, 255, 255, 0.35)',
                    }}
                  >
                    Esc
                  </kbd>
                </button>
              </div>
            )}

            <MinimapRail
              pageCount={pageCount}
              activePage={activePage}
              highlights={highlights}
              bookmarks={bookmarks}
              onJumpToPage={(p) => jumpToPage(p)}
            />
          </div>

          {boardMode === 'split' && (
            <>
              <div
                className={`rm-split-handle ${isResizingSplit ? 'is-dragging' : ''}`}
                role="separator"
                aria-orientation={isMobile ? 'horizontal' : 'vertical'}
                aria-label="Resize PDF and Study Board split"
                aria-valuenow={Math.round(boardSplitRatio * 100)}
                aria-valuemin={24}
                aria-valuemax={78}
                tabIndex={0}
                onPointerDown={handleSplitPointerDown}
                onDoubleClick={() => setBoardSplitRatio(0.54)}
                onKeyDown={(e) => {
                  const prevKey = isMobile ? 'ArrowUp' : 'ArrowLeft';
                  const nextKey = isMobile ? 'ArrowDown' : 'ArrowRight';
                  if (e.key === prevKey) {
                    e.preventDefault();
                    setBoardSplitRatio(boardSplitRatio - 0.04);
                  } else if (e.key === nextKey) {
                    e.preventDefault();
                    setBoardSplitRatio(boardSplitRatio + 0.04);
                  }
                }}
                title="Drag to resize split (double-click to reset)"
              >
                <div className="rm-split-handle__grip" />
              </div>

              <div
                className={`rm-board-pane ${activePane === 'board' ? 'is-active-pane' : ''}`}
                onPointerDown={() => setActivePane('board')}
                onPointerEnter={() => setActivePane('board')}
              >
                <StudyBoard />
              </div>
            </>
          )}
        </div>

        {renderSidebarRight()}
      </div>

      {selectionBar && (() => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
        const barW = Math.min(selectionBarRef.current?.offsetWidth ?? 340, vw - 16);
        const barH = selectionBarRef.current?.offsetHeight ?? 38;
        const centerX = selectionBar.rect.left + selectionBar.rect.width / 2;
        const left = Math.max(8, Math.min(vw - barW - 8, centerX - barW / 2));
        const flipBelow = selectionBar.rect.top < 56;
        const top = flipBelow
          ? selectionBar.rect.bottom + 10
          : selectionBar.rect.top - barH - 10;

        return (
          <div
            ref={selectionBarRef}
            className="rm-selection-bar"
            role="toolbar"
            aria-label="Selection actions"
            style={{ left, top }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            {EDITORIAL_SWATCHES.map((sw, idx) => (
              <button
                key={sw.id}
                type="button"
                className={`rm-swatch-dot ${activeSwatchId === sw.id ? 'is-active' : ''}`}
                style={{ background: sw.dotHex, width: 16, height: 16 }}
                onClick={() => {
                  setActiveSwatch(sw.id, null);
                  void commitSelectionAsHighlight(selectionBar.extracted, {
                    colorPresetId: sw.id,
                    customHex: null,
                  }).then(() => {
                    window.getSelection()?.removeAllRanges();
                    setSelectionBar(null);
                  });
                }}
                title={`Highlight ${sw.name} (${idx + 1})`}
                aria-label={`Highlight ${sw.name}`}
              />
            ))}
            <span style={{ width: 1, height: 16, background: 'var(--rm-border)', margin: '0 2px' }} />
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--ghost"
              onClick={() => {
                const { extracted, rect } = selectionBar;
                void lookupAndShowDefine(
                  extracted.textAnchor.exactQuote,
                  extracted.startPage,
                  rect.left + rect.width / 2,
                  rect.bottom + 8,
                );
                setSelectionBar(null);
              }}
              title="Define selection [D]"
            >
              <Sparkles size={12} />
              <span>Define</span>
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--ghost"
              onClick={() => {
                const quote = selectionBar.extracted.textAnchor.exactQuote;
                if (navigator.clipboard) {
                  void navigator.clipboard.writeText(quote).catch(() => undefined);
                }
                pushToast('Copied selected text');
                window.getSelection()?.removeAllRanges();
                setSelectionBar(null);
              }}
              title="Copy selected text"
            >
              <Copy size={12} />
              <span>Copy</span>
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--ghost"
              onClick={() => {
                const { extracted } = selectionBar;
                void sendToStudyBoard({
                  kind: 'highlight_card',
                  title: `${activeDoc.title} (p. ${extracted.startPage})`,
                  quote: extracted.textAnchor.exactQuote,
                  colorPresetId: activeSwatchId,
                  sourceDocId: activeDoc.id,
                  sourcePage: extracted.startPage,
                });
                window.getSelection()?.removeAllRanges();
                setSelectionBar(null);
              }}
              title="Send selection to Study Board"
            >
              <Send size={12} />
              <span>To Board</span>
            </button>
          </div>
        );
      })()}

      {microPopover && (() => {
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
        const estW = Math.min(340, vw - 16);
        return (
        <div
          className="rm-micro-popover"
          style={{
            left: Math.max(8, Math.min(vw - estW - 8, microPopover.x - estW / 2)),
            top: Math.max(52, microPopover.y - 48),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {EDITORIAL_SWATCHES.map((sw) => (
            <button
              key={sw.id}
              type="button"
              className={`rm-swatch-dot ${microPopover.highlight.colorPresetId === sw.id ? 'is-active' : ''}`}
              style={{ background: sw.dotHex, width: 15, height: 15 }}
              onClick={() => {
                void updateHighlightMeta(microPopover.highlight.id, {
                  colorPresetId: sw.id,
                  customHex: null,
                });
                setMicroPopover(null);
              }}
              title={`Recolor: ${sw.name}`}
            />
          ))}
          <span style={{ width: 1, height: 16, background: 'var(--rm-border)', margin: '0 2px' }} />
          <button
            type="button"
            className="rm-btn rm-btn--sm rm-btn--ghost"
            onClick={() => {
              setRightSidebar('annotations');
              setEditingNoteHighlight(microPopover.highlight.id);
              setMicroPopover(null);
            }}
            title="Add Note [N]"
          >
            <MessageSquarePlus size={12} />
            <span>Note</span>
          </button>
          {microPopover.highlight.textAnchor?.exactQuote && (
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--ghost"
              onClick={() => {
                void lookupAndShowDefine(
                  microPopover.highlight.textAnchor!.exactQuote,
                  microPopover.highlight.startPage,
                  microPopover.x,
                  microPopover.y + 12,
                );
                setMicroPopover(null);
              }}
              title="Define [D]"
            >
              <Sparkles size={12} />
            </button>
          )}
          <button
            type="button"
            className="rm-btn rm-btn--sm rm-btn--ghost"
            onClick={() => {
              const hl = microPopover.highlight;
              void sendToStudyBoard({
                kind: hl.kind === 'area_highlight' && hl.cropKey ? 'crop_card' : 'highlight_card',
                title: `${activeDoc.title} (p. ${hl.startPage})`,
                quote: hl.textAnchor?.exactQuote ?? '[Area Excerpt]',
                note: hl.noteMarkdown ?? undefined,
                colorPresetId: hl.colorPresetId,
                sourceDocId: hl.documentId,
                sourcePage: hl.startPage,
                sourceHighlightId: hl.id,
                cropKey: hl.cropKey ?? undefined,
              });
              setMicroPopover(null);
            }}
            title="Send to Study Board"
          >
            <Send size={12} />
          </button>
          <button
            type="button"
            className="rm-btn rm-btn--sm rm-btn--ghost"
            onClick={() => {
              void copyHighlightDeepLink(microPopover.highlight);
              setMicroPopover(null);
            }}
            title="Copy deep link"
          >
            <Maximize2 size={12} />
          </button>
          <button
            type="button"
            className="rm-btn rm-btn--sm rm-btn--ghost"
            style={{ color: 'var(--rm-danger)' }}
            onClick={() => {
              void deleteHighlightById(microPopover.highlight.id);
              setMicroPopover(null);
            }}
            title="Delete highlight"
          >
            <Trash2 size={12} />
          </button>
        </div>
        );
      })()}
    </div>
  );
};
