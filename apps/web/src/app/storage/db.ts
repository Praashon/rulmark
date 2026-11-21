import Dexie, { type EntityTable } from 'dexie';
import {
  BookmarkRecordSchema,
  CollectionRecordSchema,
  DEFAULT_USER_SETTINGS,
  DocumentCollectionRecordSchema,
  DocumentRecordSchema,
  FlashcardReviewRecordSchema,
  HighlightRecordSchema,
  PageDrawingRecordSchema,
  ReadingSessionRecordSchema,
  StudyBoardRecordSchema,
  UserSettingsSchema,
  VocabEntryRecordSchema,
  type BookmarkRecord,
  type CollectionRecord,
  type DocumentCollectionRecord,
  type DocumentRecord,
  type FlashcardReviewRecord,
  type HighlightRecord,
  type PageDrawingRecord,
  type ReadingSessionRecord,
  type StudyBoardRecord,
  type SyncEntityType,
  type SyncOperation,
  type UserSettings,
  type VocabEntryRecord,
} from '@rulmark/shared';
import { computePartialFingerprint, writePdfBytes } from './opfs.js';

export interface UserSettingsRow {
  id: 'default';
  settings: UserSettings;
  updatedAt: string;
  syncVersion: number;
}

export interface FolderMountRecord {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  permissionState: PermissionState;
  lastScannedAt: string | null;
  documentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DictionaryCacheEntry {
  term: string;
  lemma: string;
  oneWord: string;
  concise: string;
  comprehensive: string;
  partOfSpeech: string | null;
  phonetic: string | null;
  synonyms: string[];
  example: string | null;
  source: 'core' | 'dictionaryapi' | 'wikipedia';
  updatedAt: string;
}

export interface SyncOutboxEntry {
  seq?: number;
  id: string;
  entityType: SyncEntityType;
  entityId: string;
  operation: SyncOperation;
  payload: Record<string, unknown> | null;
  clientUpdatedAt: string;
  baseSyncVersion: number;
  createdAt: string;
}

export interface SyncStateRecord {
  key: string;
  value: string;
  updatedAt: string;
}

export interface BlobFallbackRecord {
  key: string;
  data: ArrayBuffer;
  mimeType: string;
  byteLength: number;
  updatedAt: string;
}

export interface LibraryBackupPayload {
  schemaVersion: 1;
  app: 'rulmark';
  exportedAt: string;
  data: {
    documents: DocumentRecord[];
    collections: CollectionRecord[];
    document_collections: DocumentCollectionRecord[];
    highlights: HighlightRecord[];
    bookmarks: BookmarkRecord[];
    reading_sessions: ReadingSessionRecord[];
    vocab_entries: VocabEntryRecord[];
    page_drawings: PageDrawingRecord[];
    study_boards: StudyBoardRecord[];
    flashcard_reviews?: FlashcardReviewRecord[];
    user_settings: UserSettingsRow[];
  };
}

export class RulmarkDB extends Dexie {
  documents!: EntityTable<DocumentRecord, 'id'>;
  collections!: EntityTable<CollectionRecord, 'id'>;
  document_collections!: EntityTable<DocumentCollectionRecord, 'id'>;
  highlights!: EntityTable<HighlightRecord, 'id'>;
  bookmarks!: EntityTable<BookmarkRecord, 'id'>;
  reading_sessions!: EntityTable<ReadingSessionRecord, 'id'>;
  vocab_entries!: EntityTable<VocabEntryRecord, 'id'>;
  page_drawings!: EntityTable<PageDrawingRecord, 'id'>;
  study_boards!: EntityTable<StudyBoardRecord, 'id'>;
  flashcard_reviews!: EntityTable<FlashcardReviewRecord, 'id'>;
  user_settings!: EntityTable<UserSettingsRow, 'id'>;
  folder_mounts!: EntityTable<FolderMountRecord, 'id'>;
  dictionary_cache!: EntityTable<DictionaryCacheEntry, 'term'>;
  sync_outbox!: EntityTable<SyncOutboxEntry, 'seq'>;
  sync_state!: EntityTable<SyncStateRecord, 'key'>;
  blob_fallback!: EntityTable<BlobFallbackRecord, 'key'>;

  constructor(name = 'rulmark_db') {
    super(name);
    this.version(1).stores({
      documents:
        'id, contentFingerprint, readingStatus, isPinned, mountId, lastOpenedAt, updatedAt, deletedAt, *tags',
      collections: 'id, sortOrder, updatedAt, deletedAt',
      document_collections:
        'id, documentId, collectionId, [documentId+collectionId], updatedAt, deletedAt',
      highlights:
        'id, documentId, [documentId+startPage], [documentId+endPage], documentFingerprint, updatedAt, deletedAt',
      bookmarks: 'id, documentId, [documentId+pageNumber], documentFingerprint, updatedAt, deletedAt',
      reading_sessions: 'id, documentId, documentFingerprint, startedAt, updatedAt, deletedAt',
      vocab_entries:
        'id, documentId, [documentId+pageNumber], documentFingerprint, lemma, masteryLevel, updatedAt, deletedAt',
      page_drawings:
        'id, documentId, [documentId+pageNumber], documentFingerprint, updatedAt, deletedAt',
      study_boards: 'id, documentId, documentFingerprint, updatedAt, deletedAt',
      user_settings: 'id, updatedAt',
      folder_mounts: 'id, name, lastScannedAt, updatedAt',
      dictionary_cache: 'term, lemma, source, updatedAt',
      sync_outbox: '++seq, entityType, entityId, createdAt',
      sync_state: 'key, updatedAt',
      blob_fallback: 'key, updatedAt',
    });
    this.version(2).stores({
      documents:
        'id, contentFingerprint, readingStatus, isPinned, mountId, lastOpenedAt, updatedAt, deletedAt, *tags',
      collections: 'id, sortOrder, updatedAt, deletedAt',
      document_collections:
        'id, documentId, collectionId, [documentId+collectionId], updatedAt, deletedAt',
      highlights:
        'id, documentId, [documentId+startPage], [documentId+endPage], documentFingerprint, updatedAt, deletedAt',
      bookmarks: 'id, documentId, [documentId+pageNumber], documentFingerprint, updatedAt, deletedAt',
      reading_sessions: 'id, documentId, documentFingerprint, startedAt, updatedAt, deletedAt',
      vocab_entries:
        'id, documentId, [documentId+pageNumber], documentFingerprint, lemma, masteryLevel, updatedAt, deletedAt',
      page_drawings:
        'id, documentId, [documentId+pageNumber], documentFingerprint, updatedAt, deletedAt',
      study_boards: 'id, documentId, documentFingerprint, updatedAt, deletedAt',
      flashcard_reviews:
        'id, sourceId, sourceKind, documentId, dueAt, updatedAt, deletedAt',
      user_settings: 'id, updatedAt',
      folder_mounts: 'id, name, lastScannedAt, updatedAt',
      dictionary_cache: 'term, lemma, source, updatedAt',
      sync_outbox: '++seq, entityType, entityId, createdAt',
      sync_state: 'key, updatedAt',
      blob_fallback: 'key, updatedAt',
    });
  }
}

export const db = new RulmarkDB();

function nowIso(): string {
  return new Date().toISOString();
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function ensureSettings(): Promise<UserSettings> {
  const existing = await db.user_settings.get('default');
  if (existing) {
    const parsed = UserSettingsSchema.safeParse(existing.settings);
    if (parsed.success) {
      return parsed.data;
    }
  }
  const defaults: UserSettings = structuredClone(DEFAULT_USER_SETTINGS);
  await db.user_settings.put({
    id: 'default',
    settings: defaults,
    updatedAt: nowIso(),
    syncVersion: existing?.syncVersion ?? 0,
  });
  return defaults;
}

export async function saveSettings(settings: UserSettings): Promise<UserSettings> {
  const validated = UserSettingsSchema.parse(settings);
  const existing = await db.user_settings.get('default');
  const updatedAt = nowIso();
  const nextRow: UserSettingsRow = {
    id: 'default',
    settings: validated,
    updatedAt,
    syncVersion: existing?.syncVersion ?? 0,
  };
  await db.user_settings.put(nextRow);
  await enqueueSyncMutation('settings', 'default', 'upsert', {
    ...validated,
    updatedAt,
    syncVersion: nextRow.syncVersion,
  });
  return validated;
}

export async function enqueueSyncMutation(
  entityType: SyncEntityType,
  entityId: string,
  operation: SyncOperation,
  payload: Record<string, unknown> | null,
  baseSyncVersion = 0,
): Promise<number | undefined> {
  const timestamp = nowIso();
  const entry: SyncOutboxEntry = {
    id: createId(),
    entityType,
    entityId,
    operation,
    payload,
    clientUpdatedAt: timestamp,
    baseSyncVersion,
    createdAt: timestamp,
  };
  return db.sync_outbox.add(entry);
}

interface SampleSeedSpec {
  id: string;
  url: string;
  filename: string;
  title: string;
  author: string;
  pageCount: number;
  tags: string[];
}

const SAMPLE_LIBRARY_SPECS: readonly SampleSeedSpec[] = [
  {
    id: 'sample-cognitive-study-methods',
    url: '/samples/01-cognitive-study-methods.pdf',
    filename: '01-cognitive-study-methods.pdf',
    title: 'Cognitive Study Methods and Active Recall',
    author: 'Rulmark Editorial Press',
    pageCount: 4,
    tags: ['sample', 'cognitive-science', 'study'],
  },
  {
    id: 'sample-distributed-systems-notes',
    url: '/samples/02-distributed-systems-notes.pdf',
    filename: '02-distributed-systems-notes.pdf',
    title: 'Distributed Systems Lecture Notes',
    author: 'Rulmark Systems Group',
    pageCount: 5,
    tags: ['sample', 'distributed-systems', 'cs'],
  },
  {
    id: 'sample-typographic-grid-guide',
    url: '/samples/03-typographic-grid-guide.pdf',
    filename: '03-typographic-grid-guide.pdf',
    title: 'Typographic Grid Systems Guide',
    author: 'Rulmark Design Archive',
    pageCount: 3,
    tags: ['sample', 'typography', 'design'],
  },
];

let seedInFlight: Promise<DocumentRecord[]> | null = null;

export async function seedSampleLibraryIfEmpty(): Promise<DocumentRecord[]> {
  if (seedInFlight) {
    return seedInFlight;
  }

  seedInFlight = (async () => {
    const seededFlag = await db.sync_state.get('samples_seeded_v1');
    const existingCount = await db.documents.count();
    if (seededFlag?.value === '1' || existingCount > 0) {
      return db.documents.filter((doc) => doc.deletedAt === null).toArray();
    }

    const seededDocs: DocumentRecord[] = [];
    const now = nowIso();

    for (const spec of SAMPLE_LIBRARY_SPECS) {
      try {
        const response = await fetch(spec.url);
        if (!response.ok) {
          continue;
        }
        const buffer = await response.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const fingerprint = await computePartialFingerprint(bytes);
        const storageResult = await writePdfBytes(spec.id, bytes);

        const record: DocumentRecord = {
          id: spec.id,
          userId: null,
          contentFingerprint: fingerprint,
          fileSizeBytes: bytes.byteLength,
          title: spec.title,
          originalFilename: spec.filename,
          author: spec.author,
          pageCount: spec.pageCount,
          storageMode: storageResult.storageMode,
          localPathOrKey: storageResult.key,
          mountId: null,
          readingStatus: 'unread',
          isPinned: spec.id === 'sample-cognitive-study-methods',
          lastPage: 1,
          lastScrollYRatio: 0,
          lastZoomMode: 'fit-width',
          lastZoomScale: 1,
          tags: [...spec.tags],
          lastOpenedAt: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          syncVersion: 0,
        };

        await db.documents.put(record);
        seededDocs.push(record);
      } catch {
      }
    }

    if (seededDocs.length > 0) {
      await db.sync_state.put({
        key: 'samples_seeded_v1',
        value: '1',
        updatedAt: nowIso(),
      });
    }

    return seededDocs;
  })();

  try {
    return await seedInFlight;
  } finally {
    seedInFlight = null;
  }
}

export async function exportFullLibraryBackup(): Promise<string> {
  const [
    documents,
    collections,
    document_collections,
    highlights,
    bookmarks,
    reading_sessions,
    vocab_entries,
    page_drawings,
    study_boards,
    flashcard_reviews,
    user_settings,
  ] = await Promise.all([
    db.documents.toArray(),
    db.collections.toArray(),
    db.document_collections.toArray(),
    db.highlights.toArray(),
    db.bookmarks.toArray(),
    db.reading_sessions.toArray(),
    db.vocab_entries.toArray(),
    db.page_drawings.toArray(),
    db.study_boards.toArray(),
    db.flashcard_reviews.toArray(),
    db.user_settings.toArray(),
  ]);

  const payload: LibraryBackupPayload = {
    schemaVersion: 1,
    app: 'rulmark',
    exportedAt: nowIso(),
    data: {
      documents,
      collections,
      document_collections,
      highlights,
      bookmarks,
      reading_sessions,
      vocab_entries,
      page_drawings,
      study_boards,
      flashcard_reviews,
      user_settings,
    },
  };

  return JSON.stringify(payload, null, 2);
}

function parseRows<T>(rows: unknown, validator: (item: unknown) => T): T[] {
  if (!Array.isArray(rows)) {
    return [];
  }
  const result: T[] = [];
  for (const row of rows) {
    result.push(validator(row));
  }
  return result;
}

export interface ImportBackupResult {
  importedCounts: Record<string, number>;
}

export async function importLibraryBackup(json: string): Promise<ImportBackupResult> {
  const parsed = JSON.parse(json) as Partial<LibraryBackupPayload>;
  if (!parsed || parsed.app !== 'rulmark' || parsed.schemaVersion !== 1 || !parsed.data) {
    throw new Error('Invalid Rulmark backup format or unsupported schemaVersion');
  }

  const data = parsed.data;
  const documents = parseRows(data.documents, (item) => DocumentRecordSchema.parse(item));
  const collections = parseRows(data.collections, (item) => CollectionRecordSchema.parse(item));
  const docCollections = parseRows(data.document_collections, (item) =>
    DocumentCollectionRecordSchema.parse(item),
  );
  const highlights = parseRows(data.highlights, (item) => HighlightRecordSchema.parse(item));
  const bookmarks = parseRows(data.bookmarks, (item) => BookmarkRecordSchema.parse(item));
  const readingSessions = parseRows(data.reading_sessions, (item) =>
    ReadingSessionRecordSchema.parse(item),
  );
  const vocabEntries = parseRows(data.vocab_entries, (item) => VocabEntryRecordSchema.parse(item));
  const pageDrawings = parseRows(data.page_drawings, (item) => PageDrawingRecordSchema.parse(item));
  const studyBoards = parseRows(data.study_boards, (item) => StudyBoardRecordSchema.parse(item));
  const flashcardReviews = parseRows(data.flashcard_reviews ?? [], (item) =>
    FlashcardReviewRecordSchema.parse(item),
  );

  const settingsRows: UserSettingsRow[] = [];
  if (Array.isArray(data.user_settings)) {
    for (const row of data.user_settings) {
      if (row && typeof row === 'object' && 'settings' in row) {
        const validatedSettings = UserSettingsSchema.parse(
          (row as { settings: unknown }).settings,
        );
        settingsRows.push({
          id: 'default',
          settings: validatedSettings,
          updatedAt:
            typeof (row as { updatedAt?: unknown }).updatedAt === 'string'
              ? (row as { updatedAt: string }).updatedAt
              : nowIso(),
          syncVersion:
            typeof (row as { syncVersion?: unknown }).syncVersion === 'number'
              ? (row as { syncVersion: number }).syncVersion
              : 0,
        });
      }
    }
  }

  await db.transaction(
    'rw',
    [
      db.documents,
      db.collections,
      db.document_collections,
      db.highlights,
      db.bookmarks,
      db.reading_sessions,
      db.vocab_entries,
      db.page_drawings,
      db.study_boards,
      db.flashcard_reviews,
      db.user_settings,
    ],
    async () => {
      if (documents.length > 0) await db.documents.bulkPut(documents);
      if (collections.length > 0) await db.collections.bulkPut(collections);
      if (docCollections.length > 0) await db.document_collections.bulkPut(docCollections);
      if (highlights.length > 0) await db.highlights.bulkPut(highlights);
      if (bookmarks.length > 0) await db.bookmarks.bulkPut(bookmarks);
      if (readingSessions.length > 0) await db.reading_sessions.bulkPut(readingSessions);
      if (vocabEntries.length > 0) await db.vocab_entries.bulkPut(vocabEntries);
      if (pageDrawings.length > 0) await db.page_drawings.bulkPut(pageDrawings);
      if (studyBoards.length > 0) await db.study_boards.bulkPut(studyBoards);
      if (flashcardReviews.length > 0) await db.flashcard_reviews.bulkPut(flashcardReviews);
      if (settingsRows.length > 0) await db.user_settings.bulkPut(settingsRows);
    },
  );

  return {
    importedCounts: {
      documents: documents.length,
      collections: collections.length,
      document_collections: docCollections.length,
      highlights: highlights.length,
      bookmarks: bookmarks.length,
      reading_sessions: readingSessions.length,
      vocab_entries: vocabEntries.length,
      page_drawings: pageDrawings.length,
      study_boards: studyBoards.length,
      flashcard_reviews: flashcardReviews.length,
      user_settings: settingsRows.length,
    },
  };
}
