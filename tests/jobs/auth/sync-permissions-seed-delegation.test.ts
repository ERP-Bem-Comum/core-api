import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import process from 'node:process';
import { eq } from 'drizzle-orm';

import { openAuthMysql } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import type { AuthMysqlHandle } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import * as schema from '#src/modules/auth/adapters/persistence/schemas/mysql.ts';
import * as PermissionCatalog from '#src/modules/auth/domain/authorization/permission-catalog.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const SEED = resolve(REPO_ROOT, 'scripts', 'seed', 'admin-user.ts');
const CONN = process.env['AUTH_SYNC_TEST_DATABASE_URL'] ?? '';

const EMAIL = 'seed-delegation-462@example.com';

const enabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1' && CONN.length > 0;

const runSeed = async (): Promise<number> =>
  new Promise<number>((settle) => {
    const child = spawn(process.execPath, ['--enable-source-maps', SEED], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
      env: {
        PATH: process.env['PATH'] ?? '',
        AUTH_DATABASE_URL: CONN,
        ADMIN_EMAIL: EMAIL,
        ADMIN_PASSWORD: 'Senha-Muito-Forte-462!',
        ADMIN_NAME: 'Admin Delegacao',
        ADMIN_CPF: '52998224725',
        ADMIN_PHONE: '11999998888',
      },
    });
    child.on('close', (code) => {
      settle(code ?? -1);
    });
  });

if (enabled()) {
  let handle: AuthMysqlHandle | null = null;

  before(async () => {
    const r = await openAuthMysql({ connectionString: CONN, applyMigrations: true });
    if (!r.ok) throw new Error(`fixture: openAuthMysql falhou — ${r.error}`);
    handle = r.value;
  });

  after(async () => {
    if (handle !== null) {
      await handle.close();
      handle = null;
    }
  });

  describe('seed:admin delega a sincronização — AUTH-SYNC-PERMISSIONS-JOB (CA6)', () => {
    it('CA6: seed cria o admin E o liga a um papel com o catálogo inteiro', async () => {
      if (handle === null) throw new Error('fixture');

      assert.equal(await runSeed(), 0, 'o seed deve sair 0');

      const users = await handle.db
        .select({ id: schema.authUser.id })
        .from(schema.authUser)
        .where(eq(schema.authUser.email, EMAIL));
      const user = users[0];
      assert.ok(user !== undefined, 'usuário criado');

      const links = await handle.db
        .select({ roleId: schema.authUserRole.roleId })
        .from(schema.authUserRole)
        .where(eq(schema.authUserRole.userId, user.id));
      const link = links[0];
      assert.ok(link !== undefined, 'o admin tem papel — sem isto, 403 mudo com o seed dizendo ok');

      const perms = await handle.db
        .select({ permissionId: schema.authRolePermission.permissionId })
        .from(schema.authRolePermission)
        .where(eq(schema.authRolePermission.roleId, link.roleId));
      assert.equal(
        perms.length,
        PermissionCatalog.all.length,
        'o papel do admin carrega o catálogo inteiro',
      );
    });

    it('CA6: rodar o seed de novo continua idempotente (exit 0, sem duplicar)', async () => {
      if (handle === null) throw new Error('fixture');

      assert.equal(await runSeed(), 0);

      const users = await handle.db
        .select({ id: schema.authUser.id })
        .from(schema.authUser)
        .where(eq(schema.authUser.email, EMAIL));
      assert.equal(users.length, 1, 'não duplica usuário');

      const links = await handle.db
        .select({ roleId: schema.authUserRole.roleId })
        .from(schema.authUserRole)
        .where(eq(schema.authUserRole.userId, users[0]?.id ?? ''));
      assert.equal(links.length, 1, 'não duplica atribuição de papel');
    });
  });
}
