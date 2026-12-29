import { createPool, type PoolOptions } from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { resolve } from 'node:path';

import type { Database } from '#external/database-kit/index.ts';
import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { recordFailure } from '#src/shared/observability/event-log.ts';
import { openDatabase, recordDatabaseFailure } from '#src/shared/persistence/database.ts';
import {
  buildPoolOptions as buildSharedPoolOptions,
  type PoolConfigError,
  type PoolConfigInput,
} from '#src/shared/persistence/mysql-pool-config.ts';

export type ProgramsMysqlConnectOptions = Readonly<{
  connectionString: string;
  applyMigrations?: boolean;
  poolLimit?: number;
  idleTimeoutMs?: number;
  maxIdle?: number;
}>;

export type ProgramsMysqlDriverError =
  | 'programs-mysql-driver-connection-string-invalid'
  | 'programs-mysql-driver-connect-failed'
  | 'programs-mysql-driver-migrate-failed'
  | 'programs-mysql-driver-pool-config-invalid';

const CONNECTION_STRING_RE = /^mysql:\/\/[^/@\s]+(?::[^/@\s]*)?@[^/\s]+\/[^/?\s]+/;

const HERE = import.meta.dirname;
const MIGRATIONS_FOLDER = resolve(HERE, '..', 'migrations', 'mysql');
const LOG_SCOPE = 'programs-mysql-driver';

const poolConfigOf = (opts: ProgramsMysqlConnectOptions): PoolConfigInput => ({
  connectionString: opts.connectionString,
  ...(opts.poolLimit !== undefined ? { connectionLimit: opts.poolLimit } : {}),
  ...(opts.idleTimeoutMs !== undefined ? { idleTimeoutMs: opts.idleTimeoutMs } : {}),
  ...(opts.maxIdle !== undefined ? { maxIdle: opts.maxIdle } : {}),
});

export const buildProgramsPoolOptions = (
  opts: ProgramsMysqlConnectOptions,
): Result<PoolOptions, PoolConfigError> => buildSharedPoolOptions(poolConfigOf(opts));

const smokeCheck = async (db: Database.Handle): Promise<Result<true, ProgramsMysqlDriverError>> => {
  const answer = await db.execute({ text: 'SELECT 1', params: [] });
  if (answer.ok) return ok(true);
  recordDatabaseFailure(LOG_SCOPE, 'smoke', answer.error);
  return err('programs-mysql-driver-connect-failed');
};

/**
 * Aplica as migrations do módulo por um pool próprio, fechado ao fim.
 *
 * @param opts - a connection string e os limites do pool.
 * @returns `true`, ou `'programs-mysql-driver-migrate-failed'`.
 * @see tests/modules/programs/adapters/persistence/program-repository.mysql.test.ts
 */
const applyMigrationsWith = async (
  opts: ProgramsMysqlConnectOptions,
): Promise<Result<true, ProgramsMysqlDriverError>> => {
  const config = buildProgramsPoolOptions(opts);
  if (!config.ok) return err('programs-mysql-driver-pool-config-invalid');
  try {
    const pool = createPool(config.value);
    try {
      await migrate(drizzle(pool), {
        migrationsFolder: MIGRATIONS_FOLDER,
        migrationsTable: '__drizzle_migrations_programs',
      });
    } finally {
      await pool.end();
    }
    return ok(true);
  } catch (cause) {
    recordFailure(LOG_SCOPE, 'migrate', cause);
    return err('programs-mysql-driver-migrate-failed');
  }
};

export const openProgramsMysql = async (
  opts: ProgramsMysqlConnectOptions,
): Promise<Result<Database.Handle, ProgramsMysqlDriverError>> => {
  if (!CONNECTION_STRING_RE.test(opts.connectionString)) {
    return err('programs-mysql-driver-connection-string-invalid');
  }

  const opened = openDatabase(poolConfigOf(opts));
  if (!opened.ok) {
    recordFailure(LOG_SCOPE, 'pool-config', opened.error);
    return err('programs-mysql-driver-pool-config-invalid');
  }
  const db = opened.value;

  const smoke = await smokeCheck(db);
  const ready = smoke.ok && opts.applyMigrations === true ? await applyMigrationsWith(opts) : smoke;
  if (!ready.ok) {
    await db.close().catch(() => undefined);
    return ready;
  }
  return ok(db);
};
