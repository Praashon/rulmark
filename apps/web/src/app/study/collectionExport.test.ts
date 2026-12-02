import type {
  CollectionRecord,
  DocumentRecord,
  HighlightRecord,
  VocabEntryRecord,
} from '@rulmark/shared';
import { describe, expect, it } from 'vitest';
import {
  exportCollectionBibtex,
  exportCollectionJson,
  exportCollectionMarkdown,
  type CollectionDocumentBundle,
} from './collectionExport.js';

const NOW = '2026-12-08T10:00:00.000Z';

function makeDoc(id: string, title: string, author: string | null): DocumentRecord {
  return {
    id,
    userId: null,
    contentFingerprint: `fp-${id}`,
    fileSizeBytes: 4096,
    title,
    originalFilename: `${id}.pdf`,
    author,
    pageCount: 24,
    storageMode: 'opfs',
    localPathOrKey: `/pdfs/${id}.pdf`,
    mountId: null,
    readingStatus: 'reading',
    isPinned: false,
    lastPage: 1,
    lastScrollYRatio: 0,
    lastZoomMode: 'fit-width',
    lastZoomScale: 1,
    tags: ['systems', 'consensus'],
    lastOpenedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    syncVersion: 0,
  };
}

function makeHighlight(docId: string, page: number, quote: string): HighlightRecord {
  return {
    id: `hl-${docId}-${page}`,
    userId: null,
    documentId: docId,
    documentFingerprint: `fp-${docId}`,
    kind: 'text_highlight',
    startPage: page,
    endPage: page,
    pageSegments: [{ pageNumber: page, rects: [{ x: 0.1, y: 0.2, w: 0.5, h: 0.02 }] }],
    textAnchor: {
      exactQuote: quote,
      prefix: '',
      suffix: '',
      startPage: page,
      endPage: page,
      startItemIndex: 0,
      startCharOffset: 0,
      endItemIndex: 0,
      endCharOffset: quote.length,
    },
    colorPresetId: 'amber',
    customHex: null,
    opacity: 0.34,
    blendMode: 'auto',
    semanticLabel: 'Key Idea',
    noteMarkdown: 'Important invariant',
    cropKey: null,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    syncVersion: 0,
  };
}

function makeVocab(docId: string, term: string): VocabEntryRecord {
  return {
    id: `voc-${docId}`,
    userId: null,
    documentId: docId,
    documentFingerprint: `fp-${docId}`,
    pageNumber: 3,
    term,
    lemma: term,
    oneWord: 'stability',
    concise: 'Resistance to failure.',
    comprehensive: 'Full explanation.',
    partOfSpeech: 'noun',
    phonetic: null,
    synonyms: [],
    example: null,
    userNote: null,
    masteryLevel: 'new',
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    syncVersion: 0,
  };
}

describe('collection batch export packs', () => {
  const collection: CollectionRecord = {
    id: 'col-1',
    userId: null,
    name: 'Distributed Systems Reading List',
    description: 'Core papers',
    colorHex: '#2456D6',
    sortOrder: 0,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    syncVersion: 0,
  };

  const bundles: CollectionDocumentBundle[] = [
    {
      document: makeDoc('doc-1', 'Consensus Protocols Survey', 'Leslie Lamport'),
      highlights: [makeHighlight('doc-1', 4, 'Safety never allows a bad state.')],
      vocabEntries: [makeVocab('doc-1', 'quorum')],
    },
    {
      document: makeDoc('doc-2', 'Consensus Protocols Revised', 'Leslie Lamport'),
      highlights: [makeHighlight('doc-2', 7, 'Liveness ensures progress.')],
      vocabEntries: [],
    },
  ];

  it('generates valid BibTeX entries with deduplicated citation keys', () => {
    const bib = exportCollectionBibtex(collection.name, bundles);
    expect(bib).toContain('@misc{leslie2026consensus,');
    expect(bib).toContain('@misc{leslie2026consensus2,');
    expect(bib).toContain('author = {Leslie Lamport}');
    expect(bib).toContain('keywords = {systems, consensus}');
  });

  it('generates clean Markdown and JSON collection packs without em-dashes', () => {
    const md = exportCollectionMarkdown(collection.name, bundles);
    expect(md).toContain('# Distributed Systems Reading List');
    expect(md).toContain('Safety never allows a bad state.');
    expect(md).toContain('Liveness ensures progress.');
    expect(md).not.toMatch(/\u2014/);

    const rawJson = exportCollectionJson(collection.name, collection, bundles);
    const parsed = JSON.parse(rawJson) as {
      packType: string;
      documentCount: number;
      collection: { name: string };
      documents: Array<{ document: { title: string }; highlights: unknown[] }>;
    };
    expect(parsed.packType).toBe('collection_export');
    expect(parsed.documentCount).toBe(2);
    expect(parsed.collection.name).toBe('Distributed Systems Reading List');
    expect(parsed.documents[0]?.highlights).toHaveLength(1);
  });
});
