import { describe, it, before, after, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { inArray, like } from 'drizzle-orm';

import { openAuthMysql } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import type { AuthMysqlHandle } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzlePasswordResetTokenStore } from '#src/modules/auth/adapters/persistence/repos/password-reset-token-repository.drizzle.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';
import {
  issueResetToken,
  runPasswordResetTokenRepositoryContract,
} from './password-reset-token-repository.contract.ts';

const VALID_CONN = `mysql://root:rootpw-migration-test-only@127.0.0.1:${process.env['MYSQL_PORT'] ?? '3306'}/core`;
const integrationEnabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1';
const SEED_AT = new Date('2026-05-27T10:00:00.000Z');
const EMAIL_PREFIX = 'reset-store-';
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
    await h.db.delete(h.schema.authOutbox).where(inArray(h.schema.authOutbox.aggregateId, ids));
    await h.db
      .delete(h.schema.authPasswordReset)
      .where(inArray(h.schema.authPasswordReset.userId, ids));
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

  runPasswordResetTokenRepositoryContract('Drizzle/MySQL', {
    make: () => ({ repository: createDrizzlePasswordResetTokenStore(open()).repository, seedUser }),
  });

  describe('PasswordResetTokenRepository Drizzle — concorrência', () => {
    it('criações simultâneas de tokens distintos gravam todas, sem deadlock', async () => {
      const h = open();
      const { repository } = createDrizzlePasswordResetTokenStore(h);
      const users = Array.from({ length: CONCURRENCY }, () => UserId.generate());
      for (const id of users) await seedUser(id);
      const tokens = users.map((id, i) => issueResetToken(id, `sha256:conc-${String(i)}-${id}`));

      let results: Awaited<ReturnType<typeof repository.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(tokens.map(async (t) => repository.create(t)));
      });

      assert.ok(results.every((r) => r.ok));
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
    });

    it('criações simultâneas com evento de outbox gravam todas, sem deadlock', async () => {
      const h = open();
      const { repository } = createDrizzlePasswordResetTokenStore(h);
      const users = Array.from({ length: CONCURRENCY }, () => UserId.generate());
      for (const id of users) await seedUser(id);

      let results: Awaited<ReturnType<typeof repository.createWithEvents>>[] = [];
      const deadlocks = await countDeadlocksDuring(h.db, async () => {
        results = await Promise.all(
          users.map(async (id, i) =>
            repository.createWithEvents(issueResetToken(id, `sha256:ev-${String(i)}-${id}`), [
              {
                eventId: crypto.randomUUID(),
                aggregateId: id as unknown as string,
                aggregateType: 'User',
                eventType: 'PasswordResetRequested',
                occurredAt: SEED_AT,
                payload: '{}',
              },
            ]),
          ),
        );
      });

      assert.ok(results.every((r) => r.ok));
      assert.equal(deadlocks, 0, `deadlocks no InnoDB: ${String(deadlocks)}`);
    });
  });
}
