import {
  asc,
  eq,
  and,
  or,
  notExists,
  inArray,
  sql,
  isNull,
  isNotNull,
  type SQL,
} from 'drizzle-orm';
import process from 'node:process';

import { eventosProcessados } from '#src/shared/persistence/schemas/eventos-processados.ts';
import { CLAIM_ISOLATION, claimedAttempts } from '#src/shared/outbox/claim.ts';
import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import {
  type WorkerOutboxOps,
  type OutboxRow,
  type OutboxBatchOps,
  type OutboxQueryError,
  type OutboxFailure,
  outboxQueryUnavailable,
  outboxEventNotFound,
} from '#src/shared/outbox/index.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finOutbox, finOutboxDeadLetter } from '../schemas/mysql.ts';

const safe = async <T>(ctx: string, op: () => Promise<T>): Promise<Result<T, OutboxQueryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[fin-outbox-reader:${ctx}] ${String(cause)}\n`);
    return err(outboxQueryUnavailable(String(cause)));
  }
};

export const createDrizzleFinancialOutboxReader = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): WorkerOutboxOps => {
  const { db } = handle;

  const pendingForConsumer = (consumerId: string): SQL | undefined =>
    and(
      isNull(finOutbox.processedAt),
      notExists(
        db
          .select({ one: sql`1` })
          .from(eventosProcessados)
          .where(
            and(
              eq(eventosProcessados.consumerId, consumerId),
              eq(eventosProcessados.eventId, finOutbox.eventId),
              or(
                isNotNull(eventosProcessados.processedAt),
                isNotNull(eventosProcessados.deadLetteredAt),
              ),
            ),
          ),
      ),
    );

  const findPendingForUpdate = async (
    consumerId: string,
    limit: number,
  ): Promise<Result<readonly OutboxRow[], OutboxQueryError>> =>
    safe('findPendingForUpdate', async () => {
      const rows = await db
        .select()
        .from(finOutbox)
        .where(pendingForConsumer(consumerId))
        .orderBy(asc(finOutbox.occurredAt))
        .limit(limit)
        .for('update', { skipLocked: true });
      return rows as readonly OutboxRow[];
    });

  const markProcessed = async (
    consumerId: string,
    eventId: string,
    now: Date,
  ): Promise<Result<void, OutboxQueryError>> =>
    safe('markProcessed', async () => {
      await db
        .insert(eventosProcessados)
        .values({ consumerId, eventId, processedAt: now, attempts: 0 })
        .onDuplicateKeyUpdate({ set: { processedAt: now } });
    });

  const markFailed = async (
    consumerId: string,
    eventId: string,
    { errorTag, attempt }: OutboxFailure,
  ): Promise<Result<void, OutboxQueryError>> =>
    safe('markFailed', async () => {
      await db
        .insert(eventosProcessados)
        .values({ consumerId, eventId, attempts: attempt, lastError: errorTag })
        .onDuplicateKeyUpdate({ set: { attempts: attempt, lastError: errorTag } });
    });

  const moveToDeadLetter = async (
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
          .from(finOutbox)
          .where(eq(finOutbox.eventId, eventId))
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
          .insert(finOutboxDeadLetter)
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
      if (logicError !== null) return err(logicError);
      return ok(undefined);
    } catch (cause) {
      process.stderr.write(`[fin-outbox-reader:moveToDeadLetter] ${String(cause)}\n`);
      return err(outboxQueryUnavailable(String(cause)));
    }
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
          .from(finOutbox)
          .where(pendingForConsumer(consumerId))
          .orderBy(asc(finOutbox.occurredAt))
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
          markProcessed: async (id, at) =>
            safe('withPendingBatch:markProcessed', async () => {
              await tx
                .insert(eventosProcessados)
                .values({ consumerId, eventId: id, processedAt: at, attempts: 0 })
                .onDuplicateKeyUpdate({ set: { processedAt: at } });
            }),
          markFailed: async (id, { errorTag, attempt }) =>
            safe('withPendingBatch:markFailed', async () => {
              await tx
                .insert(eventosProcessados)
                .values({ consumerId, eventId: id, attempts: attempt, lastError: errorTag })
                .onDuplicateKeyUpdate({ set: { attempts: attempt, lastError: errorTag } });
            }),
          moveToDeadLetter: async (id, at, message) =>
            safe('withPendingBatch:moveToDeadLetter', async () => {
              const target = rows.find((r) => r.eventId === id);
              if (target === undefined) return;
              await tx
                .insert(finOutboxDeadLetter)
                .values({
                  consumerId,
                  eventId: target.eventId,
                  aggregateId: target.aggregateId,
                  aggregateType: target.aggregateType,
                  eventType: target.eventType,
                  schemaVersion: target.schemaVersion,
                  occurredAt: target.occurredAt,
                  enqueuedAt: target.enqueuedAt,
                  failedAt: at,
                  attempts: target.attempts,
                  lastError: message,
                  payload: target.payload,
                })
                .onDuplicateKeyUpdate({ set: { failedAt: at, lastError: message } });
              await tx
                .insert(eventosProcessados)
                .values({
                  consumerId,
                  eventId: id,
                  attempts: target.attempts,
                  lastError: message,
                  deadLetteredAt: at,
                })
                .onDuplicateKeyUpdate({ set: { deadLetteredAt: at, lastError: message } });
            }),
        };

        return handler(rows, ops);
      }, CLAIM_ISOLATION);
      return ok(result);
    } catch (cause) {
      process.stderr.write(`[fin-outbox-reader:withPendingBatch] ${String(cause)}\n`);
      return err(outboxQueryUnavailable(String(cause)));
    }
  };

  return { withPendingBatch, findPendingForUpdate, markProcessed, markFailed, moveToDeadLetter };
};
