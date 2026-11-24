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
  SyncPullResponseSchema,
  SyncPushResponseSchema,
  UserSettingsSchema,
  VocabEntryRecordSchema,
  type SyncChange,
  type SyncEntityType,
  type SyncMutation,
  type SyncPushRequest,
} from '@rulmark/shared';
import { db, type SyncOutboxEntry } from '../storage/db.js';

export interface SyncClientOptions {
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  baseBackoffMs?: number;
}

export interface SyncRunSummary {
  pushedCount: number;
  acceptedCount: number;
  conflictCount: number;
  pulledCount: number;
  cursor: string;
}

const SYNC_CURSOR_KEY = 'sync_cursor';
const SYNC_CLIENT_ID_KEY = 'sync_client_id';
const PUSH_BATCH_SIZE = 200;
const PULL_PAGE_LIMIT = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeServerUrl(serverUrl: string): string {
  return serverUrl.replace(/\/+$/, '');
}

async function getOrCreateClientId(): Promise<string> {
  const existing = await db.sync_state.get(SYNC_CLIENT_ID_KEY);
  if (existing && existing.value.length > 0) {
    return existing.value;
  }
  const clientId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  await db.sync_state.put({
    key: SYNC_CLIENT_ID_KEY,
    value: clientId,
    updatedAt: new Date().toISOString(),
  });
  return clientId;
}

async function getSyncCursor(): Promise<string> {
  const row = await db.sync_state.get(SYNC_CURSOR_KEY);
  return row?.value || '0';
}

async function setSyncCursor(cursor: string): Promise<void> {
  await db.sync_state.put({
    key: SYNC_CURSOR_KEY,
    value: cursor,
    updatedAt: new Date().toISOString(),
  });
}

function shouldApplyLww(
  existingUpdatedAt: string | undefined,
  existingSyncVersion: number | undefined,
  incomingUpdatedAt: string,
  incomingSyncVersion: number,
): boolean {
  if (!existingUpdatedAt) {
    return true;
  }
  if (incomingUpdatedAt > existingUpdatedAt) {
    return true;
  }
  if (incomingUpdatedAt === existingUpdatedAt) {
    return incomingSyncVersion >= (existingSyncVersion ?? 0);
  }
  return false;
}

async function applyEntityRecord(
  entityType: SyncEntityType,
  entityId: string,
  operation: 'upsert' | 'delete',
  payload: Record<string, unknown> | null,
  syncVersion: number,
  updatedAt: string,
): Promise<void> {
  if (entityType === 'settings') {
    if (operation === 'delete' || !payload) {
      return;
    }
    const existing = await db.user_settings.get('default');
    const incomingUpdated =
      typeof payload.updatedAt === 'string' ? payload.updatedAt : updatedAt;
    if (
      !shouldApplyLww(
        existing?.updatedAt,
        existing?.syncVersion,
        incomingUpdated,
        syncVersion,
      )
    ) {
      return;
    }
    const candidate = 'settings' in payload ? payload.settings : payload;
    const parsed = UserSettingsSchema.safeParse(candidate);
    if (parsed.success) {
      await db.user_settings.put({
        id: 'default',
        settings: parsed.data,
        updatedAt: incomingUpdated,
        syncVersion,
      });
    }
    return;
  }

  const recordData = payload ? { ...payload, id: entityId, syncVersion } : null;

  switch (entityType) {
    case 'document': {
      const existing = await db.documents.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.documents.put({ ...existing, deletedAt: updatedAt, updatedAt, syncVersion });
        }
        return;
      }
      const parsed = DocumentRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.documents.put(parsed.data);
      }
      return;
    }
    case 'collection': {
      const existing = await db.collections.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.collections.put({ ...existing, deletedAt: updatedAt, updatedAt, syncVersion });
        }
        return;
      }
      const parsed = CollectionRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.collections.put(parsed.data);
      }
      return;
    }
    case 'document_collection': {
      const existing = await db.document_collections.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.document_collections.put({
            ...existing,
            deletedAt: updatedAt,
            updatedAt,
            syncVersion,
          });
        }
        return;
      }
      const parsed = DocumentCollectionRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.document_collections.put(parsed.data);
      }
      return;
    }
    case 'bookmark': {
      const existing = await db.bookmarks.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.bookmarks.put({ ...existing, deletedAt: updatedAt, updatedAt, syncVersion });
        }
        return;
      }
      const parsed = BookmarkRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.bookmarks.put(parsed.data);
      }
      return;
    }
    case 'reading_session': {
      const existing = await db.reading_sessions.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.reading_sessions.put({
            ...existing,
            deletedAt: updatedAt,
            updatedAt,
            syncVersion,
          });
        }
        return;
      }
      const parsed = ReadingSessionRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.reading_sessions.put(parsed.data);
      }
      return;
    }
    case 'highlight': {
      const existing = await db.highlights.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.highlights.put({ ...existing, deletedAt: updatedAt, updatedAt, syncVersion });
        }
        return;
      }
      const parsed = HighlightRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.highlights.put(parsed.data);
      }
      return;
    }
    case 'vocab_entry': {
      const existing = await db.vocab_entries.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.vocab_entries.put({ ...existing, deletedAt: updatedAt, updatedAt, syncVersion });
        }
        return;
      }
      const parsed = VocabEntryRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.vocab_entries.put(parsed.data);
      }
      return;
    }
    case 'page_drawing': {
      const existing = await db.page_drawings.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.page_drawings.put({ ...existing, deletedAt: updatedAt, updatedAt, syncVersion });
        }
        return;
      }
      const parsed = PageDrawingRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.page_drawings.put(parsed.data);
      }
      return;
    }
    case 'study_board': {
      const existing = await db.study_boards.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.study_boards.put({ ...existing, deletedAt: updatedAt, updatedAt, syncVersion });
        }
        return;
      }
      const parsed = StudyBoardRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.study_boards.put(parsed.data);
      }
      return;
    }
    case 'flashcard_review': {
      const existing = await db.flashcard_reviews.get(entityId);
      if (operation === 'delete' && !recordData) {
        if (existing && shouldApplyLww(existing.updatedAt, existing.syncVersion, updatedAt, syncVersion)) {
          await db.flashcard_reviews.put({ ...existing, deletedAt: updatedAt, updatedAt, syncVersion });
        }
        return;
      }
      const parsed = FlashcardReviewRecordSchema.safeParse(recordData);
      if (
        parsed.success &&
        shouldApplyLww(existing?.updatedAt, existing?.syncVersion, parsed.data.updatedAt, syncVersion)
      ) {
        await db.flashcard_reviews.put(parsed.data);
      }
      return;
    }
  }
}

async function applyPulledChange(change: SyncChange): Promise<void> {
  await applyEntityRecord(
    change.entityType,
    change.entityId,
    change.operation,
    change.payload,
    change.syncVersion,
    change.updatedAt,
  );
}

export class SyncClient {
  private inFlight: Promise<SyncRunSummary> | null = null;
  private consecutiveFailures = 0;

  get failureCount(): number {
    return this.consecutiveFailures;
  }

  private async fetchWithBackoff(
    doFetch: typeof fetch,
    url: string,
    init: RequestInit,
    maxRetries: number,
    baseBackoffMs: number,
  ): Promise<Response> {
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const res = await doFetch(url, {
          ...init,
          credentials: 'include',
        });

        if (res.ok) {
          this.consecutiveFailures = 0;
          return res;
        }

        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          throw new Error(`Sync request failed with status ${res.status}`);
        }

        lastError = new Error(`Transient sync failure with status ${res.status}`);
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.startsWith('Sync request failed with status 4')
        ) {
          throw error;
        }
        lastError = error;
      }

      if (attempt < maxRetries) {
        const delay = Math.min(30000, baseBackoffMs * 2 ** attempt);
        await sleep(delay);
      }
    }

    this.consecutiveFailures += 1;
    throw lastError instanceof Error ? lastError : new Error('Sync request failed');
  }

  async pushAndPull(
    serverUrl: string,
    options: SyncClientOptions = {},
  ): Promise<SyncRunSummary> {
    if (this.inFlight) {
      return this.inFlight;
    }

    const doFetch =
      options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) {
      throw new Error('Fetch API is unavailable for sync');
    }

    const maxRetries = options.maxRetries ?? 3;
    const baseBackoffMs = options.baseBackoffMs ?? 400;
    const baseUrl = normalizeServerUrl(serverUrl);

    this.inFlight = (async () => {
      const clientId = await getOrCreateClientId();
      let pushedCount = 0;
      let acceptedCount = 0;
      let conflictCount = 0;
      let pulledCount = 0;

      const pendingEntries: SyncOutboxEntry[] = await db.sync_outbox
        .orderBy('seq')
        .toArray();

      for (let i = 0; i < pendingEntries.length; i += PUSH_BATCH_SIZE) {
        const batch = pendingEntries.slice(i, i + PUSH_BATCH_SIZE);
        const mutations: SyncMutation[] = batch.map((entry) => ({
          id: entry.id,
          entityType: entry.entityType,
          entityId: entry.entityId,
          operation: entry.operation,
          payload: entry.payload,
          clientUpdatedAt: entry.clientUpdatedAt,
          baseSyncVersion: entry.baseSyncVersion,
        }));

        const pushPayload: SyncPushRequest = { clientId, mutations };
        const res = await this.fetchWithBackoff(
          doFetch,
          `${baseUrl}/api/sync/push`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(pushPayload),
          },
          maxRetries,
          baseBackoffMs,
        );

        const parsedPush = SyncPushResponseSchema.parse(await res.json());
        pushedCount += mutations.length;
        acceptedCount += parsedPush.accepted.length;
        conflictCount += parsedPush.conflicts.length;

        const outboxByMutationId = new Map<string, SyncOutboxEntry>();
        for (const entry of batch) {
          outboxByMutationId.set(entry.id, entry);
        }

        const seqsToDelete: number[] = [];

        for (const acc of parsedPush.accepted) {
          const entry = outboxByMutationId.get(acc.mutationId);
          if (entry?.seq !== undefined) {
            seqsToDelete.push(entry.seq);
          }
        }

        for (const conflict of parsedPush.conflicts) {
          const entry = outboxByMutationId.get(conflict.mutationId);
          if (conflict.serverRecord) {
            const serverUpdatedAt =
              typeof conflict.serverRecord.updatedAt === 'string'
                ? conflict.serverRecord.updatedAt
                : new Date().toISOString();
            await applyEntityRecord(
              conflict.entityType,
              conflict.entityId,
              'upsert',
              conflict.serverRecord,
              conflict.serverSyncVersion,
              serverUpdatedAt,
            );
          }
          if (entry?.seq !== undefined) {
            seqsToDelete.push(entry.seq);
          }
        }

        if (seqsToDelete.length > 0) {
          await db.sync_outbox.bulkDelete(seqsToDelete);
        }
      }

      let cursor = await getSyncCursor();
      let hasMore = true;

      while (hasMore) {
        const pullUrl = `${baseUrl}/api/sync/pull?sinceVersion=${encodeURIComponent(cursor)}&limit=${PULL_PAGE_LIMIT}`;
        const res = await this.fetchWithBackoff(
          doFetch,
          pullUrl,
          { method: 'GET' },
          maxRetries,
          baseBackoffMs,
        );

        const parsedPull = SyncPullResponseSchema.parse(await res.json());
        for (const change of parsedPull.changes) {
          await applyPulledChange(change);
          pulledCount += 1;
        }

        cursor = parsedPull.cursor;
        await setSyncCursor(cursor);
        hasMore = parsedPull.hasMore && parsedPull.changes.length > 0;
      }

      return {
        pushedCount,
        acceptedCount,
        conflictCount,
        pulledCount,
        cursor,
      };
    })();

    try {
      return await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }
}

export const syncClient = new SyncClient();
