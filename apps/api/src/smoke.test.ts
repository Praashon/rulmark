import { describe, expect, it } from 'vitest';
import { createApp } from './index.js';

describe('api foundation smoke test', () => {
  it('responds on /api/health', async () => {
    const app = createApp({ databaseUrl: ':memory:' });
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      status: 'ok',
      service: 'rulmark-api',
      driver: 'sqlite',
      version: '1.5.0',
    });
  });
});
