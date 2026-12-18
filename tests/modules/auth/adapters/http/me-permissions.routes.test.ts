import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import { authHttpPlugin, buildAuthHttpDeps } from '#src/modules/auth/public-api/http.ts';

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const OPERATOR = 'operador@example.com';
const BARE = 'bare@example.com';

const makeApp = async () => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: {
      users: [
        {
          email: OPERATOR,
          password: STRONG,
          permissions: ['collaborator:read', 'collaborator:write'],
        },
      ],
    },
  });
  const app = await buildApp({ routes: [authHttpPlugin(authDeps)] });
  const teardown = async (): Promise<void> => {
    await app.close();
    await authDeps.shutdown();
  };
  return { app, teardown };
};

const login = async (app: Awaited<ReturnType<typeof buildApp>>, email: string): Promise<string> => {
  const res = await request(app).post('/api/v2/auth/login', { json: { email, password: STRONG } });
  return (res.json() as { accessToken: string }).accessToken;
};

describe('AUTH-ME-PERMISSIONS — GET /api/v2/auth/me', () => {
  it('sem Authorization → 401', async () => {
    const { app, teardown } = await makeApp();
    const res = await request(app).get('/api/v2/auth/me');
    assert.equal(res.status, 401);
    await teardown();
  });

  it('operador → 200 { userId, permissions } com as permissões do RBAC', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, OPERATOR);
    const res = await request(app).get('/api/v2/auth/me', { token });
    assert.equal(res.status, 200);
    const body = res.json() as { userId: string; permissions: string[] };
    assert.ok(typeof body.userId === 'string' && body.userId.length > 0);
    assert.equal(Array.isArray(body.permissions), true);
    assert.ok(body.permissions.includes('collaborator:read'));
    assert.ok(body.permissions.includes('collaborator:write'));
    await teardown();
  });

  it('usuário sem permissões → 200 { permissions: [] } (degradação graciosa do front)', async () => {
    const { app, teardown } = await makeApp();
    await request(app).post('/api/v2/auth/register', { json: { email: BARE, password: STRONG } });
    const token = await login(app, BARE);
    const res = await request(app).get('/api/v2/auth/me', { token });
    assert.equal(res.status, 200);
    const body = res.json() as { permissions: string[] };
    assert.deepEqual(body.permissions, []);
    await teardown();
  });
});
