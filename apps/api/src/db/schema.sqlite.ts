import type {
  BoardElement,
  BoardViewport,
  PageSegment,
  PageStrokeElement,
  TextAnchor,
  UserSettings,
} from '@rulmark/shared';
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' })
    .notNull()
    .default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', {
    mode: 'timestamp_ms',
  }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', {
    mode: 'timestamp_ms',
  }),
  scope: text('scope'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const syncCounters = sqliteTable('sync_counters', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  currentVersion: integer('current_version').notNull().default(0),
});

export const documents = sqliteTable(
  'documents',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    contentFingerprint: text('content_fingerprint').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    title: text('title').notNull(),
    originalFilename: text('original_filename').notNull(),
    author: text('author'),
    pageCount: integer('page_count').notNull(),
    storageMode: text('storage_mode').notNull(),
    localPathOrKey: text('local_path_or_key'),
    mountId: text('mount_id'),
    readingStatus: text('reading_status').notNull(),
    isPinned: integer('is_pinned', { mode: 'boolean' }).notNull(),
    lastPage: integer('last_page').notNull(),
    lastScrollYRatio: real('last_scroll_y_ratio').notNull(),
    lastZoomMode: text('last_zoom_mode').notNull(),
    lastZoomScale: real('last_zoom_scale').notNull(),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
    lastOpenedAt: text('last_opened_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('documents_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const collections = sqliteTable(
  'collections',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    colorHex: text('color_hex'),
    sortOrder: integer('sort_order').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('collections_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const documentCollections = sqliteTable(
  'document_collections',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: text('document_id').notNull(),
    collectionId: text('collection_id').notNull(),
    addedAt: text('added_at').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('document_collections_user_sync_idx').on(
      table.userId,
      table.syncVersion,
    ),
  ],
);

export const bookmarks = sqliteTable(
  'bookmarks',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: text('document_id').notNull(),
    documentFingerprint: text('document_fingerprint').notNull(),
    pageNumber: integer('page_number').notNull(),
    scrollYRatio: real('scroll_y_ratio').notNull(),
    label: text('label').notNull(),
    note: text('note'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('bookmarks_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const readingSessions = sqliteTable(
  'reading_sessions',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: text('document_id').notNull(),
    documentFingerprint: text('document_fingerprint').notNull(),
    startedAt: text('started_at').notNull(),
    endedAt: text('ended_at'),
    durationSeconds: integer('duration_seconds').notNull(),
    startPage: integer('start_page').notNull(),
    endPage: integer('end_page').notNull(),
    pagesViewed: text('pages_viewed', { mode: 'json' })
      .$type<number[]>()
      .notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('reading_sessions_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const highlights = sqliteTable(
  'highlights',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: text('document_id').notNull(),
    documentFingerprint: text('document_fingerprint').notNull(),
    kind: text('kind').notNull(),
    startPage: integer('start_page').notNull(),
    endPage: integer('end_page').notNull(),
    pageSegments: text('page_segments', { mode: 'json' })
      .$type<PageSegment[]>()
      .notNull(),
    textAnchor: text('text_anchor', { mode: 'json' }).$type<TextAnchor | null>(),
    colorPresetId: text('color_preset_id'),
    customHex: text('custom_hex'),
    opacity: real('opacity').notNull(),
    blendMode: text('blend_mode').notNull(),
    semanticLabel: text('semantic_label'),
    noteMarkdown: text('note_markdown'),
    cropKey: text('crop_key'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('highlights_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const vocabEntries = sqliteTable(
  'vocab_entries',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: text('document_id').notNull(),
    documentFingerprint: text('document_fingerprint').notNull(),
    pageNumber: integer('page_number').notNull(),
    term: text('term').notNull(),
    lemma: text('lemma').notNull(),
    oneWord: text('one_word').notNull(),
    concise: text('concise').notNull(),
    comprehensive: text('comprehensive').notNull(),
    partOfSpeech: text('part_of_speech'),
    phonetic: text('phonetic'),
    synonyms: text('synonyms', { mode: 'json' }).$type<string[]>().notNull(),
    example: text('example'),
    userNote: text('user_note'),
    masteryLevel: text('mastery_level').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('vocab_entries_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const pageDrawings = sqliteTable(
  'page_drawings',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: text('document_id').notNull(),
    documentFingerprint: text('document_fingerprint').notNull(),
    pageNumber: integer('page_number').notNull(),
    elements: text('elements', { mode: 'json' })
      .$type<PageStrokeElement[]>()
      .notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('page_drawings_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const studyBoards = sqliteTable(
  'study_boards',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: text('document_id'),
    documentFingerprint: text('document_fingerprint'),
    title: text('title').notNull(),
    viewport: text('viewport', { mode: 'json' })
      .$type<BoardViewport>()
      .notNull(),
    elements: text('elements', { mode: 'json' })
      .$type<BoardElement[]>()
      .notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('study_boards_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const userSettings = sqliteTable(
  'user_settings',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    settings: text('settings', { mode: 'json' })
      .$type<UserSettings>()
      .notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('user_settings_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const flashcardReviews = sqliteTable(
  'flashcard_reviews',
  {
    id: text('id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    sourceKind: text('source_kind').notNull(),
    sourceId: text('source_id').notNull(),
    documentId: text('document_id').notNull(),
    easeFactor: real('ease_factor').notNull(),
    intervalDays: integer('interval_days').notNull(),
    repetitions: integer('repetitions').notNull(),
    lapses: integer('lapses').notNull(),
    dueAt: text('due_at').notNull(),
    lastReviewedAt: text('last_reviewed_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    syncVersion: integer('sync_version').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    index('flashcard_reviews_user_sync_idx').on(table.userId, table.syncVersion),
  ],
);

export const remoteBlobs = sqliteTable(
  'remote_blobs',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    documentId: text('document_id').notNull(),
    blobKey: text('blob_key').notNull(),
    contentFingerprint: text('content_fingerprint').notNull(),
    ivBase64: text('iv_base64').notNull(),
    saltBase64: text('salt_base64').notNull(),
    encryptedByteLength: integer('encrypted_byte_length').notNull(),
    storageBackend: text('storage_backend').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.documentId] })],
);

export const boardShares = sqliteTable(
  'board_shares',
  {
    shareId: text('share_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    boardId: text('board_id').notNull(),
    title: text('title').notNull(),
    viewport: text('viewport', { mode: 'json' })
      .$type<BoardViewport>()
      .notNull(),
    elements: text('elements', { mode: 'json' })
      .$type<BoardElement[]>()
      .notNull(),
    createdAt: text('created_at').notNull(),
    expiresAt: text('expires_at'),
    revokedAt: text('revoked_at'),
  },
  (table) => [index('board_shares_user_board_idx').on(table.userId, table.boardId)],
);

export const sqliteSchema = {
  user,
  session,
  account,
  verification,
  syncCounters,
  documents,
  collections,
  documentCollections,
  bookmarks,
  readingSessions,
  highlights,
  vocabEntries,
  pageDrawings,
  studyBoards,
  userSettings,
  flashcardReviews,
  remoteBlobs,
  boardShares,
};
