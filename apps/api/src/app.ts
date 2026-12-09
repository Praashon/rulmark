import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createAuth } from './auth.js';
import { type DatabaseDriver, createDatabase } from './db/client.js';
import { createSyncStore } from './db/sync-store.js';
import { createBlobRoutes } from './routes/blobs.js';
import { createShareRoutes } from './routes/shares.js';
import { createSyncRoutes } from './routes/sync.js';
import { createBlobStorage } from './storage/blobStorage.js';

export interface CreateAppOptions {
  driver?: DatabaseDriver;
  databaseUrl?: string;
  authSecret?: string;
  authBaseUrl?: string;
  webOrigin?: string;
  githubClientId?: string;
  githubClientSecret?: string;
  blobStorageDir?: string;
  s3Endpoint?: string;
  s3Bucket?: string;
  s3Region?: string;
  s3AccessKeyId?: string;
  s3SecretAccessKey?: string;
}

export function createApp(options: CreateAppOptions = {}) {
  const database = createDatabase({
    driver: options.driver,
    url: options.databaseUrl,
  });

  const vercelProdOrigin = process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : null;
  const vercelPreviewOrigin = process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : null;

  const webOrigin =
    options.webOrigin ??
    process.env.WEB_ORIGIN ??
    vercelProdOrigin ??
    vercelPreviewOrigin ??
    'http://localhost:5173';
  const allowedOriginsSet = new Set(
    webOrigin
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
  if (vercelProdOrigin) {
    allowedOriginsSet.add(vercelProdOrigin);
  }
  if (vercelPreviewOrigin) {
    allowedOriginsSet.add(vercelPreviewOrigin);
  }
  const allowedOrigins = Array.from(allowedOriginsSet);

  const authBaseUrl =
    options.authBaseUrl ??
    process.env.BETTER_AUTH_URL ??
    vercelProdOrigin ??
    vercelPreviewOrigin ??
    'http://localhost:8787';
  const authSecret =
    options.authSecret ??
    process.env.BETTER_AUTH_SECRET ??
    'rulmark-dev-secret-change-me-at-least-32-chars';

  const auth = createAuth(database.db, database.driver, {
    secret: authSecret,
    baseURL: authBaseUrl,
    trustedOrigins: allowedOrigins,
    githubClientId: options.githubClientId,
    githubClientSecret: options.githubClientSecret,
  });

  const store = createSyncStore(database);
  const blobStorage = createBlobStorage({
    apiBaseUrl: authBaseUrl,
    authSecret,
    blobStorageDir: options.blobStorageDir,
    inMemory:
      options.databaseUrl === ':memory:' ||
      options.databaseUrl === 'file::memory:',
    s3Endpoint: options.s3Endpoint,
    s3Bucket: options.s3Bucket,
    s3Region: options.s3Region,
    s3AccessKeyId: options.s3AccessKeyId,
    s3SecretAccessKey: options.s3SecretAccessKey,
  });

  const app = new Hono();

  app.use('*', async (_c, next) => {
    await database.ready;
    await next();
  });

  app.use(
    '/api/*',
    cors({
      origin: (origin) => {
        if (!origin) {
          return allowedOrigins[0] ?? 'http://localhost:5173';
        }
        return allowedOrigins.includes(origin) ? origin : null;
      },
      credentials: true,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.get('/api/health', (c) =>
    c.json({
      status: 'ok',
      service: 'rulmark-api',
      driver: database.driver,
      version: '1.5.0',
    }),
  );

  app.all('/api/auth/*', (c) => auth.handler(c.req.raw));

  app.route('/api/sync', createSyncRoutes(auth, store));
  app.route('/api/blobs', createBlobRoutes(auth, database, blobStorage));
  app.route('/api/shares', createShareRoutes(auth, database, webOrigin));

  return app;
}
