import { sql, type SQL } from 'drizzle-orm';

import type { Database } from '#external/database-kit/index.ts';

type Executor = Readonly<{ execute: (query: SQL) => Promise<unknown> }>;

const LOCK_DEADLOCKS =
  "SELECT COUNT AS n FROM information_schema.INNODB_METRICS WHERE NAME = 'lock_deadlocks'";

export const readDeadlockCount = async (db: Executor): Promise<number> => {
  const [rows] = (await db.execute(sql.raw(LOCK_DEADLOCKS))) as [readonly { n: number | string }[]];
  return Number(rows[0]?.n ?? 0);
};

const readDeadlockCountOnKit = async (db: Database.Executor): Promise<number> => {
  const result = await db.execute({ text: LOCK_DEADLOCKS, params: [] });
  if (!result.ok) throw new Error(`contador de deadlock ilegível: ${result.error.tag}`);
  return Number(result.value.rows[0]?.['n'] ?? 0);
};

const countDuring = async (
  read: () => Promise<number>,
  work: () => Promise<void>,
): Promise<number> => {
  const before = await read();
  await work();
  return (await read()) - before;
};

export const countDeadlocksDuring = async (
  db: Executor,
  work: () => Promise<void>,
): Promise<number> => countDuring(() => readDeadlockCount(db), work);

export const countDeadlocksOnKitDuring = async (
  db: Database.Executor,
  work: () => Promise<void>,
): Promise<number> => countDuring(() => readDeadlockCountOnKit(db), work);
