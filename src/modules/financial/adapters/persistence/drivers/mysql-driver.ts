import { createPool, type Pool, type PoolOptions } from 'mysql2/promise';
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { resolve } from 'node:path';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import {
  buildPoolOptions as buildSharedPoolOptions,
  type PoolConfigError,
} from '../../../../../shared/persistence/mysql-pool-config.ts';
import * as schema from '../schemas/mysql.ts';
import { describeDriverError } from '../../../../../shared/persistence/driver-error.ts';

export type FinancialMysqlConnectOptions = Readonly<{
  connectionString: string;
  applyMigrations?: boolean;
  poolLimit?: number;
  idleTimeoutMs?: number;
  maxIdle?: number;
}>;

export type FinancialMysqlHandle = Readonly<{
  db: MySql2Database<typeof schema>;
  schema: typeof schema;
  close: () => Promise<void>;
}>;

export type FinancialMysqlDriverError =
  | 'financial-mysql-driver-connection-string-invalid'
  | 'financial-mysql-driver-connect-failed'
  | 'financial-mysql-driver-migrate-failed'
  | 'financial-mysql-driver-pool-config-invalid';

const CONNECTION_STRING_RE = /^mysql:\/\/[^/@\s]+(?::[^/@\s]*)?@[^/\s]+\/[^/?\s]+/;

const HERE = import.meta.dirname;
const MIGRATIONS_FOLDER = resolve(HERE, '..', 'migrations', 'mysql');

export const buildPoolOptions = (
  opts: FinancialMysqlConnectOptions,
): Result<PoolOptions, PoolConfigError> =>
  buildSharedPoolOptions({
    connectionString: opts.connectionString,
    ...(opts.poolLimit !== undefined ? { connectionLimit: opts.poolLimit } : {}),
    ...(opts.idleTimeoutMs !== undefined ? { idleTimeoutMs: opts.idleTimeoutMs } : {}),
    ...(opts.maxIdle !== undefined ? { maxIdle: opts.maxIdle } : {}),
  });

const validateConnectionString = (s: string): Result<true, FinancialMysqlDriverError> => {
  if (!CONNECTION_STRING_RE.test(s)) return err('financial-mysql-driver-connection-string-invalid');
  return ok(true);
};

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
const smokeCheck = async (pool: Pool): Promise<Result<true, FinancialMysqlDriverError>> => {
  try {
    await pool.query('SELECT 1');
    return ok(true);
  } catch (cause) {
    process.stderr.write(`[financial-mysql-driver:smoke] ${describeDriverError(cause)}\n`);
    return err('financial-mysql-driver-connect-failed');
  }
};

const createPoolSafe = (
  opts: FinancialMysqlConnectOptions,
): Result<Pool, FinancialMysqlDriverError> => {
  const cfg = buildPoolOptions(opts);
  if (!cfg.ok) {
    process.stderr.write(`[financial-mysql-driver:pool-config] ${cfg.error}\n`);
    return err('financial-mysql-driver-pool-config-invalid');
  }
  try {
    return ok(createPool(cfg.value));
  } catch (cause) {
    process.stderr.write(`[financial-mysql-driver:createPool] ${describeDriverError(cause)}\n`);
    return err('financial-mysql-driver-connect-failed');
  }
};

const applyMigrationsTo = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  db: MySql2Database<typeof schema>,
): Promise<Result<true, FinancialMysqlDriverError>> => {
  try {
    await migrate(db, {
      migrationsFolder: MIGRATIONS_FOLDER,
      migrationsTable: '__drizzle_migrations_financial',
    });
    return ok(true);
  } catch (cause) {
    process.stderr.write(`[financial-mysql-driver:migrate] ${describeDriverError(cause)}\n`);
    return err('financial-mysql-driver-migrate-failed');
  }
};

export const openMysqlFinancialOnPool = (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  pool: Pool,
): FinancialMysqlHandle => ({
  db: drizzle(pool, { schema, mode: 'default' }),
  schema,
  // eslint-disable-next-line @typescript-eslint/promise-function-async
  close: () => Promise.resolve(),
});

export const openMysqlFinancial = async (
  opts: FinancialMysqlConnectOptions,
): Promise<Result<FinancialMysqlHandle, FinancialMysqlDriverError>> => {
  const valR = validateConnectionString(opts.connectionString);
  if (!valR.ok) return valR;

  const poolR = createPoolSafe(opts);
  if (!poolR.ok) return poolR;
  const pool = poolR.value;

  const smokeR = await smokeCheck(pool);
  if (!smokeR.ok) {
    await pool.end().catch(() => undefined);
    return smokeR;
  }

  const db = drizzle(pool, { schema, mode: 'default' });

  if (opts.applyMigrations === true) {
    const migR = await applyMigrationsTo(db);
    if (!migR.ok) {
      await pool.end().catch(() => undefined);
      return migR;
    }
  }

  return ok({
    db,
    schema,
    close: async () => {
      await pool.end();
    },
  });
};
