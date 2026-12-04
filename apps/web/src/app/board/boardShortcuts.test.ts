import { DEFAULT_KEYBINDINGS } from '@rulmark/shared';
import { describe, expect, it } from 'vitest';
import {
  BOARD_MAX_ZOOM,
  BOARD_MIN_ZOOM,
  formatKeybindingLabel,
  resolveBoardToolShortcut,
  zoomViewportAtPoint,
} from './boardUtils.js';

describe('zoomViewportAtPoint', () => {
  it('keeps the world point under the cursor anchored across zoom changes', () => {
    const start = { x: 40, y: 40, zoom: 1 };
    const anchorX = 240;
    const anchorY = 140;
    const worldBeforeX = (anchorX - start.x) / start.zoom;
    const worldBeforeY = (anchorY - start.y) / start.zoom;

    const zoomedIn = zoomViewportAtPoint(start, anchorX, anchorY, 1.85);
    const screenAfterX = zoomedIn.x + worldBeforeX * zoomedIn.zoom;
    const screenAfterY = zoomedIn.y + worldBeforeY * zoomedIn.zoom;

    expect(zoomedIn.zoom).toBeCloseTo(1.85, 6);
    expect(screenAfterX).toBeCloseTo(anchorX, 6);
    expect(screenAfterY).toBeCloseTo(anchorY, 6);
  });

  it('clamps zoom within board min and max bounds while preserving anchor math', () => {
    const start = { x: 0, y: 0, zoom: 1 };
    const overMax = zoomViewportAtPoint(start, 100, 100, 10);
    expect(overMax.zoom).toBe(BOARD_MAX_ZOOM);

    const underMin = zoomViewportAtPoint(start, 100, 100, 0.01);
    expect(underMin.zoom).toBe(BOARD_MIN_ZOOM);
  });
});

describe('resolveBoardToolShortcut', () => {
  const base = {
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
  };

  it('maps every toolbar tool shortcut in editable board mode', () => {
    const cases: Array<[string, string]> = [
      ['v', 'select'],
      ['h', 'pan'],
      ['p', 'freehand'],
      ['r', 'rect'],
      ['o', 'ellipse'],
      ['a', 'arrow'],
      ['l', 'line'],
      ['t', 'text'],
      ['s', 'sticky'],
      ['e', 'eraser'],
    ];
    for (const [key, expectedTool] of cases) {
      expect(resolveBoardToolShortcut({ ...base, key }, false)).toEqual({
        type: 'tool',
        tool: expectedTool,
      });
    }
  });

  it('maps color keys 1 to 6, undo/redo, zoom, and delete', () => {
    expect(resolveBoardToolShortcut({ ...base, key: '3' }, false)).toEqual({
      type: 'color',
      index: 2,
    });
    expect(
      resolveBoardToolShortcut({ ...base, key: 'z', ctrlKey: true }, false),
    ).toEqual({ type: 'undo' });
    expect(
      resolveBoardToolShortcut({ ...base, key: 'z', metaKey: true, shiftKey: true }, false),
    ).toEqual({ type: 'redo' });
    expect(resolveBoardToolShortcut({ ...base, key: 'y', ctrlKey: true }, false)).toEqual({
      type: 'redo',
    });
    expect(resolveBoardToolShortcut({ ...base, key: '=' }, false)).toEqual({ type: 'zoom_in' });
    expect(resolveBoardToolShortcut({ ...base, key: '-' }, false)).toEqual({ type: 'zoom_out' });
    expect(resolveBoardToolShortcut({ ...base, key: '0' }, false)).toEqual({
      type: 'zoom_reset',
    });
    expect(resolveBoardToolShortcut({ ...base, key: 'Delete' }, false)).toEqual({
      type: 'delete',
    });
  });

  it('restricts mutating shortcuts when board is readOnly', () => {
    expect(resolveBoardToolShortcut({ ...base, key: 'p' }, true)).toBeNull();
    expect(resolveBoardToolShortcut({ ...base, key: 'Delete' }, true)).toBeNull();
    expect(resolveBoardToolShortcut({ ...base, key: 'h' }, true)).toEqual({
      type: 'tool',
      tool: 'pan',
    });
    expect(resolveBoardToolShortcut({ ...base, key: '=' }, true)).toEqual({ type: 'zoom_in' });
  });

  it('respects user-customized board shortcuts without leaving old keys active', () => {
    const customKb = {
      ...DEFAULT_KEYBINDINGS,
      boardPen: 'KeyB',
      boardSelect: 'KeyM',
    };
    expect(resolveBoardToolShortcut({ ...base, key: 'b', code: 'KeyB' }, false, customKb)).toEqual({
      type: 'tool',
      tool: 'freehand',
    });
    expect(resolveBoardToolShortcut({ ...base, key: 'p', code: 'KeyP' }, false, customKb)).toBeNull();
    expect(resolveBoardToolShortcut({ ...base, key: 'm', code: 'KeyM' }, false, customKb)).toEqual({
      type: 'tool',
      tool: 'select',
    });
    expect(formatKeybindingLabel('Mod+KeyK')).toBe('Ctrl/Cmd+K');
    expect(formatKeybindingLabel('KeyW')).toBe('W');
    expect(formatKeybindingLabel('Equal')).toBe('=');
  });
});
