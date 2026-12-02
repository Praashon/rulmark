import {
  CreateBoardShareResponseSchema,
  SharedBoardSnapshotSchema,
  type BoardElement,
  type CreateBoardShareResponse,
  type SharedBoardSnapshot,
  type StudyBoardRecord,
} from '@rulmark/shared';

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(encoded: string): Uint8Array {
  const padded = encoded
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(encoded.length + ((4 - (encoded.length % 4)) % 4), '=');
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function sanitizeShareElements(elements: BoardElement[]): BoardElement[] {
  return elements.map((el) => {
    const { cropKey: _ignoredCrop, ...rest } = el;
    return rest;
  });
}

export function encodeOfflineBoardSnapshot(board: StudyBoardRecord): string {
  const snapshot: SharedBoardSnapshot = {
    shareId: `local-${board.id}`,
    boardId: board.id,
    title: board.title,
    viewport: board.viewport,
    elements: sanitizeShareElements(board.elements),
    createdAt: new Date().toISOString(),
    expiresAt: null,
  };
  const json = JSON.stringify(snapshot);
  const bytes = new TextEncoder().encode(json);
  return toBase64Url(bytes);
}

export function decodeOfflineBoardSnapshot(
  encoded: string,
): SharedBoardSnapshot | null {
  try {
    const bytes = fromBase64Url(encoded.trim());
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as unknown;
    const result = SharedBoardSnapshotSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

function normalizeServerUrl(serverUrl: string): string {
  return serverUrl.replace(/\/+$/, '');
}

function resolveFetch(fetchImpl?: typeof fetch): typeof fetch {
  const fn = fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!fn) {
    throw new Error('Fetch API is unavailable');
  }
  return fn;
}

export async function createRemoteBoardShare(
  board: StudyBoardRecord,
  serverUrl: string,
  expiresInDays?: number,
  fetchImpl?: typeof fetch,
): Promise<CreateBoardShareResponse> {
  const doFetch = resolveFetch(fetchImpl);
  const baseUrl = normalizeServerUrl(serverUrl);
  if (!baseUrl) {
    throw new Error('Sync server URL is required to create a cloud share link');
  }

  const res = await doFetch(`${baseUrl}/api/shares`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      boardId: board.id,
      title: board.title,
      viewport: board.viewport,
      elements: sanitizeShareElements(board.elements),
      ...(expiresInDays !== undefined ? { expiresInDays } : {}),
    }),
  });

  if (!res.ok) {
    throw new Error(`Failed to create board share (${res.status})`);
  }

  return CreateBoardShareResponseSchema.parse(await res.json());
}

export async function fetchRemoteBoardShare(
  shareId: string,
  serverUrl: string,
  fetchImpl?: typeof fetch,
): Promise<SharedBoardSnapshot> {
  const doFetch = resolveFetch(fetchImpl);
  const baseUrl = normalizeServerUrl(serverUrl);
  const prefix = baseUrl || '';

  const res = await doFetch(
    `${prefix}/api/shares/${encodeURIComponent(shareId)}`,
    { method: 'GET' },
  );
  if (!res.ok) {
    if (res.status === 410) {
      throw new Error('This shared study board link has expired or been revoked');
    }
    if (res.status === 404) {
      throw new Error('Shared study board not found');
    }
    throw new Error(`Failed to load shared study board (${res.status})`);
  }

  return SharedBoardSnapshotSchema.parse(await res.json());
}

export async function revokeRemoteBoardShare(
  shareId: string,
  serverUrl: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const doFetch = resolveFetch(fetchImpl);
  const baseUrl = normalizeServerUrl(serverUrl);
  if (!baseUrl) {
    throw new Error('Sync server URL is required');
  }

  const res = await doFetch(
    `${baseUrl}/api/shares/${encodeURIComponent(shareId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
  if (!res.ok) {
    throw new Error(`Failed to revoke shared study board (${res.status})`);
  }
}
