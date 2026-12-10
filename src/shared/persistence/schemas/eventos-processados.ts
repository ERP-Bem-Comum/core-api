import {
  mysqlTable,
  datetime,
  smallint,
  varchar,
  index,
  primaryKey,
  check,
} from 'drizzle-orm/mysql-core';
import { sql } from 'drizzle-orm';

import { opaqueKey, uuidKeyFixed } from '../identifier-columns.ts';

export const eventosProcessados = mysqlTable(
  'eventos_processados',
  {
    consumerId: opaqueKey('consumer_id').notNull(),
    eventId: uuidKeyFixed('event_id').notNull(),
    processedAt: datetime('processed_at', { mode: 'date', fsp: 3 }),
    attempts: smallint('attempts').notNull().default(0),
    lastError: varchar('last_error', { length: 2048 }),
    deadLetteredAt: datetime('dead_lettered_at', { mode: 'date', fsp: 3 }),
  },
  (t) => [
    primaryKey({ columns: [t.consumerId, t.eventId] }),
    index('eventos_processados_processed_at_idx').on(t.processedAt),
    index('eventos_processados_consumer_pending_idx').on(t.consumerId, t.processedAt),
    index('eventos_processados_event_consumer_idx').on(
      t.eventId,
      t.consumerId,
      t.processedAt,
      t.deadLetteredAt,
    ),
    check('eventos_processados_attempts_nonneg_chk', sql`${t.attempts} >= 0`),
  ],
);

export type EventoProcessadoRow = typeof eventosProcessados.$inferSelect;
export type NewEventoProcessadoRow = typeof eventosProcessados.$inferInsert;
