import type {
  DocumentRecord,
  FlashcardReviewRecord,
  HighlightRecord,
  VocabEntryRecord,
} from '@rulmark/shared';
import { describe, expect, it } from 'vitest';
import {
  buildFlashcardDeck,
  computeNextSm2Schedule,
  deriveMasteryFromSchedule,
  formatIntervalLabel,
} from './flashcards.js';

const NOW = new Date('2026-12-08T10:00:00.000Z');

function makeDoc(id: string, title: string): DocumentRecord {
  return {
    id,
    userId: null,
    contentFingerprint: `fp-${id}`,
    fileSizeBytes: 2048,
    title,
    originalFilename: `${id}.pdf`,
    author: 'Author',
    pageCount: 10,
    storageMode: 'opfs',
    localPathOrKey: `/pdfs/${id}.pdf`,
    mountId: null,
    readingStatus: 'reading',
    isPinned: false,
    lastPage: 1,
    lastScrollYRatio: 0,
    lastZoomMode: 'fit-width',
    lastZoomScale: 1,
    tags: [],
    lastOpenedAt: null,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    deletedAt: null,
    syncVersion: 0,
  };
}

describe('SM-2 spaced repetition flashcards', () => {
  it('advances intervals across good/easy ratings and resets on again', () => {
    const first = computeNextSm2Schedule(null, 'good', NOW);
    expect(first.repetitions).toBe(1);
    expect(first.intervalDays).toBe(1);
    expect(first.lapses).toBe(0);

    const second = computeNextSm2Schedule(first, 'good', NOW);
    expect(second.repetitions).toBe(2);
    expect(second.intervalDays).toBe(6);

    const third = computeNextSm2Schedule(second, 'easy', NOW);
    expect(third.repetitions).toBe(3);
    expect(third.intervalDays).toBeGreaterThanOrEqual(14);
    expect(deriveMasteryFromSchedule(third.repetitions, third.intervalDays)).toBe(
      'mastered',
    );

    const lapsed = computeNextSm2Schedule(third, 'again', NOW);
    expect(lapsed.repetitions).toBe(0);
    expect(lapsed.intervalDays).toBe(0);
    expect(lapsed.lapses).toBe(1);
    expect(lapsed.easeFactor).toBeGreaterThanOrEqual(1.3);
    expect(formatIntervalLabel(lapsed.intervalDays)).toBe('10m');
  });

  it('builds a due deck from vocab entries and highlights while skipping future reviews', () => {
    const docs = [makeDoc('doc-1', 'Systems Notes'), makeDoc('doc-2', 'Grid Guide')];
    const vocab: VocabEntryRecord[] = [
      {
        id: 'voc-1',
        userId: null,
        documentId: 'doc-1',
        documentFingerprint: 'fp-doc-1',
        pageNumber: 2,
        term: 'idempotency',
        lemma: 'idempotency',
        oneWord: 'repeatable',
        concise: 'Property where repeating an operation has no extra effect.',
        comprehensive: 'Full definition.',
        partOfSpeech: 'noun',
        phonetic: null,
        synonyms: ['invariance'],
        example: null,
        userNote: null,
        masteryLevel: 'new',
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        deletedAt: null,
        syncVersion: 0,
      },
      {
        id: 'voc-2',
        userId: null,
        documentId: 'doc-2',
        documentFingerprint: 'fp-doc-2',
        pageNumber: 1,
        term: 'baseline',
        lemma: 'baseline',
        oneWord: 'reference',
        concise: 'A reference line for typography.',
        comprehensive: 'Full definition.',
        partOfSpeech: 'noun',
        phonetic: null,
        synonyms: [],
        example: null,
        userNote: null,
        masteryLevel: 'learning',
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        deletedAt: null,
        syncVersion: 0,
      },
    ];
    const highlights: HighlightRecord[] = [
      {
        id: 'hl-1',
        userId: null,
        documentId: 'doc-1',
        documentFingerprint: 'fp-doc-1',
        kind: 'text_highlight',
        startPage: 4,
        endPage: 4,
        pageSegments: [{ pageNumber: 4, rects: [{ x: 0.1, y: 0.1, w: 0.4, h: 0.02 }] }],
        textAnchor: {
          exactQuote: 'Quorum intersection guarantees safety.',
          prefix: '',
          suffix: '',
          startPage: 4,
          endPage: 4,
          startItemIndex: 0,
          startCharOffset: 0,
          endItemIndex: 0,
          endCharOffset: 38,
        },
        colorPresetId: 'amber',
        customHex: null,
        opacity: 0.34,
        blendMode: 'auto',
        semanticLabel: 'Claim',
        noteMarkdown: 'Why do quorums prevent split-brain?',
        cropKey: null,
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        deletedAt: null,
        syncVersion: 0,
      },
    ];
    const reviews: FlashcardReviewRecord[] = [
      {
        id: 'fc-vocab-voc-2',
        userId: null,
        sourceKind: 'vocab',
        sourceId: 'voc-2',
        documentId: 'doc-2',
        easeFactor: 2.5,
        intervalDays: 14,
        repetitions: 3,
        lapses: 0,
        dueAt: '2026-12-20T10:00:00.000Z',
        lastReviewedAt: NOW.toISOString(),
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        deletedAt: null,
        syncVersion: 0,
      },
    ];

    const deck = buildFlashcardDeck(vocab, highlights, docs, reviews, { now: NOW });
    expect(deck.totalCount).toBe(3);
    expect(deck.dueCount).toBe(2);
    expect(deck.newCount).toBe(2);
    expect(deck.masteredCount).toBe(1);
    expect(deck.cards.map((c) => c.sourceId)).toEqual(['voc-1', 'hl-1']);

    const doc1Only = buildFlashcardDeck(vocab, highlights, docs, reviews, {
      filter: 'current_doc',
      currentDocId: 'doc-1',
      now: NOW,
    });
    expect(doc1Only.totalCount).toBe(2);
  });
});
