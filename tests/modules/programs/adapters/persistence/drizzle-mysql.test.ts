import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';

import { openProgramsMysql } from '#src/modules/programs/adapters/persistence/drivers/mysql-driver.ts';
import type { ProgramsMysqlHandle } from '#src/modules/programs/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleProgramRepository } from '#src/modules/programs/adapters/persistence/repos/program-repository.drizzle.ts';
import { runProgramRepositoryContract } from './program-repository.suite.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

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
}
