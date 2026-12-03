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

export type MysqlConnectOptions = Readonly<{
  connectionString: string;
  applyMigrations?: boolean;
  poolLimit?: number;
  idleTimeoutMs?: number;
  maxIdle?: number;
}>;

export type MysqlHandle = Readonly<{
  db: MySql2Database<typeof schema>;
  schema: typeof schema;
  close: () => Promise<void>;
}>;

export type MysqlDriverError =
  | 'mysql-driver-connection-string-invalid'
  | 'mysql-driver-connect-failed'
  | 'mysql-driver-migrate-failed'
  | 'mysql-driver-pool-config-invalid';

const CONNECTION_STRING_RE = /^mysql:\/\/[^/@\s]+(?::[^/@\s]*)?@[^/\s]+\/[^/?\s]+/;

const HERE = import.meta.dirname;
const MIGRATIONS_FOLDER = resolve(HERE, '..', 'migrations', 'mysql');

export const buildPoolOptions = (opts: MysqlConnectOptions): Result<PoolOptions, PoolConfigError> =>
  buildSharedPoolOptions({
    connectionString: opts.connectionString,
    ...(opts.poolLimit !== undefined ? { connectionLimit: opts.poolLimit } : {}),
    ...(opts.idleTimeoutMs !== undefined ? { idleTimeoutMs: opts.idleTimeoutMs } : {}),
    ...(opts.maxIdle !== undefined ? { maxIdle: opts.maxIdle } : {}),
  });

const validateConnectionString = (s: string): Result<true, MysqlDriverError> => {
  if (!CONNECTION_STRING_RE.test(s)) return err('mysql-driver-connection-string-invalid');
  return ok(true);
};

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
const smokeCheck = async (pool: Pool): Promise<Result<true, MysqlDriverError>> => {
  try {
    await pool.query('SELECT 1');
    return ok(true);
  } catch (cause) {
    process.stderr.write(`[mysql-driver:smoke] ${String(cause)}\n`);
    return err('mysql-driver-connect-failed');
  }
};

const applyMigrationsTo = async (
  db: MySql2Database<typeof schema>, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): Promise<Result<true, MysqlDriverError>> => {
  try {
    await migrate(db, {
      migrationsFolder: MIGRATIONS_FOLDER,
      migrationsTable: '__drizzle_migrations_contracts',
    });
    return ok(true);
  } catch (cause) {
    process.stderr.write(`[mysql-driver:migrate] ${String(cause)}\n`);
    return err('mysql-driver-migrate-failed');
  }
};

const createPoolSafe = (opts: MysqlConnectOptions): Result<Pool, MysqlDriverError> => {
  const cfg = buildPoolOptions(opts);
  if (!cfg.ok) {
    process.stderr.write(`[mysql-driver:pool-config] ${cfg.error}\n`);
    return err('mysql-driver-pool-config-invalid');
  }
  try {
    return ok(createPool(cfg.value));
  } catch (cause) {
    process.stderr.write(`[mysql-driver:createPool] ${String(cause)}\n`);
    return err('mysql-driver-connect-failed');
  }
};

export const openMysqlOnPool = (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  pool: Pool,
): MysqlHandle => ({
  db: drizzle(pool, { schema, mode: 'default' }),
  schema,
  // eslint-disable-next-line @typescript-eslint/promise-function-async
  close: () => Promise.resolve(),
});

export const openMysql = async (
  opts: MysqlConnectOptions,
): Promise<Result<MysqlHandle, MysqlDriverError>> => {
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
