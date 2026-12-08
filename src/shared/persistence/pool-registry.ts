import { createPool, type Pool } from 'mysql2/promise';

import { type Result, ok } from '../primitives/result.ts';
import { buildPoolOptions, type PoolConfigError } from './mysql-pool-config.ts';

export type PoolRegistryOptions = Readonly<{
  connectionLimit?: number;
  idleTimeoutMs?: number;
  maxIdle?: number;
}>;

export type PoolRegistry = Readonly<{
  getOrCreate: (connectionString: string) => Result<Pool, PoolConfigError>;
  closeAll: () => Promise<void>;
}>;

export const createPoolRegistry = (options: PoolRegistryOptions = {}): PoolRegistry => {
  const pools = new Map<string, Pool>();

  const getOrCreate = (connectionString: string): Result<Pool, PoolConfigError> => {
    const existing = pools.get(connectionString);
    if (existing !== undefined) return ok(existing);

    const cfg = buildPoolOptions({
      connectionString,
      ...(options.connectionLimit !== undefined
        ? { connectionLimit: options.connectionLimit }
        : {}),
      ...(options.idleTimeoutMs !== undefined ? { idleTimeoutMs: options.idleTimeoutMs } : {}),
      ...(options.maxIdle !== undefined ? { maxIdle: options.maxIdle } : {}),
    });
    if (!cfg.ok) return cfg;

    const pool = createPool(cfg.value);
    pools.set(connectionString, pool);
    return ok(pool);
  };

  const closeAll = async (): Promise<void> => {
    const all = [...pools.values()];
    pools.clear();
    await Promise.all(
      all.map(async (pool) => {
        await pool.end().catch(() => undefined);
      }),
    );
  };

  return { getOrCreate, closeAll } as const;
};
