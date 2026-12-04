import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import {
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
  usersHttpPlugin,
  rolesHttpPlugin,
} from '#src/modules/auth/public-api/http.ts';
import {
  financialHttpPlugin,
  buildFinancialHttpDeps,
} from '#src/modules/financial/public-api/http.ts';
import { applyMigrations as applyAuthMigrations } from '#src/modules/auth/public-api/migrate.ts';
import { applyMigrations as applyFinancialMigrations } from '#src/modules/financial/public-api/migrate.ts';
import { openAuthMysql } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import type { AuthMysqlHandle } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import { adminDevPermissions } from '#src/modules/auth/adapters/http/dev-seed.ts';
import { mysqlTestUrl } from '#tests/support/mysql-conn.ts';
import { sql } from 'drizzle-orm';

const CONN = mysqlTestUrl();
const integrationEnabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1';

const ADMIN_EMAIL = 'admin.provision@example.com';
const ADMIN_PASSWORD = 'Str0ng-Passphrase-2026!';
const NOVA_EMAIL = 'aprovadora.nova@example.com';
const NOVA_PASSWORD = 'Outr4-Passphrase-2026!';
const NOVA_CPF = '52998224725';

const GROSS_CENTS = '100000';
const ACTIVATION_BASE = 'https://app.exemplo.test/ativar';

type AppHandle = Awaited<ReturnType<typeof buildApp>>;

if (!integrationEnabled()) {
  process.stdout.write('[financial:approve-provisioned] MYSQL_INTEGRATION != 1 — pulando.\n');
} else {
  let app: AppHandle;
  let handle: AuthMysqlHandle | undefined;

  const closers: (() => Promise<void>)[] = [];
  const teardown = async (): Promise<void> => {
    for (const close of closers.reverse()) {
      await close().catch(() => undefined);
    }
    closers.length = 0;
  };

  const openHandle = (): AuthMysqlHandle => {
    if (handle === undefined) throw new Error('handle nao inicializado — before falhou antes dele');
    return handle;
  };

  const resetFinancialTables = async (): Promise<void> => {
    for (const table of ['fin_document_timeline', 'fin_payables', 'fin_documents', 'fin_outbox']) {
      await openHandle().db.execute(sql.raw(`DELETE FROM \`${table}\``));
    }
  };

  before(async () => {
    const authMig = await applyAuthMigrations(CONN);
    if (!authMig.ok) throw new Error(`migrate auth: ${authMig.error}`);
    const finMig = await applyFinancialMigrations(CONN);
    if (!finMig.ok) throw new Error(`migrate financial: ${finMig.error}`);

    const h = await openAuthMysql({ connectionString: CONN, applyMigrations: false });
    if (!h.ok) throw new Error(`openAuthMysql: ${h.error}`);
    const open = h.value;
    handle = open;
    closers.push(() => open.close());

    await open.db.delete(open.schema.authUserRole);
    await open.db.delete(open.schema.authRolePermission);
    await open.db.delete(open.schema.authRefreshToken);
    await open.db.delete(open.schema.authPasswordReset);
    await open.db.delete(open.schema.authOutbox);
    await open.db.delete(open.schema.authUser);
    await open.db.delete(open.schema.authRole);
    await open.db.delete(open.schema.authPermission);
    await resetFinancialTables();

    const authDeps = await buildAuthHttpDeps({
      driver: 'mysql',
      connectionString: CONN,
      rbacMode: 'enforced',
      activationBaseUrl: ACTIVATION_BASE,
      sensitiveRateLimit: { max: 1000, timeWindow: '1 minute' },
      seed: {
        users: [
          { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, permissions: [...adminDevPermissions] },
        ],
      },
    });

    closers.push(() => authDeps.shutdown());
    const finDeps = await buildFinancialHttpDeps({ driver: 'mysql', writerUrl: CONN });
    closers.push(() => finDeps.shutdown());

    const requireAuth = makeRequireAuth(authDeps.verifyAccessToken);
    const hooks = { requireAuth, authorize: authDeps.authorize };
    app = await buildApp({
      config: readHttpConfig({ RATE_LIMIT_MAX: '10000' }),
      routes: [
        authHttpPlugin(authDeps),
        {
          plugin: usersHttpPlugin(
            {
              listUsers: authDeps.listUsers,
              getUser: authDeps.getUser,
              createUserByAdmin: authDeps.createUserByAdmin,
              updateUserProfile: authDeps.updateUserProfile,
              activateUser: authDeps.activateUser,
              deactivateUser: authDeps.deactivateUser,
              setProfilePhoto: authDeps.setProfilePhoto,
              removeProfilePhoto: authDeps.removeProfilePhoto,
              getProfilePhoto: authDeps.getProfilePhoto,
            },
            hooks,
          ),
          prefix: '/api/v1',
        },
        {
          plugin: rolesHttpPlugin(
            {
              getUserPermissions: authDeps.getUserPermissions,
              listPermissionCatalog: authDeps.listPermissionCatalog,
              listRoles: authDeps.listRoles,
              createRole: authDeps.createRole,
              updateRole: authDeps.updateRole,
              archiveRole: authDeps.archiveRole,
              assignRole: authDeps.assignRole,
              revokeRole: authDeps.revokeRole,
            },
            hooks,
          ),
          prefix: '/api/v1',
        },
        financialHttpPlugin(finDeps, hooks),
      ],
    });

    closers.push(() => app.close());
  });

  after(async () => {
    try {
      if (handle !== undefined) {
        await handle.db.delete(handle.schema.authPasswordReset).catch(() => undefined);
        await handle.db.delete(handle.schema.authOutbox).catch(() => undefined);
        await resetFinancialTables().catch(() => undefined);
      }
    } finally {
      await teardown();
    }
  });

  const login = async (email: string, password: string): Promise<string> => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v2/auth/login',
      payload: { email, password },
    });
    assert.equal(res.statusCode, 200, `login ${email}: ${res.statusCode} ${res.body}`);
    return (res.json() as { accessToken: string }).accessToken;
  };

  const activationTokenOf = async (userId: string): Promise<string> => {
    const open = openHandle();
    const rows = await open.db.select().from(open.schema.authOutbox);
    const mine = rows.filter((r) => r.aggregateId === userId);
    assert.ok(mine.length > 0, 'nenhum evento no auth_outbox para o usuario criado');
    const withUrl = mine
      .map((r) => {
        try {
          return JSON.parse(r.payload) as Record<string, unknown>;
        } catch {
          return {};
        }
      })
      .find((p) => typeof p['activationUrl'] === 'string');
    assert.ok(withUrl !== undefined, 'evento de convite sem activationUrl no payload');
    const url = new URL(String(withUrl['activationUrl']));
    const token = url.searchParams.get('token');
    assert.ok(token !== null && token.length > 0, 'activationUrl sem token');
    return token;
  };

  describe('#881 CA4 — conta provisionada por HTTP aprova pagamento (MySQL real, RBAC enforced)', () => {
    it('o caminho inteiro: criar papel, criar conta, atribuir, ativar, logar e APROVAR', async () => {
      const adminToken = await login(ADMIN_EMAIL, ADMIN_PASSWORD);

      const roleRes = await app.inject({
        method: 'POST',
        url: '/api/v1/roles',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          name: 'Aprovador Financeiro',
          permissions: ['payable:approve', 'contract:mass-approve'],
        },
      });
      assert.equal(roleRes.statusCode, 201, `criar papel: ${roleRes.statusCode} ${roleRes.body}`);
      const roleId = (roleRes.json() as { id: string }).id;

      const userRes = await app.inject({
        method: 'POST',
        url: '/api/v1/users',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          name: 'Aprovadora Nova',
          cpf: NOVA_CPF,
          email: NOVA_EMAIL,
          telephone: '15997133502',
        },
      });
      assert.equal(userRes.statusCode, 201, `criar usuario: ${userRes.statusCode} ${userRes.body}`);
      const novaUserId = (userRes.json() as { id: string }).id;

      const assignRes = await app.inject({
        method: 'POST',
        url: `/api/v1/users/${novaUserId}/roles`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { roleId },
      });
      assert.ok(
        assignRes.statusCode === 200 || assignRes.statusCode === 204,
        `atribuir papel: ${assignRes.statusCode} ${assignRes.body}`,
      );

      const activationToken = await activationTokenOf(novaUserId);
      const resetRes = await app.inject({
        method: 'POST',
        url: '/api/v2/auth/reset-password',
        payload: { token: activationToken, newPassword: NOVA_PASSWORD },
      });
      assert.equal(
        resetRes.statusCode,
        204,
        `ativar senha: ${resetRes.statusCode} ${resetRes.body}`,
      );

      const novaToken = await login(NOVA_EMAIL, NOVA_PASSWORD);

      const docRes = await app.inject({
        method: 'POST',
        url: '/api/v2/financial/documents',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          type: 'Boleto',
          documentNumber: 'BOL-PROVISION-881',
          supplierRef: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          paymentMethod: 'PIX',
          grossValueCents: GROSS_CENTS,
          sourceDiscountsCents: '0',
          discountsCents: '0',
          penaltyCents: '0',
          interestCents: '0',
          retentions: [],
          registeredTaxes: [],
          dueDate: '2026-12-31',
          asDraft: false,
        },
      });
      assert.equal(docRes.statusCode, 201, `criar documento: ${docRes.statusCode} ${docRes.body}`);
      const doc = docRes.json() as { id: string; version: number };

      const approveRes = await app.inject({
        method: 'POST',
        url: `/api/v2/financial/documents/${doc.id}/approve`,
        headers: { authorization: `Bearer ${novaToken}` },
        payload: { version: doc.version },
      });

      assert.equal(
        approveRes.statusCode,
        200,
        `APROVAR: ${approveRes.statusCode} ${approveRes.body}`,
      );
      assert.equal((approveRes.json() as { status: string }).status, 'Approved');
    });

    it('controle: conta SEM o papel aprovador e recusada no mesmo caminho', async () => {
      const adminToken = await login(ADMIN_EMAIL, ADMIN_PASSWORD);

      const userRes = await app.inject({
        method: 'POST',
        url: '/api/v1/users',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          name: 'Sem Papel',
          cpf: '71428793860',
          email: 'sem.papel@example.com',
          telephone: '15997133503',
        },
      });
      assert.equal(userRes.statusCode, 201, `criar usuario: ${userRes.statusCode} ${userRes.body}`);
      const semPapelId = (userRes.json() as { id: string }).id;

      const activationToken = await activationTokenOf(semPapelId);
      const resetRes = await app.inject({
        method: 'POST',
        url: '/api/v2/auth/reset-password',
        payload: { token: activationToken, newPassword: NOVA_PASSWORD },
      });
      assert.equal(resetRes.statusCode, 204, `ativar senha: ${resetRes.statusCode}`);
      const semPapelToken = await login('sem.papel@example.com', NOVA_PASSWORD);

      const docRes = await app.inject({
        method: 'POST',
        url: '/api/v2/financial/documents',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          type: 'Boleto',
          documentNumber: 'BOL-PROVISION-881-CTRL',
          supplierRef: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          paymentMethod: 'PIX',
          grossValueCents: GROSS_CENTS,
          sourceDiscountsCents: '0',
          discountsCents: '0',
          penaltyCents: '0',
          interestCents: '0',
          retentions: [],
          registeredTaxes: [],
          dueDate: '2026-12-31',
          asDraft: false,
        },
      });
      assert.equal(docRes.statusCode, 201, `criar documento: ${docRes.statusCode} ${docRes.body}`);
      const doc = docRes.json() as { id: string; version: number };

      const approveRes = await app.inject({
        method: 'POST',
        url: `/api/v2/financial/documents/${doc.id}/approve`,
        headers: { authorization: `Bearer ${semPapelToken}` },
        payload: { version: doc.version },
      });

      assert.equal(
        approveRes.statusCode,
        403,
        `esperado 403 do guard: ${approveRes.statusCode} ${approveRes.body}`,
      );

      const releitura = await app.inject({
        method: 'GET',
        url: `/api/v2/financial/documents/${doc.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      assert.equal(releitura.statusCode, 200);
      assert.equal((releitura.json() as { status: string }).status, 'Open');
    });
  });
}
