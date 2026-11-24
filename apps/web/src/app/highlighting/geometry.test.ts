import { describe, expect, it } from 'vitest';
import type {
  DocumentRecord,
  HighlightRecord,
  NormalizedRect,
  VocabEntryRecord,
} from '@rulmark/shared';
import {
  exportHighlightsJson,
  exportHighlightsMarkdown,
  exportVocabAnkiTsv,
  mergeLineRects,
  mergeOverlappingHighlights,
  subtractHighlightRange,
} from './geometry.js';

function makeHighlight(overrides: Partial<HighlightRecord> = {}): HighlightRecord {
  const now = '2026-12-07T10:00:00.000Z';
  return {
    id: 'hl-1',
    userId: null,
    documentId: 'doc-1',
    documentFingerprint: 'fp-1',
    kind: 'text_highlight',
    startPage: 1,
    endPage: 1,
    pageSegments: [
      {
        pageNumber: 1,
        rects: [{ x: 0.1, y: 0.2, w: 0.5, h: 0.02 }],
      },
    ],
    textAnchor: {
      exactQuote: 'Active recall strengthens durable memory traces',
      prefix: 'Research shows ',
      suffix: ' across weeks.',
      startPage: 1,
      endPage: 1,
      startItemIndex: 0,
      startCharOffset: 0,
      endItemIndex: 0,
      endCharOffset: 47,
    },
    colorPresetId: 'amber',
    customHex: null,
    opacity: 0.34,
    blendMode: 'auto',
    semanticLabel: 'Key Idea',
    noteMarkdown: null,
    cropKey: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncVersion: 0,
    ...overrides,
  };
}

function makeDoc(): DocumentRecord {
  const now = '2026-12-07T10:00:00.000Z';
  return {
    id: 'doc-1',
    userId: null,
    contentFingerprint: 'fp-1',
    fileSizeBytes: 1024,
    title: 'Cognitive Study Methods',
    originalFilename: '01-cognitive-study-methods.pdf',
    author: 'Rulmark Press',
    pageCount: 4,
    storageMode: 'sample',
    localPathOrKey: '/pdfs/doc-1.pdf',
    mountId: null,
    readingStatus: 'reading',
    isPinned: false,
    lastPage: 1,
    lastScrollYRatio: 0,
    lastZoomMode: 'fit-width',
    lastZoomScale: 1,
    tags: ['study'],
    lastOpenedAt: now,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    syncVersion: 0,
  };
}

describe('highlighting geometry engine', () => {
  it('merges same-line rects within +/-2px normalized tolerance without merging columns or distinct lines', () => {
    const rects: NormalizedRect[] = [
      { x: 0.1, y: 0.2, w: 0.08, h: 0.018 },
      { x: 0.185, y: 0.2015, w: 0.12, h: 0.0175 },
      { x: 0.55, y: 0.2, w: 0.12, h: 0.018 },
      { x: 0.1, y: 0.24, w: 0.2, h: 0.018 },
    ];

    const merged = mergeLineRects(rects);
    expect(merged).toHaveLength(3);
    expect(merged[0]!.x).toBeCloseTo(0.1, 4);
    expect(merged[0]!.w).toBeCloseTo(0.205, 4);
    expect(merged[1]!.x).toBeCloseTo(0.55, 4);
    expect(merged[2]!.y).toBeCloseTo(0.24, 4);
  });

  it('removes whole highlight in whole precision mode when overlapped', () => {
    const existing = makeHighlight();
    const out = subtractHighlightRange(
      existing,
      {
        startPage: 1,
        endPage: 1,
        textAnchor: {
          startPage: 1,
          endPage: 1,
          startItemIndex: 0,
          startCharOffset: 7,
          endItemIndex: 0,
          endCharOffset: 13,
        },
      },
      'whole',
    );
    expect(out).toEqual([]);
  });

  it('trims and splits highlights cleanly in segment precision mode', () => {
    const existing = makeHighlight();

    const split = subtractHighlightRange(
      existing,
      {
        startPage: 1,
        endPage: 1,
        textAnchor: {
          startPage: 1,
          endPage: 1,
          startItemIndex: 0,
          startCharOffset: 14,
          endItemIndex: 0,
          endCharOffset: 26,
        },
        pageSegments: [
          {
            pageNumber: 1,
            rects: [{ x: 0.25, y: 0.2, w: 0.1, h: 0.02 }],
          },
        ],
      },
      'segment',
    );

    expect(split).toHaveLength(2);
    expect(split[0]!.textAnchor?.startCharOffset).toBe(0);
    expect(split[0]!.textAnchor?.endCharOffset).toBe(14);
    expect(split[0]!.textAnchor?.exactQuote).toBe('Active recall');

    expect(split[1]!.textAnchor?.startCharOffset).toBe(26);
    expect(split[1]!.textAnchor?.endCharOffset).toBe(47);
    expect(split[1]!.textAnchor?.exactQuote).toBe('durable memory traces');
    expect(split[1]!.id).not.toBe(split[0]!.id);
  });

  it('partitions multi-line same-page middle split without duplicating rects', () => {
    const existing = makeHighlight({
      pageSegments: [
        {
          pageNumber: 1,
          rects: [
            { x: 0.1, y: 0.1, w: 0.8, h: 0.02 },
            { x: 0.1, y: 0.14, w: 0.8, h: 0.02 },
            { x: 0.1, y: 0.18, w: 0.8, h: 0.02 },
            { x: 0.1, y: 0.22, w: 0.8, h: 0.02 },
          ],
        },
      ],
      textAnchor: {
        exactQuote: 'line one line two line three line four',
        prefix: '',
        suffix: '',
        startPage: 1,
        endPage: 1,
        startItemIndex: 1,
        startCharOffset: 0,
        endItemIndex: 4,
        endCharOffset: 9,
      },
    });

    const split = subtractHighlightRange(
      existing,
      {
        startPage: 1,
        endPage: 1,
        textAnchor: {
          startPage: 1,
          endPage: 1,
          startItemIndex: 2,
          startCharOffset: 2,
          endItemIndex: 2,
          endCharOffset: 6,
        },
        pageSegments: [
          {
            pageNumber: 1,
            rects: [{ x: 0.3, y: 0.14, w: 0.25, h: 0.02 }],
          },
        ],
      },
      'segment',
    );

    expect(split).toHaveLength(2);
    const leftRects = split[0]!.pageSegments[0]!.rects;
    const rightRects = split[1]!.pageSegments[0]!.rects;
    expect(leftRects).toHaveLength(2);
    expect(rightRects).toHaveLength(3);
    expect(leftRects[0]!.y).toBeCloseTo(0.1, 4);
    expect(leftRects[1]!.y).toBeCloseTo(0.14, 4);
    expect(leftRects[1]!.w).toBeCloseTo(0.2, 4);
    expect(rightRects[0]!.y).toBeCloseTo(0.14, 4);
    expect(rightRects[0]!.x).toBeCloseTo(0.55, 4);
    expect(rightRects[1]!.y).toBeCloseTo(0.18, 4);
    expect(rightRects[2]!.y).toBeCloseTo(0.22, 4);
  });

  it('union-merges overlapping same-color highlights and splits/stacks different colors', () => {
    const first = makeHighlight({
      id: 'hl-a',
      colorPresetId: 'amber',
      noteMarkdown: 'Important finding',
      pageSegments: [{ pageNumber: 1, rects: [{ x: 0.1, y: 0.2, w: 0.2, h: 0.02 }] }],
      textAnchor: {
        exactQuote: 'Active recall',
        prefix: '',
        suffix: '',
        startPage: 1,
        endPage: 1,
        startItemIndex: 0,
        startCharOffset: 0,
        endItemIndex: 0,
        endCharOffset: 13,
      },
    });

    const sameColorOverlap = makeHighlight({
      id: 'hl-b',
      colorPresetId: 'amber',
      noteMarkdown: null,
      pageSegments: [{ pageNumber: 1, rects: [{ x: 0.22, y: 0.2, w: 0.2, h: 0.02 }] }],
      textAnchor: {
        exactQuote: 'recall strengthens',
        prefix: '',
        suffix: '',
        startPage: 1,
        endPage: 1,
        startItemIndex: 0,
        startCharOffset: 7,
        endItemIndex: 0,
        endCharOffset: 25,
      },
    });

    const mergedSame = mergeOverlappingHighlights([first], sameColorOverlap, 'replace');
    expect(mergedSame).toHaveLength(1);
    expect(mergedSame[0]!.textAnchor?.startCharOffset).toBe(0);
    expect(mergedSame[0]!.textAnchor?.endCharOffset).toBe(25);
    expect(mergedSame[0]!.noteMarkdown).toBe('Important finding');
    expect(mergedSame[0]!.pageSegments[0]!.rects).toHaveLength(1);
    expect(mergedSame[0]!.pageSegments[0]!.rects[0]!.w).toBeCloseTo(0.32, 4);

    const diffColorReplace = makeHighlight({
      id: 'hl-c',
      colorPresetId: 'sage',
      pageSegments: [{ pageNumber: 1, rects: [{ x: 0.15, y: 0.2, w: 0.1, h: 0.02 }] }],
      textAnchor: {
        exactQuote: 'recall',
        prefix: '',
        suffix: '',
        startPage: 1,
        endPage: 1,
        startItemIndex: 0,
        startCharOffset: 7,
        endItemIndex: 0,
        endCharOffset: 13,
      },
    });

    const replaced = mergeOverlappingHighlights([first], diffColorReplace, 'replace');
    expect(replaced).toHaveLength(2);
    expect(replaced[0]!.colorPresetId).toBe('amber');
    expect(replaced[0]!.textAnchor?.endCharOffset).toBe(7);
    expect(replaced[1]!.colorPresetId).toBe('sage');

    const stacked = mergeOverlappingHighlights([first], diffColorReplace, 'stack');
    expect(stacked).toHaveLength(2);
    expect(stacked[0]!.textAnchor?.endCharOffset).toBe(13);
  });

  it('exports clean markdown, json, and Anki TSV without emojis or em-dashes', () => {
    const doc = makeDoc();
    const hl = makeHighlight({ noteMarkdown: 'Test note' });
    const vocab: VocabEntryRecord[] = [
      {
        id: 'v-1',
        userId: null,
        documentId: doc.id,
        documentFingerprint: doc.contentFingerprint,
        pageNumber: 1,
        term: 'ephemeral',
        lemma: 'ephemeral',
        oneWord: 'brief',
        concise: 'Lasting for a very short time.',
        comprehensive: 'Transitory or fleeting in nature.',
        partOfSpeech: 'adjective',
        phonetic: null,
        synonyms: ['fleeting', 'transient'],
        example: 'Ephemeral memory traces fade rapidly.',
        userNote: 'Review before exam',
        masteryLevel: 'learning',
        createdAt: '2026-12-07T10:00:00.000Z',
        updatedAt: '2026-12-07T10:00:00.000Z',
        deletedAt: null,
        syncVersion: 0,
      },
    ];

    const md = exportHighlightsMarkdown(doc, [hl], vocab);
    expect(md).toContain('# Cognitive Study Methods');
    expect(md).toContain('> Active recall strengthens durable memory traces');
    expect(md).toContain('Note: Test note');
    expect(md).toContain('**ephemeral**');
    expect(md).not.toMatch(/\u2014/);

    const json = exportHighlightsJson(doc, [hl], vocab);
    const parsed = JSON.parse(json) as { highlights: unknown[]; vocab: unknown[] };
    expect(parsed.highlights).toHaveLength(1);
    expect(parsed.vocab).toHaveLength(1);

    const tsv = exportVocabAnkiTsv(vocab, doc.title);
    expect(tsv.split('\t')).toHaveLength(9);
    expect(tsv).toContain('ephemeral\tephemeral\tadjective');
  });
});
