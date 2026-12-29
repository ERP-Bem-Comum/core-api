import { strict as assert } from 'node:assert';

import type { Database } from '#external/database-kit/index.ts';
import { openProgramsMysql } from '#src/modules/programs/adapters/persistence/drivers/mysql-driver.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

export const rowsOf = async (
  db: Database.Executor,
  text: string,
): Promise<readonly Database.RawRow[]> => {
  const result = await db.execute({ text, params: [] });
  assert.ok(result.ok, result.ok ? '' : `${text}: ${result.error.tag}`);
  return result.value.rows;
};

export const openPrograms = async (): Promise<Database.Handle> => {
  const opened = await openProgramsMysql({
    connectionString: mysqlTestConnectionString(),
    applyMigrations: true,
  });
  if (!opened.ok) throw new Error(`fixture: openProgramsMysql falhou — ${opened.error}`);
  return opened.value;
};

export const clearPrograms = async (db: Database.Handle): Promise<void> => {
  await rowsOf(db, 'DELETE FROM prg_outbox');
  await rowsOf(db, 'DELETE FROM prg_programs');
};
