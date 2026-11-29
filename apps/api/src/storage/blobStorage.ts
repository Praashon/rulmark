import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { BlobStorageBackend } from '@rulmark/shared';

export interface S3PresignOptions {
  method: 'GET' | 'PUT';
  endpoint: string;
  bucket: string;
  key: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  expiresInSeconds?: number;
  now?: Date;
}

export interface LocalBlobTokenPayload {
  blobKey: string;
  action: 'upload' | 'download';
  exp: number;
}

export interface CreateBlobStorageOptions {
  apiBaseUrl: string;
  authSecret: string;
  blobStorageDir?: string;
  inMemory?: boolean;
  s3Endpoint?: string;
  s3Bucket?: string;
  s3Region?: string;
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
}

export interface PresignedUrlResult {
  url: string;
  expiresAt: string;
  storageBackend: BlobStorageBackend;
  headers: Record<string, string>;
}

export interface BlobStorageService {
  readonly backend: BlobStorageBackend;
  presignUpload: (blobKey: string, expiresInSeconds?: number) => PresignedUrlResult;
  presignDownload: (blobKey: string, expiresInSeconds?: number) => PresignedUrlResult;
  verifyToken: (token: string, expectedAction: 'upload' | 'download') => LocalBlobTokenPayload | null;
  putLocalObject: (blobKey: string, bytes: Uint8Array) => Promise<void>;
  getLocalObject: (blobKey: string) => Promise<Uint8Array | null>;
  deleteObject: (blobKey: string) => Promise<void>;
}

function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString();
  const dateStamp = iso.slice(0, 10).replace(/-/g, '');
  const timeStamp = iso.slice(11, 19).replace(/:/g, '');
  return {
    amzDate: `${dateStamp}T${timeStamp}Z`,
    dateStamp,
  };
}

export function presignS3Url(options: S3PresignOptions): string {
  const expires = Math.max(1, Math.min(604800, options.expiresInSeconds ?? 900));
  const now = options.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const parsed = new URL(options.endpoint.replace(/\/+$/, ''));
  const basePath = parsed.pathname.replace(/\/+$/, '');
  const cleanKey = options.key.replace(/^\/+/, '');
  const keyPath = cleanKey.split('/').map(encodeRfc3986).join('/');
  const canonicalUri = `${basePath}/${encodeRfc3986(options.bucket)}/${keyPath}`;

  const credentialScope = `${dateStamp}/${options.region}/s3/aws4_request`;
  const queryEntries: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${options.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expires)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  queryEntries.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalQuery = queryEntries
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalHeaders = `host:${parsed.host}\n`;
  const signedHeaders = 'host';
  const canonicalRequest = [
    options.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${options.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, options.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return `${parsed.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export function signLocalBlobToken(
  payload: LocalBlobTokenPayload,
  secret: string,
): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyLocalBlobToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): LocalBlobTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [body, sig] = parts;
  if (!body || !sig) {
    return null;
  }

  const expectedSig = createHmac('sha256', secret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as Partial<LocalBlobTokenPayload>;
    if (
      typeof parsed.blobKey !== 'string' ||
      parsed.blobKey.length === 0 ||
      (parsed.action !== 'upload' && parsed.action !== 'download') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < nowMs
    ) {
      return null;
    }
    return {
      blobKey: parsed.blobKey,
      action: parsed.action,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function resolveSafeBlobPath(rootDir: string, blobKey: string): string {
  const normalizedSegments = blobKey
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
  if (normalizedSegments.length === 0) {
    throw new Error('Invalid blobKey');
  }
  const root = resolve(rootDir);
  const full = resolve(root, ...normalizedSegments);
  if (!full.startsWith(root + sep)) {
    throw new Error('Invalid blob path outside storage root');
  }
  return full;
}

export function createBlobStorage(
  options: CreateBlobStorageOptions,
): BlobStorageService {
  const s3Endpoint = (options.s3Endpoint ?? process.env.S3_ENDPOINT ?? '').trim();
  const s3Bucket = (options.s3Bucket ?? process.env.S3_BUCKET ?? '').trim();
  const s3Region = (options.s3Region ?? process.env.S3_REGION ?? 'auto').trim() || 'auto';
  const s3AccessKeyId = (options.s3AccessKeyId ?? process.env.S3_ACCESS_KEY_ID ?? '').trim();
  const s3SecretAccessKey = (
    options.s3SecretAccessKey ??
    process.env.S3_SECRET_ACCESS_KEY ??
    ''
  ).trim();

  const useS3 =
    s3Endpoint.length > 0 &&
    s3Bucket.length > 0 &&
    s3AccessKeyId.length > 0 &&
    s3SecretAccessKey.length > 0;

  const backend: BlobStorageBackend = useS3 ? 's3' : 'local';
  const baseUrl = options.apiBaseUrl.replace(/\/+$/, '');
  const storageDir =
    options.blobStorageDir ??
    process.env.BLOB_STORAGE_DIR ??
    './data/blobs';
  const memoryObjects = options.inMemory ? new Map<string, Uint8Array>() : null;

  function buildLocalResult(
    blobKey: string,
    action: 'upload' | 'download',
    expiresInSeconds = 900,
  ): PresignedUrlResult {
    const expMs = Date.now() + expiresInSeconds * 1000;
    const token = signLocalBlobToken(
      { blobKey, action, exp: expMs },
      options.authSecret,
    );
    return {
      url: `${baseUrl}/api/blobs/local/${token}`,
      expiresAt: new Date(expMs).toISOString(),
      storageBackend: 'local',
      headers:
        action === 'upload'
          ? { 'Content-Type': 'application/octet-stream' }
          : {},
    };
  }

  return {
    backend,

    presignUpload(blobKey: string, expiresInSeconds = 900): PresignedUrlResult {
      if (useS3) {
        const expMs = Date.now() + expiresInSeconds * 1000;
        const url = presignS3Url({
          method: 'PUT',
          endpoint: s3Endpoint,
          bucket: s3Bucket,
          key: blobKey,
          region: s3Region,
          accessKeyId: s3AccessKeyId,
          secretAccessKey: s3SecretAccessKey,
          expiresInSeconds,
        });
        return {
          url,
          expiresAt: new Date(expMs).toISOString(),
          storageBackend: 's3',
          headers: { 'Content-Type': 'application/octet-stream' },
        };
      }
      return buildLocalResult(blobKey, 'upload', expiresInSeconds);
    },

    presignDownload(blobKey: string, expiresInSeconds = 900): PresignedUrlResult {
      if (useS3) {
        const expMs = Date.now() + expiresInSeconds * 1000;
        const url = presignS3Url({
          method: 'GET',
          endpoint: s3Endpoint,
          bucket: s3Bucket,
          key: blobKey,
          region: s3Region,
          accessKeyId: s3AccessKeyId,
          secretAccessKey: s3SecretAccessKey,
          expiresInSeconds,
        });
        return {
          url,
          expiresAt: new Date(expMs).toISOString(),
          storageBackend: 's3',
          headers: {},
        };
      }
      return buildLocalResult(blobKey, 'download', expiresInSeconds);
    },

    verifyToken(token: string, expectedAction: 'upload' | 'download'): LocalBlobTokenPayload | null {
      const payload = verifyLocalBlobToken(token, options.authSecret);
      if (!payload || payload.action !== expectedAction) {
        return null;
      }
      return payload;
    },

    async putLocalObject(blobKey: string, bytes: Uint8Array): Promise<void> {
      if (memoryObjects) {
        memoryObjects.set(blobKey, new Uint8Array(bytes));
        return;
      }
      const target = resolveSafeBlobPath(storageDir, blobKey);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    },

    async getLocalObject(blobKey: string): Promise<Uint8Array | null> {
      if (memoryObjects) {
        const found = memoryObjects.get(blobKey);
        return found ? new Uint8Array(found) : null;
      }
      const target = resolveSafeBlobPath(storageDir, blobKey);
      try {
        const buf = await readFile(target);
        return new Uint8Array(buf);
      } catch {
        return null;
      }
    },

    async deleteObject(blobKey: string): Promise<void> {
      if (memoryObjects) {
        memoryObjects.delete(blobKey);
        return;
      }
      if (!useS3) {
        const target = resolveSafeBlobPath(storageDir, blobKey);
        await rm(target, { force: true }).catch(() => undefined);
      }
    },
  };
}
