import { describe, it, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { inArray, like } from 'drizzle-orm';

import { openAuthMysql } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import type { AuthMysqlHandle } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleLoginLockoutStore } from '#src/modules/auth/adapters/persistence/repos/login-lockout-store.drizzle.ts';
import * as AccountLockout from '#src/modules/auth/domain/session/account-lockout.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';
import { runLoginLockoutStoreContract } from './login-lockout-store.contract.ts';

const VALID_CONN = `mysql://root:rootpw-migration-test-only@127.0.0.1:${process.env['MYSQL_PORT'] ?? '3306'}/core`;
const integrationEnabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1';
const SEED_AT = new Date('2026-05-27T10:00:00.000Z');
const NOW = new Date('2026-05-30T12:00:00.000Z');
const POLICY = { threshold: 5, stepsMinutes: [1, 5] } as const;
const EMAIL_PREFIX = 'lockout-store-';
const CONCURRENCY = 8;

if (integrationEnabled()) {
  let handle: AuthMysqlHandle | null = null;

  const open = (): AuthMysqlHandle => {
    if (handle === null) throw new Error('handle nao inicializado');
    return handle;
  };

  const cleanOwnRows = async (h: AuthMysqlHandle): Promise<void> => {
    const users = await h.db
      .select({ id: h.schema.authUser.id })
      .from(h.schema.authUser)
      .where(like(h.schema.authUser.email, `${EMAIL_PREFIX}%`));
    const ids = users.map((u) => u.id);
    if (ids.length === 0) return;
    await h.db
      .delete(h.schema.authLoginLockout)
      .where(inArray(h.schema.authLoginLockout.userId, ids));
    await h.db.delete(h.schema.authUser).where(inArray(h.schema.authUser.id, ids));
  };

  const seedUser = async (userId: UserId.UserId): Promise<void> => {
    const h = open();
    const id = userId as unknown as string;
    await h.db.insert(h.schema.authUser).values({
      id,
      email: `${EMAIL_PREFIX}${id}@example.test`,
      passwordHash: null,
      status: 'active',
      disabledAt: null,
      createdAt: SEED_AT,
      updatedAt: SEED_AT,
    });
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

  runLoginLockoutStoreContract('Drizzle/MySQL', {
    make: () => ({ store: createDrizzleLoginLockoutStore(open()).repository, seedUser }),
  });

  describe('LoginLockoutStore Drizzle — concorrência', () => {
    const fail = (current: AccountLockout.AccountLockout): AccountLockout.AccountLockout =>
      AccountLockout.registerFailure(current, NOW, POLICY);

    it('tentativas simultâneas do mesmo usuário sem linha prévia são todas contadas, sem deadlock', async () => {
      const h = open();
      const { repository } = createDrizzleLoginLockoutStore(h);
      const userId = UserId.generate();
      await seedUser(userId);

      let results: Awaited<ReturnType<typeof repository.update>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(
          Array.from({ length: CONCURRENCY }, async () => repository.update(userId, fail)),
        );
      });

      assert.ok(results.every((r) => r.ok));
      const found = await repository.findByUserId(userId);
      assert.ok(found.ok && found.value !== null);
      assert.equal(found.value.failedAttempts, CONCURRENCY);
      assert.equal(AccountLockout.isLocked(found.value, NOW), true);
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
    });

    it('usuários distintos em paralelo gravam todos, sem deadlock', async () => {
      const h = open();
      const { repository } = createDrizzleLoginLockoutStore(h);
      const ids = Array.from({ length: CONCURRENCY }, () => UserId.generate());
      for (const id of ids) await seedUser(id);

      let results: Awaited<ReturnType<typeof repository.update>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(ids.map(async (id) => repository.update(id, fail)));
      });

      assert.ok(results.every((r) => r.ok));
      for (const id of ids) {
        const found = await repository.findByUserId(id);
        assert.ok(found.ok && found.value !== null);
        assert.equal(found.value.failedAttempts, 1);
      }
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
    });
  });
}
