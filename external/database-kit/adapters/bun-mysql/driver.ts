import { SQL } from 'bun';

import * as Database from '../../core/database.ts';
import type { DatabaseError } from '../../core/database-error.ts';
import { type Result, err, ok } from '../../core/result.ts';
import { dialect } from './dialect.ts';
import { type Connections, growingPool, type Reserved } from './growing-pool.ts';
import { translateError } from './translate-error.ts';

type BunResult = readonly Database.RawRow[] &
  Readonly<{ columns?: readonly Readonly<{ name: string }>[]; affectedRows?: number }>;

const ISOLATION = {
  'read-committed': 'READ COMMITTED',
  'repeatable-read': 'REPEATABLE READ',
  serializable: 'SERIALIZABLE',
} as const satisfies Record<Database.Isolation, string>;

const executeOn =
  (sql: Pick<Connections, 'unsafe'>): Database.Driver['execute'] =>
  async ({ text, params }) => {
    try {
      const result = (await sql.unsafe(text, [...params])) as BunResult;
      return ok({
        rows: result,
        columns: (result.columns ?? []).map((c) => c.name),
        affectedRows: result.affectedRows ?? 0,
      });
    } catch (cause) {
      return err(translateError(cause));
    }
  };

const reserve = async (sql: Connections): Promise<Result<Reserved, DatabaseError>> => {
  try {
    return ok(await sql.reserve());
  } catch (cause) {
    return err(translateError(cause));
  }
};

const openSession =
  (sql: Connections): Database.Driver['openSession'] =>
  async (isolation) => {
    const connection = await reserve(sql);
    if (!connection.ok) return connection;
    const reserved = connection.value;
    const send = async (text: string): Promise<void> => {
      await reserved.unsafe(text).simple();
    };
    const discard = async (): Promise<void> => {
      await reserved.close().catch(() => undefined);
    };

    try {
      if (isolation !== undefined)
        await send(`SET TRANSACTION ISOLATION LEVEL ${ISOLATION[isolation]}`);
      await send('START TRANSACTION');
    } catch (cause) {
      await discard();
      return err(translateError(cause));
    }

    const control = async (text: string): Promise<Result<void, DatabaseError>> => {
      try {
        await send(text);
        return ok(undefined);
      } catch (cause) {
        return err(translateError(cause));
      }
    };

    return ok({
      execute: executeOn(reserved),
      savepoint: async () => control('SAVEPOINT kit'),
      rollbackToSavepoint: async () => control('ROLLBACK TO SAVEPOINT kit'),
      commit: async () => {
        try {
          await send('COMMIT');
        } catch (cause) {
          await discard();
          const error = translateError(cause);
          return err(error.tag === 'connection-lost' ? { tag: 'commit-unknown' } : error);
        }
        reserved.release();
        return ok(undefined);
      },
      rollback: async () => {
        try {
          await send('ROLLBACK');
        } catch {
          await discard();
          return;
        }
        reserved.release();
      },
    });
  };

/** Usa um pool que já existe e foi aberto com `foundRows: true`; quem o abriu é quem o fecha. */
export const onPool = (sql: Connections, options?: Database.ObserveOptions): Database.Handle =>
  Database.connect(
    {
      dialect,
      execute: executeOn(sql),
      openSession: openSession(sql),
      close: async () => Promise.resolve(),
    },
    options,
  );

export type OpenOptions = Database.ObserveOptions &
  Readonly<{
    url: string;
    maxConnections: number;
    tls: 'verify-full' | 'local-without-tls';
    /** Segundos até fechar uma conexão parada; sem isto, o Bun nunca a fecha. */
    idleTimeoutSeconds?: number;
  }>;

const DEFAULT_IDLE_TIMEOUT_SECONDS = 270;

/** Abre um pool próprio, que cresce sob demanda e em que `affectedRows` conta linhas encontradas. */
export const open = ({
  url,
  maxConnections,
  tls,
  idleTimeoutSeconds = DEFAULT_IDLE_TIMEOUT_SECONDS,
  ...observation
}: OpenOptions): Database.Handle => {
  const security = tls === 'verify-full' ? { tls } : { allowPublicKeyRetrieval: true };
  const pool = growingPool(
    maxConnections,
    () => new SQL(url, { max: 1, idleTimeout: idleTimeoutSeconds, foundRows: true, ...security }),
  );
  return { ...onPool(pool, observation), close: pool.close };
};
