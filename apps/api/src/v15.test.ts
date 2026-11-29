import {
  BlobDownloadPresignResponseSchema,
  BlobUploadPresignResponseSchema,
  CreateBoardShareResponseSchema,
  SharedBoardSnapshotSchema,
  SyncPullResponseSchema,
  SyncPushResponseSchema,
} from '@rulmark/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { presignS3Url } from './storage/blobStorage.js';

function createTestApp() {
  return createApp({
    driver: 'sqlite',
    databaseUrl: ':memory:',
    authSecret: 'test-secret-key-with-at-least-32-characters',
    authBaseUrl: 'http://localhost:8787',
    webOrigin: 'http://localhost:5173',
  });
}

function extractCookieHeader(res: Response): string {
  const getSetCookie = (
    res.headers as unknown as { getSetCookie?: () => string[] }
  ).getSetCookie;
  const cookies = getSetCookie
    ? getSetCookie.call(res.headers)
    : [res.headers.get('set-cookie')].filter((v): v is string => Boolean(v));

  return cookies
    .map((cookie) => cookie.split(';')[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
    .join('; ');
}

async function signUpAndGetCookie(
  app: ReturnType<typeof createApp>,
  email: string,
  name: string,
): Promise<string> {
  const res = await app.request('http://localhost:8787/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:5173',
    },
    body: JSON.stringify({
      email,
      password: 'CorrectHorseBatteryStaple1!',
      name,
    }),
  });
  expect(res.status).toBe(200);
  return extractCookieHeader(res);
}

describe('Rulmark v1.5 API features', () => {
  it('generates deterministic AWS SigV4 presigned URLs for S3/R2 endpoints', () => {
    const fixedDate = new Date('2026-12-08T12:00:00.000Z');
    const urlA = presignS3Url({
      method: 'PUT',
      endpoint: 'https://account123.r2.cloudflarestorage.com',
      bucket: 'rulmark-blobs',
      key: 'users/u1/pdfs/doc-1.enc',
      region: 'auto',
      accessKeyId: 'AKIAEXAMPLE',
      secretAccessKey: 'secret-example-key',
      expiresInSeconds: 600,
      now: fixedDate,
    });
    const urlB = presignS3Url({
      method: 'PUT',
      endpoint: 'https://account123.r2.cloudflarestorage.com',
      bucket: 'rulmark-blobs',
      key: 'users/u1/pdfs/doc-1.enc',
      region: 'auto',
      accessKeyId: 'AKIAEXAMPLE',
      secretAccessKey: 'secret-example-key',
      expiresInSeconds: 600,
      now: fixedDate,
    });

    expect(urlA).toBe(urlB);
    const parsed = new URL(urlA);
    expect(parsed.pathname).toBe('/rulmark-blobs/users/u1/pdfs/doc-1.enc');
    expect(parsed.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
    expect(parsed.searchParams.get('X-Amz-Credential')).toBe(
      'AKIAEXAMPLE/20261208/auto/s3/aws4_request',
    );
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('supports encrypted blob presign upload, byte transfer, download, and rejects bad tokens or unauthenticated calls', async () => {
    const app = createTestApp();

    const unauthPresign = await app.request('/api/blobs/presign-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        documentId: 'doc-1',
        contentFingerprint: 'sha256:test',
        encryptedByteLength: 16,
        ivBase64: 'iv123',
        saltBase64: 'salt123',
      }),
    });
    expect(unauthPresign.status).toBe(401);

    const cookie = await signUpAndGetCookie(
      app,
      'blobs@example.com',
      'Blob Tester',
    );
    const cipherBytes = new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);

    const presignUploadRes = await app.request('/api/blobs/presign-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        documentId: 'doc-1',
        contentFingerprint: 'sha256:test',
        encryptedByteLength: cipherBytes.byteLength,
        ivBase64: 'aXZ0ZXN0MTIzNDU2',
        saltBase64: 'c2FsdHRlc3QxMjM0NTY3OA==',
      }),
    });
    expect(presignUploadRes.status).toBe(200);
    const uploadMeta = BlobUploadPresignResponseSchema.parse(
      await presignUploadRes.json(),
    );
    expect(uploadMeta.storageBackend).toBe('local');

    const uploadPath = new URL(uploadMeta.uploadUrl).pathname;
    const putRes = await app.request(uploadPath, {
      method: 'PUT',
      headers: uploadMeta.headers,
      body: cipherBytes,
    });
    expect(putRes.status).toBe(200);

    const badPutRes = await app.request('/api/blobs/local/tampered.token', {
      method: 'PUT',
      body: cipherBytes,
    });
    expect(badPutRes.status).toBe(403);

    const presignDownloadRes = await app.request(
      '/api/blobs/doc-1/presign-download',
      {
        headers: { Cookie: cookie },
      },
    );
    expect(presignDownloadRes.status).toBe(200);
    const downloadMeta = BlobDownloadPresignResponseSchema.parse(
      await presignDownloadRes.json(),
    );
    expect(downloadMeta.ivBase64).toBe('aXZ0ZXN0MTIzNDU2');

    const downloadPath = new URL(downloadMeta.downloadUrl).pathname;
    const getRes = await app.request(downloadPath, { method: 'GET' });
    expect(getRes.status).toBe(200);
    const receivedBytes = new Uint8Array(await getRes.arrayBuffer());
    expect(Array.from(receivedBytes)).toEqual(Array.from(cipherBytes));

    const deleteRes = await app.request('/api/blobs/doc-1', {
      method: 'DELETE',
      headers: {
        Cookie: cookie,
        Origin: 'http://localhost:5173',
      },
    });
    expect(deleteRes.status).toBe(200);

    const afterDeleteDownload = await app.request(
      '/api/blobs/doc-1/presign-download',
      {
        headers: { Cookie: cookie },
      },
    );
    expect(afterDeleteDownload.status).toBe(404);
  });

  it('creates public read-only board share links and returns 410 after revocation', async () => {
    const app = createTestApp();
    const cookie = await signUpAndGetCookie(
      app,
      'shares@example.com',
      'Share Tester',
    );

    const createRes = await app.request('/api/shares', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        boardId: 'board-1',
        title: 'Distributed Consensus Map',
        viewport: { x: 10, y: 20, zoom: 1.2 },
        elements: [
          {
            id: 'el-1',
            kind: 'note_card',
            x: 100,
            y: 100,
            w: 220,
            h: 120,
            strokeColor: '#1E242B',
            fillColor: '#FAF8F4',
            strokeWidth: 1.5,
            sketchy: true,
            title: 'Raft Quorum',
            note: 'Majority intersection guarantees safety.',
          },
        ],
        expiresInDays: 14,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = CreateBoardShareResponseSchema.parse(await createRes.json());
    expect(created.shareUrl).toContain(`/app/?share=${created.shareId}`);

    const publicRes = await app.request(`/api/shares/${created.shareId}`);
    expect(publicRes.status).toBe(200);
    const snapshot = SharedBoardSnapshotSchema.parse(await publicRes.json());
    expect(snapshot.title).toBe('Distributed Consensus Map');
    expect(snapshot.elements).toHaveLength(1);

    const revokeRes = await app.request(`/api/shares/${created.shareId}`, {
      method: 'DELETE',
      headers: {
        Cookie: cookie,
        Origin: 'http://localhost:5173',
      },
    });
    expect(revokeRes.status).toBe(200);

    const revokedPublicRes = await app.request(`/api/shares/${created.shareId}`);
    expect(revokedPublicRes.status).toBe(410);
  });

  it('syncs flashcard_review entities through /api/sync/push and /api/sync/pull', async () => {
    const app = createTestApp();
    const cookie = await signUpAndGetCookie(
      app,
      'cards@example.com',
      'Flashcard Tester',
    );
    const now = '2026-12-08T10:00:00.000Z';
    const dueAt = '2026-12-14T10:00:00.000Z';

    const pushRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({
        clientId: 'client-fc',
        mutations: [
          {
            id: 'mut-fc-1',
            entityType: 'flashcard_review',
            entityId: 'fc-vocab-voc-1',
            operation: 'upsert',
            clientUpdatedAt: now,
            baseSyncVersion: 0,
            payload: {
              id: 'fc-vocab-voc-1',
              sourceKind: 'vocab',
              sourceId: 'voc-1',
              documentId: 'doc-1',
              easeFactor: 2.6,
              intervalDays: 6,
              repetitions: 2,
              lapses: 0,
              dueAt,
              lastReviewedAt: now,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            },
          },
        ],
      }),
    });
    expect(pushRes.status).toBe(200);
    const pushed = SyncPushResponseSchema.parse(await pushRes.json());
    expect(pushed.accepted).toHaveLength(1);
    expect(pushed.conflicts).toHaveLength(0);

    const pullRes = await app.request('/api/sync/pull?sinceVersion=0', {
      headers: { Cookie: cookie },
    });
    expect(pullRes.status).toBe(200);
    const pulled = SyncPullResponseSchema.parse(await pullRes.json());
    expect(pulled.changes).toHaveLength(1);
    expect(pulled.changes[0]?.entityType).toBe('flashcard_review');
    expect(pulled.changes[0]?.entityId).toBe('fc-vocab-voc-1');
  });
});
