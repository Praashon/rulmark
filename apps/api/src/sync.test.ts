import {
  DEFAULT_USER_SETTINGS,
  SyncPullResponseSchema,
  SyncPushResponseSchema,
} from '@rulmark/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';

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
  const cookie = extractCookieHeader(res);
  expect(cookie.length).toBeGreaterThan(0);
  return cookie;
}

describe('Rulmark API integration', () => {
  it('returns health status with driver and version', async () => {
    const app = createTestApp();
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: 'ok',
      service: 'rulmark-api',
      driver: 'sqlite',
      version: '1.5.0',
    });
  });

  it('supports email signup, signin, and rejects unauthenticated sync requests with 401', async () => {
    const app = createTestApp();

    const unauthPush = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'c1', mutations: [] }),
    });
    expect(unauthPush.status).toBe(401);

    const unauthPull = await app.request('/api/sync/pull?sinceVersion=0');
    expect(unauthPull.status).toBe(401);

    const signUpCookie = await signUpAndGetCookie(
      app,
      'reader@example.com',
      'Ada Reader',
    );
    expect(signUpCookie).toContain('better-auth.session_token');

    const signInRes = await app.request(
      'http://localhost:8787/api/auth/sign-in/email',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'http://localhost:5173',
        },
        body: JSON.stringify({
          email: 'reader@example.com',
          password: 'CorrectHorseBatteryStaple1!',
        }),
      },
    );
    expect(signInRes.status).toBe(200);
    const signInCookie = extractCookieHeader(signInRes);
    expect(signInCookie).toContain('better-auth.session_token');

    const sessionRes = await app.request(
      'http://localhost:8787/api/auth/get-session',
      {
        headers: { Cookie: signInCookie },
      },
    );
    expect(sessionRes.status).toBe(200);
    const sessionData = (await sessionRes.json()) as {
      user?: { email?: string };
    };
    expect(sessionData.user?.email).toBe('reader@example.com');
  });

  it('pushes and pulls delta cursor across document, highlight, vocab_entry, page_drawing, study_board, and settings', async () => {
    const app = createTestApp();
    const cookie = await signUpAndGetCookie(
      app,
      'syncer@example.com',
      'Sync User',
    );
    const t1 = '2026-12-07T10:00:00.000Z';
    const t2 = '2026-12-07T10:01:00.000Z';

    const firstPushRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        clientId: 'browser-1',
        mutations: [
          {
            id: 'mut-doc',
            entityType: 'document',
            entityId: 'doc-1',
            operation: 'upsert',
            clientUpdatedAt: t1,
            baseSyncVersion: 0,
            payload: {
              id: 'doc-1',
              userId: null,
              contentFingerprint: 'sha256:doc1',
              fileSizeBytes: 42000,
              title: 'Active Recall',
              originalFilename: 'active-recall.pdf',
              author: 'Rulmark',
              pageCount: 12,
              storageMode: 'idb_blob',
              localPathOrKey: null,
              mountId: null,
              readingStatus: 'reading',
              isPinned: true,
              lastPage: 3,
              lastScrollYRatio: 0.4,
              lastZoomMode: 'fit-width',
              lastZoomScale: 1,
              tags: ['memory'],
              lastOpenedAt: t1,
              createdAt: t1,
              updatedAt: t1,
              deletedAt: null,
              syncVersion: 0,
            },
          },
          {
            id: 'mut-hl',
            entityType: 'highlight',
            entityId: 'hl-1',
            operation: 'upsert',
            clientUpdatedAt: t1,
            baseSyncVersion: 0,
            payload: {
              id: 'hl-1',
              userId: null,
              documentId: 'doc-1',
              documentFingerprint: 'sha256:doc1',
              kind: 'text_highlight',
              startPage: 3,
              endPage: 3,
              pageSegments: [
                {
                  pageNumber: 3,
                  rects: [{ x: 0.1, y: 0.2, w: 0.5, h: 0.03 }],
                },
              ],
              textAnchor: {
                exactQuote: 'Retrieval practice strengthens memory',
                prefix: '',
                suffix: '.',
                startPage: 3,
                endPage: 3,
                startItemIndex: 0,
                startCharOffset: 0,
                endItemIndex: 0,
                endCharOffset: 37,
              },
              colorPresetId: 'amber',
              customHex: null,
              opacity: 0.34,
              blendMode: 'auto',
              semanticLabel: 'Key Idea',
              noteMarkdown: 'Core finding',
              cropKey: null,
              createdAt: t1,
              updatedAt: t1,
              deletedAt: null,
              syncVersion: 0,
            },
          },
          {
            id: 'mut-vocab',
            entityType: 'vocab_entry',
            entityId: 'voc-1',
            operation: 'upsert',
            clientUpdatedAt: t1,
            baseSyncVersion: 0,
            payload: {
              id: 'voc-1',
              userId: null,
              documentId: 'doc-1',
              documentFingerprint: 'sha256:doc1',
              pageNumber: 3,
              term: 'consolidation',
              lemma: 'consolidation',
              oneWord: 'stabilization',
              concise: 'Process by which short-term memories stabilize.',
              comprehensive:
                'Neurobiological stabilization of memory traces into durable long-term storage.',
              partOfSpeech: 'noun',
              phonetic: null,
              synonyms: ['stabilization', 'integration'],
              example: 'Sleep supports memory consolidation.',
              userNote: null,
              masteryLevel: 'learning',
              createdAt: t1,
              updatedAt: t1,
              deletedAt: null,
              syncVersion: 0,
            },
          },
        ],
      }),
    });

    expect(firstPushRes.status).toBe(200);
    const firstPush = SyncPushResponseSchema.parse(await firstPushRes.json());
    expect(firstPush.accepted).toHaveLength(3);
    expect(firstPush.conflicts).toHaveLength(0);
    expect(firstPush.serverCursor).toBe('3');

    const secondPushRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        clientId: 'browser-1',
        mutations: [
          {
            id: 'mut-draw',
            entityType: 'page_drawing',
            entityId: 'draw-1',
            operation: 'upsert',
            clientUpdatedAt: t2,
            baseSyncVersion: 3,
            payload: {
              id: 'draw-1',
              userId: null,
              documentId: 'doc-1',
              documentFingerprint: 'sha256:doc1',
              pageNumber: 3,
              elements: [
                {
                  id: 'stroke-1',
                  kind: 'rect',
                  x: 0.1,
                  y: 0.2,
                  w: 0.3,
                  h: 0.1,
                  strokeColor: '#1E242B',
                  fillColor: null,
                  strokeWidth: 2,
                  sketchy: true,
                },
              ],
              createdAt: t2,
              updatedAt: t2,
              deletedAt: null,
              syncVersion: 0,
            },
          },
          {
            id: 'mut-board',
            entityType: 'study_board',
            entityId: 'board-1',
            operation: 'upsert',
            clientUpdatedAt: t2,
            baseSyncVersion: 3,
            payload: {
              id: 'board-1',
              userId: null,
              documentId: 'doc-1',
              documentFingerprint: 'sha256:doc1',
              title: 'Chapter 1 Board',
              viewport: { x: 0, y: 0, zoom: 1 },
              elements: [],
              createdAt: t2,
              updatedAt: t2,
              deletedAt: null,
              syncVersion: 0,
            },
          },
          {
            id: 'mut-settings',
            entityType: 'settings',
            entityId: 'default',
            operation: 'upsert',
            clientUpdatedAt: t2,
            baseSyncVersion: 3,
            payload: {
              ...DEFAULT_USER_SETTINGS,
              appearance: {
                ...DEFAULT_USER_SETTINGS.appearance,
                theme: 'ink',
              },
            },
          },
        ],
      }),
    });

    expect(secondPushRes.status).toBe(200);
    const secondPush = SyncPushResponseSchema.parse(
      await secondPushRes.json(),
    );
    expect(secondPush.accepted).toHaveLength(3);
    expect(secondPush.serverCursor).toBe('6');

    const pullPage1Res = await app.request(
      '/api/sync/pull?sinceVersion=0&limit=4',
      {
        headers: { Cookie: cookie },
      },
    );
    expect(pullPage1Res.status).toBe(200);
    const pullPage1 = SyncPullResponseSchema.parse(await pullPage1Res.json());
    expect(pullPage1.hasMore).toBe(true);
    expect(pullPage1.changes).toHaveLength(4);
    expect(pullPage1.cursor).toBe('4');
    expect(pullPage1.changes.map((c) => c.entityType)).toEqual([
      'document',
      'highlight',
      'vocab_entry',
      'page_drawing',
    ]);

    const pullPage2Res = await app.request(
      `/api/sync/pull?sinceVersion=${pullPage1.cursor}&limit=4`,
      {
        headers: { Cookie: cookie },
      },
    );
    expect(pullPage2Res.status).toBe(200);
    const pullPage2 = SyncPullResponseSchema.parse(await pullPage2Res.json());
    expect(pullPage2.hasMore).toBe(false);
    expect(pullPage2.changes).toHaveLength(2);
    expect(pullPage2.cursor).toBe('6');
    expect(pullPage2.changes.map((c) => c.entityType)).toEqual([
      'study_board',
      'settings',
    ]);
    expect(
      (pullPage2.changes[1]?.payload as { appearance?: { theme?: string } })
        ?.appearance?.theme,
    ).toBe('ink');

    const pullEmptyRes = await app.request(
      `/api/sync/pull?sinceVersion=${pullPage2.cursor}&limit=500`,
      {
        headers: { Cookie: cookie },
      },
    );
    expect(pullEmptyRes.status).toBe(200);
    const pullEmpty = SyncPullResponseSchema.parse(await pullEmptyRes.json());
    expect(pullEmpty.changes).toHaveLength(0);
    expect(pullEmpty.hasMore).toBe(false);
    expect(pullEmpty.cursor).toBe('6');
  });

  it('rejects stale clientUpdatedAt via LWW conflict resolution', async () => {
    const app = createTestApp();
    const cookie = await signUpAndGetCookie(
      app,
      'lww@example.com',
      'LWW Tester',
    );
    const newerTime = '2026-12-07T12:00:00.000Z';
    const staleTime = '2026-12-07T11:55:00.000Z';

    const pushNewer = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        clientId: 'device-a',
        mutations: [
          {
            id: 'mut-col-1',
            entityType: 'collection',
            entityId: 'col-1',
            operation: 'upsert',
            clientUpdatedAt: newerTime,
            baseSyncVersion: 0,
            payload: {
              id: 'col-1',
              userId: null,
              name: 'Cognitive Science',
              description: 'Primary reading list',
              colorHex: '#D4941E',
              sortOrder: 0,
              createdAt: newerTime,
              updatedAt: newerTime,
              deletedAt: null,
              syncVersion: 0,
            },
          },
        ],
      }),
    });
    expect(pushNewer.status).toBe(200);

    const pushStale = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        clientId: 'device-b',
        mutations: [
          {
            id: 'mut-col-stale',
            entityType: 'collection',
            entityId: 'col-1',
            operation: 'upsert',
            clientUpdatedAt: staleTime,
            baseSyncVersion: 0,
            payload: {
              id: 'col-1',
              userId: null,
              name: 'Old Stale Name',
              description: null,
              colorHex: null,
              sortOrder: 1,
              createdAt: staleTime,
              updatedAt: staleTime,
              deletedAt: null,
              syncVersion: 0,
            },
          },
        ],
      }),
    });
    expect(pushStale.status).toBe(200);
    const staleBody = SyncPushResponseSchema.parse(await pushStale.json());
    expect(staleBody.accepted).toHaveLength(0);
    expect(staleBody.conflicts).toHaveLength(1);
    expect(staleBody.conflicts[0]?.mutationId).toBe('mut-col-stale');
    expect(staleBody.conflicts[0]?.reason).toBe('stale_timestamp');
    expect(staleBody.conflicts[0]?.serverSyncVersion).toBe(1);
    expect(
      (staleBody.conflicts[0]?.serverRecord as { name?: string })?.name,
    ).toBe('Cognitive Science');
  });

  it('supports soft delete followed by tombstone resurrection for undo', async () => {
    const app = createTestApp();
    const cookie = await signUpAndGetCookie(
      app,
      'undo@example.com',
      'Undo Tester',
    );
    const tCreate = '2026-12-07T14:00:00.000Z';
    const tDelete = '2026-12-07T14:01:00.000Z';
    const tResurrect = '2026-12-07T14:02:00.000Z';

    const bookmarkPayload = {
      id: 'bm-1',
      userId: null,
      documentId: 'doc-1',
      documentFingerprint: 'sha256:doc1',
      pageNumber: 7,
      scrollYRatio: 0.25,
      label: 'Key Theorem',
      note: 'Revisit proof',
      createdAt: tCreate,
      updatedAt: tCreate,
      deletedAt: null,
      syncVersion: 0,
    };

    const createRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        clientId: 'device-1',
        mutations: [
          {
            id: 'm1',
            entityType: 'bookmark',
            entityId: 'bm-1',
            operation: 'upsert',
            clientUpdatedAt: tCreate,
            baseSyncVersion: 0,
            payload: bookmarkPayload,
          },
        ],
      }),
    });
    expect(createRes.status).toBe(200);

    const deleteRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        clientId: 'device-1',
        mutations: [
          {
            id: 'm2',
            entityType: 'bookmark',
            entityId: 'bm-1',
            operation: 'delete',
            clientUpdatedAt: tDelete,
            baseSyncVersion: 1,
            payload: null,
          },
        ],
      }),
    });
    expect(deleteRes.status).toBe(200);
    const deleteBody = SyncPushResponseSchema.parse(await deleteRes.json());
    expect(deleteBody.accepted[0]?.syncVersion).toBe(2);

    const pullAfterDelete = SyncPullResponseSchema.parse(
      await (
        await app.request('/api/sync/pull?sinceVersion=1', {
          headers: { Cookie: cookie },
        })
      ).json(),
    );
    expect(pullAfterDelete.changes).toHaveLength(1);
    expect(pullAfterDelete.changes[0]?.operation).toBe('delete');
    expect(
      (pullAfterDelete.changes[0]?.payload as { deletedAt?: string | null })
        ?.deletedAt,
    ).toBe(tDelete);

    const resurrectRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({
        clientId: 'device-1',
        mutations: [
          {
            id: 'm3',
            entityType: 'bookmark',
            entityId: 'bm-1',
            operation: 'upsert',
            clientUpdatedAt: tResurrect,
            baseSyncVersion: 2,
            payload: {
              ...bookmarkPayload,
              updatedAt: tResurrect,
              deletedAt: null,
            },
          },
        ],
      }),
    });
    expect(resurrectRes.status).toBe(200);
    const resurrectBody = SyncPushResponseSchema.parse(
      await resurrectRes.json(),
    );
    expect(resurrectBody.accepted[0]?.syncVersion).toBe(3);

    const pullAfterResurrect = SyncPullResponseSchema.parse(
      await (
        await app.request('/api/sync/pull?sinceVersion=2', {
          headers: { Cookie: cookie },
        })
      ).json(),
    );
    expect(pullAfterResurrect.changes).toHaveLength(1);
    expect(pullAfterResurrect.changes[0]?.operation).toBe('upsert');
    expect(
      (pullAfterResurrect.changes[0]?.payload as { deletedAt?: string | null })
        ?.deletedAt,
    ).toBeNull();
    expect(
      (pullAfterResurrect.changes[0]?.payload as { label?: string })?.label,
    ).toBe('Key Theorem');
  });

  it('isolates sync state across users even for shared entityIds like settings default', async () => {
    const app = createTestApp();
    const cookieA = await signUpAndGetCookie(
      app,
      'alice@example.com',
      'Alice',
    );
    const cookieB = await signUpAndGetCookie(app, 'bob@example.com', 'Bob');
    const ts = '2026-12-07T15:00:00.000Z';

    const resA = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        clientId: 'alice-web',
        mutations: [
          {
            id: 'a-1',
            entityType: 'settings',
            entityId: 'default',
            operation: 'upsert',
            clientUpdatedAt: ts,
            baseSyncVersion: 0,
            payload: {
              ...DEFAULT_USER_SETTINGS,
              appearance: {
                ...DEFAULT_USER_SETTINGS.appearance,
                theme: 'paper',
              },
            },
          },
        ],
      }),
    });
    expect(resA.status).toBe(200);

    const resB = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieB },
      body: JSON.stringify({
        clientId: 'bob-web',
        mutations: [
          {
            id: 'b-1',
            entityType: 'settings',
            entityId: 'default',
            operation: 'upsert',
            clientUpdatedAt: ts,
            baseSyncVersion: 0,
            payload: {
              ...DEFAULT_USER_SETTINGS,
              appearance: {
                ...DEFAULT_USER_SETTINGS.appearance,
                theme: 'ink',
              },
            },
          },
        ],
      }),
    });
    expect(resB.status).toBe(200);

    const pullA = SyncPullResponseSchema.parse(
      await (
        await app.request('/api/sync/pull?sinceVersion=0', {
          headers: { Cookie: cookieA },
        })
      ).json(),
    );
    const pullB = SyncPullResponseSchema.parse(
      await (
        await app.request('/api/sync/pull?sinceVersion=0', {
          headers: { Cookie: cookieB },
        })
      ).json(),
    );

    expect(pullA.changes).toHaveLength(1);
    expect(pullB.changes).toHaveLength(1);
    expect(
      (pullA.changes[0]?.payload as { appearance?: { theme?: string } })
        ?.appearance?.theme,
    ).toBe('paper');
    expect(
      (pullB.changes[0]?.payload as { appearance?: { theme?: string } })
        ?.appearance?.theme,
    ).toBe('ink');
  });

  it('handles document_collection, reading_session, and rejects invalid upsert payloads with 400', async () => {
    const app = createTestApp();
    const cookie = await signUpAndGetCookie(
      app,
      'alltypes@example.com',
      'All Types',
    );
    const ts = '2026-12-07T16:00:00.000Z';

    const pushRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        clientId: 'browser-1',
        mutations: [
          {
            id: 'm-dc',
            entityType: 'document_collection',
            entityId: 'dc-1',
            operation: 'upsert',
            clientUpdatedAt: ts,
            baseSyncVersion: 0,
            payload: {
              id: 'dc-1',
              userId: null,
              documentId: 'doc-1',
              collectionId: 'col-1',
              addedAt: ts,
              createdAt: ts,
              updatedAt: ts,
              deletedAt: null,
              syncVersion: 0,
            },
          },
          {
            id: 'm-rs',
            entityType: 'reading_session',
            entityId: 'rs-1',
            operation: 'upsert',
            clientUpdatedAt: ts,
            baseSyncVersion: 0,
            payload: {
              id: 'rs-1',
              userId: null,
              documentId: 'doc-1',
              documentFingerprint: 'sha256:doc1',
              startedAt: ts,
              endedAt: ts,
              durationSeconds: 180,
              startPage: 1,
              endPage: 4,
              pagesViewed: [1, 2, 3, 4],
              createdAt: ts,
              updatedAt: ts,
              deletedAt: null,
              syncVersion: 0,
            },
          },
        ],
      }),
    });
    expect(pushRes.status).toBe(200);
    const pushBody = SyncPushResponseSchema.parse(await pushRes.json());
    expect(pushBody.accepted).toHaveLength(2);

    const pullRes = await app.request('/api/sync/pull?sinceVersion=0', {
      headers: { Cookie: cookie },
    });
    const pullBody = SyncPullResponseSchema.parse(await pullRes.json());
    expect(pullBody.changes.map((c) => c.entityType)).toEqual([
      'document_collection',
      'reading_session',
    ]);

    const badRes = await app.request('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        clientId: 'browser-1',
        mutations: [
          {
            id: 'm-bad',
            entityType: 'document',
            entityId: 'doc-bad',
            operation: 'upsert',
            clientUpdatedAt: ts,
            baseSyncVersion: 0,
            payload: { id: 'doc-bad' },
          },
        ],
      }),
    });
    expect(badRes.status).toBe(400);
  });
});
