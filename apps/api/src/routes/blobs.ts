import {
  BlobDownloadPresignResponseSchema,
  BlobUploadPresignRequestSchema,
  BlobUploadPresignResponseSchema,
} from '@rulmark/shared';
import { and, eq } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { Hono } from 'hono';
import { type AppAuth, getSessionUser } from '../auth.js';
import type { AppDatabase } from '../db/client.js';
import type { BlobStorageService } from '../storage/blobStorage.js';

type RemoteBlobsTable = (SQLiteTable | PgTable) & {
  userId: SQLiteColumn | PgColumn;
  documentId: SQLiteColumn | PgColumn;
};

interface UnifiedBlobDb {
  select: () => {
    from: (table: RemoteBlobsTable) => {
      where: (cond: unknown) => {
        limit: (n: number) => Promise<Record<string, unknown>[]>;
      };
    };
  };
  insert: (table: RemoteBlobsTable) => {
    values: (val: Record<string, unknown>) => {
      onConflictDoUpdate: (config: {
        target: unknown;
        set: Record<string, unknown>;
      }) => Promise<unknown>;
    };
  };
  delete: (table: RemoteBlobsTable) => {
    where: (cond: unknown) => Promise<unknown>;
  };
}

export function createBlobRoutes(
  auth: AppAuth,
  database: AppDatabase,
  storage: BlobStorageService,
) {
  const router = new Hono();
  const db = database.db as unknown as UnifiedBlobDb;
  const table = database.schema.remoteBlobs as unknown as RemoteBlobsTable;

  router.put('/local/:token', async (c) => {
    const token = c.req.param('token');
    const verified = storage.verifyToken(token, 'upload');
    if (!verified) {
      return c.json({ error: 'Invalid or expired upload token' }, 403);
    }

    const buffer = await c.req.arrayBuffer();
    if (buffer.byteLength === 0) {
      return c.json({ error: 'Empty encrypted payload' }, 400);
    }

    await storage.putLocalObject(verified.blobKey, new Uint8Array(buffer));
    return c.json({ ok: true, blobKey: verified.blobKey }, 200);
  });

  router.get('/local/:token', async (c) => {
    const token = c.req.param('token');
    const verified = storage.verifyToken(token, 'download');
    if (!verified) {
      return c.json({ error: 'Invalid or expired download token' }, 403);
    }

    const bytes = await storage.getLocalObject(verified.blobKey);
    if (!bytes) {
      return c.json({ error: 'Blob not found' }, 404);
    }

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(bytes.byteLength),
      },
    });
  });

  router.post('/presign-upload', async (c) => {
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

    const parsed = BlobUploadPresignRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: 'Invalid presign upload request', issues: parsed.error.issues },
        400,
      );
    }

    const { documentId, contentFingerprint, encryptedByteLength, ivBase64, saltBase64 } =
      parsed.data;
    const blobKey = `users/${user.id}/pdfs/${documentId}.enc`;
    const now = new Date().toISOString();
    const presigned = storage.presignUpload(blobKey);

    await db
      .insert(table)
      .values({
        userId: user.id,
        documentId,
        blobKey,
        contentFingerprint,
        ivBase64,
        saltBase64,
        encryptedByteLength,
        storageBackend: presigned.storageBackend,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [table.userId, table.documentId],
        set: {
          blobKey,
          contentFingerprint,
          ivBase64,
          saltBase64,
          encryptedByteLength,
          storageBackend: presigned.storageBackend,
          updatedAt: now,
        },
      });

    const response = BlobUploadPresignResponseSchema.parse({
      blobKey,
      uploadUrl: presigned.url,
      method: 'PUT',
      headers: presigned.headers,
      expiresAt: presigned.expiresAt,
      storageBackend: presigned.storageBackend,
    });

    return c.json(response, 200);
  });

  router.get('/:documentId/presign-download', async (c) => {
    const user = await getSessionUser(auth, c.req.raw);
    if (!user) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const documentId = c.req.param('documentId');
    const rows = await db
      .select()
      .from(table)
      .where(and(eq(table.userId, user.id), eq(table.documentId, documentId)))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return c.json({ error: 'Encrypted blob not found for document' }, 404);
    }

    const blobKey = String(row.blobKey);
    const presigned = storage.presignDownload(blobKey);

    const response = BlobDownloadPresignResponseSchema.parse({
      blobKey,
      downloadUrl: presigned.url,
      ivBase64: String(row.ivBase64),
      saltBase64: String(row.saltBase64),
      encryptedByteLength: Number(row.encryptedByteLength),
      expiresAt: presigned.expiresAt,
      storageBackend: presigned.storageBackend,
    });

    return c.json(response, 200);
  });

  router.delete('/:documentId', async (c) => {
    const user = await getSessionUser(auth, c.req.raw);
    if (!user) {
      return c.json({ error: 'Unauthorized' }, 401);
    }

    const documentId = c.req.param('documentId');
    const rows = await db
      .select()
      .from(table)
      .where(and(eq(table.userId, user.id), eq(table.documentId, documentId)))
      .limit(1);

    const existing = rows[0];
    if (!existing) {
      return c.json({ error: 'Encrypted blob not found' }, 404);
    }

    await db
      .delete(table)
      .where(and(eq(table.userId, user.id), eq(table.documentId, documentId)));
    await storage.deleteObject(String(existing.blobKey));

    return c.json({ ok: true, documentId }, 200);
  });

  return router;
}
