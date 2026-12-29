import { BunMysql, type Database, DatabaseError } from '#external/database-kit/index.ts';
import { recordEvent } from '../observability/event-log.ts';
import { type Result, ok } from '../primitives/result.ts';
import {
  buildPoolOptions,
  type PoolConfigError,
  type PoolConfigInput,
} from './mysql-pool-config.ts';

type Target = Readonly<{ url: string; tls: BunMysql.OpenOptions['tls'] }>;

const TLS_PARAM = 'ssl';

/**
 * Endereço para o Bun e a exigência de TLS que a connection string declara.
 *
 * @param connectionString - a URL `mysql://` da configuração.
 * @returns a URL sem o parâmetro `ssl`, com certificado conferido quando ele existe e não é `false`.
 * @see tests/shared/persistence/database.test.ts
 */
export const targetOf = (connectionString: string): Target => {
  const url = new URL(connectionString);
  const ssl = url.searchParams.get(TLS_PARAM);
  const tls = ssl === null || ssl === 'false' ? 'local-without-tls' : 'verify-full';
  url.searchParams.delete(TLS_PARAM);
  return { url: url.toString(), tls };
};

/**
 * Abre um pool do kit de banco com os limites do builder compartilhado.
 *
 * @param input - connection string e limites do pool.
 * @returns o banco aberto, ou o erro de configuração do pool.
 * @see tests/shared/persistence/database.test.ts
 */
export const openDatabase = (input: PoolConfigInput): Result<Database.Handle, PoolConfigError> => {
  const pool = buildPoolOptions(input);
  if (!pool.ok) return pool;
  const { connectionLimit, idleTimeout } = pool.value;
  return ok(
    BunMysql.open({
      ...targetOf(input.connectionString),
      ...(idleTimeout === undefined ? {} : { idleTimeoutSeconds: Math.ceil(idleTimeout / 1000) }),
      maxConnections: connectionLimit ?? 1,
    }),
  );
};

/**
 * Registra a falha de uma operação de banco, sem valor enviado pelo usuário.
 *
 * @param scope - o componente que falhou.
 * @param operation - a operação que falhou.
 * @param error - a falha traduzida pelo kit.
 * @see tests/shared/persistence/database.test.ts
 */
export const recordDatabaseFailure = (
  scope: string,
  operation: string,
  error: DatabaseError.DatabaseError,
): void => {
  recordEvent({
    level: 'error',
    scope,
    event: 'operation-failed',
    message: `${operation} falhou`,
    fields: {
      operation,
      cause: DatabaseError.describe(error),
      code: 'code' in error ? error.code : error.tag,
    },
  });
};
