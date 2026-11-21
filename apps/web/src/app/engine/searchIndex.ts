import MiniSearch from 'minisearch';
import type { DocumentRecord, HighlightRecord, VocabEntryRecord } from '@rulmark/shared';
import { db } from '../storage/db.js';

export interface IndexedLibraryItem {
  id: string;
  title: string;
  originalFilename: string;
  author: string;
  tags: string;
  readingStatus: string;
}

export interface LibrarySearchHit {
  id: string;
  score: number;
  title: string;
  originalFilename: string;
  author: string | null;
  tags: string[];
  readingStatus: string;
}

export interface AnnotationSearchHit {
  kind: 'highlight' | 'vocab';
  id: string;
  documentId: string;
  pageNumber: number;
  snippet: string;
  matchedField: string;
  updatedAt: string;
}

function createMiniSearch(): MiniSearch<IndexedLibraryItem> {
  return new MiniSearch<IndexedLibraryItem>({
    fields: ['title', 'originalFilename', 'author', 'tags', 'readingStatus'],
    storeFields: ['title', 'originalFilename', 'author', 'tags', 'readingStatus'],
    searchOptions: {
      boost: {
        title: 3,
        tags: 2,
        author: 1.5,
        originalFilename: 1,
      },
      prefix: true,
      fuzzy: 0.2,
    },
  });
}

function toIndexedItem(doc: DocumentRecord): IndexedLibraryItem {
  return {
    id: doc.id,
    title: doc.title,
    originalFilename: doc.originalFilename,
    author: doc.author ?? '',
    tags: doc.tags.join(' '),
    readingStatus: doc.readingStatus,
  };
}

export class LibrarySearchIndex {
  private index: MiniSearch<IndexedLibraryItem> = createMiniSearch();
  private docRecords = new Map<string, DocumentRecord>();

  get documentCount(): number {
    return this.docRecords.size;
  }

  rebuild(docs: DocumentRecord[]): void {
    this.index = createMiniSearch();
    this.docRecords.clear();
    const active: IndexedLibraryItem[] = [];
    for (const doc of docs) {
      if (doc.deletedAt !== null) {
        continue;
      }
      this.docRecords.set(doc.id, doc);
      active.push(toIndexedItem(doc));
    }
    if (active.length > 0) {
      this.index.addAll(active);
    }
  }

  async rebuildFromDb(): Promise<void> {
    const docs = await db.documents.filter((doc) => doc.deletedAt === null).toArray();
    this.rebuild(docs);
  }

  upsertDocument(doc: DocumentRecord): void {
    if (doc.deletedAt !== null) {
      this.removeDocument(doc.id);
      return;
    }
    if (this.docRecords.has(doc.id)) {
      this.index.discard(doc.id);
    }
    this.docRecords.set(doc.id, doc);
    this.index.add(toIndexedItem(doc));
  }

  removeDocument(docId: string): void {
    if (!this.docRecords.has(docId)) {
      return;
    }
    this.docRecords.delete(docId);
    this.index.discard(docId);
  }

  searchDocuments(query: string, limit = 30): LibrarySearchHit[] {
    const trimmed = query.trim();
    if (!trimmed) {
      return [];
    }

    const rawHits = this.index.search(trimmed);
    const hits: LibrarySearchHit[] = [];

    for (const hit of rawHits.slice(0, limit)) {
      const fullDoc = this.docRecords.get(String(hit.id));
      hits.push({
        id: String(hit.id),
        score: hit.score,
        title: fullDoc?.title ?? String(hit.title ?? ''),
        originalFilename: fullDoc?.originalFilename ?? String(hit.originalFilename ?? ''),
        author: fullDoc?.author ?? (hit.author ? String(hit.author) : null),
        tags: fullDoc?.tags ?? [],
        readingStatus: fullDoc?.readingStatus ?? String(hit.readingStatus ?? 'unread'),
      });
    }

    return hits;
  }

  async searchAnnotations(query: string, limit = 50): Promise<AnnotationSearchHit[]> {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return [];
    }

    const [highlights, vocabEntries] = await Promise.all([
      db.highlights.filter((h) => h.deletedAt === null).toArray(),
      db.vocab_entries.filter((v) => v.deletedAt === null).toArray(),
    ]);

    const results: AnnotationSearchHit[] = [];

    for (const h of highlights) {
      const hit = matchHighlight(h, needle);
      if (hit) {
        results.push(hit);
      }
    }

    for (const v of vocabEntries) {
      const hit = matchVocab(v, needle);
      if (hit) {
        results.push(hit);
      }
    }

    results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return results.slice(0, limit);
  }
}

function matchHighlight(h: HighlightRecord, needle: string): AnnotationSearchHit | null {
  const quote = h.textAnchor?.exactQuote ?? '';
  const note = h.noteMarkdown ?? '';
  const label = h.semanticLabel ?? '';

  if (quote.toLowerCase().includes(needle)) {
    return {
      kind: 'highlight',
      id: h.id,
      documentId: h.documentId,
      pageNumber: h.startPage,
      snippet: quote,
      matchedField: 'exactQuote',
      updatedAt: h.updatedAt,
    };
  }
  if (note.toLowerCase().includes(needle)) {
    return {
      kind: 'highlight',
      id: h.id,
      documentId: h.documentId,
      pageNumber: h.startPage,
      snippet: note,
      matchedField: 'noteMarkdown',
      updatedAt: h.updatedAt,
    };
  }
  if (label.toLowerCase().includes(needle)) {
    return {
      kind: 'highlight',
      id: h.id,
      documentId: h.documentId,
      pageNumber: h.startPage,
      snippet: label,
      matchedField: 'semanticLabel',
      updatedAt: h.updatedAt,
    };
  }
  return null;
}

function matchVocab(v: VocabEntryRecord, needle: string): AnnotationSearchHit | null {
  if (v.term.toLowerCase().includes(needle) || v.lemma.toLowerCase().includes(needle)) {
    return {
      kind: 'vocab',
      id: v.id,
      documentId: v.documentId,
      pageNumber: v.pageNumber,
      snippet: `${v.term}: ${v.concise}`,
      matchedField: 'term',
      updatedAt: v.updatedAt,
    };
  }
  if (v.concise.toLowerCase().includes(needle)) {
    return {
      kind: 'vocab',
      id: v.id,
      documentId: v.documentId,
      pageNumber: v.pageNumber,
      snippet: `${v.term}: ${v.concise}`,
      matchedField: 'concise',
      updatedAt: v.updatedAt,
    };
  }
  if ((v.userNote ?? '').toLowerCase().includes(needle)) {
    return {
      kind: 'vocab',
      id: v.id,
      documentId: v.documentId,
      pageNumber: v.pageNumber,
      snippet: v.userNote ?? v.concise,
      matchedField: 'userNote',
      updatedAt: v.updatedAt,
    };
  }
  return null;
}

export const librarySearchIndex = new LibrarySearchIndex();
