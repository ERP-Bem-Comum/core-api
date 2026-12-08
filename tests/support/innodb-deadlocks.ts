import { sql, type SQL } from 'drizzle-orm';

type Executor = Readonly<{ execute: (query: SQL) => Promise<unknown> }>;

const LOCK_DEADLOCKS = sql`SELECT COUNT AS n FROM information_schema.INNODB_METRICS WHERE NAME = 'lock_deadlocks'`;

export const readDeadlockCount = async (db: Executor): Promise<number> => {
  const [rows] = (await db.execute(LOCK_DEADLOCKS)) as [readonly { n: number | string }[]];
  return Number(rows[0]?.n ?? 0);
};

export const countDeadlocksDuring = async (
  db: Executor,
  work: () => Promise<void>,
): Promise<number> => {
  const before = await readDeadlockCount(db);
  await work();
  return (await readDeadlockCount(db)) - before;
};
