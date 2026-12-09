import React, { useCallback, useEffect, useRef, useState } from 'react';
import rough from 'roughjs';
import {
  ArrowUpRight,
  Circle,
  Copy,
  Download,
  Eraser,
  Eye,
  Hand,
  Image as ImageIcon,
  Maximize2,
  Minus,
  MousePointer,
  PenTool,
  Redo2,
  Share2,
  Square,
  StickyNote,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  getEditorialSwatch,
  type BoardElement,
  type BoardPoint,
  type SharedBoardSnapshot,
  type StudyBoardRecord,
} from '@rulmark/shared';
import {
  formatKeybindingLabel,
  resolveBoardToolShortcut,
  zoomViewportAtPoint,
  type BoardTool,
  type BoardViewport,
} from './boardUtils.js';
import { db, enqueueSyncMutation } from '../storage/db.js';
import { readCropBlobUrl } from '../storage/opfs.js';
import {
  createRemoteBoardShare,
  encodeOfflineBoardSnapshot,
  revokeRemoteBoardShare,
} from '../study/boardShare.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

const BOARD_COLORS_LIGHT = ['#26251e', '#2456d6', '#d4941e', '#4f8a5b', '#c85a53', '#3b74a8'] as const;
const BOARD_COLORS_DARK = ['#ece8e0', '#6b96ff', '#d4941e', '#4f8a5b', '#c85a53', '#3b74a8'] as const;
const LIGHT_HEX_PREFIXES = ['#fff', '#faf', '#f7', '#f5', '#fef', '#fbf'];

function isLightHexColor(color: string | null | undefined): boolean {
  if (!color) return false;
  const lower = color.trim().toLowerCase();
  if (lower === 'white') return true;
  return LIGHT_HEX_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isCardElement(el: BoardElement): boolean {
  return (
    el.kind === 'highlight_card' ||
    el.kind === 'vocab_card' ||
    el.kind === 'note_card' ||
    el.kind === 'crop_card'
  );
}

function getCardCenter(el: BoardElement): BoardPoint {
  return { x: el.x + el.w / 2, y: el.y + el.h / 2 };
}

function findCardAt(elements: BoardElement[], x: number, y: number): BoardElement | undefined {
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i]!;
    if (!isCardElement(el)) continue;
    if (x >= el.x && x <= el.x + el.w && y >= el.y && y <= el.y + el.h) {
      return el;
    }
  }
  return undefined;
}

const CropCardImage: React.FC<{ cropKey: string }> = ({ cropKey }) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    void readCropBlobUrl(cropKey).then((res) => {
      if (!active) {
        if (res) URL.revokeObjectURL(res);
        return;
      }
      objectUrl = res;
      setUrl(res);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [cropKey]);

  if (!url) {
    return (
      <div style={{ fontSize: 11, color: 'var(--rm-muted)' }}>Loading excerpt crop...</div>
    );
  }
  return (
    <img
      src={url}
      alt="PDF Area Excerpt"
      style={{
        width: '100%',
        maxHeight: 110,
        objectFit: 'contain',
        borderRadius: 4,
        border: '1px solid var(--rm-border)',
      }}
    />
  );
};

export interface StudyBoardProps {
  readOnly?: boolean;
  sharedSnapshot?: SharedBoardSnapshot | null;
  onExitShared?: () => void;
}

export const StudyBoard: React.FC<StudyBoardProps> = ({
  readOnly = false,
  sharedSnapshot = null,
  onExitShared,
}) => {
  const activeDoc = useWorkspaceStore((s) => s.activeDoc);
  const activeDocId = useWorkspaceStore((s) => s.activeDocId);
  const boardRevision = useWorkspaceStore((s) => s.boardRevision);
  const boardMode = useWorkspaceStore((s) => s.boardMode);
  const boardSplitRatio = useWorkspaceStore((s) => s.boardSplitRatio);
  const view = useWorkspaceStore((s) => s.view);
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const jumpToPage = useWorkspaceStore((s) => s.jumpToPage);
  const setBoardMode = useWorkspaceStore((s) => s.setBoardMode);
  const setActivePane = useWorkspaceStore((s) => s.setActivePane);
  const setBoardSplitRatio = useWorkspaceStore((s) => s.setBoardSplitRatio);
  const setView = useWorkspaceStore((s) => s.setView);
  const bumpLibraryRevision = useWorkspaceStore((s) => s.bumpLibraryRevision);
  const pushToast = useWorkspaceStore((s) => s.pushToast);

  const settings = useSettingsStore((s) => s.settings);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const syncServerUrl = useSettingsStore((s) => s.syncServerUrl);
  const isDarkTheme = resolvedTheme === 'ink' || resolvedTheme === 'high_contrast';
  const boardColors = isDarkTheme ? BOARD_COLORS_DARK : BOARD_COLORS_LIGHT;

  const [board, setBoard] = useState<StudyBoardRecord | null>(null);
  const [elements, setElements] = useState<BoardElement[]>([]);
  const [viewport, setViewport] = useState<BoardViewport>({
    x: 40,
    y: 40,
    zoom: 1,
  });
  const [tool, setTool] = useState<BoardTool>(readOnly ? 'pan' : 'select');
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [remoteShare, setRemoteShare] = useState<{ shareId: string; shareUrl: string } | null>(
    null,
  );
  const [strokeColor, setStrokeColor] = useState(isDarkTheme ? '#ece8e0' : '#26251e');

  useEffect(() => {
    setStrokeColor((prev) => {
      if (isDarkTheme && prev === '#26251e') return '#ece8e0';
      if (!isDarkTheme && prev === '#ece8e0') return '#26251e';
      return prev;
    });
  }, [isDarkTheme]);
  const [strokeWidth, setStrokeWidth] = useState(2);
  const [sketchy, setSketchy] = useState(settings.appearance.boardSketchyStyle);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftElement, setDraftElement] = useState<BoardElement | null>(null);
  const [undoStack, setUndoStack] = useState<BoardElement[][]>([]);
  const [redoStack, setRedoStack] = useState<BoardElement[][]>([]);

  const boardRootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const pendingWheelDeltaRef = useRef(0);
  const pendingWheelAnchorRef = useRef<{ clientX: number; clientY: number }>({
    clientX: 0,
    clientY: 0,
  });
  const wheelRafRef = useRef<number | null>(null);

  const pointerOpRef = useRef<{
    mode: 'none' | 'pan' | 'drag-el' | 'resize-el' | 'draw';
    startClientX: number;
    startClientY: number;
    startWorldX: number;
    startWorldY: number;
    startViewportX: number;
    startViewportY: number;
    targetId: string | null;
    initialEl: BoardElement | null;
    points: BoardPoint[];
    snapshotBefore: BoardElement[] | null;
  }>({
    mode: 'none',
    startClientX: 0,
    startClientY: 0,
    startWorldX: 0,
    startWorldY: 0,
    startViewportX: 0,
    startViewportY: 0,
    targetId: null,
    initialEl: null,
    points: [],
    snapshotBefore: null,
  });

  useEffect(() => {
    if (readOnly) {
      setTool('pan');
    }
  }, [readOnly]);

  useEffect(() => {
    if (sharedSnapshot) {
      const now = sharedSnapshot.createdAt;
      setBoard({
        id: sharedSnapshot.boardId,
        userId: null,
        documentId: null,
        documentFingerprint: null,
        title: sharedSnapshot.title,
        viewport: sharedSnapshot.viewport,
        elements: sharedSnapshot.elements,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncVersion: 0,
      });
      setElements(sharedSnapshot.elements);
      setViewport(sharedSnapshot.viewport);
      setSelectedId(null);
      setUndoStack([]);
      setRedoStack([]);
      return;
    }

    let active = true;
    void (async () => {
      let found: StudyBoardRecord | undefined;
      if (activeDocId) {
        found = await db.study_boards
          .where('documentId')
          .equals(activeDocId)
          .filter((b) => b.deletedAt === null)
          .first();
      }
      if (!found) {
        found = await db.study_boards.filter((b) => b.deletedAt === null).first();
      }
      if (!found) {
        const now = new Date().toISOString();
        found = {
          id: createId('board'),
          userId: null,
          documentId: activeDocId ?? null,
          documentFingerprint: activeDoc?.contentFingerprint ?? null,
          title: activeDoc ? `${activeDoc.title} Study Board` : 'Study Board',
          viewport: { x: 40, y: 40, zoom: 1 },
          elements: [],
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          syncVersion: 0,
        };
        await db.study_boards.put(found);
      }
      if (active) {
        setBoard(found);
        setElements(found.elements);
        setViewport(found.viewport);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeDocId, boardRevision, sharedSnapshot]);

  const schedulePersist = useCallback(
    (nextElements: BoardElement[], nextViewport = viewport) => {
      if (readOnly || !board) return;
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        const updated: StudyBoardRecord = {
          ...board,
          elements: nextElements,
          viewport: nextViewport,
          updatedAt: new Date().toISOString(),
        };
        setBoard(updated);
        void db.study_boards.put(updated).then(() =>
          enqueueSyncMutation(
            'study_board',
            updated.id,
            'upsert',
            updated as unknown as Record<string, unknown>,
            updated.syncVersion,
          ),
        );
      }, 300);
    },
    [board, viewport],
  );

  const commitElements = useCallback(
    (next: BoardElement[], beforeSnapshot?: BoardElement[]) => {
      if (readOnly) return;
      const prev = beforeSnapshot ?? elements;
      setUndoStack((u) => [...u.slice(-49), structuredClone(prev)]);
      setRedoStack([]);
      setElements(next);
      schedulePersist(next);
    },
    [elements, readOnly, schedulePersist],
  );

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.replaceChildren();
    const rc = rough.svg(svg);
    const all = draftElement ? [...elements, draftElement] : elements;

    for (const el of all) {
      if (isCardElement(el)) continue;

      const roughness = el.sketchy ? 1.4 : 0;
      const opts = {
        stroke: el.strokeColor,
        strokeWidth: el.strokeWidth,
        roughness,
        bowing: el.sketchy ? 1.15 : 0,
        fill: el.fillColor ?? undefined,
      };

      if (el.kind === 'freehand' && el.points && el.points.length >= 2) {
        const pts: [number, number][] = el.points.map((p) => [p.x, p.y]);
        svg.appendChild(rc.linearPath(pts, { ...opts, roughness: el.sketchy ? 0.55 : 0 }));
      } else if (el.kind === 'rect') {
        svg.appendChild(rc.rectangle(el.x, el.y, Math.max(4, el.w), Math.max(4, el.h), opts));
      } else if (el.kind === 'ellipse') {
        svg.appendChild(
          rc.ellipse(
            el.x + el.w / 2,
            el.y + el.h / 2,
            Math.max(6, el.w),
            Math.max(6, el.h),
            opts,
          ),
        );
      } else if (el.kind === 'arrow' || el.kind === 'line') {
        let p0 = el.points?.[0] ?? { x: el.x, y: el.y };
        let p1 = el.points?.[1] ?? { x: el.x + el.w, y: el.y + el.h };
        if (el.fromId) {
          const fromCard = elements.find((c) => c.id === el.fromId);
          if (fromCard) p0 = getCardCenter(fromCard);
        }
        if (el.toId) {
          const toCard = elements.find((c) => c.id === el.toId);
          if (toCard) p1 = getCardCenter(toCard);
        }
        svg.appendChild(rc.line(p0.x, p0.y, p1.x, p1.y, opts));
        if (el.kind === 'arrow') {
          const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          const headLen = 12;
          svg.appendChild(
            rc.line(
              p1.x,
              p1.y,
              p1.x - headLen * Math.cos(angle - Math.PI / 6),
              p1.y - headLen * Math.sin(angle - Math.PI / 6),
              opts,
            ),
          );
          svg.appendChild(
            rc.line(
              p1.x,
              p1.y,
              p1.x - headLen * Math.cos(angle + Math.PI / 6),
              p1.y - headLen * Math.sin(angle + Math.PI / 6),
              opts,
            ),
          );
        }
      } else if (el.kind === 'text' && el.text) {
        const textNode = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        textNode.setAttribute('x', String(el.x));
        textNode.setAttribute('y', String(el.y + 18));
        textNode.setAttribute('fill', el.strokeColor);
        textNode.setAttribute('font-size', '15');
        textNode.setAttribute('font-family', 'var(--rm-font-text)');
        textNode.textContent = el.text;
        svg.appendChild(textNode);
      }
    }
  }, [elements, draftElement]);

  const zoomBoardAroundCenter = useCallback((nextZoom: number) => {
    const box = canvasRef.current?.getBoundingClientRect();
    const anchorX = box ? box.width / 2 : 300;
    const anchorY = box ? box.height / 2 : 200;
    setViewport((v) => zoomViewportAtPoint(v, anchorX, anchorY, nextZoom));
  }, []);

  useEffect(() => {
    const root = boardRootRef.current;
    if (!root) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();

        const box = canvasRef.current?.getBoundingClientRect();
        const pageH = box ? box.height : 600;
        const lineScale =
          e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(100, pageH) : 1;
        const clampedDelta = Math.max(-120, Math.min(120, e.deltaY * lineScale));
        pendingWheelDeltaRef.current += clampedDelta;
        pendingWheelAnchorRef.current = { clientX: e.clientX, clientY: e.clientY };

        if (wheelRafRef.current !== null) {
          return;
        }
        wheelRafRef.current = window.requestAnimationFrame(() => {
          wheelRafRef.current = null;
          const delta = pendingWheelDeltaRef.current;
          pendingWheelDeltaRef.current = 0;
          if (Math.abs(delta) < 0.01) return;

          const currentBox = canvasRef.current?.getBoundingClientRect();
          const anchorX = currentBox
            ? pendingWheelAnchorRef.current.clientX - currentBox.left
            : 300;
          const anchorY = currentBox
            ? pendingWheelAnchorRef.current.clientY - currentBox.top
            : 200;
          const factor = Math.exp(-delta * 0.0024);

          setViewport((v) => zoomViewportAtPoint(v, anchorX, anchorY, v.zoom * factor));
        });
        return;
      }

      const canvasEl = canvasRef.current;
      if (canvasEl && e.target instanceof Node && canvasEl.contains(e.target)) {
        if (
          e.target instanceof HTMLTextAreaElement &&
          e.target.scrollHeight > e.target.clientHeight
        ) {
          return;
        }
        e.preventDefault();
        setViewport((v) => ({
          ...v,
          x: v.x - e.deltaX,
          y: v.y - e.deltaY,
        }));
      }
    };
    root.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      root.removeEventListener('wheel', handleWheel);
      if (wheelRafRef.current !== null) {
        window.cancelAnimationFrame(wheelRafRef.current);
        wheelRafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const ws = useWorkspaceStore.getState();
      if (ws.commandPaletteOpen || ws.settingsOpen || ws.shortcutsOpen) {
        return;
      }
      const boardActive =
        readOnly ||
        ws.boardMode === 'full' ||
        (ws.boardMode === 'split' && ws.activePane === 'board');
      if (!boardActive) {
        return;
      }
      const settingsState = useSettingsStore.getState().settings;
      if (!settingsState.shortcuts.enabled) {
        return;
      }
      const action = resolveBoardToolShortcut(
        e,
        readOnly,
        settingsState.shortcuts.keybindings,
      );
      if (!action) {
        return;
      }
      if (action.type === 'tool') {
        e.preventDefault();
        setTool(action.tool);
        return;
      }
      if (action.type === 'color') {
        const picked = boardColors[action.index];
        if (picked) {
          e.preventDefault();
          setStrokeColor(picked);
        }
        return;
      }
      if (action.type === 'undo') {
        e.preventDefault();
        const prev = undoStack[undoStack.length - 1];
        if (!prev) return;
        setRedoStack((r) => [...r, structuredClone(elements)]);
        setUndoStack((u) => u.slice(0, -1));
        setElements(prev);
        schedulePersist(prev);
        return;
      }
      if (action.type === 'redo') {
        e.preventDefault();
        const next = redoStack[redoStack.length - 1];
        if (!next) return;
        setUndoStack((u) => [...u, structuredClone(elements)]);
        setRedoStack((r) => r.slice(0, -1));
        setElements(next);
        schedulePersist(next);
        return;
      }
      if (action.type === 'zoom_in') {
        e.preventDefault();
        setViewport((v) => {
          const box = canvasRef.current?.getBoundingClientRect();
          return zoomViewportAtPoint(v, box ? box.width / 2 : 300, box ? box.height / 2 : 200, v.zoom * 1.15);
        });
        return;
      }
      if (action.type === 'zoom_out') {
        e.preventDefault();
        setViewport((v) => {
          const box = canvasRef.current?.getBoundingClientRect();
          return zoomViewportAtPoint(v, box ? box.width / 2 : 300, box ? box.height / 2 : 200, v.zoom / 1.15);
        });
        return;
      }
      if (action.type === 'zoom_reset') {
        e.preventDefault();
        setViewport((v) => {
          const box = canvasRef.current?.getBoundingClientRect();
          return zoomViewportAtPoint(v, box ? box.width / 2 : 300, box ? box.height / 2 : 200, 1.0);
        });
        return;
      }
      if (action.type === 'delete') {
        if (selectedId) {
          e.preventDefault();
          commitElements(elements.filter((el) => el.id !== selectedId));
          setSelectedId(null);
        }
        return;
      }
      if (action.type === 'escape') {
        if (selectedId) {
          e.preventDefault();
          setSelectedId(null);
          return;
        }
        if (tool !== 'select' && !readOnly) {
          e.preventDefault();
          setTool('select');
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [selectedId, elements, commitElements, readOnly, boardColors, undoStack, redoStack, tool]);

  const toWorld = (clientX: number, clientY: number): BoardPoint => {
    const box = canvasRef.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return {
      x: (clientX - box.left - viewport.x) / viewport.zoom,
      y: (clientY - box.top - viewport.y) / viewport.zoom,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 1 || tool === 'pan' || readOnly) {
      pointerOpRef.current = {
        ...pointerOpRef.current,
        mode: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startViewportX: viewport.x,
        startViewportY: viewport.y,
      };
      return;
    }

    if (e.button !== 0) return;
    const worldPt = toWorld(e.clientX, e.clientY);

    if (tool === 'select') {
      setSelectedId(null);
      return;
    }

    if (tool === 'eraser') {
      const remaining = elements.filter((el) => {
        const hit =
          worldPt.x >= el.x - 10 &&
          worldPt.x <= el.x + el.w + 10 &&
          worldPt.y >= el.y - 10 &&
          worldPt.y <= el.y + el.h + 10;
        return !hit;
      });
      if (remaining.length !== elements.length) {
        commitElements(remaining);
      }
      return;
    }

    if (tool === 'sticky') {
      const noteEl: BoardElement = {
        id: createId('el'),
        kind: 'note_card',
        x: worldPt.x - 110,
        y: worldPt.y - 60,
        w: 220,
        h: 130,
        strokeColor,
        fillColor: null,
        strokeWidth: 2,
        sketchy,
        title: 'Study Note',
        note: 'Double-click to edit note...',
      };
      commitElements([...elements, noteEl]);
      setSelectedId(noteEl.id);
      setTool('select');
      return;
    }

    if (tool === 'text') {
      const label = window.prompt('Enter text label:');
      if (label && label.trim()) {
        const textEl: BoardElement = {
          id: createId('el'),
          kind: 'text',
          x: worldPt.x,
          y: worldPt.y,
          w: Math.max(80, label.trim().length * 9),
          h: 28,
          strokeColor,
          fillColor: null,
          strokeWidth,
          sketchy: false,
          text: label.trim(),
        };
        commitElements([...elements, textEl]);
        setSelectedId(textEl.id);
      }
      setTool('select');
      return;
    }

    const startCard = findCardAt(elements, worldPt.x, worldPt.y);
    pointerOpRef.current = {
      mode: 'draw',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startWorldX: worldPt.x,
      startWorldY: worldPt.y,
      startViewportX: viewport.x,
      startViewportY: viewport.y,
      targetId: null,
      initialEl: null,
      points: [worldPt],
      snapshotBefore: elements,
    };

    setDraftElement({
      id: createId('el'),
      kind: tool,
      x: worldPt.x,
      y: worldPt.y,
      w: 0,
      h: 0,
      strokeColor,
      fillColor: null,
      strokeWidth,
      sketchy,
      points: [worldPt, worldPt],
      fromId: startCard?.id,
    });
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const op = pointerOpRef.current;
    if (op.mode === 'none') return;

    if (op.mode === 'pan') {
      const nextVp = {
        ...viewport,
        x: op.startViewportX + (e.clientX - op.startClientX),
        y: op.startViewportY + (e.clientY - op.startClientY),
      };
      setViewport(nextVp);
      return;
    }

    const worldPt = toWorld(e.clientX, e.clientY);

    if (op.mode === 'drag-el' && op.targetId && op.initialEl) {
      const dx = worldPt.x - op.startWorldX;
      const dy = worldPt.y - op.startWorldY;
      setElements((curr) =>
        curr.map((el) =>
          el.id === op.targetId
            ? { ...el, x: op.initialEl!.x + dx, y: op.initialEl!.y + dy }
            : el,
        ),
      );
      return;
    }

    if (op.mode === 'resize-el' && op.targetId && op.initialEl) {
      const dx = worldPt.x - op.startWorldX;
      const dy = worldPt.y - op.startWorldY;
      setElements((curr) =>
        curr.map((el) =>
          el.id === op.targetId
            ? {
                ...el,
                w: Math.max(120, op.initialEl!.w + dx),
                h: Math.max(70, op.initialEl!.h + dy),
              }
            : el,
        ),
      );
      return;
    }

    if (op.mode === 'draw' && draftElement) {
      if (draftElement.kind === 'freehand') {
        op.points.push(worldPt);
        const xs = op.points.map((p) => p.x);
        const ys = op.points.map((p) => p.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        setDraftElement({
          ...draftElement,
          points: [...op.points],
          x: minX,
          y: minY,
          w: Math.max(...xs) - minX,
          h: Math.max(...ys) - minY,
        });
      } else {
        const endCard = findCardAt(elements, worldPt.x, worldPt.y);
        setDraftElement({
          ...draftElement,
          x: Math.min(op.startWorldX, worldPt.x),
          y: Math.min(op.startWorldY, worldPt.y),
          w: Math.abs(worldPt.x - op.startWorldX),
          h: Math.abs(worldPt.y - op.startWorldY),
          points: [{ x: op.startWorldX, y: op.startWorldY }, worldPt],
          toId:
            (draftElement.kind === 'arrow' || draftElement.kind === 'line') &&
            endCard &&
            endCard.id !== draftElement.fromId
              ? endCard.id
              : undefined,
        });
      }
    }
  };

  const handleCanvasPointerUp = () => {
    const op = pointerOpRef.current;
    if (op.mode === 'none') return;

    if (op.mode === 'pan') {
      schedulePersist(elements, viewport);
    } else if ((op.mode === 'drag-el' || op.mode === 'resize-el') && op.snapshotBefore) {
      commitElements(elements, op.snapshotBefore);
    } else if (op.mode === 'draw' && draftElement) {
      if (draftElement.w > 4 || draftElement.h > 4 || (draftElement.points?.length ?? 0) > 2) {
        commitElements([...elements, draftElement], op.snapshotBefore ?? elements);
      }
      setDraftElement(null);
    }

    pointerOpRef.current.mode = 'none';
    pointerOpRef.current.snapshotBefore = null;
  };

  const handleDropOnBoard = (e: React.DragEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const raw = e.dataTransfer.getData('application/x-rulmark-item');
    if (!raw) return;
    e.preventDefault();
    try {
      const payload = JSON.parse(raw) as Partial<BoardElement>;
      const worldPt = toWorld(e.clientX, e.clientY);
      const swatchHex = payload.colorPresetId
        ? getEditorialSwatch(payload.colorPresetId).dotHex
        : '#2456d6';

      const dropped: BoardElement = {
        id: createId('el'),
        kind: payload.kind ?? 'highlight_card',
        x: worldPt.x - 120,
        y: worldPt.y - 60,
        w: 250,
        h: payload.kind === 'crop_card' ? 190 : 150,
        strokeColor: swatchHex,
        fillColor: null,
        strokeWidth: 2,
        sketchy,
        title: payload.title,
        quote: payload.quote,
        note: payload.note,
        colorPresetId: payload.colorPresetId ?? null,
        sourceDocId: payload.sourceDocId,
        sourcePage: payload.sourcePage,
        sourceHighlightId: payload.sourceHighlightId,
        cropKey: payload.cropKey,
      };
      commitElements([...elements, dropped]);
      setSelectedId(dropped.id);
    } catch {
    }
  };

  const handleUndo = () => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    setRedoStack((r) => [...r, structuredClone(elements)]);
    setUndoStack((u) => u.slice(0, -1));
    setElements(prev);
    schedulePersist(prev);
  };

  const handleRedo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setUndoStack((u) => [...u, structuredClone(elements)]);
    setRedoStack((r) => r.slice(0, -1));
    setElements(next);
    schedulePersist(next);
  };

  const handleExportSvg = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const serializer = new XMLSerializer();
    const xml = serializer.serializeToString(svg);
    const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${board?.title ?? 'study-board'}.svg`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    pushToast('Exported Study Board SVG');
  };

  const handleExportPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1000;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fffdf9';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const el of elements) {
      if (isCardElement(el)) {
        ctx.fillStyle = el.fillColor ?? '#f5f4f1';
        ctx.strokeStyle = el.strokeColor;
        ctx.lineWidth = 2;
        ctx.fillRect(el.x + 80, el.y + 80, el.w, el.h);
        ctx.strokeRect(el.x + 80, el.y + 80, el.w, el.h);
        ctx.fillStyle = '#26251e';
        ctx.font = 'bold 13px sans-serif';
        ctx.fillText((el.title ?? el.kind).slice(0, 34), el.x + 92, el.y + 102);
        ctx.font = '12px sans-serif';
        ctx.fillText((el.quote ?? el.note ?? '').slice(0, 40), el.x + 92, el.y + 126);
      }
    }

    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${board?.title ?? 'study-board'}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      pushToast('Exported Study Board PNG');
    }, 'image/png');
  };

  const handleExportJson = () => {
    const json = JSON.stringify({ board, elements }, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${board?.title ?? 'study-board'}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    pushToast('Exported Study Board JSON');
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast(label);
    } catch {
      pushToast('Copy failed; select and copy the link manually');
    }
  };

  const handleCopyOfflineShare = async () => {
    if (!board) return;
    const encoded = encodeOfflineBoardSnapshot({
      ...board,
      elements,
      viewport,
    });
    const url = `${window.location.origin}/app/#share-snapshot=${encoded}`;
    await copyToClipboard(url, 'Copied offline read-only share link');
  };

  const handleCreateCloudShare = async () => {
    if (!board || !syncServerUrl.trim()) {
      pushToast('Configure your Sync Server URL in Settings to create cloud share links');
      return;
    }
    setShareBusy(true);
    try {
      const created = await createRemoteBoardShare(
        { ...board, elements, viewport },
        syncServerUrl,
        30,
      );
      const localOriginUrl = `${window.location.origin}/app/?share=${created.shareId}`;
      setRemoteShare({ shareId: created.shareId, shareUrl: localOriginUrl });
      await copyToClipboard(localOriginUrl, 'Created and copied cloud share link');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to create cloud share');
    } finally {
      setShareBusy(false);
    }
  };

  const handleRevokeCloudShare = async () => {
    if (!remoteShare || !syncServerUrl.trim()) return;
    setShareBusy(true);
    try {
      await revokeRemoteBoardShare(remoteShare.shareId, syncServerUrl);
      setRemoteShare(null);
      pushToast('Revoked cloud share link');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to revoke share link');
    } finally {
      setShareBusy(false);
    }
  };

  const handleImportSharedCopy = async () => {
    if (!sharedSnapshot) return;
    const now = new Date().toISOString();
    const copy: StudyBoardRecord = {
      id: createId('board'),
      userId: null,
      documentId: activeDocId ?? null,
      documentFingerprint: activeDoc?.contentFingerprint ?? null,
      title: `${sharedSnapshot.title} (Copy)`,
      viewport: sharedSnapshot.viewport,
      elements: sharedSnapshot.elements,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncVersion: 0,
    };
    await db.study_boards.put(copy);
    await enqueueSyncMutation(
      'study_board',
      copy.id,
      'upsert',
      copy as unknown as Record<string, unknown>,
      0,
    );
    bumpLibraryRevision();
    useWorkspaceStore.setState((s) => ({
      activeBoardId: copy.id,
      boardRevision: s.boardRevision + 1,
      boardMode: 'full',
      sharedBoardSnapshot: null,
    }));
    pushToast(`Imported "${copy.title}" to your local workspace`);
    onExitShared?.();
  };

  const cards = elements.filter(isCardElement);
  const applySplitPreset = (ratio: number) => {
    if (!activeDocId) return;
    if (view !== 'reader') {
      setView('reader');
    }
    setBoardSplitRatio(ratio);
    setBoardMode('split');
  };

  return (
    <div
      ref={boardRootRef}
      onPointerDown={() => setActivePane('board')}
      onPointerEnter={() => setActivePane('board')}
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        width: '100%',
        position: 'relative',
      }}
    >
      {readOnly && (
        <div className="rm-share-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Eye size={14} style={{ color: 'var(--rm-accent)' }} />
            <strong style={{ fontSize: 13 }}>{sharedSnapshot?.title ?? 'Shared Study Board'}</strong>
            <span className="rm-badge">Read-only</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--primary"
              onClick={() => void handleImportSharedCopy()}
            >
              Import Copy
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--sm"
              onClick={() => onExitShared?.()}
            >
              Open Workspace
            </button>
          </div>
        </div>
      )}

      <div className="rm-board-toolbar">
        {!readOnly && (
          <div className="rm-board-toolbar__row">
            <div className="rm-board-toolbar__group">
              {(
                [
                  ['select', MousePointer, `Select (${formatKeybindingLabel(settings.shortcuts.keybindings.boardSelect)})`],
                  ['pan', Hand, `Pan (${formatKeybindingLabel(settings.shortcuts.keybindings.boardPan)})`],
                  ['freehand', PenTool, `Pen (${formatKeybindingLabel(settings.shortcuts.keybindings.boardPen)})`],
                  ['rect', Square, `Rectangle (${formatKeybindingLabel(settings.shortcuts.keybindings.boardRect)})`],
                  ['ellipse', Circle, `Ellipse (${formatKeybindingLabel(settings.shortcuts.keybindings.boardEllipse)})`],
                  ['arrow', ArrowUpRight, `Arrow (${formatKeybindingLabel(settings.shortcuts.keybindings.boardArrow)})`],
                  ['line', Minus, `Line (${formatKeybindingLabel(settings.shortcuts.keybindings.boardLine)})`],
                  ['text', Type, `Text (${formatKeybindingLabel(settings.shortcuts.keybindings.boardText)})`],
                  ['sticky', StickyNote, `Sticky Note (${formatKeybindingLabel(settings.shortcuts.keybindings.boardSticky)})`],
                  ['eraser', Eraser, `Eraser (${formatKeybindingLabel(settings.shortcuts.keybindings.boardEraser)})`],
                ] as Array<[BoardTool, React.FC<{ size?: number }>, string]>
              ).map(([t, Icon, label]) => (
                <button
                  key={t}
                  type="button"
                  className={`rm-btn rm-btn--icon ${tool === t ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                  onClick={() => setTool(t)}
                  title={label}
                  aria-label={label}
                  aria-pressed={tool === t}
                  data-board-tool={t}
                >
                  <Icon size={14} />
                </button>
              ))}
            </div>

            <span className="rm-toolbar-sep" aria-hidden="true" />

            <div className="rm-board-toolbar__group">
              {boardColors.map((c, idx) => (
                <button
                  key={c}
                  type="button"
                  className={`rm-swatch-dot ${strokeColor === c ? 'is-active' : ''}`}
                  style={{ background: c, width: 15, height: 15 }}
                  onClick={() => setStrokeColor(c)}
                  title={`Color ${idx + 1} (${c})`}
                  aria-label={`Stroke ${c}`}
                />
              ))}
            </div>

            <div className="rm-board-toolbar__group">
              <select
                className="rm-select"
                style={{ padding: '2px 6px', fontSize: 11.5 }}
                value={strokeWidth}
                onChange={(e) => setStrokeWidth(Number(e.target.value))}
                aria-label="Stroke width"
              >
                <option value={1}>1px</option>
                <option value={2}>2px</option>
                <option value={4}>4px</option>
              </select>

              <button
                type="button"
                className={`rm-btn rm-btn--sm ${sketchy ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                onClick={() => setSketchy((v) => !v)}
                title="Toggle Rough.js hand-drawn style"
              >
                Sketchy
              </button>
            </div>

            <div className="rm-board-toolbar__group rm-board-toolbar__push">
              <button
                type="button"
                className="rm-btn rm-btn--icon rm-btn--ghost"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo board action (Ctrl/Cmd+Z)"
                aria-label="Undo board action"
              >
                <Undo2 size={14} />
              </button>
              <button
                type="button"
                className="rm-btn rm-btn--icon rm-btn--ghost"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo board action (Ctrl/Cmd+Shift+Z)"
                aria-label="Redo board action"
              >
                <Redo2 size={14} />
              </button>
            </div>
          </div>
        )}

        <div className="rm-board-toolbar__row">
          <div className="rm-board-toolbar__group">
            <button
              type="button"
              className="rm-btn rm-btn--icon rm-btn--ghost"
              onClick={() => zoomBoardAroundCenter(viewport.zoom / 1.15)}
              title="Zoom Out (-)"
              aria-label="Zoom Out"
            >
              <ZoomOut size={14} />
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--ghost rm-mono"
              style={{ minWidth: 44, justifyContent: 'center', fontSize: 11.5, padding: '2px 5px' }}
              onClick={() => zoomBoardAroundCenter(1.0)}
              title="Reset board zoom (0)"
            >
              {Math.round(viewport.zoom * 100)}%
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--icon rm-btn--ghost"
              onClick={() => zoomBoardAroundCenter(viewport.zoom * 1.15)}
              title="Zoom In (+)"
              aria-label="Zoom In"
            >
              <ZoomIn size={14} />
            </button>
          </div>

          {(boardMode === 'split' || boardMode === 'full') && (
            <div className="rm-board-presets" role="group" aria-label="Split focus presets">
              <button
                type="button"
                className={`rm-btn rm-btn--sm ${boardMode === 'split' && Math.abs(boardSplitRatio - 0.72) < 0.03 ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                disabled={!activeDocId}
                onClick={() => applySplitPreset(0.72)}
                title="PDF Focus (72% PDF / 28% Board)"
              >
                PDF
              </button>
              <button
                type="button"
                className={`rm-btn rm-btn--sm ${boardMode === 'split' && Math.abs(boardSplitRatio - 0.5) < 0.03 ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                disabled={!activeDocId}
                onClick={() => applySplitPreset(0.5)}
                title="Balanced 50 / 50 Split"
              >
                50/50
              </button>
              <button
                type="button"
                className={`rm-btn rm-btn--sm ${boardMode === 'split' && Math.abs(boardSplitRatio - 0.3) < 0.03 ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                disabled={!activeDocId}
                onClick={() => applySplitPreset(0.3)}
                title="Board Focus (30% PDF / 70% Board)"
              >
                Board
              </button>
              <button
                type="button"
                className={`rm-btn rm-btn--sm ${boardMode === 'full' ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                onClick={() => setBoardMode('full')}
                title="Full Screen Study Board"
              >
                <Maximize2 size={12} />
                <span>Full</span>
              </button>
              <button
                type="button"
                className="rm-btn rm-btn--sm rm-btn--ghost"
                onClick={() => setBoardMode('closed')}
                title="Close Study Board [W]"
                aria-label="Close Study Board"
              >
                <X size={12} />
                <span>Close</span>
              </button>
            </div>
          )}

          <div className="rm-board-toolbar__group rm-board-toolbar__push">
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--ghost"
              onClick={handleExportPng}
              title="Export PNG"
            >
              <ImageIcon size={12} />
              <span>PNG</span>
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--ghost"
              onClick={handleExportSvg}
              title="Export SVG"
            >
              <Download size={12} />
              <span>SVG</span>
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--ghost"
              onClick={handleExportJson}
              title="Export JSON"
            >
              <span>JSON</span>
            </button>
            {!readOnly && (
              <button
                type="button"
                className={`rm-btn rm-btn--sm ${shareOpen ? 'rm-btn--active' : 'rm-btn--ghost'}`}
                onClick={() => setShareOpen((v) => !v)}
                title="Share Read-Only Study Board Link"
              >
                <Share2 size={12} />
                <span>Share</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {!readOnly && shareOpen && (
        <div className="rm-share-popover">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <strong style={{ fontSize: 12.5 }}>Share Read-Only Study Board</strong>
            <button
              type="button"
              className="rm-btn rm-btn--icon rm-btn--ghost"
              onClick={() => setShareOpen(false)}
              aria-label="Close share popover"
            >
              <X size={13} />
            </button>
          </div>
          <p style={{ margin: 0, fontSize: 11.5, color: 'var(--rm-muted)' }}>
            Recipients can pan, zoom, export, or import a copy into their own workspace.
          </p>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="rm-btn rm-btn--sm"
              onClick={() => void handleCopyOfflineShare()}
            >
              <Copy size={12} />
              <span>Copy Offline Link</span>
            </button>
            <button
              type="button"
              className="rm-btn rm-btn--sm rm-btn--primary"
              disabled={shareBusy || !syncServerUrl.trim()}
              onClick={() => void handleCreateCloudShare()}
              title={
                syncServerUrl.trim()
                  ? 'Create a server-hosted share link'
                  : 'Configure Sync Server URL in Settings first'
              }
            >
              <Share2 size={12} />
              <span>{shareBusy ? 'Creating...' : 'Create Cloud Link'}</span>
            </button>
          </div>
          {remoteShare && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="text"
                readOnly
                className="rm-input rm-mono"
                style={{ flex: 1, fontSize: 11 }}
                value={remoteShare.shareUrl}
              />
              <button
                type="button"
                className="rm-btn rm-btn--sm"
                onClick={() => void copyToClipboard(remoteShare.shareUrl, 'Copied cloud share link')}
              >
                Copy
              </button>
              <button
                type="button"
                className="rm-btn rm-btn--sm"
                disabled={shareBusy}
                onClick={() => void handleRevokeCloudShare()}
              >
                Revoke
              </button>
            </div>
          )}
        </div>
      )}

      <div
        ref={canvasRef}
        className="rm-board-canvas"
        style={{
          backgroundSize: `${24 * viewport.zoom}px ${24 * viewport.zoom}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
          cursor:
            tool === 'pan'
              ? 'grab'
              : tool === 'select'
                ? 'default'
                : tool === 'eraser'
                  ? 'cell'
                  : 'crosshair',
        }}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('application/x-rulmark-item')) {
            e.preventDefault();
          }
        }}
        onDrop={handleDropOnBoard}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transformOrigin: '0 0',
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          }}
        >
          <svg
            ref={svgRef}
            width={4000}
            height={4000}
            style={{
              position: 'absolute',
              left: -1000,
              top: -1000,
              overflow: 'visible',
              pointerEvents: 'none',
            }}
            viewBox="-1000 -1000 4000 4000"
          />

          {cards.map((card) => {
            const isSelected = selectedId === card.id;
            const isSticky = card.kind === 'note_card';
            const cardBackground = isSticky
              ? card.fillColor && !isLightHexColor(card.fillColor)
                ? card.fillColor
                : undefined
              : isDarkTheme && isLightHexColor(card.fillColor)
                ? 'var(--rm-surface-elevated)'
                : (card.fillColor ?? 'var(--rm-surface-elevated)');
            return (
              <div
                key={card.id}
                className={`rm-board-card ${isSticky ? 'rm-board-card--sticky' : ''} ${isSelected ? 'is-selected' : ''}`}
                style={{
                  left: card.x,
                  top: card.y,
                  width: card.w,
                  height: card.h,
                  borderLeft: `4px solid ${card.strokeColor}`,
                  ...(cardBackground ? { background: cardBackground } : {}),
                }}
                onPointerDown={(e) => {
                  if (readOnly || (tool !== 'select' && tool !== 'eraser')) return;
                  e.stopPropagation();
                  if (tool === 'eraser') {
                    commitElements(elements.filter((el) => el.id !== card.id));
                    return;
                  }
                  setSelectedId(card.id);
                  const worldPt = toWorld(e.clientX, e.clientY);
                  pointerOpRef.current = {
                    ...pointerOpRef.current,
                    mode: 'drag-el',
                    startWorldX: worldPt.x,
                    startWorldY: worldPt.y,
                    targetId: card.id,
                    initialEl: card,
                    snapshotBefore: elements,
                  };
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <strong
                    style={{
                      fontSize: 12,
                      flex: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {card.title ?? card.kind.replace('_', ' ')}
                  </strong>
                  {card.sourcePage && !readOnly && (
                    <button
                      type="button"
                      className="rm-chip"
                      style={{ cursor: 'pointer' }}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => {
                        if (boardMode === 'full') {
                          setBoardMode('split');
                        }
                        if (card.sourceDocId && card.sourceDocId !== activeDocId) {
                          void openDocument(card.sourceDocId, {
                            page: card.sourcePage,
                            highlightId: card.sourceHighlightId,
                          });
                        } else {
                          jumpToPage(card.sourcePage!, card.sourceHighlightId);
                        }
                      }}
                      title="Jump back to exact PDF page"
                    >
                      p. {card.sourcePage}
                    </button>
                  )}
                </div>

                {card.cropKey && <CropCardImage cropKey={card.cropKey} />}

                {card.quote && (
                  <div
                    style={{
                      fontSize: 12,
                      lineHeight: 1.4,
                      overflow: 'hidden',
                      display: '-webkit-box',
                      WebkitLineClamp: 4,
                      WebkitBoxOrient: 'vertical',
                    }}
                  >
                    {card.quote}
                  </div>
                )}

                {card.kind === 'note_card' ? (
                  <textarea
                    className="rm-textarea"
                    readOnly={readOnly}
                    style={{
                      flex: 1,
                      width: '100%',
                      fontSize: 12,
                      background: 'transparent',
                      color: 'inherit',
                      border: 'none',
                      padding: 0,
                      resize: 'none',
                    }}
                    defaultValue={card.note ?? ''}
                    onPointerDown={(e) => e.stopPropagation()}
                    onBlur={(e) => {
                      if (readOnly) return;
                      const val = e.target.value;
                      if (val !== card.note) {
                        commitElements(
                          elements.map((el) =>
                            el.id === card.id ? { ...el, note: val } : el,
                          ),
                        );
                      }
                    }}
                  />
                ) : (
                  card.note && (
                    <div style={{ fontSize: 11.5, color: 'var(--rm-muted)' }}>
                      Note: {card.note}
                    </div>
                  )
                )}

                {!readOnly && (
                  <div
                    style={{
                      position: 'absolute',
                      right: 2,
                      bottom: 2,
                      width: 12,
                      height: 12,
                      cursor: 'nwse-resize',
                      borderRight: '2px solid var(--rm-border-strong)',
                      borderBottom: '2px solid var(--rm-border-strong)',
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const worldPt = toWorld(e.clientX, e.clientY);
                      pointerOpRef.current = {
                        ...pointerOpRef.current,
                        mode: 'resize-el',
                        startWorldX: worldPt.x,
                        startWorldY: worldPt.y,
                        targetId: card.id,
                        initialEl: card,
                        snapshotBefore: elements,
                      };
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {elements.length === 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              color: 'var(--rm-muted)',
              fontSize: 13,
              padding: '0 16px',
              textAlign: 'center',
            }}
          >
            Drag highlights here, click Send to Board, or draw Rough.js diagrams
          </div>
        )}
      </div>
    </div>
  );
};
