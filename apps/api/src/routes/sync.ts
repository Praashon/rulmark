import {
  type SyncAcceptedMutation,
  type SyncConflict,
  type SyncPushResponse,
  SyncPushRequestSchema,
} from '@rulmark/shared';
import { Hono } from 'hono';
import { type AppAuth, type SessionUser, getSessionUser } from '../auth.js';
import {
  PayloadValidationError,
  type SyncStore,
  validateAndBuildRow,
} from '../db/sync-store.js';

type SyncEnv = {
  Variables: {
    user: SessionUser;
  };
};

function parseTimestampMs(iso: string): number | null {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

export function createSyncRoutes(auth: AppAuth, store: SyncStore) {
  const router = new Hono<SyncEnv>();

  router.use('*', async (c, next) => {
    const user = await getSessionUser(auth, c.req.raw);
    if (!user) {
      return c.json({ error: 'Unauthorized' }, 401);
    }
    c.set('user', user);
    await next();
  });

  router.post('/push', async (c) => {
    const user = c.get('user');

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    const parsedRequest = SyncPushRequestSchema.safeParse(rawBody);
    if (!parsedRequest.success) {
      return c.json(
        {
          error: 'Invalid sync push payload',
          issues: parsedRequest.error.issues,
        },
        400,
      );
    }

    const accepted: SyncAcceptedMutation[] = [];
    const conflicts: SyncConflict[] = [];

    for (const mutation of parsedRequest.data.mutations) {
      const incomingMs = parseTimestampMs(mutation.clientUpdatedAt);
      if (incomingMs === null) {
        return c.json(
          {
            error: `Invalid clientUpdatedAt timestamp for mutation ${mutation.id}`,
          },
          400,
        );
      }

      const existing = await store.getEntity(
        user.id,
        mutation.entityType,
        mutation.entityId,
      );

      if (existing) {
        const existingMs = parseTimestampMs(existing.updatedAt);
        if (existingMs !== null && incomingMs < existingMs) {
          conflicts.push({
            mutationId: mutation.id,
            entityType: mutation.entityType,
            entityId: mutation.entityId,
            reason: 'stale_timestamp',
            serverRecord: existing.record,
            serverSyncVersion: existing.syncVersion,
          });
          continue;
        }
      }

      const serverUpdatedAt = new Date().toISOString();

      if (mutation.operation === 'delete') {
        const deletedAt =
          mutation.payload && typeof mutation.payload.deletedAt === 'string'
            ? mutation.payload.deletedAt
            : mutation.clientUpdatedAt;

        if (existing) {
          const syncVersion = await store.nextSyncVersion(user.id);
          await store.markDeleted(
            user.id,
            mutation.entityType,
            mutation.entityId,
            deletedAt,
            mutation.clientUpdatedAt,
            syncVersion,
          );
          accepted.push({
            mutationId: mutation.id,
            entityId: mutation.entityId,
            syncVersion,
            serverUpdatedAt,
          });
        } else if (mutation.payload !== null) {
          let row: Record<string, unknown>;
          try {
            row = validateAndBuildRow({
              entityType: mutation.entityType,
              entityId: mutation.entityId,
              userId: user.id,
              payload: mutation.payload,
              clientUpdatedAt: mutation.clientUpdatedAt,
              syncVersion: 0,
              forceDeletedAt: deletedAt,
            });
          } catch (error) {
            if (error instanceof PayloadValidationError) {
              return c.json(
                { error: error.message, issues: error.issues },
                400,
              );
            }
            throw error;
          }
          const syncVersion = await store.nextSyncVersion(user.id);
          row.syncVersion = syncVersion;
          await store.upsertRow(mutation.entityType, row);
          accepted.push({
            mutationId: mutation.id,
            entityId: mutation.entityId,
            syncVersion,
            serverUpdatedAt,
          });
        } else {
          const currentVersion = await store.getSyncVersion(user.id);
          accepted.push({
            mutationId: mutation.id,
            entityId: mutation.entityId,
            syncVersion: currentVersion,
            serverUpdatedAt,
          });
        }
        continue;
      }

      if (mutation.payload === null) {
        return c.json(
          {
            error: `Upsert mutation ${mutation.id} requires a non-null payload`,
          },
          400,
        );
      }

      let row: Record<string, unknown>;
      try {
        row = validateAndBuildRow({
          entityType: mutation.entityType,
          entityId: mutation.entityId,
          userId: user.id,
          payload: mutation.payload,
          clientUpdatedAt: mutation.clientUpdatedAt,
          syncVersion: 0,
          existingCreatedAt:
            typeof existing?.record.createdAt === 'string'
              ? existing.record.createdAt
              : undefined,
        });
      } catch (error) {
        if (error instanceof PayloadValidationError) {
          return c.json({ error: error.message, issues: error.issues }, 400);
        }
        throw error;
      }

      const syncVersion = await store.nextSyncVersion(user.id);
      row.syncVersion = syncVersion;
      await store.upsertRow(mutation.entityType, row);

      accepted.push({
        mutationId: mutation.id,
        entityId: mutation.entityId,
        syncVersion,
        serverUpdatedAt,
      });
    }

    const latestVersion = await store.getSyncVersion(user.id);
    const response: SyncPushResponse = {
      accepted,
      conflicts,
      serverCursor: String(latestVersion),
    };

    return c.json(response, 200);
  });

  router.get('/pull', async (c) => {
    const user = c.get('user');
    const rawSince = c.req.query('sinceVersion') ?? '0';
    const rawLimit = c.req.query('limit') ?? '500';

    const sinceVersion = Number(rawSince);
    if (!Number.isInteger(sinceVersion) || sinceVersion < 0) {
      return c.json(
        { error: 'sinceVersion must be a non-negative integer' },
        400,
      );
    }

    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return c.json({ error: 'limit must be a positive integer' }, 400);
    }

    const limit = Math.min(parsedLimit, 1000);
    const result = await store.pullChanges(user.id, sinceVersion, limit);
    return c.json(result, 200);
  });

  return router;
}
