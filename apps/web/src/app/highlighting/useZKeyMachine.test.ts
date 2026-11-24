import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_USER_SETTINGS } from '@rulmark/shared';

vi.mock('../engine/pdfEngine.js', () => ({
  pdfEngine: {
    beginSwitch: vi.fn(),
    getEpoch: vi.fn(() => 0),
    clearCaches: vi.fn(),
  },
  configurePdfjsWorker: vi.fn(),
}));

import {
  commitSelectionAsHighlight,
  extractSelectionFromDom,
  matchesBinding,
} from './useZKeyMachine.js';
import { useSettingsStore } from '../store/useSettingsStore.js';
import { useWorkspaceStore } from '../store/useWorkspaceStore.js';

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({ left, top, width, height }),
  } as DOMRect;
}

describe('extractSelectionFromDom and Z-highlight commit', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    useSettingsStore.setState({ settings: structuredClone(DEFAULT_USER_SETTINGS) });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.getSelection()?.removeAllRanges();
  });

  it('extracts character-exact offsets, pads +1.5px vertically, and ignores non-textLayer nodes', () => {
    const stage = document.createElement('div');
    stage.className = 'rm-page-stage';
    stage.dataset.pageNumber = '2';
    stage.getBoundingClientRect = () => makeRect(100, 100, 500, 1000);

    const textLayer = document.createElement('div');
    textLayer.className = 'textLayer';

    const span1 = document.createElement('span');
    span1.dataset.itemIdx = '4';
    const text1 = document.createTextNode('Active ');
    span1.appendChild(text1);

    const span2 = document.createElement('span');
    span2.dataset.itemIdx = '5';
    const text2 = document.createTextNode('recall strengthens');
    span2.appendChild(text2);

    const span3 = document.createElement('span');
    span3.dataset.itemIdx = '6';
    const text3 = document.createTextNode('memory');
    span3.appendChild(text3);

    const badge = document.createElement('div');
    badge.className = 'rm-page-number-badge';
    badge.textContent = 'p. 2';

    textLayer.append(span1, span2, span3);
    stage.append(textLayer, badge);
    document.body.appendChild(stage);

    const origCreateRange = document.createRange.bind(document);
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const r = origCreateRange();
      r.getClientRects = () => {
        if (r.startContainer === text1) {
          return [makeRect(150, 200, 45, 14)] as unknown as DOMRectList;
        }
        if (r.startContainer === text2) {
          return [makeRect(198, 200, 62, 14)] as unknown as DOMRectList;
        }
        if (r.startContainer === text3) {
          return [makeRect(150, 230, 55, 14)] as unknown as DOMRectList;
        }
        return [] as unknown as DOMRectList;
      };
      r.getBoundingClientRect = () => makeRect(150, 200, 110, 44);
      return r;
    });

    const selectionRange = origCreateRange();
    selectionRange.setStart(text1, 2);
    selectionRange.setEnd(text3, 4);
    selectionRange.getBoundingClientRect = () => makeRect(150, 200, 110, 44);

    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(selectionRange);

    const extracted = extractSelectionFromDom(sel);
    expect(extracted).not.toBeNull();
    expect(extracted!.startPage).toBe(2);
    expect(extracted!.endPage).toBe(2);
    expect(extracted!.textAnchor.startItemIndex).toBe(4);
    expect(extracted!.textAnchor.startCharOffset).toBe(2);
    expect(extracted!.textAnchor.endItemIndex).toBe(6);
    expect(extracted!.textAnchor.endCharOffset).toBe(4);

    const rects = extracted!.pageSegments[0]!.rects;
    expect(rects).toHaveLength(2);
    expect(rects[0]!.x).toBeCloseTo((150 - 100) / 500, 4);
    expect(rects[0]!.w).toBeCloseTo((260 - 150) / 500, 4);
    expect(rects[0]!.y).toBeCloseTo(0.0985, 4);
    expect(rects[0]!.h).toBeCloseTo(0.017, 4);
  });

  it('auto-triggers define on highlight only when instantDefineEnabled is toggled ON', async () => {
    const commitHighlight = vi.fn(async (rec) => rec);
    const lookupAndShowDefine = vi.fn(async () => undefined);

    useWorkspaceStore.setState({
      activeDoc: {
        id: 'doc-1',
        userId: null,
        contentFingerprint: 'fp-1',
        fileSizeBytes: 100,
        title: 'Test Doc',
        originalFilename: 'test.pdf',
        author: null,
        pageCount: 1,
        storageMode: 'sample',
        localPathOrKey: null,
        mountId: null,
        readingStatus: 'reading',
        isPinned: false,
        lastPage: 1,
        lastScrollYRatio: 0,
        lastZoomMode: 'fit-width',
        lastZoomScale: 1,
        tags: [],
        lastOpenedAt: null,
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
        deletedAt: null,
        syncVersion: 0,
      },
      activeSwatchId: 'amber',
      activeCustomHex: null,
      commitHighlight,
      lookupAndShowDefine,
    });

    const sampleExtracted = {
      startPage: 1,
      endPage: 1,
      pageSegments: [{ pageNumber: 1, rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }] }],
      textAnchor: {
        exactQuote: 'long term potentiation in synapses',
        prefix: '',
        suffix: '',
        startPage: 1,
        endPage: 1,
        startItemIndex: 0,
        startCharOffset: 0,
        endItemIndex: 0,
        endCharOffset: 34,
      },
      anchorX: 250,
      anchorY: 300,
    };

    const first = await commitSelectionAsHighlight(sampleExtracted, { colorPresetId: 'sage' });
    expect(first?.colorPresetId).toBe('sage');
    expect(lookupAndShowDefine).not.toHaveBeenCalled();

    useSettingsStore.setState({
      settings: {
        ...DEFAULT_USER_SETTINGS,
        highlighting: {
          ...DEFAULT_USER_SETTINGS.highlighting,
          instantDefineEnabled: true,
          defineAutoTriggerOnHighlight: true,
        },
      },
    });

    await commitSelectionAsHighlight(sampleExtracted);
    expect(lookupAndShowDefine).toHaveBeenCalledTimes(1);
    expect(lookupAndShowDefine).toHaveBeenCalledWith(
      'long term potentiation in synapses',
      1,
      250,
      300,
    );
  });

  it('matches single-source user bindings accurately without duplicate triggers', () => {
    const base = {
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    };
    expect(matchesBinding({ ...base, key: 'w', code: 'KeyW' }, DEFAULT_USER_SETTINGS.shortcuts.keybindings.openBoard)).toBe(true);
    expect(matchesBinding({ ...base, key: 'c', code: 'KeyC' }, DEFAULT_USER_SETTINGS.shortcuts.keybindings.openBoard)).toBe(false);
    expect(matchesBinding({ ...base, key: 'k', code: 'KeyK', ctrlKey: true }, DEFAULT_USER_SETTINGS.shortcuts.keybindings.commandPalette)).toBe(true);
    expect(matchesBinding({ ...base, key: 'p', code: 'KeyP' }, DEFAULT_USER_SETTINGS.shortcuts.keybindings.commandPalette)).toBe(false);
    expect(matchesBinding({ ...base, key: 'b', code: 'KeyB', altKey: true }, 'Alt+KeyB')).toBe(true);
  });
});
