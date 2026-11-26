import { DEFAULT_KEYBINDINGS, type Keybindings } from '@rulmark/shared';

export type BoardTool =
  | 'select'
  | 'pan'
  | 'freehand'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'line'
  | 'text'
  | 'sticky'
  | 'eraser';

export interface BoardViewport {
  x: number;
  y: number;
  zoom: number;
}

export const BOARD_MIN_ZOOM = 0.25;
export const BOARD_MAX_ZOOM = 3.0;

export function clampBoardZoom(zoom: number): number {
  return Math.max(BOARD_MIN_ZOOM, Math.min(BOARD_MAX_ZOOM, zoom));
}

export function zoomViewportAtPoint(
  viewport: BoardViewport,
  anchorX: number,
  anchorY: number,
  nextZoom: number,
): BoardViewport {
  const clampedZoom = clampBoardZoom(nextZoom);
  const currentZoom = Math.max(0.01, viewport.zoom);
  const worldX = (anchorX - viewport.x) / currentZoom;
  const worldY = (anchorY - viewport.y) / currentZoom;
  return {
    x: anchorX - worldX * clampedZoom,
    y: anchorY - worldY * clampedZoom,
    zoom: clampedZoom,
  };
}

export type BoardShortcutAction =
  | { type: 'tool'; tool: BoardTool }
  | { type: 'color'; index: number }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'zoom_in' }
  | { type: 'zoom_out' }
  | { type: 'zoom_reset' }
  | { type: 'delete' }
  | { type: 'escape' };

export interface ShortcutKeyInput {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export function matchesKeybindingCombo(e: ShortcutKeyInput, binding: string): boolean {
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

export function formatKeybindingLabel(raw: string): string {
  return raw
    .split('+')
    .map((part) => {
      if (part === 'Mod') return 'Ctrl/Cmd';
      if (part.startsWith('Key')) return part.slice(3);
      if (part.startsWith('Digit')) return part.slice(5);
      if (part === 'Equal') return '=';
      if (part === 'Minus') return '-';
      if (part === 'Slash') return '/';
      if (part === 'ArrowRight') return 'Right';
      if (part === 'ArrowLeft') return 'Left';
      return part;
    })
    .join('+');
}

export function resolveBoardToolShortcut(
  e: ShortcutKeyInput,
  readOnly: boolean,
  keybindings: Keybindings = DEFAULT_KEYBINDINGS,
): BoardShortcutAction | null {
  if (e.altKey) {
    return null;
  }
  const hasMod = e.ctrlKey || e.metaKey;
  const lower = e.key.toLowerCase();

  if (hasMod) {
    if (!readOnly && lower === 'z') {
      return e.shiftKey ? { type: 'redo' } : { type: 'undo' };
    }
    if (!readOnly && lower === 'y') {
      return { type: 'redo' };
    }
    if (e.key === '=' || e.key === '+') {
      return { type: 'zoom_in' };
    }
    if (e.key === '-' || e.key === '_') {
      return { type: 'zoom_out' };
    }
    if (e.key === '0') {
      return { type: 'zoom_reset' };
    }
  }

  if (e.key === 'Escape' && !hasMod && !e.shiftKey) {
    return { type: 'escape' };
  }

  if (matchesKeybindingCombo(e, keybindings.zoomIn)) {
    return { type: 'zoom_in' };
  }
  if (matchesKeybindingCombo(e, keybindings.zoomOut)) {
    return { type: 'zoom_out' };
  }
  if (matchesKeybindingCombo(e, keybindings.fitWidth)) {
    return { type: 'zoom_reset' };
  }

  if (readOnly) {
    if (matchesKeybindingCombo(e, keybindings.boardPan)) {
      return { type: 'tool', tool: 'pan' };
    }
    return null;
  }

  if (!hasMod && (e.key === 'Delete' || e.key === 'Backspace')) {
    return { type: 'delete' };
  }

  const toolBindings: Array<[BoardTool, string]> = [
    ['select', keybindings.boardSelect],
    ['pan', keybindings.boardPan],
    ['freehand', keybindings.boardPen],
    ['rect', keybindings.boardRect],
    ['ellipse', keybindings.boardEllipse],
    ['arrow', keybindings.boardArrow],
    ['line', keybindings.boardLine],
    ['text', keybindings.boardText],
    ['sticky', keybindings.boardSticky],
    ['eraser', keybindings.boardEraser],
  ];

  for (const [tool, binding] of toolBindings) {
    if (matchesKeybindingCombo(e, binding)) {
      return { type: 'tool', tool };
    }
  }

  if (!hasMod && !e.shiftKey && e.key >= '1' && e.key <= '6') {
    return { type: 'color', index: Number.parseInt(e.key, 10) - 1 };
  }

  return null;
}
