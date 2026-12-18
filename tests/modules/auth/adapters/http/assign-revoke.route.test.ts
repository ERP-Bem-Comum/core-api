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
const ADMIN = 'admin.assign@example.com';
const NOPERM = 'noperm.assign@example.com';
const ASSIGNABLE = 'assignable.assign@example.com';

type AppHandle = Awaited<ReturnType<typeof buildApp>>;

const makeApp = async (): Promise<{ app: AppHandle; teardown: () => Promise<void> }> => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: {
      users: [
        { email: ADMIN, password: STRONG, permissions: ['user:assign-role', 'role:read'] },
        { email: NOPERM, password: STRONG, permissions: ['role:read'] },
        { email: ASSIGNABLE, password: STRONG, permissions: [] },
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

const myId = async (app: AppHandle, token: string): Promise<string> => {
  const res = await request(app).get('/api/v2/auth/me', { token });
  assert.equal(res.status, 200);
  return (res.json() as { userId: string }).userId;
};

interface RoleListItem {
  id: string;
  name: string;
  active: boolean;
  permissions: string[];
}

const listRoles = async (app: AppHandle, token: string): Promise<RoleListItem[]> => {
  const res = await request(app).get('/api/v1/roles', { token });
  assert.equal(res.status, 200);
  return (res.json() as { items: RoleListItem[] }).items;
};

describe('AUTH-ASSIGN-REVOKE-ROLE — POST/DELETE /api/v1/users/:id/roles', () => {
  let app: AppHandle;
  let teardown: () => Promise<void>;
  let adminToken: string;
  let adminId: string;
  let assignableRoleId: string;
  let managementRoleId: string;

  before(async () => {
    ({ app, teardown } = await makeApp());
    adminToken = await login(app, ADMIN);
    adminId = await myId(app, adminToken);
    const roles = await listRoles(app, adminToken);
    const assignable = roles.find((r) => r.permissions.length === 0);
    assert.ok(assignable, 'esperava um role de permissions vazias (seed:assignable)');
    assignableRoleId = assignable.id;
    const management = roles.find((r) => r.permissions.includes('user:assign-role'));
    assert.ok(management, 'esperava o role de gestao do admin');
    managementRoleId = management.id;
  });

  after(async () => {
    await teardown();
  });

  it('401 POST sem token', async () => {
    const res = await request(app).post(`/api/v1/users/${adminId}/roles`, {
      json: { roleId: assignableRoleId },
    });
    assert.equal(res.status, 401);
  });

  it('403 POST sem user:assign-role', async () => {
    const token = await login(app, NOPERM);
    const res = await request(app).post(`/api/v1/users/${adminId}/roles`, {
      token,
      json: { roleId: assignableRoleId },
    });
    assert.equal(res.status, 403);
  });

  it('200 POST atribui role, idempotente no 2o POST', async () => {
    const first = await request(app).post(`/api/v1/users/${adminId}/roles`, {
      token: adminToken,
      json: { roleId: assignableRoleId },
    });
    assert.equal(first.status, 200);

    const second = await request(app).post(`/api/v1/users/${adminId}/roles`, {
      token: adminToken,
      json: { roleId: assignableRoleId },
    });
    assert.equal(second.status, 200);
  });

  it('200 DELETE revoga role, idempotente no 2o DELETE', async () => {
    await request(app).post(`/api/v1/users/${adminId}/roles`, {
      token: adminToken,
      json: { roleId: assignableRoleId },
    });

    const first = await request(app).delete(`/api/v1/users/${adminId}/roles/${assignableRoleId}`, {
      token: adminToken,
    });
    assert.equal(first.status, 200);

    const second = await request(app).delete(`/api/v1/users/${adminId}/roles/${assignableRoleId}`, {
      token: adminToken,
    });
    assert.equal(second.status, 200);
  });

  it('422 DELETE auto-lockout (admin revoga o proprio role de gestao)', async () => {
    const res = await request(app).delete(`/api/v1/users/${adminId}/roles/${managementRoleId}`, {
      token: adminToken,
    });
    assert.equal(res.status, 422);
  });

  it('401 DELETE sem token', async () => {
    const res = await request(app).delete(`/api/v1/users/${adminId}/roles/${assignableRoleId}`);
    assert.equal(res.status, 401);
  });
});
