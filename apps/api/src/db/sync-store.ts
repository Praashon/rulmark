import {
  BookmarkRecordSchema,
  CollectionRecordSchema,
  DocumentCollectionRecordSchema,
  DocumentRecordSchema,
  FlashcardReviewRecordSchema,
  HighlightRecordSchema,
  PageDrawingRecordSchema,
  ReadingSessionRecordSchema,
  StudyBoardRecordSchema,
  type SyncChange,
  type SyncEntityType,
  SyncEntityTypeSchema,
  UserSettingsSchema,
  VocabEntryRecordSchema,
} from '@rulmark/shared';
import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import type { AppDatabase } from './client.js';

type AnySyncTable = (SQLiteTable | PgTable) & {
  id: SQLiteColumn | PgColumn;
  userId: SQLiteColumn | PgColumn;
  updatedAt: SQLiteColumn | PgColumn;
  deletedAt: SQLiteColumn | PgColumn;
  syncVersion: SQLiteColumn | PgColumn;
};

interface EntityTableEntry {
  entityType: SyncEntityType;
  schemaKey: Exclude<
    keyof AppDatabase['schema'],
    'user' | 'session' | 'account' | 'verification' | 'syncCounters' | 'remoteBlobs' | 'boardShares'
  >;
  recordSchema?: z.ZodTypeAny;
}

const ENTITY_TABLE_ENTRIES: readonly EntityTableEntry[] = [
  {
    entityType: 'document',
    schemaKey: 'documents',
    recordSchema: DocumentRecordSchema,
  },
  {
    entityType: 'collection',
    schemaKey: 'collections',
    recordSchema: CollectionRecordSchema,
  },
  {
    entityType: 'document_collection',
    schemaKey: 'documentCollections',
    recordSchema: DocumentCollectionRecordSchema,
  },
  {
    entityType: 'bookmark',
    schemaKey: 'bookmarks',
    recordSchema: BookmarkRecordSchema,
  },
  {
    entityType: 'reading_session',
    schemaKey: 'readingSessions',
    recordSchema: ReadingSessionRecordSchema,
  },
  {
    entityType: 'highlight',
    schemaKey: 'highlights',
    recordSchema: HighlightRecordSchema,
  },
  {
    entityType: 'vocab_entry',
    schemaKey: 'vocabEntries',
    recordSchema: VocabEntryRecordSchema,
  },
  {
    entityType: 'page_drawing',
    schemaKey: 'pageDrawings',
    recordSchema: PageDrawingRecordSchema,
  },
  {
    entityType: 'study_board',
    schemaKey: 'studyBoards',
    recordSchema: StudyBoardRecordSchema,
  },
  {
    entityType: 'flashcard_review',
    schemaKey: 'flashcardReviews',
    recordSchema: FlashcardReviewRecordSchema,
  },
  {
    entityType: 'settings',
    schemaKey: 'userSettings',
  },
];

const ENTRY_BY_TYPE = new Map<SyncEntityType, EntityTableEntry>(
  ENTITY_TABLE_ENTRIES.map((entry) => [entry.entityType, entry]),
);

export interface StoredEntity {
  entityType: SyncEntityType;
  entityId: string;
  updatedAt: string;
  deletedAt: string | null;
  syncVersion: number;
  record: Record<string, unknown>;
}

export class PayloadValidationError extends Error {
  readonly issues: unknown;

  constructor(message: string, issues?: unknown) {
    super(message);
    this.name = 'PayloadValidationError';
    this.issues = issues;
  }
}

interface UnifiedDbHandle {
  select: () => {
    from: (table: AnySyncTable) => {
      where: (cond: unknown) => {
        limit: (n: number) => Promise<Record<string, unknown>[]>;
        orderBy: (ord: unknown) => {
          limit: (n: number) => Promise<Record<string, unknown>[]>;
        };
      };
    };
  };
  insert: (table: unknown) => {
    values: (val: Record<string, unknown>) => {
      onConflictDoUpdate: (config: {
        target: unknown;
        set: Record<string, unknown>;
      }) => Promise<unknown> & {
        returning: (
          fields: Record<string, unknown>,
        ) => Promise<Record<string, unknown>[]>;
      };
    };
  };
  update: (table: AnySyncTable) => {
    set: (val: Record<string, unknown>) => {
      where: (cond: unknown) => Promise<unknown>;
    };
  };
}

function serializeRow(
  entityType: SyncEntityType,
  row: Record<string, unknown>,
): Record<string, unknown> {
  if (entityType === 'settings') {
    const settings = (row.settings as Record<string, unknown>) ?? {};
    const deletedAt = (row.deletedAt as string | null) ?? null;
    if (deletedAt !== null) {
      return {
        ...settings,
        deletedAt,
        updatedAt: row.updatedAt,
      };
    }
    return { ...settings };
  }
  return { ...row };
}

export function validateAndBuildRow(params: {
  entityType: SyncEntityType;
  entityId: string;
  userId: string;
  payload: Record<string, unknown>;
  clientUpdatedAt: string;
  syncVersion: number;
  existingCreatedAt?: string;
  forceDeletedAt?: string | null;
}): Record<string, unknown> {
  const {
    entityType,
    entityId,
    userId,
    payload,
    clientUpdatedAt,
    syncVersion,
    existingCreatedAt,
    forceDeletedAt,
  } = params;

  if (
    payload.id !== undefined &&
    typeof payload.id === 'string' &&
    payload.id !== entityId
  ) {
    throw new PayloadValidationError(
      `Payload id "${payload.id}" does not match entityId "${entityId}"`,
    );
  }

  if (entityType === 'settings') {
    const rawSettings =
      payload.settings &&
      typeof payload.settings === 'object' &&
      !Array.isArray(payload.settings)
        ? (payload.settings as Record<string, unknown>)
        : payload;
    const parsed = UserSettingsSchema.safeParse(rawSettings);
    if (!parsed.success) {
      throw new PayloadValidationError(
        'Invalid settings payload',
        parsed.error.issues,
      );
    }
    const deletedAt =
      forceDeletedAt !== undefined
        ? forceDeletedAt
        : typeof payload.deletedAt === 'string'
          ? payload.deletedAt
          : null;
    const createdAt =
      existingCreatedAt ??
      (typeof payload.createdAt === 'string'
        ? payload.createdAt
        : clientUpdatedAt);

    return {
      id: entityId,
      userId,
      settings: parsed.data,
      createdAt,
      updatedAt: clientUpdatedAt,
      deletedAt,
      syncVersion,
    };
  }

  const entry = ENTRY_BY_TYPE.get(entityType);
  if (!entry?.recordSchema) {
    throw new PayloadValidationError(`Unsupported entity type: ${entityType}`);
  }

  const candidate = {
    ...payload,
    id: entityId,
    userId: payload.userId === undefined ? null : payload.userId,
    syncVersion: payload.syncVersion === undefined ? 0 : payload.syncVersion,
  };

  const parsed = entry.recordSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new PayloadValidationError(
      `Invalid ${entityType} payload`,
      parsed.error.issues,
    );
  }

  const validated = parsed.data as Record<string, unknown>;
  return {
    ...validated,
    id: entityId,
    userId,
    createdAt: existingCreatedAt ?? (validated.createdAt as string),
    updatedAt: clientUpdatedAt,
    deletedAt:
      forceDeletedAt !== undefined
        ? forceDeletedAt
        : ((validated.deletedAt as string | null) ?? null),
    syncVersion,
  };
}

export function createSyncStore(database: AppDatabase) {
  const db = database.db as unknown as UnifiedDbHandle;
  const schema = database.schema as unknown as Record<string, AnySyncTable> & {
    syncCounters: {
      userId: SQLiteColumn | PgColumn;
      currentVersion: SQLiteColumn | PgColumn;
    };
  };

  function getTable(entityType: SyncEntityType): AnySyncTable {
    const entry = ENTRY_BY_TYPE.get(entityType);
    if (!entry) {
      throw new Error(`Unknown sync entity type: ${entityType}`);
    }
    return schema[entry.schemaKey]!;
  }

  async function nextSyncVersion(userId: string): Promise<number> {
    const counters = schema.syncCounters;
    const rows = await db
      .insert(counters)
      .values({ userId, currentVersion: 1 })
      .onConflictDoUpdate({
        target: counters.userId,
        set: {
          currentVersion: sql`${counters.currentVersion} + 1`,
        },
      })
      .returning({ currentVersion: counters.currentVersion });

    const version = rows[0]?.currentVersion;
    if (typeof version !== 'number') {
      throw new Error('Failed to allocate next sync version');
    }
    return version;
  }

  async function getSyncVersion(userId: string): Promise<number> {
    const counters = schema.syncCounters as unknown as AnySyncTable;
    const rows = await db
      .select()
      .from(counters)
      .where(eq(counters.userId, userId))
      .limit(1);
    const version = rows[0]?.currentVersion;
    return typeof version === 'number' ? version : 0;
  }

  async function getEntity(
    userId: string,
    entityType: SyncEntityType,
    entityId: string,
  ): Promise<StoredEntity | null> {
    const table = getTable(entityType);
    const rows = await db
      .select()
      .from(table)
      .where(and(eq(table.userId, userId), eq(table.id, entityId)))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return null;
    }

    return {
      entityType,
      entityId: String(row.id),
      updatedAt: String(row.updatedAt),
      deletedAt: (row.deletedAt as string | null) ?? null,
      syncVersion: Number(row.syncVersion),
      record: serializeRow(entityType, row),
    };
  }

  async function upsertRow(
    entityType: SyncEntityType,
    row: Record<string, unknown>,
  ): Promise<void> {
    const table = getTable(entityType);
    const updateSet: Record<string, unknown> = { ...row };
    delete updateSet.id;
    delete updateSet.userId;

    await db
      .insert(table)
      .values(row)
      .onConflictDoUpdate({
        target: [table.userId, table.id],
        set: updateSet,
      });
  }

  async function markDeleted(
    userId: string,
    entityType: SyncEntityType,
    entityId: string,
    deletedAt: string,
    updatedAt: string,
    syncVersion: number,
  ): Promise<void> {
    const table = getTable(entityType);
    await db
      .update(table)
      .set({
        deletedAt,
        updatedAt,
        syncVersion,
      })
      .where(and(eq(table.userId, userId), eq(table.id, entityId)));
  }

  async function pullChanges(
    userId: string,
    sinceVersion: number,
    limit: number,
  ): Promise<{ changes: SyncChange[]; hasMore: boolean; cursor: string }> {
    const perTableLimit = limit + 1;
    const allChanges: SyncChange[] = [];

    const results = await Promise.all(
      SyncEntityTypeSchema.options.map(async (entityType) => {
        const table = getTable(entityType);
        const rows = await db
          .select()
          .from(table)
          .where(
            and(
              eq(table.userId, userId),
              gt(table.syncVersion, sinceVersion),
            ),
          )
          .orderBy(asc(table.syncVersion))
          .limit(perTableLimit);

        return rows.map((row): SyncChange => {
          const deletedAt = (row.deletedAt as string | null) ?? null;
          return {
            entityType,
            entityId: String(row.id),
            operation: deletedAt !== null ? 'delete' : 'upsert',
            payload: serializeRow(entityType, row),
            syncVersion: Number(row.syncVersion),
            updatedAt: String(row.updatedAt),
          };
        });
      }),
    );

    for (const batch of results) {
      allChanges.push(...batch);
    }

    allChanges.sort((a, b) => a.syncVersion - b.syncVersion);
    const hasMore = allChanges.length > limit;
    const page = hasMore ? allChanges.slice(0, limit) : allChanges;
    const lastChange = page[page.length - 1];
    const cursor = lastChange
      ? String(lastChange.syncVersion)
      : String(sinceVersion);

    return {
      changes: page,
      hasMore,
      cursor,
    };
  }

  return {
    nextSyncVersion,
    getSyncVersion,
    getEntity,
    upsertRow,
    markDeleted,
    pullChanges,
  };
}

export type SyncStore = ReturnType<typeof createSyncStore>;
