import React, { useEffect, useRef, useState } from 'react';
import rough from 'roughjs';
import type { NormalizedPoint, PageStrokeElement } from '@rulmark/shared';
import { getInkPageKey, useWorkspaceStore } from '../store/useWorkspaceStore.js';

export interface PageInkLayerProps {
  docId: string;
  docFingerprint: string;
  pageNumber: number;
  width: number;
  height: number;
}

const EMPTY_ELEMENTS: PageStrokeElement[] = [];

const ERASER_CURSOR =
  'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2720%27 height=%2720%27 viewBox=%270 0 20 20%27%3E%3Ccircle cx=%2710%27 cy=%2710%27 r=%277%27 fill=%27rgba(255,255,255,0.45)%27 stroke=%27%2326251e%27 stroke-width=%271.5%27/%3E%3C/svg%3E") 10 10, crosshair';

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ink-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
  const d1 = ccw(cx, cy, dx, dy, ax, ay);
  const d2 = ccw(cx, cy, dx, dy, bx, by);
  const d3 = ccw(ax, ay, bx, by, cx, cy);
  const d4 = ccw(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    qx <= Math.max(px, rx) + 1e-9 &&
    qx >= Math.min(px, rx) - 1e-9 &&
    qy <= Math.max(py, ry) + 1e-9 &&
    qy >= Math.min(py, ry) - 1e-9;
  if (d1 === 0 && onSeg(cx, cy, ax, ay, dx, dy)) return true;
  if (d2 === 0 && onSeg(cx, cy, bx, by, dx, dy)) return true;
  if (d3 === 0 && onSeg(ax, ay, cx, cy, bx, by)) return true;
  if (d4 === 0 && onSeg(ax, ay, dx, dy, bx, by)) return true;
  return false;
}

function segmentsIntersectOrClose(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  tol: number,
): boolean {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) {
    return true;
  }
  return (
    distanceToSegment(ax, ay, cx, cy, dx, dy) <= tol ||
    distanceToSegment(bx, by, cx, cy, dx, dy) <= tol ||
    distanceToSegment(cx, cy, ax, ay, bx, by) <= tol ||
    distanceToSegment(dx, dy, ax, ay, bx, by) <= tol
  );
}

function segmentHitsRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  tol: number,
): boolean {
  const minX = rx - tol;
  const maxX = rx + rw + tol;
  const minY = ry - tol;
  const maxY = ry + rh + tol;
  const inBox = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
  if (inBox(ax, ay) || inBox(bx, by)) {
    return true;
  }
  return (
    segmentsIntersect(ax, ay, bx, by, minX, minY, maxX, minY) ||
    segmentsIntersect(ax, ay, bx, by, maxX, minY, maxX, maxY) ||
    segmentsIntersect(ax, ay, bx, by, maxX, maxY, minX, maxY) ||
    segmentsIntersect(ax, ay, bx, by, minX, maxY, minX, minY)
  );
}

function hitTestStrokeSweep(
  el: PageStrokeElement,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  width: number,
): boolean {
  const tol = Math.max(0.025, 16 / Math.max(1, width));
  if (el.kind === 'freehand' && el.points && el.points.length > 0) {
    if (el.points.length === 1) {
      const p0 = el.points[0]!;
      return distanceToSegment(p0.x, p0.y, ax, ay, bx, by) <= tol;
    }
    for (let i = 1; i < el.points.length; i += 1) {
      const p0 = el.points[i - 1]!;
      const p1 = el.points[i]!;
      if (segmentsIntersectOrClose(ax, ay, bx, by, p0.x, p0.y, p1.x, p1.y, tol)) {
        return true;
      }
    }
    return false;
  }
  if ((el.kind === 'line' || el.kind === 'arrow') && el.points && el.points.length >= 2) {
    const p0 = el.points[0]!;
    const p1 = el.points[1]!;
    return segmentsIntersectOrClose(ax, ay, bx, by, p0.x, p0.y, p1.x, p1.y, tol);
  }
  return segmentHitsRect(ax, ay, bx, by, el.x, el.y, el.w, el.h, tol);
}

function drawRoughElements(
  svg: SVGSVGElement,
  elements: PageStrokeElement[],
  width: number,
  height: number,
): void {
  svg.replaceChildren();
  const rc = rough.svg(svg);

  for (const el of elements) {
    const roughness = el.sketchy ? 1.35 : 0;
    const opts = {
      stroke: el.strokeColor,
      strokeWidth: el.strokeWidth,
      roughness,
      bowing: el.sketchy ? 1.1 : 0,
      fill: el.fillColor ?? undefined,
    };

    if (el.kind === 'freehand' && el.points && el.points.length >= 2) {
      const pts: [number, number][] = el.points.map((p) => [p.x * width, p.y * height]);
      svg.appendChild(rc.linearPath(pts, { ...opts, roughness: el.sketchy ? 0.5 : 0 }));
    } else if (el.kind === 'rect') {
      svg.appendChild(
        rc.rectangle(el.x * width, el.y * height, Math.max(2, el.w * width), Math.max(2, el.h * height), opts),
      );
    } else if (el.kind === 'ellipse') {
      const cx = (el.x + el.w / 2) * width;
      const cy = (el.y + el.h / 2) * height;
      svg.appendChild(
        rc.ellipse(cx, cy, Math.max(4, el.w * width), Math.max(4, el.h * height), opts),
      );
    } else if ((el.kind === 'line' || el.kind === 'arrow') && el.points && el.points.length >= 2) {
      const p0 = el.points[0]!;
      const p1 = el.points[1]!;
      const x1 = p0.x * width;
      const y1 = p0.y * height;
      const x2 = p1.x * width;
      const y2 = p1.y * height;
      svg.appendChild(rc.line(x1, y1, x2, y2, opts));
      if (el.kind === 'arrow') {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const headLen = 11;
        const ax = x2 - headLen * Math.cos(angle - Math.PI / 6);
        const ay = y2 - headLen * Math.sin(angle - Math.PI / 6);
        const bx = x2 - headLen * Math.cos(angle + Math.PI / 6);
        const by = y2 - headLen * Math.sin(angle + Math.PI / 6);
        svg.appendChild(rc.line(x2, y2, ax, ay, opts));
        svg.appendChild(rc.line(x2, y2, bx, by, opts));
      }
    } else if (el.kind === 'text' && el.text) {
      const textNode = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      textNode.setAttribute('x', String(el.x * width));
      textNode.setAttribute('y', String(el.y * height + 14));
      textNode.setAttribute('fill', el.strokeColor);
      textNode.setAttribute('font-size', '14');
      textNode.setAttribute('font-family', 'var(--rm-font-text)');
      textNode.textContent = el.text;
      svg.appendChild(textNode);
    }
  }
}

const PageInkLayerImpl: React.FC<PageInkLayerProps> = ({
  docId,
  docFingerprint,
  pageNumber,
  width,
  height,
}) => {
  const inkTool = useWorkspaceStore((s) => s.inkTool);
  const inkColor = useWorkspaceStore((s) => s.inkColor);
  const inkWidth = useWorkspaceStore((s) => s.inkWidth);
  const inkSketchy = useWorkspaceStore((s) => s.inkSketchy);
  const zHoldActive = useWorkspaceStore((s) => s.zHoldActive);
  const zModeActive = useWorkspaceStore((s) => s.zModeActive);
  const zEraseActive = useWorkspaceStore((s) => s.zEraseActive);
  const zAreaActive = useWorkspaceStore((s) => s.zAreaActive);
  const isHighlightOverride = zHoldActive || zModeActive || zEraseActive || zAreaActive;
  const recordId = getInkPageKey(docId, pageNumber);
  const elements = useWorkspaceStore((s) => s.inkElementsByPage[recordId]) ?? EMPTY_ELEMENTS;
  const hydrateInkPage = useWorkspaceStore((s) => s.hydrateInkPage);
  const setInkElementsPreview = useWorkspaceStore((s) => s.setInkElementsPreview);
  const commitInkElements = useWorkspaceStore((s) => s.commitInkElements);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draft, setDraft] = useState<PageStrokeElement | null>(null);
  const [textDraftPos, setTextDraftPos] = useState<NormalizedPoint | null>(null);
  const [textDraftVal, setTextDraftVal] = useState('');

  const drawingRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    points: NormalizedPoint[];
  }>({ active: false, startX: 0, startY: 0, points: [] });

  const eraserRef = useRef<{
    active: boolean;
    lastPt: NormalizedPoint;
    initialElements: PageStrokeElement[];
    workingElements: PageStrokeElement[];
  }>({
    active: false,
    lastPt: { x: 0, y: 0 },
    initialElements: [],
    workingElements: [],
  });

  useEffect(() => {
    void hydrateInkPage(docId, docFingerprint, pageNumber);
  }, [docId, docFingerprint, pageNumber, hydrateInkPage]);

  useEffect(() => {
    if (!isHighlightOverride) return;
    if (drawingRef.current.active) {
      drawingRef.current.active = false;
      setDraft(null);
    }
    if (eraserRef.current.active) {
      eraserRef.current.active = false;
      const { initialElements, workingElements } = eraserRef.current;
      if (workingElements.length !== initialElements.length) {
        setInkElementsPreview(docId, pageNumber, initialElements);
      }
    }
  }, [isHighlightOverride, docId, pageNumber, setInkElementsPreview]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const all = draft ? [...elements, draft] : elements;
    drawRoughElements(svg, all, width, height);
  }, [elements, draft, width, height]);

  const toNorm = (clientX: number, clientY: number): NormalizedPoint => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0 || box.height <= 0) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (clientY - box.top) / box.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (inkTool === 'none' || isHighlightOverride || e.button !== 0) return;
    e.stopPropagation();
    const pt = toNorm(e.clientX, e.clientY);

    if (inkTool === 'eraser') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const next = elements.filter(
        (el) => !hitTestStrokeSweep(el, pt.x, pt.y, pt.x, pt.y, width),
      );
      eraserRef.current = {
        active: true,
        lastPt: pt,
        initialElements: elements,
        workingElements: next,
      };
      if (next.length !== elements.length) {
        setInkElementsPreview(docId, pageNumber, next);
      }
      return;
    }

    if (inkTool === 'text') {
      setTextDraftPos(pt);
      setTextDraftVal('');
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = {
      active: true,
      startX: pt.x,
      startY: pt.y,
      points: [pt],
    };

    if (inkTool === 'freehand') {
      setDraft({
        id: createId(),
        kind: 'freehand',
        points: [pt],
        x: pt.x,
        y: pt.y,
        w: 0,
        h: 0,
        strokeColor: inkColor,
        fillColor: null,
        strokeWidth: inkWidth,
        sketchy: inkSketchy,
      });
    } else {
      setDraft({
        id: createId(),
        kind: inkTool,
        points: [pt, pt],
        x: pt.x,
        y: pt.y,
        w: 0,
        h: 0,
        strokeColor: inkColor,
        fillColor: null,
        strokeWidth: inkWidth,
        sketchy: inkSketchy,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (inkTool === 'eraser' && eraserRef.current.active) {
      const pt = toNorm(e.clientX, e.clientY);
      const prevPt = eraserRef.current.lastPt;
      eraserRef.current.lastPt = pt;
      const working = eraserRef.current.workingElements;
      const next = working.filter(
        (el) => !hitTestStrokeSweep(el, prevPt.x, prevPt.y, pt.x, pt.y, width),
      );
      if (next.length !== working.length) {
        eraserRef.current.workingElements = next;
        setInkElementsPreview(docId, pageNumber, next);
      }
      return;
    }

    if (!drawingRef.current.active) return;
    const pt = toNorm(e.clientX, e.clientY);

    if (inkTool === 'freehand') {
      drawingRef.current.points.push(pt);
      const pts = drawingRef.current.points;
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              points: [...pts],
              x: minX,
              y: minY,
              w: Math.max(...xs) - minX,
              h: Math.max(...ys) - minY,
            }
          : null,
      );
    } else if (draft) {
      const sx = drawingRef.current.startX;
      const sy = drawingRef.current.startY;
      setDraft({
        ...draft,
        points: [{ x: sx, y: sy }, pt],
        x: Math.min(sx, pt.x),
        y: Math.min(sy, pt.y),
        w: Math.abs(pt.x - sx),
        h: Math.abs(pt.y - sy),
      });
    }
  };

  const finishEraserSweep = () => {
    if (!eraserRef.current.active) return;
    eraserRef.current.active = false;
    const { initialElements, workingElements } = eraserRef.current;
    if (workingElements.length !== initialElements.length) {
      void commitInkElements(docId, docFingerprint, pageNumber, initialElements, workingElements);
    }
  };

  const handlePointerUp = () => {
    if (eraserRef.current.active) {
      finishEraserSweep();
      return;
    }
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    if (draft && inkTool !== 'eraser') {
      const finalized =
        draft.kind === 'freehand' && draft.points && draft.points.length === 1
          ? {
              ...draft,
              points: [
                draft.points[0]!,
                {
                  x: Math.min(1, draft.points[0]!.x + 0.0015),
                  y: Math.min(1, draft.points[0]!.y + 0.0015),
                },
              ],
            }
          : draft;
      const next = [...elements, finalized];
      setDraft(null);
      void commitInkElements(docId, docFingerprint, pageNumber, elements, next);
    } else {
      setDraft(null);
    }
  };

  const handlePointerCancel = () => {
    if (eraserRef.current.active) {
      finishEraserSweep();
    }
    drawingRef.current.active = false;
    setDraft(null);
  };

  const commitTextDraft = () => {
    if (textDraftPos && textDraftVal.trim()) {
      const newEl: PageStrokeElement = {
        id: createId(),
        kind: 'text',
        x: textDraftPos.x,
        y: textDraftPos.y,
        w: 0.25,
        h: 0.04,
        strokeColor: inkColor,
        fillColor: null,
        strokeWidth: inkWidth,
        sketchy: false,
        text: textDraftVal.trim(),
      };
      void commitInkElements(docId, docFingerprint, pageNumber, elements, [...elements, newEl]);
    }
    setTextDraftPos(null);
    setTextDraftVal('');
  };

  return (
    <>
      <svg
        ref={svgRef}
        className="rm-ink-svg"
        width={width}
        height={height}
        style={{
          pointerEvents: inkTool !== 'none' && !isHighlightOverride ? 'auto' : 'none',
          touchAction: inkTool !== 'none' && !isHighlightOverride ? 'none' : 'auto',
          cursor:
            isHighlightOverride
              ? 'default'
              : inkTool === 'eraser'
                ? ERASER_CURSOR
                : inkTool === 'text'
                  ? 'text'
                  : inkTool !== 'none'
                    ? 'crosshair'
                    : 'default',
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      />

      {textDraftPos && (
        <input
          type="text"
          autoFocus
          className="rm-input"
          style={{
            position: 'absolute',
            left: `${textDraftPos.x * 100}%`,
            top: `${textDraftPos.y * 100}%`,
            zIndex: 10,
            fontSize: 13,
            padding: '2px 6px',
            minWidth: 140,
          }}
          placeholder="Type margin note..."
          value={textDraftVal}
          onChange={(e) => setTextDraftVal(e.target.value)}
          onBlur={commitTextDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitTextDraft();
            if (e.key === 'Escape') {
              setTextDraftPos(null);
              setTextDraftVal('');
            }
          }}
        />
      )}
    </>
  );
};

export const PageInkLayer = React.memo(PageInkLayerImpl);
