import { describe, it, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';

import { request } from '#tests/support/http-client.ts';
const originalNodeEnv = process.env['NODE_ENV'];

afterEach(() => {
  if (originalNodeEnv === undefined) delete process.env['NODE_ENV'];
  else process.env['NODE_ENV'] = originalNodeEnv;
});

describe('#573 — /docs (UI) servida pelo @fastify/static@10', () => {
  it('NODE_ENV=development -> GET /docs serve a UI (200/302), sem quebra do major 10', async () => {
    process.env['NODE_ENV'] = 'development';
    const app = await buildApp();
    const res = await request(app).get('/docs');
    await app.close();
    assert.ok(
      [200, 302].includes(res.status),
      `esperado 200/302 ao servir a UI do /docs, veio ${String(res.status)}`,
    );
  });
});
