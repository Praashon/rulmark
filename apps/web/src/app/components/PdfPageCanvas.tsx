import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EDITORIAL_SWATCHES,
  getEditorialSwatch,
  type HighlightRecord,
  type NormalizedRect,
} from '@rulmark/shared';
import { PageInkLayer } from '../board/PageInkLayer.js';
import { pdfEngine, type PdfSearchMatch } from '../engine/pdfEngine.js';
import { rectsIntersect } from '../highlighting/geometry.js';
import {
  commitSelectionAsHighlight,
  extractSelectionFromDom,
  type ExtractedSelection,
} from '../highlighting/useZKeyMachine.js';
import { saveCropBlob } from '../storage/opfs.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

export interface PdfPageCanvasProps {
  docId: string;
  docFingerprint: string;
  docReady: boolean;
  pageNumber: number;
  width: number;
  height: number;
  scale: number;
  renderScale?: number;
  epoch: number;
  highlights: HighlightRecord[];
  searchMatches: PdfSearchMatch[];
  onDragStartPage: (pageNumber: number | null) => void;
  onHighlightClick: (highlight: HighlightRecord, clientX: number, clientY: number) => void;
}

function getHighlightFill(
  h: HighlightRecord,
  isDarkTheme: boolean,
  customSwatches: Array<{ id: string; hex: string }>,
): { fill: string; stroke: string } {
  if (h.customHex) {
    const alpha = Math.max(0.15, Math.min(0.85, h.opacity));
    const r = Number.parseInt(h.customHex.slice(1, 3), 16) || 212;
    const g = Number.parseInt(h.customHex.slice(3, 5), 16) || 148;
    const b = Number.parseInt(h.customHex.slice(5, 7), 16) || 30;
    return {
      fill: `rgba(${r}, ${g}, ${b}, ${alpha})`,
      stroke: h.customHex,
    };
  }
  const preset = getEditorialSwatch(h.colorPresetId ?? 'amber');
  const customMatch = customSwatches.find((c) => c.id === h.colorPresetId);
  if (customMatch) {
    return { fill: customMatch.hex, stroke: customMatch.hex };
  }
  return {
    fill: isDarkTheme ? preset.darkRgba : preset.lightRgba,
    stroke: preset.dotHex,
  };
}

function createAreaId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `area-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  docId,
  docFingerprint,
  docReady,
  pageNumber,
  width,
  height,
  scale,
  renderScale,
  epoch,
  highlights,
  searchMatches,
  onDragStartPage,
  onHighlightClick,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);

  const zHoldActive = useWorkspaceStore((s) => s.zHoldActive);
  const zModeActive = useWorkspaceStore((s) => s.zModeActive);
  const zEraseActive = useWorkspaceStore((s) => s.zEraseActive);
  const zAreaActive = useWorkspaceStore((s) => s.zAreaActive);
  const activeSwatchId = useWorkspaceStore((s) => s.activeSwatchId);
  const activeCustomHex = useWorkspaceStore((s) => s.activeCustomHex);
  const peekOriginalColors = useWorkspaceStore((s) => s.peekOriginalColors);
  const focusedHighlightId = useWorkspaceStore((s) => s.focusedHighlightId);
  const setFocusedHighlight = useWorkspaceStore((s) => s.setFocusedHighlight);
  const inkTool = useWorkspaceStore((s) => s.inkTool);
  const lookupAndShowDefine = useWorkspaceStore((s) => s.lookupAndShowDefine);
  const commitHighlight = useWorkspaceStore((s) => s.commitHighlight);

  const settings = useSettingsStore((s) => s.settings);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const isDarkTheme = resolvedTheme === 'ink' || resolvedTheme === 'high_contrast';

  const isHighlightMode = zHoldActive || zModeActive || zEraseActive || zAreaActive;

  const [livePreviewRects, setLivePreviewRects] = useState<NormalizedRect[]>([]);
  const [peelTargetIds, setPeelTargetIds] = useState<Set<string>>(new Set());
  const [areaDraft, setAreaDraft] = useState<NormalizedRect | null>(null);
  const areaDraftRef = useRef<NormalizedRect | null>(null);
  const cleanupWindowDragRef = useRef<(() => void) | null>(null);
  const lastValidExtractedRef = useRef<ExtractedSelection | null>(null);
  const lastPointerClientRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pointerOutsideStageRef = useRef(false);
  const selectionRafRef = useRef<number | null>(null);

  const cancelSelectionRaf = () => {
    if (selectionRafRef.current !== null) {
      window.cancelAnimationFrame(selectionRafRef.current);
      selectionRafRef.current = null;
    }
  };

  const dragStateRef = useRef<{
    active: boolean;
    peelMode: boolean;
    areaMode: boolean;
    startX: number;
    startY: number;
    startClientX: number;
    startClientY: number;
    startItemIndex: number | null;
  }>({
    active: false,
    peelMode: false,
    areaMode: false,
    startX: 0,
    startY: 0,
    startClientX: 0,
    startClientY: 0,
    startItemIndex: null,
  });

  useEffect(() => {
    return () => {
      cancelSelectionRaf();
      cleanupWindowDragRef.current?.();
      cleanupWindowDragRef.current = null;
    };
  }, []);

  const targetRenderScale = renderScale ?? scale;
  const pageDimsRef = useRef({ width, height, scale });
  pageDimsRef.current = { width, height, scale };

  useEffect(() => {
    let cancelled = false;
    let t2Rendered = false;
    const canvas = canvasRef.current;
    const textLayerEl = textLayerRef.current;
    if (!canvas || !textLayerEl) return;

    const latest = pageDimsRef.current;
    const baseW = latest.width / Math.max(0.0001, latest.scale);
    const baseH = latest.height / Math.max(0.0001, latest.scale);
    const renderW = baseW * targetRenderScale;
    const renderH = baseH * targetRenderScale;

    const dpr = Math.min(
      typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1,
      settings.libraryPerformance.textLayerMaxScale,
    );
    canvas.width = Math.max(1, Math.round(renderW * dpr));
    canvas.height = Math.max(1, Math.round(renderH * dpr));
    canvas.style.width = '100%';
    canvas.style.height = '100%';

    const syncSnap = pdfEngine.getCachedSnapshotSync(docId, pageNumber);
    if (syncSnap) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(syncSnap, 0, 0, canvas.width, canvas.height);
      }
    } else {
      void pdfEngine.getSnapshotBitmap(docId, pageNumber).then((snap) => {
        if (cancelled || t2Rendered || !snap || !canvasRef.current) return;
        const ctx = canvasRef.current.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
          ctx.drawImage(snap, 0, 0, canvasRef.current.width, canvasRef.current.height);
        }
      });
    }

    if (!docReady) {
      return () => {
        cancelled = true;
      };
    }

    void (async () => {
      try {
        const viewport = await pdfEngine.renderPageToCanvas(
          docId,
          pageNumber,
          targetRenderScale,
          canvas,
          epoch,
          { maxDpr: settings.libraryPerformance.textLayerMaxScale },
        );
        if (cancelled || !viewport || !textLayerRef.current) return;
        t2Rendered = true;

        await pdfEngine.renderTextLayer(
          docId,
          pageNumber,
          viewport,
          textLayerRef.current,
          epoch,
        );
      } catch {
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    docId,
    docReady,
    pageNumber,
    targetRenderScale,
    epoch,
    settings.libraryPerformance.textLayerMaxScale,
  ]);

  const isSelectionWrappedBackwards = (
    extracted: ExtractedSelection,
    startItemIdx: number | null,
    startYNorm: number,
    _startClientX: number,
    startClientY: number,
    _clientX: number,
    clientY: number,
  ): boolean => {
    const firstRect = extracted.pageSegments.find((s) => s.pageNumber === pageNumber)?.rects[0];
    if (!firstRect) {
      return false;
    }
    return (
      extracted.textAnchor.startItemIndex === 0 &&
      startItemIdx !== null &&
      startItemIdx > 3 &&
      firstRect.y < startYNorm - 0.14 &&
      clientY >= startClientY - 10
    );
  };

  useEffect(() => {
    const runSelectionUpdate = () => {
      selectionRafRef.current = null;
      if (!dragStateRef.current.active || dragStateRef.current.areaMode) {
        return;
      }
      const ws = useWorkspaceStore.getState();
      if (!(ws.zHoldActive || ws.zModeActive || ws.zEraseActive)) {
        setLivePreviewRects([]);
        setPeelTargetIds(new Set());
        return;
      }
      const extracted = extractSelectionFromDom(window.getSelection());
      if (!extracted) {
        if (!pointerOutsideStageRef.current && !lastValidExtractedRef.current) {
          setLivePreviewRects([]);
          setPeelTargetIds(new Set());
        }
        return;
      }

      const { startItemIndex, startY, startClientX, startClientY } = dragStateRef.current;
      const { x: curX, y: curY } = lastPointerClientRef.current;
      if (
        isSelectionWrappedBackwards(
          extracted,
          startItemIndex,
          startY,
          startClientX,
          startClientY,
          curX,
          curY,
        )
      ) {
        return;
      }

      if (!pointerOutsideStageRef.current) {
        lastValidExtractedRef.current = extracted;
      }

      const seg = extracted.pageSegments.find((s) => s.pageNumber === pageNumber);
      const rects = seg?.rects ?? [];
      setLivePreviewRects(rects);

      if (dragStateRef.current.peelMode || ws.zEraseActive) {
        const hitIds = new Set<string>();
        for (const h of highlights) {
          const hSeg = h.pageSegments.find((s) => s.pageNumber === pageNumber);
          if (!hSeg) continue;
          if (rects.some((r) => hSeg.rects.some((hr) => rectsIntersect(r, hr)))) {
            hitIds.add(h.id);
          }
        }
        setPeelTargetIds(hitIds);
      } else {
        setPeelTargetIds(new Set());
      }
    };

    const handleSelectionChange = () => {
      if (!dragStateRef.current.active || dragStateRef.current.areaMode) {
        return;
      }
      if (selectionRafRef.current !== null) {
        return;
      }
      selectionRafRef.current = window.requestAnimationFrame(runSelectionUpdate);
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      cancelSelectionRaf();
    };
  }, [pageNumber, highlights]);

  const pageHighlights = useMemo(() => {
    return highlights.filter(
      (h) =>
        h.deletedAt === null &&
        h.pageSegments.some((seg) => seg.pageNumber === pageNumber),
    );
  }, [highlights, pageNumber]);

  const toNormalizedPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const box = stageRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) {
      return { x: 0, y: 0 };
    }
    return {
      x: Math.max(0, Math.min(1, (clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (clientY - box.top) / box.height)),
    };
  };

  const findHighlightAtPoint = (normX: number, normY: number): HighlightRecord | null => {
    const probe: NormalizedRect = {
      x: Math.max(0, normX - 0.002),
      y: Math.max(0, normY - 0.002),
      w: 0.004,
      h: 0.004,
    };
    for (let i = pageHighlights.length - 1; i >= 0; i -= 1) {
      const h = pageHighlights[i]!;
      const seg = h.pageSegments.find((s) => s.pageNumber === pageNumber);
      if (!seg) continue;
      if (seg.rects.some((r) => rectsIntersect(r, probe, 0))) {
        return h;
      }
    }
    return null;
  };

  const buildClampedInStageSelection = (
    clientX: number,
    clientY: number,
  ): ExtractedSelection | null => {
    const stageBox = stageRef.current?.getBoundingClientRect();
    const textLayer = textLayerRef.current;
    if (!stageBox || !textLayer) {
      return null;
    }

    const { startClientX, startClientY } = dragStateRef.current;
    const clampedEndX = Math.max(stageBox.left + 2, Math.min(stageBox.right - 2, clientX));
    const clampedEndY = Math.max(stageBox.top + 2, Math.min(stageBox.bottom - 2, clientY));

    const docAny = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const startCaret =
      typeof docAny.caretRangeFromPoint === 'function'
        ? docAny.caretRangeFromPoint(startClientX, startClientY)
        : null;

    let startNode: Node | null =
      startCaret && textLayer.contains(startCaret.startContainer)
        ? startCaret.startContainer
        : null;
    let startOffset = startCaret ? startCaret.startOffset : 0;

    if (!startNode) {
      const spans = Array.from(textLayer.querySelectorAll<HTMLElement>('span[data-item-idx]'));
      for (const span of spans) {
        const b = span.getBoundingClientRect();
        if (
          startClientY >= b.top - 6 &&
          startClientY <= b.bottom + 6 &&
          startClientX >= b.left - 8 &&
          startClientX <= b.right + 8 &&
          span.firstChild
        ) {
          startNode = span.firstChild;
          startOffset = 0;
          break;
        }
      }
    }

    if (!startNode) {
      return null;
    }

    let endNode: Node | null = null;
    let endOffset = 0;

    const bandTop = Math.min(startClientY, clampedEndY) - 6;
    const bandBottom = Math.max(startClientY, clampedEndY) + 6;
    const endCaret =
      typeof docAny.caretRangeFromPoint === 'function'
        ? docAny.caretRangeFromPoint(clampedEndX, clampedEndY)
        : null;
    if (
      endCaret &&
      textLayer.contains(endCaret.startContainer) &&
      endCaret.startContainer.nodeType === Node.TEXT_NODE
    ) {
      const parentSpan = endCaret.startContainer.parentElement?.closest<HTMLElement>('[data-item-idx]');
      const spanBox = parentSpan?.getBoundingClientRect();
      if (spanBox && spanBox.bottom >= bandTop && spanBox.top <= bandBottom) {
        endNode = endCaret.startContainer;
        endOffset = endCaret.startOffset;
      }
    }

    if (!endNode) {
      const spans = Array.from(textLayer.querySelectorAll<HTMLElement>('span[data-item-idx]'));
      let bestSpan: HTMLElement | null = null;
      let bestRight = -Infinity;
      for (const span of spans) {
        const b = span.getBoundingClientRect();
        if (b.width < 1 || b.height < 2) continue;
        if (b.bottom < bandTop || b.top > bandBottom) continue;
        if (b.left > clampedEndX + 4) continue;
        if (b.right >= bestRight) {
          bestRight = b.right;
          bestSpan = span;
        }
      }
      if (bestSpan && bestSpan.lastChild) {
        endNode = bestSpan.lastChild;
        endOffset = endNode.nodeType === Node.TEXT_NODE ? (endNode.nodeValue?.length ?? 0) : 0;
      }
    }

    if (!endNode) {
      return null;
    }

    const sel = window.getSelection();
    if (!sel) return null;
    const range = document.createRange();
    try {
      const cmp = startNode.compareDocumentPosition(endNode);
      const isReverse =
        startNode === endNode
          ? endOffset < startOffset
          : Boolean(cmp & Node.DOCUMENT_POSITION_PRECEDING);
      if (isReverse) {
        range.setStart(endNode, endOffset);
        range.setEnd(startNode, startOffset);
      } else {
        range.setStart(startNode, startOffset);
        range.setEnd(endNode, endOffset);
      }
      sel.removeAllRanges();
      sel.addRange(range);
      return extractSelectionFromDom(sel);
    } catch {
      return null;
    }
  };

  const finishDrag = async (clientX: number, clientY: number) => {
    cancelSelectionRaf();
    cleanupWindowDragRef.current?.();
    cleanupWindowDragRef.current = null;

    if (!dragStateRef.current.active) {
      return;
    }

    if (dragStateRef.current.areaMode) {
      const draft = areaDraftRef.current;
      dragStateRef.current.active = false;
      dragStateRef.current.areaMode = false;
      areaDraftRef.current = null;
      setAreaDraft(null);
      onDragStartPage(null);

      if (draft && draft.w > 0.01 && draft.h > 0.01) {
        const hlId = createAreaId();
        let cropKey: string | null = null;
        const canvas = canvasRef.current;
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          try {
            const cropCanvas = document.createElement('canvas');
            const sx = Math.floor(draft.x * canvas.width);
            const sy = Math.floor(draft.y * canvas.height);
            const sw = Math.max(1, Math.floor(draft.w * canvas.width));
            const sh = Math.max(1, Math.floor(draft.h * canvas.height));
            cropCanvas.width = sw;
            cropCanvas.height = sh;
            const ctx = cropCanvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
              const blob = await new Promise<Blob | null>((resolve) =>
                cropCanvas.toBlob((b) => resolve(b), 'image/webp', 0.85),
              );
              if (blob) {
                cropKey = await saveCropBlob(docId, hlId, blob);
              }
            }
          } catch {
          }
        }

        const ws = useWorkspaceStore.getState();
        const currentSettings = useSettingsStore.getState().settings;
        const now = new Date().toISOString();
        await commitHighlight({
          id: hlId,
          userId: null,
          documentId: docId,
          documentFingerprint: docFingerprint,
          kind: 'area_highlight',
          startPage: pageNumber,
          endPage: pageNumber,
          pageSegments: [{ pageNumber, rects: [draft] }],
          textAnchor: null,
          colorPresetId: ws.activeCustomHex ? null : ws.activeSwatchId,
          customHex: ws.activeCustomHex,
          opacity: currentSettings.highlighting.defaultOpacity,
          blendMode: currentSettings.highlighting.blendMode,
          semanticLabel: 'Area Excerpt',
          noteMarkdown: null,
          cropKey,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          syncVersion: 0,
        });
      }
      return;
    }

    const wasPeel = dragStateRef.current.peelMode;
    const startItemIdx = dragStateRef.current.startItemIndex;
    const startYNorm = dragStateRef.current.startY;
    const startClientX = dragStateRef.current.startClientX;
    const startClientY = dragStateRef.current.startClientY;
    const savedValid = lastValidExtractedRef.current;

    dragStateRef.current.active = false;
    dragStateRef.current.peelMode = false;
    pointerOutsideStageRef.current = false;
    lastValidExtractedRef.current = null;
    setLivePreviewRects([]);
    setPeelTargetIds(new Set());
    onDragStartPage(null);

    const stageBox = stageRef.current?.getBoundingClientRect();
    const endedOutsideStage = Boolean(
      stageBox &&
        (clientX < stageBox.left ||
          clientX > stageBox.right ||
          clientY < stageBox.top ||
          clientY > stageBox.bottom),
    );

    const sel = window.getSelection();
    let extracted = extractSelectionFromDom(sel);

    const isBrokenWrap = extracted
      ? isSelectionWrappedBackwards(
          extracted,
          startItemIdx,
          startYNorm,
          startClientX,
          startClientY,
          clientX,
          clientY,
        )
      : endedOutsideStage;

    if (isBrokenWrap) {
      extracted = savedValid ?? buildClampedInStageSelection(clientX, clientY);
    }

    const ws = useWorkspaceStore.getState();
    if (extracted) {
      await commitSelectionAsHighlight(extracted, { isErase: wasPeel || ws.zEraseActive });
      sel?.removeAllRanges();
      return;
    }

    if (wasPeel || ws.zEraseActive) {
      const pt = toNormalizedPoint(clientX, clientY);
      const hit = findHighlightAtPoint(pt.x, pt.y);
      if (hit) {
        await ws.eraseHighlightRange({
          startPage: pageNumber,
          endPage: pageNumber,
          textAnchor: hit.textAnchor,
          pageSegments: [
            {
              pageNumber,
              rects: [{ x: pt.x - 0.01, y: pt.y - 0.01, w: 0.02, h: 0.02 }],
            },
          ],
        });
      }
    }
  };

  const attachWindowDragListeners = () => {
    cleanupWindowDragRef.current?.();

    const onWindowPointerMove = (ev: PointerEvent) => {
      if (!dragStateRef.current.active) {
        return;
      }
      if (dragStateRef.current.areaMode) {
        const pt = toNormalizedPoint(ev.clientX, ev.clientY);
        const x = Math.min(dragStateRef.current.startX, pt.x);
        const y = Math.min(dragStateRef.current.startY, pt.y);
        const w = Math.abs(pt.x - dragStateRef.current.startX);
        const h = Math.abs(pt.y - dragStateRef.current.startY);
        const nextDraft = { x, y, w, h };
        areaDraftRef.current = nextDraft;
        setAreaDraft(nextDraft);
        return;
      }

      lastPointerClientRef.current = { x: ev.clientX, y: ev.clientY };
      const stageBox = stageRef.current?.getBoundingClientRect();
      const inside = Boolean(
        stageBox &&
          ev.clientX >= stageBox.left &&
          ev.clientX <= stageBox.right &&
          ev.clientY >= stageBox.top &&
          ev.clientY <= stageBox.bottom,
      );
      pointerOutsideStageRef.current = !inside;
    };

    const onWindowPointerUp = (ev: PointerEvent) => {
      void finishDrag(ev.clientX, ev.clientY);
    };

    const cleanup = () => {
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
      window.removeEventListener('pointermove', onWindowPointerMove);
    };

    cleanupWindowDragRef.current = cleanup;
    window.addEventListener('pointerup', onWindowPointerUp, { once: true });
    window.addEventListener('pointercancel', onWindowPointerUp, { once: true });
    window.addEventListener('pointermove', onWindowPointerMove);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (!isHighlightMode && inkTool !== 'none')) return;

    const pt = toNormalizedPoint(e.clientX, e.clientY);
    const existingHit = findHighlightAtPoint(pt.x, pt.y);
    const targetSpan =
      e.target instanceof Element ? e.target.closest<HTMLElement>('[data-item-idx]') : null;
    const startItemIndex = targetSpan
      ? Number.parseInt(targetSpan.dataset.itemIdx ?? '0', 10)
      : null;

    if (zAreaActive && isHighlightMode) {
      e.preventDefault();
      setFocusedHighlight(null);
      onDragStartPage(pageNumber);
      dragStateRef.current = {
        active: true,
        peelMode: false,
        areaMode: true,
        startX: pt.x,
        startY: pt.y,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startItemIndex,
      };
      const initialDraft = { x: pt.x, y: pt.y, w: 0, h: 0 };
      areaDraftRef.current = initialDraft;
      setAreaDraft(initialDraft);
      attachWindowDragListeners();
      return;
    }

    if (isHighlightMode) {
      setFocusedHighlight(null);
      onDragStartPage(pageNumber);
      const shouldPeel =
        zEraseActive ||
        settings.highlighting.zKeyMode === 'erase' ||
        Boolean(existingHit && settings.highlighting.eraseGesture !== 'click');

      pointerOutsideStageRef.current = false;
      lastValidExtractedRef.current = null;
      lastPointerClientRef.current = { x: e.clientX, y: e.clientY };
      dragStateRef.current = {
        active: true,
        peelMode: shouldPeel,
        areaMode: false,
        startX: pt.x,
        startY: pt.y,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startItemIndex,
      };
      attachWindowDragListeners();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current.active) {
      return;
    }

    if (!isHighlightMode && inkTool !== 'none') {
      return;
    }

    const sel = window.getSelection();
    const selectedText = sel?.toString().trim() ?? '';
    if (selectedText && sel && sel.rangeCount > 0) {
      if (settings.highlighting.instantDefineEnabled && selectedText.split(/\s+/).length <= 4) {
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        void lookupAndShowDefine(
          selectedText,
          pageNumber,
          rect.left + rect.width / 2,
          rect.bottom + 8,
        );
      }
      return;
    }

    const pt = toNormalizedPoint(e.clientX, e.clientY);
    const hit = findHighlightAtPoint(pt.x, pt.y);
    if (hit) {
      setFocusedHighlight(hit.id);
      onHighlightClick(hit, e.clientX, e.clientY);
    } else {
      setFocusedHighlight(null);
    }
  };

  const svgWidth = Math.max(1, width);
  const svgHeight = Math.max(1, height);

  const activePreviewSwatch = activeCustomHex
    ? activeCustomHex
    : isDarkTheme
      ? getEditorialSwatch(activeSwatchId).darkRgba
      : getEditorialSwatch(activeSwatchId).lightRgba;

  return (
    <div
      ref={stageRef}
      className="rm-page-stage"
      data-page-number={pageNumber}
      style={{ width, height }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      <div
        className="rm-pdf-canvas-wrap"
        data-peek-original={peekOriginalColors ? 'true' : 'false'}
      >
        <canvas ref={canvasRef} className="rm-pdf-canvas" />
      </div>

      <svg
        className="rm-hl-svg"
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        aria-hidden="true"
      >
        {pageHighlights.map((hl) => {
          const seg = hl.pageSegments.find((s) => s.pageNumber === pageNumber);
          if (!seg) return null;
          const colors = getHighlightFill(
            hl,
            isDarkTheme,
            settings.highlighting.customSwatches,
          );
          const isPeeling = peelTargetIds.has(hl.id);
          const isFocused = focusedHighlightId === hl.id;
          const firstRect = seg.rects[0];
          const hasNote = Boolean(hl.noteMarkdown && hl.noteMarkdown.trim().length > 0);

          return (
            <g key={hl.id}>
              {seg.rects.map((r, rIdx) => (
                <rect
                  key={`${hl.id}-${rIdx}`}
                  className={`rm-hl-rect ${isPeeling ? 'rm-hl-rect--peeling' : ''}`}
                  x={r.x * svgWidth}
                  y={r.y * svgHeight}
                  width={r.w * svgWidth}
                  height={r.h * svgHeight}
                  rx={3}
                  fill={colors.fill}
                  stroke={
                    isFocused || hl.kind === 'area_highlight'
                      ? colors.stroke
                      : 'none'
                  }
                  strokeWidth={isFocused ? 1.25 : hl.kind === 'area_highlight' ? 1.8 : 0}
                  strokeOpacity={isFocused ? 0.65 : 1}
                />
              ))}
              {hasNote && firstRect && (
                <rect
                  className="rm-note-tick"
                  x={Math.min(svgWidth - 4, (firstRect.x + firstRect.w) * svgWidth + 3)}
                  y={firstRect.y * svgHeight}
                  width={3}
                  height={Math.max(8, firstRect.h * svgHeight)}
                  rx={1.5}
                  fill={colors.stroke}
                />
              )}
            </g>
          );
        })}

        {livePreviewRects.map((r, idx) => (
          <rect
            key={`preview-${idx}`}
            x={r.x * svgWidth}
            y={r.y * svgHeight}
            width={r.w * svgWidth}
            height={r.h * svgHeight}
            rx={3}
            fill={zEraseActive ? 'rgba(184, 61, 53, 0.25)' : activePreviewSwatch}
            stroke={zEraseActive ? '#b83d35' : EDITORIAL_SWATCHES.find((s) => s.id === activeSwatchId)?.dotHex}
            strokeWidth={1.2}
          />
        ))}

        {areaDraft && (
          <rect
            x={areaDraft.x * svgWidth}
            y={areaDraft.y * svgHeight}
            width={areaDraft.w * svgWidth}
            height={areaDraft.h * svgHeight}
            rx={3}
            fill={activePreviewSwatch}
            stroke="var(--rm-accent)"
            strokeWidth={2}
            strokeDasharray="6 4"
          />
        )}

        {searchMatches.map((m) => (
          <rect
            key={`search-${m.pageNumber}-${m.matchIndex}`}
            x={Math.round(svgWidth * 0.04)}
            y={((m.startItemIndex % 35) / 35) * (svgHeight * 0.9) + svgHeight * 0.04}
            width={16}
            height={10}
            rx={2}
            fill="rgba(36, 86, 214, 0.45)"
          />
        ))}
      </svg>

      <div
        ref={textLayerRef}
        className="textLayer"
        style={{
          pointerEvents: (!isHighlightMode && inkTool !== 'none') || zAreaActive ? 'none' : 'auto',
        }}
      />

      <PageInkLayer
        docId={docId}
        docFingerprint={docFingerprint}
        pageNumber={pageNumber}
        width={width}
        height={height}
      />

      {settings.reading.showPageNumbers && (
        <div className="rm-page-number-badge">p. {pageNumber}</div>
      )}
    </div>
  );
};
