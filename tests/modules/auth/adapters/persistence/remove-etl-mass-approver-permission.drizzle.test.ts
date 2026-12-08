import { describe, it, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';

import { openAuthMysql } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import type { AuthMysqlHandle } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleRoleStore } from '#src/modules/auth/adapters/persistence/repos/role-repository.drizzle.ts';
import { updateRole } from '#src/modules/auth/application/use-cases/update-role.ts';
import { MASS_APPROVER_ROLE_NAME } from '#src/modules/auth/application/use-cases/mass-approver-role.ts';
import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';

import * as RoleId from '#src/modules/auth/domain/authorization/role-id.ts';
import * as Permission from '#src/modules/auth/domain/authorization/permission.ts';
import * as Role from '#src/modules/auth/domain/authorization/role.ts';

const VALID_CONN = `mysql://root:rootpw-migration-test-only@127.0.0.1:${process.env['MYSQL_PORT'] ?? '3306'}/core`;
const integrationEnabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1';
const fixedClock = ClockFixed(new Date('2026-05-27T12:00:00.000Z'));

const REMOVED_PERMISSION = 'etl:mass-approver';
const MIGRATION = path.resolve(
  import.meta.dirname,
  '../../../../../src/modules/auth/adapters/persistence/migrations/mysql/0012_remove_etl_mass_approver_permission.sql',
);

const cleanupStatements = (): readonly string[] =>
  readFileSync(MIGRATION, 'utf8')
    .split('--> statement-breakpoint')
    .map((chunk) =>
      chunk
        .split('\n')
        .filter((line) => !line.startsWith('--'))
        .join('\n')
        .trim(),
    )
    .filter((statement) => statement !== '');

const perm = (raw: string): Permission.Permission => {
  const p = Permission.parse(raw);
  if (!p.ok) throw new Error('fixture permission');
  return p.value;
};

const buildRole = (name: string, permissions: readonly string[]): Role.Role => {
  const r = Role.create({ id: RoleId.generate(), name, permissions: permissions.map(perm) });
  if (!r.ok) throw new Error('fixture role');
  return r.value;
};

if (integrationEnabled()) {
  let handle: AuthMysqlHandle | null = null;

  const open = (): AuthMysqlHandle => {
    if (handle === null) throw new Error('handle nao inicializado');
    return handle;
  };

  const runCleanup = async (): Promise<void> => {
    for (const statement of cleanupStatements()) await open().db.execute(sql.raw(statement));
  };

  const permissionsOf = async (role: Role.Role): Promise<readonly string[]> => {
    const found = await createDrizzleRoleStore(open(), fixedClock).repository.findById(role.id);
    if (!found.ok || found.value === null) throw new Error('role ausente');
    return [...found.value.permissions].sort();
  };

  before(async () => {
    const r = await openAuthMysql({ connectionString: VALID_CONN, applyMigrations: true });
    if (!r.ok) throw new Error(`fixture: openAuthMysql falhou — ${r.error}`);
    handle = r.value;
  });

  after(async () => {
    if (handle !== null) await handle.close();
  });

  beforeEach(async () => {
    const { db, schema } = open();
    await db.delete(schema.authUserRole);
    await db.delete(schema.authRolePermission);
    await db.delete(schema.authRefreshToken);
    await db.delete(schema.authUser);
    await db.delete(schema.authRole);
    await db.delete(schema.authPermission);
  });

  describe('migration 0012 — limpa a permissão etl:mass-approver do banco', () => {
    it('role customizado perde só a permissão removida, e a linha da permissão some', async () => {
      const { repository } = createDrizzleRoleStore(open(), fixedClock);
      const custom = buildRole('Custom', [REMOVED_PERMISSION, 'contract:read', 'act:read']);
      assert.equal((await repository.create(custom)).ok, true);

      await runCleanup();

      assert.deepEqual(await permissionsOf(custom), ['act:read', 'contract:read']);
      const rows = await open().db.select().from(open().schema.authPermission);
      assert.equal(
        rows.some((p) => p.name === REMOVED_PERMISSION),
        false,
      );
    });

    it('o role etl:mass-approver e as permissões dele ficam intactos', async () => {
      const { repository } = createDrizzleRoleStore(open(), fixedClock);
      const massApprover = buildRole(MASS_APPROVER_ROLE_NAME, ['contract:mass-approve']);
      const custom = buildRole('Custom', [REMOVED_PERMISSION, 'contract:mass-approve']);
      assert.equal((await repository.create(massApprover)).ok, true);
      assert.equal((await repository.create(custom)).ok, true);

      await runCleanup();

      assert.deepEqual(await permissionsOf(massApprover), ['contract:mass-approve']);
      assert.deepEqual(await permissionsOf(custom), ['contract:mass-approve']);
      const roles = await repository.list();
      assert.equal(roles.ok && roles.value.some((r) => r.name === MASS_APPROVER_ROLE_NAME), true);
    });

    it('rodar de novo não falha nem muda nada', async () => {
      const { repository } = createDrizzleRoleStore(open(), fixedClock);
      const custom = buildRole('Custom', [REMOVED_PERMISSION, 'contract:read']);
      assert.equal((await repository.create(custom)).ok, true);

      await runCleanup();
      await runCleanup();

      assert.deepEqual(await permissionsOf(custom), ['contract:read']);
    });

    it('sem a permissão no banco, a limpeza não faz nada', async () => {
      await runCleanup();
      const rows = await open().db.select().from(open().schema.authPermission);
      assert.equal(rows.length, 0);
    });

    it('update-role do role customizado volta a funcionar depois da limpeza', async () => {
      const { repository } = createDrizzleRoleStore(open(), fixedClock);
      const custom = buildRole('Custom', [REMOVED_PERMISSION, 'contract:read']);
      assert.equal((await repository.create(custom)).ok, true);
      const update = updateRole({ roleRepository: repository });

      const stale = await update({ id: custom.id, permissions: await permissionsOf(custom) });
      assert.deepEqual(stale, { ok: false, error: 'role-permission-not-in-catalog' });

      await runCleanup();

      const fresh = await update({ id: custom.id, permissions: await permissionsOf(custom) });
      assert.equal(fresh.ok, true);
    });
  });
}
