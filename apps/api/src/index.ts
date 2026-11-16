import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';

export { createApp, type CreateAppOptions } from './app.js';
export { createAuth, getSessionUser } from './auth.js';
export { createDatabase, type DatabaseDriver } from './db/client.js';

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
