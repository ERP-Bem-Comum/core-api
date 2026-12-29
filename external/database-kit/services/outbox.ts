import type { Column } from '../core/column.ts';
import * as Command from '../core/command.ts';
import * as Database from '../core/database.ts';
import * as DatabaseError from '../core/database-error.ts';
import * as EventQueue from '../core/event-queue.ts';
import * as Flags from '../core/flags.ts';
import type { Listener, Refusal, StoredEvent } from '../core/listener.ts';
import { type Result, err, ok } from '../core/result.ts';
import * as RetryPolicy from '../core/retry-policy.ts';
import { type Row, type Table, columnName } from '../core/table.ts';

type EventColumns = Readonly<{
  eventId: Column<string>;
  aggregateId: Column<string>;
  aggregateType: Column<string>;
  eventType: Column<string>;
  schemaVersion: Column<number>;
  occurredAt: Column<Date>;
  enqueuedAt: Column<Date>;
  payload: Column<string>;
}>;

export type EventTable = Table<
  EventColumns & Readonly<{ processedAt: Column<Date | null>; attempts: Column<number> }>
>;

export type ProgressTable = Table<
  Readonly<{
    consumerId: Column<string>;
    eventId: Column<string>;
    processedAt: Column<Date | null>;
    attempts: Column<number>;
    lastError: Column<string | null>;
    deadLetteredAt: Column<Date | null>;
  }>
>;

export type DeadLetterTable = Table<
  EventColumns &
    Readonly<{
      consumerId: Column<string>;
      failedAt: Column<Date>;
      attempts: Column<number>;
      lastError: Column<string>;
    }>
>;

/** Evento a gravar; o outbox preenche o id, a hora de entrada e o controle. */
export type NewEvent = Omit<StoredEvent, 'eventId'>;

export type OutboxOptions<N extends string> = Readonly<{
  db: Database.Handle;
  events: EventTable;
  progress: ProgressTable;
  deadLetters?: DeadLetterTable;
  listeners: readonly Listener<N>[];
  /** Quantos eventos cabem na memória; o que não couber é entregue por `deliverPending`. */
  queueCapacity: number;
  maxAttempts: number;
  /** Quantos eventos `deliverPending` entrega por transação; padrão 10. */
  batchSize?: number;
  now?: () => Date;
}>;

export type Delivery = 'delivered' | 'failed' | 'dead-lettered' | 'skipped' | 'unavailable';

export type Round = Readonly<Record<Delivery, number>>;

export type Outbox<N extends string> = Readonly<{
  /** Grava os eventos na transação e os entrega depois do commit, um por vez. */
  append: (
    tx: Database.Transaction,
    events: readonly NewEvent[],
  ) => Promise<Result<Command.Written, DatabaseError.DatabaseError>>;
  /** Uma passada pela tabela: tenta uma vez cada evento que falta para o consumidor. */
  deliverPending: (
    consumer: N,
    limit: number,
  ) => Promise<Result<Round, DatabaseError.DatabaseError>>;
  /** Espera a fila em memória esvaziar. */
  idle: () => Promise<void>;
  /** Termina a entrega em curso e larga o resto da fila, que continua na tabela. */
  stop: () => Promise<void>;
}>;

const MAX_ERROR_LENGTH = 1000;

const DEFAULT_BATCH_SIZE = 10;

type Claimed = Readonly<{ event: Row<EventTable>; attempts: number }>;

/** Monta o outbox; mais de 32 listeners, id repetido ou limite inválido é erro. */
export const open = <const N extends string>(
  options: OutboxOptions<N>,
): Result<Outbox<N>, string> => {
  const { db, events, progress, deadLetters, listeners, queueCapacity, maxAttempts } = options;
  const now = options.now ?? (() => new Date());
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const consumers = Flags.define(listeners.map((l) => l.id));
  if (!consumers.ok) return consumers;
  if (!Number.isSafeInteger(queueCapacity) || queueCapacity < 1)
    return err('invalid-queue-capacity');
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) return err('invalid-max-attempts');
  if (!Number.isSafeInteger(batchSize) || batchSize < 1) return err('invalid-batch-size');

  const byId = new Map(listeners.map((l) => [l.id, l]));
  const queue = EventQueue.create(queueCapacity, consumers.value);
  const loop: { running: Promise<void> | null; stopped: boolean } = {
    running: null,
    stopped: false,
  };

  const { quote } = db.dialect;
  const name = (key: string): string => quote(columnName(key));
  const isDone = `(p.${name('processedAt')} IS NOT NULL OR p.${name('deadLetteredAt')} IS NOT NULL)`;
  const progressOf = `${quote(progress.name)} AS p WHERE p.${name('consumerId')} = ? AND p.${name('eventId')}`;
  const marks = (list: readonly unknown[]): string => list.map(() => '?').join(', ');
  const pendingEvents = `
SELECT o.${name('eventId')} AS id
FROM ${quote(events.name)} AS o
WHERE o.${name('processedAt')} IS NULL
  AND NOT EXISTS (SELECT 1 FROM ${progressOf} = o.${name('eventId')} AND ${isDone})
ORDER BY o.${name('occurredAt')}, o.${name('eventId')}
LIMIT ?`;

  const insertEvents = Command.insertMany(events);
  const by = ['consumerId', 'eventId'] as const;
  const saveDelivered = Command.upsertMany(progress, { by, update: ['processedAt'] });
  const saveFailed = Command.upsert(progress, { by, update: ['attempts', 'lastError'] });
  const saveDead = Command.upsert(progress, { by, update: ['deadLetteredAt', 'lastError'] });
  const saveDeadLetter =
    deadLetters === undefined
      ? null
      : Command.upsert(deadLetters, { by, update: ['failedAt', 'lastError'] });

  const claim = async (
    tx: Database.Transaction,
    consumer: N,
    eventIds: readonly string[],
  ): Promise<Result<readonly Claimed[], DatabaseError.DatabaseError>> => {
    const locked = await tx.execute({
      text: `SELECT * FROM ${quote(events.name)} WHERE ${name('eventId')} IN (${marks(eventIds)}) ORDER BY ${name('occurredAt')}, ${name('eventId')} FOR UPDATE SKIP LOCKED`,
      params: eventIds,
    });
    if (!locked.ok) return locked;
    if (locked.value.rows.length === 0) return ok([]);

    const found = await tx.execute({
      text: `SELECT p.${name('eventId')} AS id, p.${name('attempts')} AS attempts, ${isDone} AS is_done FROM ${progressOf} IN (${marks(eventIds)})`,
      params: [consumer, ...eventIds],
    });
    if (!found.ok) return found;
    const progressById = new Map(found.value.rows.map((row) => [String(row['id']), row]));

    const claimed: Claimed[] = [];
    for (const raw of locked.value.rows) {
      const event: Record<string, unknown> = {};
      for (const [key, column] of Object.entries(events.columns)) {
        const value = column.decode(raw[columnName(key)]);
        if (!value.ok) return tx.reject({ tag: 'invalid-row', column: key, reason: value.error });
        event[key] = value.value;
      }
      const row = event as Row<EventTable>;
      const current = progressById.get(row.eventId);
      if (Number(current?.['is_done'] ?? 0) === 1) continue;
      claimed.push({ event: row, attempts: Number(current?.['attempts'] ?? 0) });
    }
    return ok(claimed);
  };

  const writeRefusal = async (
    tx: Database.Transaction,
    consumer: N,
    { event, attempts }: Claimed,
    refusal: Refusal,
  ): Promise<Delivery> => {
    const { eventId } = event;
    const reason = refusal.reason.slice(0, MAX_ERROR_LENGTH);
    const attempt = attempts + 1;
    const row = { consumerId: consumer, eventId, processedAt: null, deadLetteredAt: null };

    if (refusal.kind === 'retry-later' && attempt < maxAttempts) {
      await Command.run(tx, saveFailed, { ...row, attempts: attempt, lastError: reason });
      tx.afterCommit(() => {
        db.observe({ event: 'event-failed', eventId, consumer, reason, attempt });
      });
      return 'failed';
    }

    const failedAt = now();
    const lastError = `${refusal.kind === 'reject' ? 'rejected' : 'delivery-error'}: ${reason}`;
    if (saveDeadLetter !== null) {
      await Command.run(tx, saveDeadLetter, {
        ...event,
        consumerId: consumer,
        failedAt,
        attempts,
        lastError,
      });
    }
    await Command.run(tx, saveDead, { ...row, attempts, lastError, deadLetteredAt: failedAt });
    tx.afterCommit(() => {
      db.observe({ event: 'event-dead-lettered', eventId, consumer, reason });
    });
    return 'dead-lettered';
  };

  const unavailable = (
    consumer: N,
    eventId: string,
    error: DatabaseError.DatabaseError,
  ): Delivery => {
    db.observe({ event: 'delivery-unavailable', eventId, consumer, error });
    return 'unavailable';
  };

  const recordFailure = async (
    consumer: N,
    eventId: string,
    refusal: Refusal,
  ): Promise<Delivery> => {
    const recorded = await Database.transaction(
      db,
      { isolation: 'read-committed', retry: RetryPolicy.onDeadlock(), label: 'outbox-failure' },
      async (tx): Promise<Result<Delivery, DatabaseError.DatabaseError>> => {
        const claimed = await claim(tx, consumer, [eventId]);
        if (!claimed.ok) return claimed;
        const [only] = claimed.value;
        return ok(only === undefined ? 'skipped' : await writeRefusal(tx, consumer, only, refusal));
      },
    );
    return recorded.ok ? recorded.value : unavailable(consumer, eventId, recorded.error);
  };

  const handOver = async (
    tx: Database.Transaction,
    listener: Listener<N>,
    event: Row<EventTable>,
  ): Promise<Result<Refusal | null, DatabaseError.DatabaseError>> => {
    try {
      const handled = await tx.isolate(async (step) => listener.handle(event, step));
      if (handled.ok) return ok(null);
      if ('kind' in handled.error) return ok(handled.error);
      if (DatabaseError.endsTransaction(handled.error)) return err(handled.error);
      return ok({ kind: 'retry-later', reason: DatabaseError.describe(handled.error) });
    } catch (cause) {
      db.observe({ event: 'listener-threw', eventId: event.eventId, consumer: listener.id, cause });
      return ok({
        kind: 'retry-later',
        reason: `listener-threw: ${cause instanceof Error ? cause.name : 'unknown'}`,
      });
    }
  };

  const deliver = async (
    consumer: N,
    eventIds: readonly string[],
  ): Promise<readonly Delivery[]> => {
    const listener = byId.get(consumer);
    const [first] = eventIds;
    if (listener === undefined || first === undefined) return eventIds.map(() => 'skipped');
    const outcome = await Database.transaction(
      db,
      {
        isolation: 'read-committed',
        retry: RetryPolicy.onDeadlock(),
        label: `listener ${consumer}`,
      },
      async (tx): Promise<Result<readonly Delivery[], DatabaseError.DatabaseError>> => {
        const claimed = await claim(tx, consumer, eventIds);
        if (!claimed.ok) return claimed;
        const deliveries: Delivery[] = eventIds.slice(claimed.value.length).map(() => 'skipped');
        const delivered: string[] = [];
        for (const item of claimed.value) {
          const { eventId } = item.event;
          const refusal = await handOver(tx, listener, item.event);
          if (!refusal.ok) return refusal;
          if (refusal.value !== null) {
            deliveries.push(await writeRefusal(tx, consumer, item, refusal.value));
            continue;
          }
          delivered.push(eventId);
          deliveries.push('delivered');
          tx.afterCommit(() => {
            db.observe({ event: 'event-delivered', eventId, consumer });
          });
        }
        const processedAt = now();
        await Command.run(
          tx,
          saveDelivered,
          delivered.map((eventId) => ({
            consumerId: consumer,
            eventId,
            processedAt,
            attempts: 0,
            lastError: null,
            deadLetteredAt: null,
          })),
        );
        return ok(deliveries);
      },
    );

    if (outcome.ok) return outcome.value;
    const { error } = outcome;
    if (DatabaseError.isDatabaseDown(error))
      return eventIds.map((eventId) => unavailable(consumer, eventId, error));
    if (eventIds.length === 1) {
      return [
        await recordFailure(consumer, first, {
          kind: 'retry-later',
          reason: DatabaseError.describe(error),
        }),
      ];
    }
    const alone: Delivery[] = [];
    for (const eventId of eventIds) alone.push(...(await deliver(consumer, [eventId])));
    return alone;
  };

  const drain = async (): Promise<void> => {
    try {
      for (let next = queue.peek(); next !== null && !loop.stopped; next = queue.peek()) {
        await deliver(next.consumer, [next.eventId]);
        queue.settle();
      }
    } finally {
      loop.running = null;
    }
  };

  const enqueue = (eventIds: readonly string[]): void => {
    if (loop.stopped) return;
    for (const eventId of eventIds) {
      if (!queue.offer(eventId)) db.observe({ event: 'queue-full', eventId });
    }
    loop.running ??= Promise.resolve().then(drain);
  };

  return ok({
    append: async (tx, newEvents) => {
      const enqueuedAt = now();
      const rows = newEvents.map((event) => ({
        ...event,
        eventId: crypto.randomUUID(),
        enqueuedAt,
        processedAt: null,
        attempts: 0,
      }));
      const written = await Command.run(tx, insertEvents, rows);
      if (written.ok && rows.length > 0) {
        tx.afterCommit(() => {
          enqueue(rows.map((r) => r.eventId));
        });
      }
      return written;
    },

    deliverPending: async (consumer, limit) => {
      const found = await db.execute({
        text: pendingEvents,
        params: [consumer, limit],
      });
      if (!found.ok) return found;
      const round = { delivered: 0, failed: 0, 'dead-lettered': 0, skipped: 0, unavailable: 0 };
      const ids = found.value.rows.map((row) => String(row['id']));
      for (let start = 0; start < ids.length && !loop.stopped; start += batchSize) {
        const deliveries = await deliver(consumer, ids.slice(start, start + batchSize));
        for (const delivery of deliveries) round[delivery] += 1;
        if (deliveries.includes('unavailable')) break;
      }
      return ok(round);
    },

    idle: async () => {
      while (loop.running !== null) await loop.running;
    },

    stop: async () => {
      loop.stopped = true;
      await loop.running;
    },
  });
};
