import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';

import { openProgramsMysql } from '#src/modules/programs/adapters/persistence/drivers/mysql-driver.ts';
import type { ProgramsMysqlHandle } from '#src/modules/programs/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleProgramRepository } from '#src/modules/programs/adapters/persistence/repos/program-repository.drizzle.ts';
import { isOk } from '#src/shared/index.ts';
import * as ProgramId from '#src/modules/programs/domain/shared/program-id.ts';
import { Program } from '#src/modules/programs/domain/program/program.ts';
import { runProgramRepositoryContract } from './program-repository.suite.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';
import { countDeadlocksDuring } from '#tests/support/innodb-deadlocks.ts';

const VALID_CONN = mysqlTestConnectionString();

const integrationEnabled = (): boolean => process.env.MYSQL_INTEGRATION === '1';

describe('createDrizzleProgramRepository — shape', () => {
  it('é uma função', () => {
    assert.equal(typeof createDrizzleProgramRepository, 'function');
  });
});

if (integrationEnabled()) {
  let handle: ProgramsMysqlHandle | null = null;

  before(async () => {
    const r = await openProgramsMysql({ connectionString: VALID_CONN, applyMigrations: true });
    if (!r.ok) throw new Error(`fixture: openProgramsMysql falhou — ${r.error}`);
    handle = r.value;
  });

  after(async () => {
    if (handle !== null) {
      await handle.close();
      handle = null;
    }
  });

  const truncate = async (h: ProgramsMysqlHandle): Promise<void> => {
    await h.db.delete(h.schema.prgOutbox);
    await h.db.delete(h.schema.programs);
  };

  runProgramRepositoryContract('Drizzle/MySQL (truncated)', {
    make: async () => {
      if (handle === null) throw new Error('fixture: handle MySQL não inicializado');
      await truncate(handle);
      return { repo: createDrizzleProgramRepository(handle) };
    },
  });

  describe('createDrizzleProgramRepository — criação concorrente', () => {
    const CONCURRENT_CREATIONS = 8;
    const NOW = new Date('2026-06-09T12:00:00.000Z');

    const buildProgram = (index: number) => {
      const created = Program.create({
        id: ProgramId.generate(),
        programNumber: index + 1,
        name: `Programa Concorrente ${String(index)}`,
        sigla: `CC${String(index)}`,
        director: null,
        generalCharacteristics: null,
        logoKey: null,
        now: NOW,
      });
      assert.ok(isOk(created));
      return created.value;
    };

    it('criações concorrentes de programas DISTINTOS gravam todas sem deadlock', async () => {
      if (handle === null) throw new Error('fixture: handle MySQL não inicializado');
      await truncate(handle);
      const repo = createDrizzleProgramRepository(handle);
      const built = Array.from({ length: CONCURRENT_CREATIONS }, (_, index) => buildProgram(index));

      let results: Awaited<ReturnType<typeof repo.create>>[] = [];
      const deadlocks = await countDeadlocksDuring(handle.db, async () => {
        results = await Promise.all(
          built.map(async ({ program, event }) => repo.create(program, [event])),
        );
      });

      assert.deepEqual(
        results.map((r) => (r.ok ? 'ok' : r.error)),
        built.map(() => 'ok'),
      );
      assert.equal(deadlocks, 0, `o InnoDB registrou ${String(deadlocks)} deadlock(s) na criação`);
      const listed = await repo.listPaged({ page: 1, limit: 50, order: 'ASC' });
      assert.ok(isOk(listed));
      assert.equal(listed.value.total, CONCURRENT_CREATIONS);
    });
  });
}
