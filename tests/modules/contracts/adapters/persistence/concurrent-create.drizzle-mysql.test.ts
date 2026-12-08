import { describe, it, before, beforeEach, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';

import { openMysql } from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';
import type { MysqlHandle } from '#src/modules/contracts/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleContractRepository } from '#src/modules/contracts/adapters/persistence/repos/contract-repository.drizzle.ts';
import { createDrizzleAmendmentRepository } from '#src/modules/contracts/adapters/persistence/repos/amendment-repository.drizzle.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';
import { buildAmendment, buildContract } from './fixtures.ts';

const CONCURRENT_CREATIONS = 8;

const uuidFor = (prefix: string, n: number): string =>
  `${prefix}${String(n).padStart(7, '0')}-1111-4111-8111-111111111111`;

if (process.env['MYSQL_INTEGRATION'] === '1') {
  describe('Criação concorrente de agregados distintos — contracts (integração)', () => {
    let handle: MysqlHandle;

    before(async () => {
      const r = await openMysql({
        connectionString: mysqlTestConnectionString(),
        applyMigrations: true,
        poolLimit: CONCURRENT_CREATIONS,
      });
      if (!r.ok) throw new Error(`[contracts:concurrent-create] Falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    const clearTables = async (): Promise<void> => {
      await handle.db.delete(handle.schema.contractHomologatedAmendments);
      await handle.db.delete(handle.schema.amendments);
      await handle.db.delete(handle.schema.contracts);
    };

    beforeEach(clearTables);

    after(async () => {
      await clearTables();
      await handle.close();
    });

    it('oito contratos distintos criados ao mesmo tempo gravam todos, sem deadlock', async () => {
      const repo = createDrizzleContractRepository(handle);
      const contracts = Array.from({ length: CONCURRENT_CREATIONS }, (_, i) =>
        buildContract({
          id: uuidFor('c', i),
          sequentialNumber: `${String(i + 1).padStart(4, '0')}/2026`,
        }),
      );

      const outcomes: string[] = [];
      const deadlocks = await countDeadlocksDuring(handle.db, async () => {
        const results = await Promise.all(contracts.map(async (c) => repo.create(c, [])));
        outcomes.push(...results.map((r) => (r.ok ? 'ok' : JSON.stringify(r.error))));
      });

      assert.deepEqual(
        outcomes,
        contracts.map(() => 'ok'),
      );
      const stored = await handle.db.select().from(handle.schema.contracts);
      assert.equal(stored.length, CONCURRENT_CREATIONS);
      assert.equal(deadlocks, 0, `o InnoDB registrou ${String(deadlocks)} deadlock(s)`);
    });

    it('oito aditivos distintos criados ao mesmo tempo gravam todos, sem deadlock', async () => {
      const contractRepo = createDrizzleContractRepository(handle);
      const amendmentRepo = createDrizzleAmendmentRepository(handle);
      const parent = buildContract({ id: uuidFor('d', 0), sequentialNumber: '0001/2026' });
      const seeded = await contractRepo.create(parent, []);
      assert.equal(seeded.ok, true);

      const amendments = Array.from({ length: CONCURRENT_CREATIONS }, (_, i) =>
        buildAmendment({
          id: uuidFor('a', i),
          contractId: String(parent.id),
          amendmentNumber: `AD ${String(i + 1).padStart(2, '0')}-001/2026`,
        }),
      );

      const outcomes: string[] = [];
      const deadlocks = await countDeadlocksDuring(handle.db, async () => {
        const results = await Promise.all(amendments.map(async (a) => amendmentRepo.create(a, [])));
        outcomes.push(...results.map((r) => (r.ok ? 'ok' : JSON.stringify(r.error))));
      });

      assert.deepEqual(
        outcomes,
        amendments.map(() => 'ok'),
      );
      const stored = await handle.db.select().from(handle.schema.amendments);
      assert.equal(stored.length, CONCURRENT_CREATIONS);
      assert.equal(deadlocks, 0, `o InnoDB registrou ${String(deadlocks)} deadlock(s)`);
    });
  });
}
