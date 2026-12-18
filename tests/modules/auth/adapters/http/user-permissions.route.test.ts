import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import {
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
  rolesHttpPlugin,
} from '#src/modules/auth/public-api/http.ts';

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const ADMIN = 'admin.perms@example.com';
const NOPERM = 'noperm.perms@example.com';

type AppHandle = Awaited<ReturnType<typeof buildApp>>;

const makeApp = async (): Promise<{ app: AppHandle; teardown: () => Promise<void> }> => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: {
      users: [
        { email: ADMIN, password: STRONG, permissions: ['role:read'] },
        { email: NOPERM, password: STRONG, permissions: [] },
      ],
    },
  });
  const requireAuth = makeRequireAuth(authDeps.verifyAccessToken);
  const app = await buildApp({
    routes: [
      authHttpPlugin(authDeps),
      {
        plugin: rolesHttpPlugin(
          {
            getUserPermissions: authDeps.getUserPermissions,
            listPermissionCatalog: authDeps.listPermissionCatalog,
            listRoles: authDeps.listRoles,
            assignRole: authDeps.assignRole,
            revokeRole: authDeps.revokeRole,
            createRole: authDeps.createRole,
            updateRole: authDeps.updateRole,
            archiveRole: authDeps.archiveRole,
          },
          { requireAuth, authorize: authDeps.authorize },
        ),
        prefix: '/api/v1',
      },
    ],
  });
  const teardown = async (): Promise<void> => {
    await app.close();
    await authDeps.shutdown();
  };
  return { app, teardown };
};

const login = async (app: AppHandle, email: string): Promise<string> => {
  const res = await request(app).post('/api/v2/auth/login', { json: { email, password: STRONG } });
  assert.equal(res.status, 200);
  return (res.json() as { accessToken: string }).accessToken;
};

describe('AUTH-GET-USER-PERMISSIONS — GET /api/v1/users/:id/permissions', () => {
  let app: AppHandle;
  let teardown: () => Promise<void>;
  let adminToken: string;
  let targetId: string;

  before(async () => {
    ({ app, teardown } = await makeApp());
    adminToken = await login(app, ADMIN);
    const me = await request(app).get('/api/v2/auth/me', { token: adminToken });
    assert.equal(me.status, 200);
    targetId = (me.json() as { userId: string }).userId;
  });

  after(async () => {
    await teardown();
  });

  it('401 sem token', async () => {
    const res = await request(app).get(`/api/v1/users/${targetId}/permissions`);
    assert.equal(res.status, 401);
  });

  it('403 sem permissao role:read', async () => {
    const token = await login(app, NOPERM);
    const res = await request(app).get(`/api/v1/users/${targetId}/permissions`, { token });
    assert.equal(res.status, 403);
  });

  it('200 com { permissions: [...] }', async () => {
    const res = await request(app).get(`/api/v1/users/${targetId}/permissions`, {
      token: adminToken,
    });
    assert.equal(res.status, 200);
    const body = res.json() as { permissions: string[] };
    assert.ok(Array.isArray(body.permissions));
    assert.ok(body.permissions.includes('role:read'));
  });

  it('404 usuario inexistente (valido)', async () => {
    const res = await request(app).get(
      '/api/v1/users/00000000-0000-4000-8000-000000000000/permissions',
      { token: adminToken },
    );
    assert.equal(res.status, 404);
  });
});
