import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import { authHttpPlugin, buildAuthHttpDeps } from '#src/modules/auth/public-api/http.ts';

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const EMAIL = 'user@example.com';

const makeApp = async (max: number) => {
  const deps = await buildAuthHttpDeps({
    driver: 'memory',
    sensitiveRateLimit: { max, timeWindow: '1 minute' },
  });
  return buildApp({ routes: [authHttpPlugin(deps)] });
};

describe('CTR-AUTH-RATELIMIT-LOGIN (BE-REC-001)', () => {
  it('login excedendo o limite dedicado -> 429', async () => {
    const max = 3;
    const app = await makeApp(max);
    const payload = { email: EMAIL, password: 'Wr0ng-Passphrase-2026!' };

    for (let i = 0; i < max; i += 1) {
      const r = await request(app).post('/api/v2/auth/login', { json: payload });
      assert.notEqual(r.status, 429, `tentativa ${i + 1} nao deveria ser 429`);
    }
    const blocked = await request(app).post('/api/v2/auth/login', { json: payload });
    assert.equal(blocked.status, 429);
    await app.close();
  });

  it('refresh excedendo o limite dedicado -> 429', async () => {
    const max = 3;
    const app = await makeApp(max);
    const payload = { refreshToken: 'inexistente' };

    for (let i = 0; i < max; i += 1) {
      const r = await request(app).post('/api/v2/auth/refresh', { json: payload });
      assert.notEqual(r.status, 429);
    }
    const blocked = await request(app).post('/api/v2/auth/refresh', { json: payload });
    assert.equal(blocked.status, 429);
    await app.close();
  });

  it('register NAO usa o limite restrito (acima do teto sensivel ainda passa)', async () => {
    const max = 3;
    const app = await makeApp(max);
    for (let i = 0; i < max + 2; i += 1) {
      const r = await request(app).post('/api/v2/auth/register', {
        json: { email: `u${String(i)}@example.com`, password: STRONG },
      });
      assert.notEqual(r.status, 429, `register ${i + 1} nao deveria ser 429`);
    }
    await app.close();
  });
});

describe('AUTH-FORGOT-RESET-RATELIMIT-TESTS (BE-REC-003 rate-limit)', () => {
  it('forgot-password excedendo o limite dedicado -> 429', async () => {
    const max = 3;
    const app = await makeApp(max);
    const payload = { email: EMAIL };

    for (let i = 0; i < max; i += 1) {
      const r = await request(app).post('/api/v2/auth/forgot-password', { json: payload });
      assert.equal(r.status, 202, `tentativa ${i + 1} deveria ser 202`);
    }
    const blocked = await request(app).post('/api/v2/auth/forgot-password', { json: payload });
    assert.equal(blocked.status, 429);
    await app.close();
  });

  it('reset-password excedendo o limite dedicado -> 429', async () => {
    const max = 3;
    const app = await makeApp(max);
    const payload = { token: 'inexistente', newPassword: STRONG };

    for (let i = 0; i < max; i += 1) {
      const r = await request(app).post('/api/v2/auth/reset-password', { json: payload });
      assert.notEqual(r.status, 429, `tentativa ${i + 1} nao deveria ser 429`);
    }
    const blocked = await request(app).post('/api/v2/auth/reset-password', { json: payload });
    assert.equal(blocked.status, 429);
    await app.close();
  });

  it('esgotar /forgot-password NAO bloqueia /login nem /reset-password (baldes por rota)', async () => {
    const max = 3;
    const app = await makeApp(max);

    for (let i = 0; i < max + 1; i += 1) {
      await request(app).post('/api/v2/auth/forgot-password', { json: { email: EMAIL } });
    }

    const login = await request(app).post('/api/v2/auth/login', {
      json: { email: EMAIL, password: 'Wr0ng-Passphrase-2026!' },
    });
    assert.notEqual(login.status, 429, '/login nao deveria herdar o balde de /forgot-password');

    const reset = await request(app).post('/api/v2/auth/reset-password', {
      json: { token: 'inexistente', newPassword: STRONG },
    });
    assert.notEqual(
      reset.status,
      429,
      '/reset-password nao deveria herdar o balde de /forgot-password',
    );
    await app.close();
  });
});
