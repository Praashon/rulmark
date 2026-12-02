import {
  BlobDownloadPresignResponseSchema,
  BlobUploadPresignResponseSchema,
  type BlobStorageBackend,
  type DocumentRecord,
} from '@rulmark/shared';
import { readPdfBytes, writePdfBytes } from '../storage/opfs.js';

const PBKDF2_ITERATIONS = 210_000;
const SYNC_SERVER_URL_KEY = 'rulmark:sync_server_url';

let sessionBlobPassphrase = '';

export function getSessionBlobPassphrase(): string {
  return sessionBlobPassphrase;
}

export function setSessionBlobPassphrase(passphrase: string): void {
  sessionBlobPassphrase = passphrase;
}

export function getConfiguredSyncServerUrl(): string {
  if (typeof localStorage === 'undefined') {
    return '';
  }
  return localStorage.getItem(SYNC_SERVER_URL_KEY) ?? '';
}

export interface EncryptedBlobPayload {
  ciphertext: Uint8Array;
  ivBase64: string;
  saltBase64: string;
}

export interface BlobUploadResult {
  blobKey: string;
  storageBackend: BlobStorageBackend;
  encryptedByteLength: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toExactBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this context');
  }
  return crypto.subtle;
}

async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  if (passphrase.trim().length === 0) {
    throw new Error('Encryption passphrase is required');
  }
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toExactBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    usages,
  );
}

export async function encryptPdfBytes(
  plainBytes: Uint8Array,
  passphrase: string,
): Promise<EncryptedBlobPayload> {
  const subtle = getSubtleCrypto();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesGcmKey(passphrase, salt, ['encrypt']);
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv: toExactBuffer(iv) },
    key,
    toExactBuffer(plainBytes),
  );

  return {
    ciphertext: new Uint8Array(encrypted),
    ivBase64: bytesToBase64(iv),
    saltBase64: bytesToBase64(salt),
  };
}

export async function decryptPdfBytes(
  ciphertext: Uint8Array,
  passphrase: string,
  ivBase64: string,
  saltBase64: string,
): Promise<Uint8Array> {
  const subtle = getSubtleCrypto();
  const iv = base64ToBytes(ivBase64);
  const salt = base64ToBytes(saltBase64);
  const key = await deriveAesGcmKey(passphrase, salt, ['decrypt']);

  try {
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: toExactBuffer(iv) },
      key,
      toExactBuffer(ciphertext),
    );
    return new Uint8Array(plain);
  } catch {
    throw new Error('Failed to decrypt remote PDF; check your passphrase');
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

export async function uploadEncryptedDocumentBlob(
  doc: DocumentRecord,
  serverUrl: string,
  passphrase: string,
  fetchImpl?: typeof fetch,
): Promise<BlobUploadResult> {
  const doFetch = resolveFetch(fetchImpl);
  const baseUrl = normalizeServerUrl(serverUrl);
  if (!baseUrl) {
    throw new Error('Sync server URL is required');
  }

  let plainBytes = await readPdfBytes(doc.localPathOrKey ?? doc.id);
  if (!plainBytes && doc.storageMode === 'sample') {
    const sampleRes = await doFetch(`/samples/${doc.originalFilename}`);
    if (sampleRes.ok) {
      plainBytes = new Uint8Array(await sampleRes.arrayBuffer());
    }
  }
  if (!plainBytes) {
    throw new Error(`Local PDF bytes unavailable for ${doc.title}`);
  }

  const encrypted = await encryptPdfBytes(plainBytes, passphrase);

  const presignRes = await doFetch(`${baseUrl}/api/blobs/presign-upload`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      documentId: doc.id,
      contentFingerprint: doc.contentFingerprint,
      encryptedByteLength: encrypted.ciphertext.byteLength,
      ivBase64: encrypted.ivBase64,
      saltBase64: encrypted.saltBase64,
    }),
  });
  if (!presignRes.ok) {
    throw new Error(`Blob presign upload failed (${presignRes.status})`);
  }

  const presigned = BlobUploadPresignResponseSchema.parse(await presignRes.json());
  const putRes = await doFetch(presigned.uploadUrl, {
    method: presigned.method,
    headers: {
      'Content-Type': 'application/octet-stream',
      ...presigned.headers,
    },
    body: toExactBuffer(encrypted.ciphertext),
  });
  if (!putRes.ok) {
    throw new Error(`Encrypted blob upload failed (${putRes.status})`);
  }

  return {
    blobKey: presigned.blobKey,
    storageBackend: presigned.storageBackend,
    encryptedByteLength: encrypted.ciphertext.byteLength,
  };
}

export async function downloadAndDecryptDocumentBlob(
  docId: string,
  serverUrl: string,
  passphrase: string,
  fetchImpl?: typeof fetch,
): Promise<Uint8Array> {
  const doFetch = resolveFetch(fetchImpl);
  const baseUrl = normalizeServerUrl(serverUrl);
  if (!baseUrl) {
    throw new Error('Sync server URL is required');
  }

  const presignRes = await doFetch(
    `${baseUrl}/api/blobs/${encodeURIComponent(docId)}/presign-download`,
    {
      method: 'GET',
      credentials: 'include',
    },
  );
  if (!presignRes.ok) {
    throw new Error(`Blob presign download failed (${presignRes.status})`);
  }

  const presigned = BlobDownloadPresignResponseSchema.parse(await presignRes.json());
  const downloadRes = await doFetch(presigned.downloadUrl, { method: 'GET' });
  if (!downloadRes.ok) {
    throw new Error(`Encrypted blob download failed (${downloadRes.status})`);
  }

  const cipherBytes = new Uint8Array(await downloadRes.arrayBuffer());
  const plainBytes = await decryptPdfBytes(
    cipherBytes,
    passphrase,
    presigned.ivBase64,
    presigned.saltBase64,
  );
  await writePdfBytes(docId, plainBytes);
  return plainBytes;
}
