import { and, eq, inArray } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type {
  PayableRepository,
  PayableRepositoryError,
  MarkPaidInput,
  RescheduleInput,
  UndoPaidInput,
} from '../../../domain/payable/repository.ts';
import type { FinancialTimelineEntry } from '../../../domain/timeline/types.ts';
import type { DocumentEvent } from '../../../domain/document/events.ts';
import { MANUALLY_PAYABLE_STATUSES } from '../../../domain/document/document.ts';
import type { FinancialMysqlHandle } from '../drivers/mysql-driver.ts';
import { mapEntryToRows } from '../mappers/timeline.mapper.ts';
import { appendFinOutboxInTx } from './fin-outbox-helpers.ts';
import { describeDriverError } from '../../../../../shared/persistence/driver-error.ts';
import { withDeadlockRetry } from '../../../../../shared/persistence/retry-on-deadlock.ts';

/** Os desfechos de CAS, derivados do port: o que sobra do erro de repositório quando se tira a infra. */
type CasConflictError = Exclude<PayableRepositoryError, 'payable-repository-failure'>;

const CAS_CONFLICT_SYMBOL = Symbol('payable-cas-conflict');

type CasConflictSentinel = Error & Readonly<{ [CAS_CONFLICT_SYMBOL]: CasConflictError }>;

const makeCasConflict = (error: CasConflictError, payableId: string): CasConflictSentinel => {
  const e = new Error(`${error}:${payableId}`) as CasConflictSentinel;
  (e as unknown as Record<symbol, CasConflictError>)[CAS_CONFLICT_SYMBOL] = error;
  return e;
};

/** O slug do conflito, ou `null` se a causa não for uma sentinela nossa (aí é falha de infra). */
const readCasConflict = (cause: unknown): CasConflictError | null => {
  if (!(cause instanceof Error)) return null;
  const slug = (cause as unknown as Record<symbol, unknown>)[CAS_CONFLICT_SYMBOL];
  return slug === 'payable-payment-conflict' ||
    slug === 'payable-reschedule-conflict' ||
    slug === 'payable-payment-undo-conflict'
    ? slug
    : null;
};

export const createDrizzlePayableRepository = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): PayableRepository => {
  const { db, schema } = handle;

  const writeWithCas = async (
    args: Readonly<{
      ctx: string;
      payableId: string;
      conflictError: CasConflictError;
      // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
      applyUpdate: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<number>;
      timelineEntries: readonly FinancialTimelineEntry[];
      events: readonly DocumentEvent[];
    }>,
  ): Promise<Result<void, PayableRepositoryError>> => {
    const { ctx, payableId, conflictError, applyUpdate, timelineEntries, events } = args;
    try {
      await withDeadlockRetry(async () =>
        db.transaction(async (tx) => {
          const affectedRows = await applyUpdate(tx);

          if (affectedRows === 0) {
            throw makeCasConflict(conflictError, payableId);
          }

          if (timelineEntries.length > 0) {
            const mapped = timelineEntries.map(mapEntryToRows);
            await tx.insert(schema.finDocumentTimeline).values(mapped.map((m) => m.entryRow));

            const changeRows = mapped.flatMap((m) => [...m.changeRows]);
            if (changeRows.length > 0) {
              await tx.insert(schema.finTimelineFieldChanges).values(changeRows);
            }
          }

          await appendFinOutboxInTx(tx, events);
        }),
      );

      return ok(undefined);
    } catch (cause) {
      const conflict = readCasConflict(cause);
      if (conflict !== null) return err(conflict);
      process.stderr.write(`[payable-repo:${ctx}] ${describeDriverError(cause)}\n`);
      return err('payable-repository-failure');
    }
  };

  const rowsAffected = (result: unknown): number =>
    (result as [{ affectedRows: number }])[0].affectedRows;

  const markPaid = async (input: MarkPaidInput): Promise<Result<void, PayableRepositoryError>> => {
    const payableId = input.payableId as unknown as string;

    return writeWithCas({
      ctx: 'markPaid',
      payableId,
      conflictError: 'payable-payment-conflict',
      applyUpdate: async (tx) =>
        rowsAffected(
          await tx
            .update(schema.finPayables)
            .set({ status: 'Paid', paidAt: input.paidAt })
            .where(
              and(
                eq(schema.finPayables.id, payableId),
                inArray(schema.finPayables.status, [...MANUALLY_PAYABLE_STATUSES]),
              ),
            ),
        ),
      timelineEntries: input.timelineEntries,
      events: input.events,
    });
  };

  const reschedule = async (
    input: RescheduleInput,
  ): Promise<Result<void, PayableRepositoryError>> => {
    const payableId = input.payableId as unknown as string;

    return writeWithCas({
      ctx: 'reschedule',
      payableId,
      conflictError: 'payable-reschedule-conflict',
      applyUpdate: async (tx) =>
        rowsAffected(
          await tx
            .update(schema.finPayables)
            .set({ dueDate: input.dueDate })
            .where(
              and(
                eq(schema.finPayables.id, payableId),
                eq(schema.finPayables.dueDate, input.expectedDueDate),
              ),
            ),
        ),
      timelineEntries: input.timelineEntries,
      events: input.events,
    });
  };

  const undoPaid = async (input: UndoPaidInput): Promise<Result<void, PayableRepositoryError>> => {
    const payableId = input.payableId as unknown as string;

    return writeWithCas({
      ctx: 'undoPaid',
      payableId,
      conflictError: 'payable-payment-undo-conflict',
      applyUpdate: async (tx) =>
        rowsAffected(
          await tx
            .update(schema.finPayables)
            .set({ status: input.restoreTo, paidAt: null })
            .where(
              and(eq(schema.finPayables.id, payableId), eq(schema.finPayables.status, 'Paid')),
            ),
        ),
      timelineEntries: input.timelineEntries,
      events: input.events,
    });
  };

  return { markPaid, reschedule, undoPaid };
};
