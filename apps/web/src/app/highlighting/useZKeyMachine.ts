import { useEffect } from 'react';
import {
  EDITORIAL_SWATCHES,
  type HighlightRecord,
  type NormalizedRect,
  type PageSegment,
  type SwatchId,
  type TextAnchor,
} from '@rulmark/shared';
import { mergeLineRects, type EraseRangeInput } from './geometry.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

export interface ExtractedSelection {
  startPage: number;
  endPage: number;
  pageSegments: PageSegment[];
  textAnchor: TextAnchor;
  anchorX: number;
  anchorY: number;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[contenteditable="true"]'));
}

function createHighlightId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function findItemSpan(node: Node): HTMLElement | null {
  let curr: Node | null = node;
  while (curr) {
    if (curr instanceof HTMLElement && curr.dataset.itemIdx !== undefined) {
      return curr;
    }
    curr = curr.parentNode;
  }
  return null;
}

function findPageStage(node: Node): HTMLElement | null {
  let curr: Node | null = node;
  while (curr) {
    if (curr instanceof HTMLElement && curr.dataset.pageNumber !== undefined) {
      return curr;
    }
    curr = curr.parentNode;
  }
  return null;
}

export function extractSelectionFromDom(selection: Selection | null): ExtractedSelection | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null;
  }

  const range = selection.getRangeAt(0);
  const startStage = findPageStage(range.startContainer);
  const endStage = findPageStage(range.endContainer);
  if (!startStage || !endStage) {
    return null;
  }

  const startPage = Number.parseInt(startStage.dataset.pageNumber ?? '0', 10);
  const endPage = Number.parseInt(endStage.dataset.pageNumber ?? '0', 10);
  if (!startPage || !endPage) {
    return null;
  }

  const minPage = Math.min(startPage, endPage);
  const maxPage = Math.max(startPage, endPage);

  const pageRectsMap = new Map<number, NormalizedRect[]>();
  const stages = Array.from(document.querySelectorAll<HTMLElement>('.rm-page-stage[data-page-number]'));

  const anchors: {
    first: { itemIndex: number; charOffset: number } | null;
    last: { itemIndex: number; charOffset: number } | null;
  } = { first: null, last: null };
  const padY = 1.5;
  const subRange = document.createRange();

  for (const stage of stages) {
    const pageNum = Number.parseInt(stage.dataset.pageNumber ?? '0', 10);
    if (pageNum < minPage || pageNum > maxPage) {
      continue;
    }
    const stageBox = stage.getBoundingClientRect();
    if (stageBox.width <= 0 || stageBox.height <= 0) {
      continue;
    }

    const textLayer = stage.querySelector<HTMLElement>('.textLayer');
    const walkRoot: Node = textLayer ?? stage;
    const list: NormalizedRect[] = [];

    const processTextNode = (textNode: Text): boolean => {
      const parentEl = textNode.parentElement;
      if (
        !parentEl ||
        (textLayer ? !textLayer.contains(parentEl) : !parentEl.closest('.textLayer'))
      ) {
        return false;
      }

      let intersects = false;
      try {
        intersects = range.intersectsNode(textNode);
      } catch {
        intersects = false;
      }
      if (!intersects) {
        return false;
      }

      const nodeLen = textNode.nodeValue?.length ?? textNode.length ?? 0;
      const rawStart = textNode === range.startContainer ? range.startOffset : 0;
      const rawEnd = textNode === range.endContainer ? range.endOffset : nodeLen;
      const s = Math.max(0, Math.min(nodeLen, rawStart));
      const e = Math.max(0, Math.min(nodeLen, rawEnd));
      if (s >= e) {
        return true;
      }

      const itemSpan = parentEl.closest<HTMLElement>('[data-item-idx]');
      if (itemSpan) {
        const parsedIdx = Number.parseInt(itemSpan.dataset.itemIdx ?? '0', 10);
        const itemIndex = Number.isFinite(parsedIdx) ? Math.max(0, parsedIdx) : 0;
        if (!anchors.first) {
          anchors.first = { itemIndex, charOffset: s };
        }
        anchors.last = { itemIndex, charOffset: e };
      }

      subRange.setStart(textNode, s);
      subRange.setEnd(textNode, e);
      const clientRects = subRange.getClientRects();

      for (let i = 0; i < clientRects.length; i += 1) {
        const r = clientRects[i]!;
        if (r.width < 1 || r.height < 2) {
          continue;
        }
        const interLeft = Math.max(stageBox.left, r.left);
        const interTop = Math.max(stageBox.top, r.top - padY);
        const interRight = Math.min(stageBox.right, r.right);
        const interBottom = Math.min(stageBox.bottom, r.bottom + padY);
        if (interRight <= interLeft || interBottom <= interTop) {
          continue;
        }
        list.push({
          x: Math.max(0, Math.min(1, (interLeft - stageBox.left) / stageBox.width)),
          y: Math.max(0, Math.min(1, (interTop - stageBox.top) / stageBox.height)),
          w: Math.max(0.001, Math.min(1, (interRight - interLeft) / stageBox.width)),
          h: Math.max(0.001, Math.min(1, (interBottom - interTop) / stageBox.height)),
        });
      }

      return true;
    };

    const common = range.commonAncestorContainer;
    if (startPage === endPage && common.nodeType === Node.TEXT_NODE) {
      if (walkRoot.contains(common)) {
        processTextNode(common as Text);
      }
    } else {
      const scopedRoot =
        startPage === endPage && (walkRoot === common || walkRoot.contains(common))
          ? common
          : walkRoot;
      const walker = document.createTreeWalker(scopedRoot, NodeFilter.SHOW_TEXT);

      let currentNode: Node | null = null;
      if (pageNum === startPage && scopedRoot.contains(range.startContainer)) {
        if (range.startContainer.nodeType === Node.TEXT_NODE) {
          walker.currentNode = range.startContainer;
          currentNode = range.startContainer;
        } else if (
          range.startContainer.nodeType === Node.ELEMENT_NODE &&
          range.startOffset < range.startContainer.childNodes.length
        ) {
          const startChild = range.startContainer.childNodes[range.startOffset]!;
          walker.currentNode = startChild;
          currentNode = startChild.nodeType === Node.TEXT_NODE ? startChild : walker.nextNode();
        } else {
          currentNode = walker.nextNode();
        }
      } else {
        currentNode = walker.nextNode();
      }

      let sawIntersect = false;
      while (currentNode) {
        const textNode = currentNode as Text;
        currentNode = walker.nextNode();
        const intersected = processTextNode(textNode);
        if (intersected) {
          sawIntersect = true;
        } else if (sawIntersect) {
          break;
        }
        if (textNode === range.endContainer) {
          break;
        }
      }
    }

    const merged = mergeLineRects(list);
    if (merged.length > 0) {
      pageRectsMap.set(pageNum, merged);
    }
  }

  const pageSegments: PageSegment[] = Array.from(pageRectsMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([pageNumber, rects]) => ({ pageNumber, rects }));

  if (pageSegments.length === 0) {
    return null;
  }

  const fallbackStartSpan = findItemSpan(range.startContainer);
  const fallbackEndSpan = findItemSpan(range.endContainer);
  const fallbackStartIdx = fallbackStartSpan
    ? Number.parseInt(fallbackStartSpan.dataset.itemIdx ?? '0', 10)
    : 0;
  const fallbackEndIdx = fallbackEndSpan
    ? Number.parseInt(fallbackEndSpan.dataset.itemIdx ?? '0', 10)
    : fallbackStartIdx;

  const startItemIndex = anchors.first ? anchors.first.itemIndex : Math.max(0, fallbackStartIdx);
  const startCharOffset = anchors.first ? anchors.first.charOffset : Math.max(0, range.startOffset);
  const endItemIndex = anchors.last ? anchors.last.itemIndex : Math.max(0, fallbackEndIdx);
  const endCharOffset = anchors.last ? anchors.last.charOffset : Math.max(0, range.endOffset);

  const exactQuote = selection.toString().replace(/\s+/g, ' ').trim();
  if (!exactQuote) {
    return null;
  }

  const bounding = range.getBoundingClientRect();

  const textAnchor: TextAnchor = {
    exactQuote,
    prefix: '',
    suffix: '',
    startPage: pageSegments[0]!.pageNumber,
    endPage: pageSegments[pageSegments.length - 1]!.pageNumber,
    startItemIndex,
    startCharOffset,
    endItemIndex,
    endCharOffset,
  };

  return {
    startPage: textAnchor.startPage,
    endPage: textAnchor.endPage,
    pageSegments,
    textAnchor,
    anchorX: bounding.left + bounding.width / 2,
    anchorY: bounding.bottom + 8,
  };
}

export async function commitSelectionAsHighlight(
  extracted: ExtractedSelection,
  options?: { isErase?: boolean; colorPresetId?: SwatchId; customHex?: string | null },
): Promise<HighlightRecord | null> {
  const ws = useWorkspaceStore.getState();
  const settings = useSettingsStore.getState().settings;
  const doc = ws.activeDoc;
  if (!doc) {
    return null;
  }

  if (options?.isErase) {
    const eraseRange: EraseRangeInput = {
      startPage: extracted.startPage,
      endPage: extracted.endPage,
      textAnchor: extracted.textAnchor,
      pageSegments: extracted.pageSegments,
    };
    await ws.eraseHighlightRange(eraseRange);
    return null;
  }

  const customHex =
    options?.customHex !== undefined ? options.customHex : ws.activeCustomHex;
  const colorPresetId =
    options?.colorPresetId ?? (customHex ? null : ws.activeSwatchId);

  const timestamp = new Date().toISOString();
  const record: HighlightRecord = {
    id: createHighlightId(),
    userId: null,
    documentId: doc.id,
    documentFingerprint: doc.contentFingerprint,
    kind: 'text_highlight',
    startPage: extracted.startPage,
    endPage: extracted.endPage,
    pageSegments: extracted.pageSegments,
    textAnchor: extracted.textAnchor,
    colorPresetId,
    customHex,
    opacity: settings.highlighting.defaultOpacity,
    blendMode: settings.highlighting.blendMode,
    semanticLabel: null,
    noteMarkdown: null,
    cropKey: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: null,
    syncVersion: 0,
  };

  const saved = await ws.commitHighlight(record);

  if (
    settings.highlighting.instantDefineEnabled &&
    settings.highlighting.defineAutoTriggerOnHighlight &&
    extracted.textAnchor.exactQuote.length > 0
  ) {
    void ws.lookupAndShowDefine(
      extracted.textAnchor.exactQuote,
      extracted.startPage,
      extracted.anchorX,
      extracted.anchorY,
    );
  }

  return saved;
}

export function matchesBinding(
  e: {
    key: string;
    code?: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
  },
  binding: string,
): boolean {
  if (!binding) return false;
  const parts = binding.split('+');
  const keyPart = parts[parts.length - 1] ?? '';
  const needsMod = parts.includes('Mod');
  const needsShift = parts.includes('Shift');
  const needsAlt = parts.includes('Alt');

  const hasMod = e.ctrlKey || e.metaKey;
  if (needsMod !== hasMod) return false;
  if (needsShift !== e.shiftKey) return false;
  if (needsAlt !== e.altKey) return false;

  if (e.code && e.code === keyPart) return true;
  if (keyPart === 'Equal' && (e.key === '=' || e.key === '+')) return true;
  if (keyPart === 'Minus' && (e.key === '-' || e.key === '_')) return true;
  if (keyPart === 'Slash' && e.key === '/') return true;
  if (keyPart === 'Space' && (e.key === ' ' || e.code === 'Space')) return true;
  const normalized = keyPart.replace(/^Key/, '').replace(/^Digit/, '').toUpperCase();
  return e.key.toUpperCase() === normalized;
}

export interface UseZKeyMachineOptions {
  onFocusHighlightNote?: (highlightId: string) => void;
  onFocusSearchInput?: () => void;
}

export function useZKeyMachine(options: UseZKeyMachineOptions = {}): void {
  useEffect(() => {
    const clearHeldStates = () => {
      const ws = useWorkspaceStore.getState();
      if (ws.zHoldActive || ws.zEraseActive || ws.peekOriginalColors || ws.zAreaActive) {
        ws.setZState({
          zHoldActive: false,
          zEraseActive: false,
          zAreaActive: false,
          peekOriginalColors: false,
        });
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const settings = useSettingsStore.getState().settings;
      const ws = useWorkspaceStore.getState();
      const kb = settings.shortcuts.keybindings;
      const boardOwnsKeys =
        ws.view === 'reader' &&
        (ws.boardMode === 'full' || (ws.boardMode === 'split' && ws.activePane === 'board'));

      if (e.key === 'Control' || e.key === 'Meta') {
        if (ws.zHoldActive || ws.zModeActive || ws.zEraseActive) {
          ws.setZState({
            zHoldActive: false,
            zModeActive: false,
            zEraseActive: false,
            zAreaActive: false,
          });
        }
        return;
      }

      if (matchesBinding(e, kb.commandPalette)) {
        const hasMod = e.ctrlKey || e.metaKey || e.altKey;
        if (hasMod || !isEditableTarget(e.target)) {
          e.preventDefault();
          ws.setCommandPaletteOpen(!ws.commandPaletteOpen);
          return;
        }
      }

      if (ws.view === 'reader' && !boardOwnsKeys && matchesBinding(e, kb.search)) {
        const hasMod = e.ctrlKey || e.metaKey || e.altKey;
        if (hasMod || !isEditableTarget(e.target)) {
          e.preventDefault();
          ws.setDocSearchOpen(true);
          options.onFocusSearchInput?.();
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const lowerKey = e.key.toLowerCase();
        if (ws.zHoldActive || ws.zModeActive) {
          ws.setZState({ zHoldActive: false, zModeActive: false, zEraseActive: false });
        }

        if (lowerKey === 'z' && !isEditableTarget(e.target) && !boardOwnsKeys) {
          e.preventDefault();
          if (ws.view === 'reader' && ws.activeDocId) {
            const pageKey = `${ws.activeDocId}_p${ws.activePage}`;
            const pageHist = ws.inkHistoryByPage[pageKey];
            const isRedo = e.shiftKey;
            const hasInkHistoryForAction = isRedo
              ? (pageHist?.future.length ?? 0) > 0
              : (pageHist?.past.length ?? 0) > 0;
            if (ws.inkTool !== 'none' || (ws.lastEditDomain === 'ink' && hasInkHistoryForAction)) {
              if (isRedo) {
                void ws.redoInk(pageKey);
              } else {
                void ws.undoInk(pageKey);
              }
              return;
            }
          }
          if (e.shiftKey) {
            void ws.redoHighlights();
          } else {
            void ws.undoHighlights();
          }
          return;
        }
        if (lowerKey === 'y' && !isEditableTarget(e.target) && !boardOwnsKeys) {
          e.preventDefault();
          if (ws.view === 'reader' && ws.activeDocId) {
            const pageKey = `${ws.activeDocId}_p${ws.activePage}`;
            const pageHist = ws.inkHistoryByPage[pageKey];
            const hasInkFuture = (pageHist?.future.length ?? 0) > 0;
            if (ws.inkTool !== 'none' || (ws.lastEditDomain === 'ink' && hasInkFuture)) {
              void ws.redoInk(pageKey);
              return;
            }
          }
          void ws.redoHighlights();
          return;
        }
        if (ws.view === 'reader' && !boardOwnsKeys) {
          const baseScale = ws.zoomMode === 'custom' ? ws.zoomScale : ws.measuredZoomScale;
          if (e.key === '=' || e.key === '+') {
            e.preventDefault();
            ws.setZoom('custom', baseScale + 0.15);
            return;
          }
          if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            ws.setZoom('custom', baseScale - 0.15);
            return;
          }
          if (e.key === '0') {
            e.preventDefault();
            ws.setZoom('fit-width', 1.0);
            return;
          }
        }
        if (e.key === 'Tab') {
          e.preventDefault();
          ws.cycleMruTab();
          return;
        }
        if (/^[1-9]$/.test(e.key)) {
          e.preventDefault();
          ws.activateTabByIndex(Number.parseInt(e.key, 10) - 1);
          return;
        }
        return;
      }

      if (isEditableTarget(e.target)) {
        return;
      }

      if (e.key === 'Escape') {
        if (ws.commandPaletteOpen) {
          ws.setCommandPaletteOpen(false);
          return;
        }
        if (ws.settingsOpen) {
          ws.setSettingsOpen(false);
          return;
        }
        if (ws.shortcutsOpen) {
          ws.setShortcutsOpen(false);
          return;
        }
        const sel = window.getSelection();
        const hasSelection = Boolean(sel && !sel.isCollapsed);
        const hadTransient =
          Boolean(ws.definePopover) || Boolean(ws.focusedHighlightId) || hasSelection;
        if (ws.definePopover) {
          ws.closeDefinePopover();
        }
        if (ws.focusedHighlightId) {
          ws.setFocusedHighlight(null);
        }
        sel?.removeAllRanges();
        window.dispatchEvent(new CustomEvent('rulmark:dismiss-popovers'));
        if (hadTransient) {
          return;
        }
        if (ws.docSearchOpen) {
          ws.setDocSearchOpen(false);
          return;
        }
        if (ws.zModeActive || ws.zHoldActive || ws.zEraseActive || ws.zAreaActive) {
          ws.setZState({
            zModeActive: false,
            zHoldActive: false,
            zEraseActive: false,
            zAreaActive: false,
          });
          return;
        }
        if (ws.inkTool !== 'none') {
          ws.setInkTool('none');
          return;
        }
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        ws.setShortcutsOpen(!ws.shortcutsOpen);
        return;
      }

      if (!settings.shortcuts.enabled) {
        return;
      }

      if (boardOwnsKeys) {
        if (ws.view === 'reader' && matchesBinding(e, kb.openBoard)) {
          e.preventDefault();
          ws.setBoardMode(ws.boardMode === 'closed' ? 'split' : 'closed');
        }
        return;
      }

      const highlightBaseKey = kb.highlight.split('+').pop()?.replace(/^Key/, '').toUpperCase() ?? 'Z';
      const isHighlightKey =
        e.code === kb.highlight || e.key.toUpperCase() === highlightBaseKey;

      if (isHighlightKey) {
        if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          ws.setZState({ zEraseActive: true, zHoldActive: true, zAreaActive: false });
          return;
        }
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          ws.setZState({ zAreaActive: true, zHoldActive: true });
          return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.repeat) {
          e.preventDefault();

          if (settings.highlighting.tapZOnSelection && ws.view === 'reader') {
            const sel = window.getSelection();
            const extracted = extractSelectionFromDom(sel);
            if (extracted) {
              const isErase = settings.highlighting.zKeyMode === 'erase';
              void commitSelectionAsHighlight(extracted, { isErase }).then(() => {
                sel?.removeAllRanges();
              });
              return;
            }
          }

          if (settings.highlighting.zKeyMode === 'toggle') {
            const nextMode = !ws.zModeActive;
            if (nextMode && ws.inkTool !== 'none') {
              ws.setInkTool('none');
            }
            ws.setZState({
              zModeActive: nextMode,
              zEraseActive: false,
              zAreaActive: false,
            });
          } else if (settings.highlighting.zKeyMode === 'erase') {
            ws.setZState({
              zHoldActive: true,
              zEraseActive: true,
              zAreaActive: false,
            });
          } else {
            ws.setZState({
              zHoldActive: true,
              zEraseActive: false,
              zAreaActive: false,
            });
          }
          return;
        }
      }

      if (ws.commandPaletteOpen || ws.settingsOpen || ws.shortcutsOpen) {
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[1-6]$/.test(e.key)) {
        const idx = Number.parseInt(e.key, 10) - 1;
        const swatch = EDITORIAL_SWATCHES[idx];
        if (swatch) {
          ws.setActiveSwatch(swatch.id, null);
        }
        return;
      }

      if (ws.view !== 'reader') {
        return;
      }

      if (matchesBinding(e, kb.toggleInk)) {
        e.preventDefault();
        const enteringInk = ws.inkTool === 'none';
        if (enteringInk) {
          ws.setZState({
            zModeActive: false,
            zHoldActive: false,
            zEraseActive: false,
            zAreaActive: false,
          });
        }
        ws.setInkTool(enteringInk ? 'freehand' : 'none');
        return;
      }

      if (ws.inkTool !== 'none') {
        if (matchesBinding(e, kb.drawFreehand)) {
          e.preventDefault();
          ws.setInkTool('freehand');
          return;
        }
        if (matchesBinding(e, kb.drawArrow)) {
          e.preventDefault();
          ws.setInkTool('arrow');
          return;
        }
        if (matchesBinding(e, kb.drawLine)) {
          e.preventDefault();
          ws.setInkTool('line');
          return;
        }
        if (matchesBinding(e, kb.drawRect)) {
          e.preventDefault();
          ws.setInkTool('rect');
          return;
        }
        if (matchesBinding(e, kb.drawEllipse)) {
          e.preventDefault();
          ws.setInkTool('ellipse');
          return;
        }
        if (matchesBinding(e, kb.drawText)) {
          e.preventDefault();
          ws.setInkTool('text');
          return;
        }
        if (matchesBinding(e, kb.drawEraser)) {
          e.preventDefault();
          ws.setInkTool('eraser');
          return;
        }
      }

      if (matchesBinding(e, kb.note)) {
        const prompt = ws.recentHighlightNotePrompt;
        const targetId =
          prompt && Date.now() <= prompt.expiresAt
            ? prompt.highlightId
            : ws.focusedHighlightId;
        if (targetId) {
          e.preventDefault();
          ws.setEditingNoteHighlight(targetId);
          ws.setRightSidebar('annotations');
          ws.clearRecentNotePrompt();
          options.onFocusHighlightNote?.(targetId);
        }
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (ws.focusedHighlightId) {
          e.preventDefault();
          void ws.deleteHighlightById(ws.focusedHighlightId);
        }
        return;
      }

      if (matchesBinding(e, kb.erase)) {
        e.preventDefault();
        const nextErase = !ws.zEraseActive;
        if (nextErase && ws.inkTool !== 'none') {
          ws.setInkTool('none');
        }
        ws.setZState({ zEraseActive: nextErase, zAreaActive: false });
        return;
      }

      if (matchesBinding(e, kb.areaSelect)) {
        e.preventDefault();
        const nextArea = !ws.zAreaActive;
        if (nextArea && ws.inkTool !== 'none') {
          ws.setInkTool('none');
        }
        ws.setZState({ zAreaActive: nextArea, zEraseActive: false });
        return;
      }

      if (matchesBinding(e, kb.define)) {
        e.preventDefault();
        const sel = window.getSelection();
        const selectedText = sel?.toString().trim() ?? '';
        if (selectedText && sel && sel.rangeCount > 0) {
          const rect = sel.getRangeAt(0).getBoundingClientRect();
          void ws.lookupAndShowDefine(
            selectedText,
            ws.activePage,
            rect.left + rect.width / 2,
            rect.bottom + 8,
          );
        } else if (ws.focusedHighlightId) {
          const hl = ws.highlights.find((h) => h.id === ws.focusedHighlightId);
          if (hl?.textAnchor?.exactQuote) {
            void ws.lookupAndShowDefine(
              hl.textAnchor.exactQuote,
              hl.startPage,
              window.innerWidth / 2,
              140,
            );
          }
        } else {
          void useSettingsStore.getState().updateSettings((prev) => ({
            ...prev,
            highlighting: {
              ...prev.highlighting,
              instantDefineEnabled: !prev.highlighting.instantDefineEnabled,
            },
          }));
        }
        return;
      }

      if (matchesBinding(e, kb.peekColors)) {
        ws.setZState({ peekOriginalColors: true });
        return;
      }

      if (matchesBinding(e, kb.zenMode)) {
        e.preventDefault();
        ws.setViewMode(ws.viewMode === 'zen' ? 'continuous' : 'zen');
        return;
      }

      if (matchesBinding(e, kb.toc)) {
        e.preventDefault();
        ws.setLeftSidebar(ws.leftSidebar === 'toc' ? 'closed' : 'toc');
        return;
      }

      if (matchesBinding(e, kb.openBoard)) {
        e.preventDefault();
        ws.setBoardMode(ws.boardMode === 'closed' ? 'split' : 'closed');
        return;
      }

      if (matchesBinding(e, kb.nextPage)) {
        e.preventDefault();
        const step = ws.viewMode === 'dual' ? 2 : 1;
        ws.jumpToPage(ws.activePage + step);
        return;
      }

      if (matchesBinding(e, kb.prevPage)) {
        e.preventDefault();
        const step = ws.viewMode === 'dual' ? 2 : 1;
        ws.jumpToPage(ws.activePage - step);
        return;
      }

      if (matchesBinding(e, kb.zoomIn)) {
        e.preventDefault();
        const baseScale = ws.zoomMode === 'custom' ? ws.zoomScale : ws.measuredZoomScale;
        ws.setZoom('custom', baseScale + 0.15);
        return;
      }

      if (matchesBinding(e, kb.zoomOut)) {
        e.preventDefault();
        const baseScale = ws.zoomMode === 'custom' ? ws.zoomScale : ws.measuredZoomScale;
        ws.setZoom('custom', baseScale - 0.15);
        return;
      }

      if (matchesBinding(e, kb.fitWidth)) {
        e.preventDefault();
        ws.setZoom('fit-width', 1.0);
        return;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const settings = useSettingsStore.getState().settings;
      const ws = useWorkspaceStore.getState();
      const kb = settings.shortcuts.keybindings;
      const isHighlightKey =
        e.code === kb.highlight || e.key.toUpperCase() === kb.highlight.replace(/^Key/, '');

      if (isHighlightKey) {
        if (settings.highlighting.zKeyMode !== 'toggle') {
          ws.setZState({
            zHoldActive: false,
            zEraseActive: false,
            zAreaActive: false,
          });
        } else if (ws.zHoldActive || ws.zAreaActive) {
          ws.setZState({
            zHoldActive: false,
            zEraseActive: false,
            zAreaActive: false,
          });
        }
      }

      if (e.key === 'Shift' && ws.zEraseActive && ws.zHoldActive) {
        ws.setZState({ zEraseActive: false });
      }

      const peekBase = kb.peekColors.split('+').pop()?.replace(/^Key/, '').toUpperCase() ?? 'O';
      if (e.code === kb.peekColors || e.key.toUpperCase() === peekBase) {
        ws.setZState({ peekOriginalColors: false });
      }
    };

    const handleWheel = (e: WheelEvent) => {
      const ws = useWorkspaceStore.getState();
      if (ws.zHoldActive && ws.view === 'reader') {
        e.preventDefault();
        ws.cycleSwatch(e.deltaY > 0 ? 1 : -1);
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        clearHeldStates();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearHeldStates);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearHeldStates);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('wheel', handleWheel);
    };
  }, [options]);
}
