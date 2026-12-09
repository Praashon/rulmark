import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { createApp } from './app.js';

export { createApp, type CreateAppOptions } from './app.js';
export { createAuth, getSessionUser } from './auth.js';
export { createDatabase, type DatabaseDriver } from './db/client.js';

let cachedDefaultApp: Hono | null = null;

function getDefaultApp(): Hono {
  if (!cachedDefaultApp) {
    cachedDefaultApp = createApp();
  }
  return cachedDefaultApp;
}

const defaultApp = new Hono();
defaultApp.all('*', async (c) => {
  try {
    return await getDefaultApp().fetch(c.req.raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'API initialization failed';
    console.error('[rulmark-api] Request failed:', err);
    return c.json({ error: message }, 500);
  }
});

export default defaultApp;

function isDirectEntrypoint(): boolean {
  if (process.env.VITEST) {
    return false;
  }
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return import.meta.url === pathToFileURL(entry).href;
}

if (isDirectEntrypoint()) {
  const port = Number(process.env.PORT ?? 8787);
  const app = createApp();
  serve(
    {
      fetch: app.fetch,
      port,
    },
    (info) => {
      console.log(`rulmark-api listening on http://localhost:${info.port}`);
    },
  );
}
