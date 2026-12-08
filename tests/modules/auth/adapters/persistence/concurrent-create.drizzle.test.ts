import { describe, it, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { inArray, like } from 'drizzle-orm';

import { openAuthMysql } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import type { AuthMysqlHandle } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleUserStore } from '#src/modules/auth/adapters/persistence/repos/user-repository.drizzle.ts';
import { createDrizzleRoleStore } from '#src/modules/auth/adapters/persistence/repos/role-repository.drizzle.ts';
import { createDrizzleRefreshTokenStore } from '#src/modules/auth/adapters/persistence/repos/refresh-token-repository.drizzle.ts';
import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';
import * as User from '#src/modules/auth/domain/identity/user/user.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import * as Email from '#src/modules/auth/domain/identity/email.ts';
import * as PasswordHash from '#src/modules/auth/domain/credential/password-hash.ts';
import * as Role from '#src/modules/auth/domain/authorization/role.ts';
import * as RoleId from '#src/modules/auth/domain/authorization/role-id.ts';
import * as PermissionCatalog from '#src/modules/auth/domain/authorization/permission-catalog.ts';
import * as RefreshToken from '#src/modules/auth/domain/session/refresh-token.ts';
import * as RefreshTokenId from '#src/modules/auth/domain/session/refresh-token-id.ts';
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';

const VALID_CONN = `mysql://root:rootpw-migration-test-only@127.0.0.1:${process.env['MYSQL_PORT'] ?? '3306'}/core`;
const integrationEnabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1';
const NOW = new Date('2026-05-30T12:00:00.000Z');
const EMAIL_PREFIX = 'concurrent-create-';
const ROLE_PREFIX = 'concurrent-create-';
const PERMISSION_PREFIX = 'concurrent-create:';
const CONCURRENCY = 8;

if (integrationEnabled()) {
  let handle: AuthMysqlHandle | null = null;
  let seq = 0;

  const open = (): AuthMysqlHandle => {
    if (handle === null) throw new Error('handle nao inicializado');
    return handle;
  };

  const cleanOwnRows = async (h: AuthMysqlHandle): Promise<void> => {
    const users = await h.db
      .select({ id: h.schema.authUser.id })
      .from(h.schema.authUser)
      .where(like(h.schema.authUser.email, `${EMAIL_PREFIX}%`));
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await h.db
        .delete(h.schema.authRefreshToken)
        .where(inArray(h.schema.authRefreshToken.userId, userIds));
      await h.db
        .delete(h.schema.authUserRole)
        .where(inArray(h.schema.authUserRole.userId, userIds));
      await h.db.delete(h.schema.authUser).where(inArray(h.schema.authUser.id, userIds));
    }
    const roles = await h.db
      .select({ id: h.schema.authRole.id })
      .from(h.schema.authRole)
      .where(like(h.schema.authRole.name, `${ROLE_PREFIX}%`));
    const roleIds = roles.map((r) => r.id);
    if (roleIds.length > 0) {
      await h.db
        .delete(h.schema.authUserRole)
        .where(inArray(h.schema.authUserRole.roleId, roleIds));
      await h.db
        .delete(h.schema.authRolePermission)
        .where(inArray(h.schema.authRolePermission.roleId, roleIds));
      await h.db.delete(h.schema.authRole).where(inArray(h.schema.authRole.id, roleIds));
    }
    await h.db
      .delete(h.schema.authPermission)
      .where(like(h.schema.authPermission.name, `${PERMISSION_PREFIX}%`));
  };

  const mkRole = (name: string): Role.Role => {
    const r = Role.create({
      id: RoleId.generate(),
      name,
      permissions: PermissionCatalog.all.slice(0, 3),
    });
    if (!r.ok) throw new Error('fixture role');
    return r.value;
  };

  const mkUser = (roles: readonly Role.Role[] = []): User.User => {
    seq += 1;
    const email = Email.parse(`${EMAIL_PREFIX}${String(seq)}-${crypto.randomUUID()}@example.test`);
    const hash = PasswordHash.fromString('fake-sha256:seed');
    if (!email.ok || !hash.ok) throw new Error('fixture user');
    return User.register(
      { id: UserId.generate(), email: email.value, passwordHash: hash.value, roles },
      NOW,
    ).user;
  };

  before(async () => {
    const r = await openAuthMysql({
      connectionString: VALID_CONN,
      applyMigrations: true,
      poolLimit: 16,
    });
    if (!r.ok) throw new Error(`fixture: openAuthMysql falhou — ${r.error}`);
    handle = r.value;
  });

  beforeEach(async () => {
    await cleanOwnRows(open());
  });

  after(async () => {
    if (handle !== null) {
      await cleanOwnRows(handle);
      await handle.close();
    }
  });

  describe('Criação concorrente de entidades distintas — auth', () => {
    it('refresh tokens distintos gravam todos, sem deadlock', async () => {
      const h = open();
      const { repository: users } = createDrizzleUserStore(h, ClockFixed(NOW));
      const { repository } = createDrizzleRefreshTokenStore(h);
      const owners = Array.from({ length: CONCURRENCY }, () => mkUser());
      for (const u of owners) assert.ok((await users.create(u)).ok);
      const tokens = owners.map((u, i) => {
        const t = RefreshToken.issue({
          id: RefreshTokenId.generate(),
          userId: u.id,
          tokenHash: `sha256:concurrent-${String(i)}-${u.id}`,
          issuedAt: NOW,
          expiresAt: new Date(NOW.getTime() + 900_000),
        });
        if (!t.ok) throw new Error('fixture token');
        return t.value;
      });

      let results: Awaited<ReturnType<typeof repository.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(tokens.map(async (t) => repository.create(t)));
      });

      assert.ok(results.every((r) => r.ok));
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
    });

    it('usuários distintos com papel gravam todos, sem deadlock', async () => {
      const h = open();
      const { repository: users } = createDrizzleUserStore(h, ClockFixed(NOW));
      const { repository: roles } = createDrizzleRoleStore(h, ClockFixed(NOW));
      const shared = mkRole(`${ROLE_PREFIX}shared-${crypto.randomUUID()}`);
      assert.ok((await roles.create(shared)).ok);
      const list = Array.from({ length: CONCURRENCY }, () => mkUser([shared]));

      let results: Awaited<ReturnType<typeof users.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(list.map(async (u) => users.create(u)));
      });

      assert.ok(results.every((r) => r.ok));
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
    });

    it('usuários distintos sem papel recebem o primeiro papel ao mesmo tempo, sem deadlock', async () => {
      const h = open();
      const { repository: users } = createDrizzleUserStore(h, ClockFixed(NOW));
      const { repository: roles } = createDrizzleRoleStore(h, ClockFixed(NOW));
      const shared = mkRole(`${ROLE_PREFIX}first-${crypto.randomUUID()}`);
      assert.ok((await roles.create(shared)).ok);
      const list = Array.from({ length: CONCURRENCY }, () => mkUser());
      for (const u of list) assert.ok((await users.create(u)).ok);

      let results: Awaited<ReturnType<typeof users.save>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(list.map(async (u) => users.save({ ...u, roles: [shared] })));
      });

      assert.deepEqual(
        results.map((r) => (r.ok ? 'ok' : r.error)),
        list.map(() => 'ok'),
      );
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
    });

    it('papéis distintos com permissões comuns gravam todos, sem deadlock', async () => {
      const h = open();
      const { repository } = createDrizzleRoleStore(h, ClockFixed(NOW));
      const list = Array.from({ length: CONCURRENCY }, (_, i) =>
        mkRole(`${ROLE_PREFIX}${String(i)}-${crypto.randomUUID()}`),
      );

      let results: Awaited<ReturnType<typeof repository.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(list.map(async (r) => repository.create(r)));
      });

      assert.ok(results.every((r) => r.ok));
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
    });

    it('papéis distintos trocam de permissões ao mesmo tempo, sem deadlock', async () => {
      const h = open();
      const { repository } = createDrizzleRoleStore(h, ClockFixed(NOW));
      const list = Array.from({ length: CONCURRENCY }, (_, i) =>
        mkRole(`${ROLE_PREFIX}swap-${String(i)}-${crypto.randomUUID()}`),
      );
      for (const r of list) assert.ok((await repository.create(r)).ok);
      const swapped = PermissionCatalog.all.slice(2, 6);

      let results: Awaited<ReturnType<typeof repository.save>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(
          list.map(async (r) => repository.save({ ...r, permissions: swapped })),
        );
      });

      assert.deepEqual(
        results.map((r) => (r.ok ? 'ok' : r.error)),
        list.map(() => 'ok'),
      );
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
      const reread = await repository.findById(list[0]?.id ?? RoleId.generate());
      assert.ok(reread.ok && reread.value !== null);
      assert.deepEqual([...reread.value.permissions].sort(), [...swapped].sort());
    });

    it('papéis distintos que estreiam a mesma permissão ao mesmo tempo gravam todos', async () => {
      const h = open();
      const { repository } = createDrizzleRoleStore(h, ClockFixed(NOW));
      const brandNew = `${PERMISSION_PREFIX}${crypto.randomUUID()}`;
      const list = Array.from({ length: CONCURRENCY }, (_, i) => ({
        ...mkRole(`${ROLE_PREFIX}debut-${String(i)}-${crypto.randomUUID()}`),
        permissions: [brandNew] as unknown as Role.Role['permissions'],
      }));

      const results = await Promise.all(list.map(async (r) => repository.create(r)));

      assert.deepEqual(
        results.map((r) => (r.ok ? 'ok' : r.error)),
        list.map(() => 'ok'),
      );
      const stored = await h.db
        .select({ id: h.schema.authPermission.id })
        .from(h.schema.authPermission)
        .where(like(h.schema.authPermission.name, brandNew));
      assert.equal(stored.length, 1, 'a permissão estreante foi gravada mais de uma vez');
    });

    it('create de papel com nome já usado devolve role-already-exists', async () => {
      const h = open();
      const { repository } = createDrizzleRoleStore(h, ClockFixed(NOW));
      const name = `${ROLE_PREFIX}dup-${crypto.randomUUID()}`;
      assert.ok((await repository.create(mkRole(name))).ok);

      const again = await repository.create(mkRole(name));

      assert.equal(again.ok, false);
      if (!again.ok) assert.equal(again.error, 'role-already-exists');
    });
  });
}
