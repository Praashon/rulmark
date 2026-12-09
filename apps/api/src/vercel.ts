import type { IncomingMessage, ServerResponse } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { createApp } from './app.js';

let cachedListener:
  | ((req: IncomingMessage, res: ServerResponse) => Promise<void>)
  | null = null;

function resolveListener(): (
  req: IncomingMessage,
  res: ServerResponse,
) => Promise<void> {
  if (!cachedListener) {
    const app = createApp();
    cachedListener = getRequestListener(app.fetch);
  }
  return cachedListener;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  await resolveListener()(req, res);
}
