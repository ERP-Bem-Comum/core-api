import type { PoolOptions } from 'mysql2/promise';

import { type Result, ok, err } from '../primitives/result.ts';

export type PoolConfigInput = Readonly<{
  connectionString: string;
  connectionLimit?: number;
  idleTimeoutMs?: number;
  maxIdle?: number;
}>;

export type PoolConfigError =
  | 'pool-config-connection-limit-invalid'
  | 'pool-config-max-idle-invalid'
  | 'pool-config-idle-timeout-inert';

const DEFAULT_CONNECTION_LIMIT = 10;
const DEFAULT_IDLE_TIMEOUT_MS = 270_000;
const KEEP_ALIVE_INITIAL_DELAY_MS = 10_000;

const defaultMaxIdle = (connectionLimit: number): number =>
  Math.max(1, Math.min(2, connectionLimit - 1));

export const buildPoolOptions = (input: PoolConfigInput): Result<PoolOptions, PoolConfigError> => {
  const connectionLimit = input.connectionLimit ?? DEFAULT_CONNECTION_LIMIT;
  if (!Number.isInteger(connectionLimit) || connectionLimit < 1) {
    return err('pool-config-connection-limit-invalid');
  }

  const maxIdle = input.maxIdle ?? defaultMaxIdle(connectionLimit);
  if (!Number.isInteger(maxIdle) || maxIdle < 1) {
    return err('pool-config-max-idle-invalid');
  }
  if (maxIdle >= connectionLimit) {
    return err('pool-config-idle-timeout-inert');
  }

  return ok({
    uri: input.connectionString,
    connectionLimit,
    maxIdle,
    waitForConnections: true,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: KEEP_ALIVE_INITIAL_DELAY_MS,
    idleTimeout: input.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS,
    timezone: 'Z',
  });
};
