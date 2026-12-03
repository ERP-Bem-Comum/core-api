import { ok, err } from '#src/shared/primitives/result.ts';
import type { Result } from '#src/shared/primitives/result.ts';
import type {
  OutboxPort,
  OutboxMessage,
  OutboxRow,
  OutboxQueryError,
  OutboxBatchOps,
  OutboxFailure,
} from '#src/modules/partners/application/ports/outbox.ts';
import { outboxAppendDuplicateEventId } from '#src/modules/partners/application/ports/outbox.ts';
import { createInMemoryProgressStore } from '#src/shared/outbox/in-memory-progress.ts';
import type { OutboxDeadLetterRow } from '../persistence/schemas/mysql.ts';

const OUTBOX_SCHEMA_VERSION = 1;

const messageToRow = (message: Readonly<OutboxMessage>, now: Date): OutboxRow => ({
  eventId: message.eventId,
  aggregateId: message.aggregateId,
  aggregateType: message.aggregateType,
  eventType: message.eventType,
  schemaVersion: OUTBOX_SCHEMA_VERSION,
  occurredAt: message.occurredAt,
  enqueuedAt: now,
  processedAt: null,
  attempts: 0,
  payload: message.payload,
});

/**
 * InMemoryOutbox — adapter InMemory do OutboxPort + auxiliares do worker.
 *
 * Expõe helpers de inspeção (`all`, `pending`, `deadLetter`) e os helpers do worker
 * (`withPendingBatch`, `findPendingForUpdate`, `markProcessed`, `markFailed`,
 * `moveToDeadLetter`) com a mesma semântica do adapter Drizzle. Detecta eventId
 * duplicado como a PK do banco (cada INSERT com mesmo `event_id` é rejeitado).
 */
export const InMemoryOutbox = (): {
  port: OutboxPort;
  all: () => readonly OutboxRow[];
  /**
   * Pendentes DE UM CONSUMIDOR. Substitui o antigo `pending()` sem argumento, que perguntava
   * "está pendente?" sem dizer para quem — a própria pergunta que o defeito #800/#824 tornou
   * ambígua. Agora não há como formulá-la errado.
   */
  pendingFor: (consumerId: string) => readonly OutboxRow[];
  deadLetter: () => readonly OutboxDeadLetterRow[];
  withPendingBatch: <R>(
    consumerId: string,
    limit: number,
    handler: (rows: readonly OutboxRow[], ops: OutboxBatchOps) => Promise<R>,
  ) => Promise<Result<R, OutboxQueryError>>;
  findPendingForUpdate: (
    consumerId: string,
    limit: number,
  ) => Promise<Result<readonly OutboxRow[], OutboxQueryError>>;
  markProcessed: (
    consumerId: string,
    eventId: string,
    now?: Date,
  ) => Promise<Result<void, OutboxQueryError>>;
  markFailed: (
    consumerId: string,
    eventId: string,
    failure: OutboxFailure,
  ) => Promise<Result<void, OutboxQueryError>>;
  moveToDeadLetter: (
    consumerId: string,
    eventId: string,
    now: Date,
    errorMessage: string,
  ) => Promise<Result<void, OutboxQueryError>>;
  /** Força as tentativas de um consumidor sobre um evento. */
  setAttempts: (consumerId: string, eventId: string, attempts: number) => void;
  /** Reseta o estado interno — útil para isolar eventos do teste. */
  clear: () => void;
} => {
  const rows: OutboxRow[] = [];
  const dlqRows: OutboxDeadLetterRow[] = [];
  const seenIds = new Set<string>();
  const progress = createInMemoryProgressStore();

  const port: OutboxPort = {
    append: async (messages) => {
      if (messages.length === 0) return ok(undefined);

      const now = new Date();
      const inserts = messages.map((m) => messageToRow(m, now));

      for (const insert of inserts) {
        if (seenIds.has(insert.eventId)) {
          return err(outboxAppendDuplicateEventId(insert.eventId));
        }
      }

      for (const insert of inserts) {
        seenIds.add(insert.eventId);
        rows.push(insert);
      }

      return ok(undefined);
    },
  };

  const pendingRowsFor = (consumerId: string, limit: number): readonly OutboxRow[] =>
    rows
      .filter((r) => progress.isPending(consumerId, r.eventId))
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
      .slice(0, limit)
      .map((r) => ({ ...r, attempts: progress.attempts(consumerId, r.eventId) }));

  const findPendingForUpdate = async (
    consumerId: string,
    limit: number,
  ): Promise<Result<readonly OutboxRow[], OutboxQueryError>> => {
    return ok(pendingRowsFor(consumerId, limit));
  };

  const markProcessed = async (
    consumerId: string,
    eventId: string,
    now: Date = new Date(),
  ): Promise<Result<void, OutboxQueryError>> => {
    progress.markProcessed(consumerId, eventId, now);
    return ok(undefined);
  };

  const markFailed = async (
    consumerId: string,
    eventId: string,
    { errorTag, attempt }: OutboxFailure,
  ): Promise<Result<void, OutboxQueryError>> => {
    progress.markFailed(consumerId, eventId, errorTag, attempt);
    return ok(undefined);
  };

  const moveToDeadLetter = async (
    consumerId: string,
    eventId: string,
    now: Date,
    errorMessage: string,
  ): Promise<Result<void, OutboxQueryError>> => {
    const row = rows.find((r) => r.eventId === eventId);
    if (row === undefined) {
      return ok(undefined);
    }

    const dlqRow: OutboxDeadLetterRow = {
      consumerId,
      eventId: row.eventId,
      aggregateId: row.aggregateId,
      aggregateType: row.aggregateType,
      eventType: row.eventType,
      schemaVersion: row.schemaVersion,
      occurredAt: row.occurredAt,
      enqueuedAt: row.enqueuedAt,
      failedAt: now,
      attempts: progress.attempts(consumerId, eventId),
      lastError: errorMessage,
      payload: row.payload,
    };

    dlqRows.push(dlqRow);
    progress.markDeadLettered(consumerId, eventId, now, errorMessage);
    return ok(undefined);
  };

  const withPendingBatch = async <R>(
    consumerId: string,
    limit: number,
    handler: (rows: readonly OutboxRow[], ops: OutboxBatchOps) => Promise<R>,
  ): Promise<Result<R, OutboxQueryError>> => {
    const pending = pendingRowsFor(consumerId, limit);
    const ops: OutboxBatchOps = {
      markProcessed: async (eventId, now) => markProcessed(consumerId, eventId, now),
      markFailed: async (eventId, failure) => markFailed(consumerId, eventId, failure),
      moveToDeadLetter: async (eventId, now, errorMessage) =>
        moveToDeadLetter(consumerId, eventId, now, errorMessage),
    };
    const result = await handler(pending, ops);
    return ok(result);
  };

  const setAttempts = (consumerId: string, eventId: string, attempts: number): void => {
    progress.markFailed(consumerId, eventId, 'test-seeded', attempts);
  };

  const clear = (): void => {
    rows.length = 0;
    dlqRows.length = 0;
    seenIds.clear();
    progress.clear();
  };

  return {
    port,
    all: () => rows as readonly OutboxRow[],
    pendingFor: (consumerId: string) => pendingRowsFor(consumerId, rows.length),
    deadLetter: () => dlqRows as readonly OutboxDeadLetterRow[],
    withPendingBatch,
    findPendingForUpdate,
    markProcessed,
    markFailed,
    moveToDeadLetter,
    setAttempts,
    clear,
  };
};
