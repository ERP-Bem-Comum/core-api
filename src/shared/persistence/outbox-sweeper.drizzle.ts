import { sql } from 'drizzle-orm';
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import process from 'node:process';

import { ok, err } from '#src/shared/primitives/result.ts';
import { outboxQueryUnavailable } from '#src/shared/outbox/types.ts';
import type { OutboxSweepPort } from '#src/jobs/shared/outbox-sweeper/sweep.ts';

/** Mínimo que o sweeper precisa do handle — qualquer um dos cinco módulos serve. */
type SweepableDb = Readonly<{
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
}>;

export const createDrizzleOutboxSweeper = (
  db: SweepableDb,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  outbox: MySqlTable,
): OutboxSweepPort => ({
  markFullyResolved: async ({ consumerIds, now, limit }) => {
    if (consumerIds.length === 0) return ok(0);

    try {
      const idList = sql.join(
        consumerIds.map((c) => sql`${c}`),
        sql`, `,
      );

      const candidates = (await db.execute(sql`
        SELECT o.event_id AS eventId
        FROM ${outbox} o
        JOIN eventos_processados ep ON ep.event_id = o.event_id
        WHERE o.processed_at IS NULL
          AND ep.consumer_id IN (${idList})
          AND (ep.processed_at IS NOT NULL OR ep.dead_lettered_at IS NOT NULL)
        GROUP BY o.event_id
        HAVING COUNT(DISTINCT ep.consumer_id) = ${consumerIds.length}
        LIMIT ${limit}
      `)) as unknown as readonly (readonly { eventId: string }[])[];

      const ids = (candidates[0] ?? []).map((r) => r.eventId);
      if (ids.length === 0) return ok(0);

      const eventList = sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      );

      const updated = (await db.execute(sql`
        UPDATE ${outbox}
        SET processed_at = ${now}
        WHERE event_id IN (${eventList}) AND processed_at IS NULL
      `)) as unknown as readonly { affectedRows?: number }[];

      return ok(updated[0]?.affectedRows ?? 0);
    } catch (cause) {
      process.stderr.write(`[outbox-sweeper] ${String(cause)}\n`);
      return err(outboxQueryUnavailable(String(cause)));
    }
  },
});
