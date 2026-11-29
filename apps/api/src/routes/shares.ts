import { randomBytes } from 'node:crypto';
import {
  CreateBoardShareRequestSchema,
  CreateBoardShareResponseSchema,
  SharedBoardSnapshotSchema,
} from '@rulmark/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { Hono } from 'hono';
import { type AppAuth, getSessionUser } from '../auth.js';
import type { AppDatabase } from '../db/client.js';

type BoardSharesTable = (SQLiteTable | PgTable) & {
  shareId: SQLiteColumn | PgColumn;
  userId: SQLiteColumn | PgColumn;
  boardId: SQLiteColumn | PgColumn;
  createdAt: SQLiteColumn | PgColumn;
  revokedAt: SQLiteColumn | PgColumn;
};

interface UnifiedShareDb {
  select: () => {
    from: (table: BoardSharesTable) => {
      where: (cond: unknown) => {
        limit: (n: number) => Promise<Record<string, unknown>[]>;
        orderBy: (ord: unknown) => {
          limit: (n: number) => Promise<Record<string, unknown>[]>;
        };
      };
    };
  };
  insert: (table: BoardSharesTable) => {
    values: (val: Record<string, unknown>) => Promise<unknown>;
  };
  update: (table: BoardSharesTable) => {
    set: (val: Record<string, unknown>) => {
      where: (cond: unknown) => Promise<unknown>;
    };
  };
}

export function createShareRoutes(
  auth: AppAuth,
  database: AppDatabase,
  webOrigin: string,
) {
  const router = new Hono();
  const db = database.db as unknown as UnifiedShareDb;
  const table = database.schema.boardShares as unknown as BoardSharesTable;
  const primaryWebOrigin =
    webOrigin
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean)[0] ?? 'http://localhost:5173';
  const normalizedWebOrigin = primaryWebOrigin.replace(/\/+$/, '');

  router.post('/', async (c) => {
    const user = await getSessionUser(auth, c.req.raw);
    if (!user) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON request body' }, 400);
    }

    const parsed = CreateBoardShareRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'Invalid board share request', issues: parsed.error.issues },
        400,
      );
    }

    const shareId = randomBytes(18).toString('base64url');
    const createdAt = new Date().toISOString();
    const expiresAt =
      parsed.data.expiresInDays !== undefined
        ? new Date(
            Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000,
          ).toISOString()
        : null;

    await db.insert(table).values({
      shareId,
      userId: user.id,
      boardId: parsed.data.boardId,
      title: parsed.data.title,
      viewport: parsed.data.viewport,
      elements: parsed.data.elements,
      createdAt,
      expiresAt,
      revokedAt: null,
    });

    const response = CreateBoardShareResponseSchema.parse({
      shareId,
      shareUrl: `${normalizedWebOrigin}/app/?share=${shareId}`,
      boardId: parsed.data.boardId,
      createdAt,
      expiresAt,
    });

    return c.json(response, 201);
  });

  router.get('/', async (c) => {
    const user = await getSessionUser(auth, c.req.raw);
    if (!user) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const rows = await db
      .select()
      .from(table)
      .where(and(eq(table.userId, user.id), isNull(table.revokedAt)))
      .orderBy(desc(table.createdAt))
      .limit(100);

    const shares = rows.map((row) => ({
      shareId: String(row.shareId),
      shareUrl: `${normalizedWebOrigin}/app/?share=${String(row.shareId)}`,
      boardId: String(row.boardId),
      title: String(row.title),
      createdAt: String(row.createdAt),
      expiresAt: (row.expiresAt as string | null) ?? null,
    }));

    return c.json({ shares }, 200);
  });

  router.get('/:shareId', async (c) => {
    const shareId = c.req.param('shareId');
    const rows = await db
      .select()
      .from(table)
      .where(eq(table.shareId, shareId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return c.json({ error: 'Shared board not found' }, 404);
    }

    if (row.revokedAt !== null && row.revokedAt !== undefined) {
      return c.json({ error: 'Shared board link has been revoked' }, 410);
    }

    const expiresAt = (row.expiresAt as string | null) ?? null;
    if (expiresAt !== null && Date.parse(expiresAt) < Date.now()) {
      return c.json({ error: 'Shared board link has expired' }, 410);
    }

    const snapshot = SharedBoardSnapshotSchema.parse({
      shareId: String(row.shareId),
      boardId: String(row.boardId),
      title: String(row.title),
      viewport: row.viewport,
      elements: row.elements,
      createdAt: String(row.createdAt),
      expiresAt,
    });

    return c.json(snapshot, 200);
  });

  router.delete('/:shareId', async (c) => {
    const user = await getSessionUser(auth, c.req.raw);
    if (!user) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const shareId = c.req.param('shareId');
    const rows = await db
      .select()
      .from(table)
      .where(and(eq(table.shareId, shareId), eq(table.userId, user.id)))
      .limit(1);

    if (rows.length === 0) {
      return c.json({ error: 'Shared board not found' }, 404);
    }

    await db
      .update(table)
      .set({ revokedAt: new Date().toISOString() })
      .where(and(eq(table.shareId, shareId), eq(table.userId, user.id)));

    return c.json({ ok: true, shareId }, 200);
  });

  return router;
}
