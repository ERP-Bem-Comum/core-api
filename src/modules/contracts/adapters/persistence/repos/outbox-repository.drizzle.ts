import {
  isNull,
  isNotNull,
  asc,
  eq,
  and,
  or,
  notExists,
  inArray,
  sql,
  type SQL,
} from 'drizzle-orm';
import process from 'node:process';

import { eventosProcessados } from '#src/shared/persistence/schemas/eventos-processados.ts';
import { CLAIM_ISOLATION, claimedAttempts } from '#src/shared/outbox/claim.ts';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { OutboxPort } from '../../../application/ports/outbox.ts';
import {
  outboxAppendUnavailable,
  outboxAppendDuplicateEventId,
  outboxQueryUnavailable,
  outboxEventNotFound,
} from '../../../application/ports/outbox.ts';
import type {
  OutboxAppendError,
  OutboxQueryError,
  OutboxBatchOps,
  OutboxFailure,
  WorkerOutboxOps,
} from '../../../application/ports/outbox.ts';
import type { ContractsModuleEvent } from '../../../application/ports/event-bus.ts';
import type { MysqlHandle } from '../drivers/mysql-driver.ts';
import {
  eventToOutboxInsert,
  contractEventsToOutboxInserts,
  type OutboxRow,
} from '../mappers/outbox.mapper.ts';
import type { ContractorRef } from '../../../domain/shared/contractor.ts';
import type * as schema from '../schemas/mysql.ts';

export const isDupEntry = (e: unknown): boolean => {
  const candidates: unknown[] = [e];
  if (e instanceof Error && e.cause !== undefined) candidates.push(e.cause);
  return candidates.some((c) => {
    if (typeof c === 'object' && c !== null) {
      const obj = c as Record<string, unknown>;
      if (obj['errno'] === 1062) return true;
      if (typeof obj['code'] === 'string' && obj['code'] === 'ER_DUP_ENTRY') return true;
    }
    const msg = String(c instanceof Error ? c.message : c);
    return msg.includes('Duplicate entry') || msg.includes('ER_DUP_ENTRY');
  });
};

export const appendOutboxInTx = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  tx: { insert: MysqlHandle['db']['insert'] },
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  schemaArg: typeof schema,
  events: readonly ContractsModuleEvent[],
  contractor?: ContractorRef,
): Promise<void> => {
  if (events.length === 0) return;
  const now = new Date();
  const inserts =
    contractor === undefined
      ? events.map((e) => eventToOutboxInsert(e, now))
      : [...contractEventsToOutboxInserts(events, contractor, now)];
  await tx.insert(schemaArg.ctrOutbox).values(inserts);
};

const safe = async <T>(ctx: string, op: () => Promise<T>): Promise<Result<T, OutboxQueryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[outbox-repo:${ctx}] ${String(cause)}\n`);
    return err(outboxQueryUnavailable(String(cause)));
  }
};

export type DrizzleOutboxRepositoryOptions = Readonly<{
  /** Override do gerador de UUID — útil para testes de ER_DUP_ENTRY determinísticos. */
  idGenerator?: () => string;
}>;

/**
 * createDrizzleOutboxRepository
 *
 * Implementação do OutboxPort + auxiliares do worker para MySQL via Drizzle.
 *
 * Funções públicas do port:
 *   - `append(events)` — batch INSERT em `ctr_outbox`. ER_DUP_ENTRY → tagged.
 *
 * Auxiliares do worker (ticket #5):
 *   - `findPendingForUpdate(limit)` — SELECT WHERE processed_at IS NULL ORDER BY occurred_at FOR UPDATE SKIP LOCKED.
 *   - `markProcessed(eventId, now)` — UPDATE processed_at WHERE processed_at IS NULL (idempotente).
 *   - `markFailed(eventId, now, errorTag, attempt)` — UPDATE attempts + last_error.
 *   - `moveToDeadLetter(eventId, now, errorMessage)` — INSERT DLQ + DELETE outbox (transação).
 *
 * Helpers de teste (sincronos para compatibilidade com outbox.contract.ts):
 *   - `testHelpers.all()` — snapshot das rows inseridas via `append` nesta instância.
 *   - `testHelpers.pending()` — filtra rows do snapshot com processedAt null.
 *   - `testHelpers.markProcessed(eventId)` — atualiza processedAt no snapshot local.
 *
 * NOTA sobre testHelpers: o buffer é mantido em memória apenas para satisfazer a
 * interface síncrona da suite contratual. Não reflete o estado real do DB após
 * operações externas (DELETE, UPDATE por outro processo). Nunca usar em prod.
 */
export const createDrizzleOutboxRepository = (
  handle: MysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  opts?: DrizzleOutboxRepositoryOptions,
): OutboxPort &
  WorkerOutboxOps & {
    testHelpers: {
      all: () => readonly OutboxRow[];
      pending: () => readonly OutboxRow[];
      markProcessed: (eventId: string) => void;
    };
  } => {
  const { db, schema } = handle;
  const idGenerator = opts?.idGenerator;

  const appendedRows: OutboxRow[] = [];

  const pendingForConsumer = (consumerId: string): SQL | undefined =>
    and(
      isNull(schema.ctrOutbox.processedAt),
      notExists(
        db
          .select({ one: sql`1` })
          .from(eventosProcessados)
          .where(
            and(
              eq(eventosProcessados.consumerId, consumerId),
              eq(eventosProcessados.eventId, schema.ctrOutbox.eventId),
              or(
                isNotNull(eventosProcessados.processedAt),
                isNotNull(eventosProcessados.deadLetteredAt),
              ),
            ),
          ),
      ),
    );

  const append = async (
    events: readonly ContractsModuleEvent[],
  ): Promise<Result<void, OutboxAppendError>> => {
    if (events.length === 0) return ok(undefined);

    const now = new Date();
    const inserts = events.map((e) => eventToOutboxInsert(e, now, idGenerator));

    try {
      await db.insert(schema.ctrOutbox).values(inserts);
      for (const insert of inserts) {
        appendedRows.push(insert as OutboxRow);
      }
      return ok(undefined);
    } catch (cause) {
      if (isDupEntry(cause)) {
        const firstId = inserts[0]?.eventId ?? 'unknown';
        return err(outboxAppendDuplicateEventId(firstId));
      }
      process.stderr.write(`[outbox-repo:append] ${String(cause)}\n`);
      return err(outboxAppendUnavailable());
    }
  };

  const findPendingForUpdate = async (
    consumerId: string,
    limit: number,
  ): Promise<Result<readonly OutboxRow[], OutboxQueryError>> => {
    return safe('findPendingForUpdate', async () => {
      const rows = await db
        .select()
        .from(schema.ctrOutbox)
        .where(pendingForConsumer(consumerId))
        .orderBy(asc(schema.ctrOutbox.occurredAt))
        .limit(limit)
        .for('update', { skipLocked: true });
      return rows as readonly OutboxRow[];
    });
  };

  const withPendingBatch = async <R>(
    consumerId: string,
    limit: number,
    handler: (rows: readonly OutboxRow[], ops: OutboxBatchOps) => Promise<R>,
  ): Promise<Result<R, OutboxQueryError>> => {
    try {
      const result = await db.transaction(async (tx) => {
        const claimed = (await tx
          .select()
          .from(schema.ctrOutbox)
          .where(pendingForConsumer(consumerId))
          .orderBy(asc(schema.ctrOutbox.occurredAt))
          .limit(limit)
          .for('update', { skipLocked: true })) as readonly OutboxRow[];

        const claimedIds = claimed.map((r) => r.eventId);
        const progresses =
          claimedIds.length === 0
            ? []
            : await tx
                .select()
                .from(eventosProcessados)
                .where(
                  and(
                    eq(eventosProcessados.consumerId, consumerId),
                    inArray(eventosProcessados.eventId, claimedIds),
                  ),
                );
        const progressByEvent = new Map(progresses.map((p) => [p.eventId, p]));
        const rows: readonly OutboxRow[] = claimed.map((r) => ({
          ...r,
          attempts: claimedAttempts(progressByEvent.get(r.eventId)),
        }));

        const ops: OutboxBatchOps = {
          markProcessed: async (eventId, now) =>
            safe('withPendingBatch:markProcessed', async () => {
              await tx
                .insert(eventosProcessados)
                .values({ consumerId, eventId, processedAt: now, attempts: 0 })
                .onDuplicateKeyUpdate({ set: { processedAt: now } });
            }),
          markFailed: async (eventId, { errorTag, attempt }) =>
            safe('withPendingBatch:markFailed', async () => {
              await tx
                .insert(eventosProcessados)
                .values({ consumerId, eventId, attempts: attempt, lastError: errorTag })
                .onDuplicateKeyUpdate({ set: { attempts: attempt, lastError: errorTag } });
            }),
          moveToDeadLetter: async (eventId, now, errorMessage) =>
            safe('withPendingBatch:moveToDeadLetter', async () => {
              const target = rows.find((r) => r.eventId === eventId);
              if (target === undefined) return;
              await tx
                .insert(schema.ctrOutboxDeadLetter)
                .values({
                  consumerId,
                  eventId: target.eventId,
                  aggregateId: target.aggregateId,
                  aggregateType: target.aggregateType,
                  eventType: target.eventType,
                  schemaVersion: target.schemaVersion,
                  occurredAt: target.occurredAt,
                  enqueuedAt: target.enqueuedAt,
                  failedAt: now,
                  attempts: target.attempts,
                  lastError: errorMessage,
                  payload: target.payload,
                })
                .onDuplicateKeyUpdate({ set: { failedAt: now, lastError: errorMessage } });
              await tx
                .insert(eventosProcessados)
                .values({
                  consumerId,
                  eventId,
                  attempts: target.attempts,
                  lastError: errorMessage,
                  deadLetteredAt: now,
                })
                .onDuplicateKeyUpdate({ set: { deadLetteredAt: now, lastError: errorMessage } });
            }),
        };

        return handler(rows, ops);
      }, CLAIM_ISOLATION);
      return ok(result);
    } catch (cause) {
      process.stderr.write(`[outbox-repo:withPendingBatch] ${String(cause)}\n`);
      return err(outboxQueryUnavailable(String(cause)));
    }
  };

  const markProcessed = async (
    consumerId: string,
    eventId: string,
    now: Date,
  ): Promise<Result<void, OutboxQueryError>> => {
    return safe('markProcessed', async () => {
      await db
        .insert(eventosProcessados)
        .values({ consumerId, eventId, processedAt: now, attempts: 0 })
        .onDuplicateKeyUpdate({ set: { processedAt: now } });
    });
  };

  const markFailed = async (
    consumerId: string,
    eventId: string,
    { errorTag, attempt }: OutboxFailure,
  ): Promise<Result<void, OutboxQueryError>> => {
    return safe('markFailed', async () => {
      await db
        .insert(eventosProcessados)
        .values({ consumerId, eventId, attempts: attempt, lastError: errorTag })
        .onDuplicateKeyUpdate({ set: { attempts: attempt, lastError: errorTag } });
    });
  };

  const moveToDeadLetterFinal = async (
    consumerId: string,
    eventId: string,
    now: Date,
    errorMessage: string,
  ): Promise<Result<void, OutboxQueryError>> => {
    try {
      const txResult: [OutboxQueryError | null] = [null];

      await db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(schema.ctrOutbox)
          .where(eq(schema.ctrOutbox.eventId, eventId))
          .for('update');

        const row = rows[0];
        if (row === undefined) {
          txResult[0] = outboxEventNotFound(eventId);
          return;
        }

        const progress = await tx
          .select()
          .from(eventosProcessados)
          .where(
            and(
              eq(eventosProcessados.consumerId, consumerId),
              eq(eventosProcessados.eventId, eventId),
            ),
          );

        await tx
          .insert(schema.ctrOutboxDeadLetter)
          .values({
            consumerId,
            eventId: row.eventId,
            aggregateId: row.aggregateId,
            aggregateType: row.aggregateType,
            eventType: row.eventType,
            schemaVersion: row.schemaVersion,
            occurredAt: row.occurredAt,
            enqueuedAt: row.enqueuedAt,
            failedAt: now,
            attempts: claimedAttempts(progress[0]),
            lastError: errorMessage,
            payload: row.payload,
          })
          .onDuplicateKeyUpdate({ set: { failedAt: now, lastError: errorMessage } });

        await tx
          .insert(eventosProcessados)
          .values({
            consumerId,
            eventId,
            attempts: claimedAttempts(progress[0]),
            lastError: errorMessage,
            deadLetteredAt: now,
          })
          .onDuplicateKeyUpdate({ set: { deadLetteredAt: now, lastError: errorMessage } });
      });

      const logicError = txResult[0];
      if (logicError !== null) {
        return err(logicError);
      }
      return ok(undefined);
    } catch (cause) {
      process.stderr.write(`[outbox-repo:moveToDeadLetter] ${String(cause)}\n`);
      return err(outboxQueryUnavailable(String(cause)));
    }
  };

  const testHelpers = {
    all: (): readonly OutboxRow[] => appendedRows as readonly OutboxRow[],
    pending: (): readonly OutboxRow[] =>
      appendedRows.filter((r) => r.processedAt === null) as readonly OutboxRow[],
    markProcessed: (targetEventId: string): void => {
      const row = appendedRows.find((r) => r.eventId === targetEventId);
      if (row !== undefined) {
        (row as { processedAt: Date | null }).processedAt = new Date();
      }
    },
  };

  return {
    append,
    withPendingBatch,
    findPendingForUpdate,
    markProcessed,
    markFailed,
    moveToDeadLetter: moveToDeadLetterFinal,
    testHelpers,
  };
};
