import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { immutable } from '#src/shared/primitives/immutable.ts';
import type { Payable, Payables } from '#src/modules/financial/domain/payable/types.ts';
import type {
  PayableRepository,
  PayableRepositoryError,
  MarkPaidInput,
  RescheduleInput,
  UndoPaidInput,
} from '#src/modules/financial/domain/payable/repository.ts';
import type { FinancialTimelineEntry } from '#src/modules/financial/domain/timeline/types.ts';
import type { DocumentEvent } from '#src/modules/financial/domain/document/events.ts';
import { MANUALLY_PAYABLE_STATUSES } from '#src/modules/financial/domain/document/document.ts';
import type { FinancialOutbox } from '#src/modules/financial/application/ports/outbox.ts';
import { createInMemoryOutbox } from '#src/modules/financial/adapters/outbox/outbox.in-memory.ts';
import type { DocumentStore, StoreEntry } from './document-repository.in-memory.ts';
import type { TimelineStore } from './timeline-repository.in-memory.ts';

/** Localiza o título e o documento que o contém. `null` quando nenhum documento o guarda. */
const locate = (
  store: DocumentStore,
  payableId: string,
): { documentId: string; entry: StoreEntry; payables: Payables; target: Payable } | null => {
  for (const [documentId, entry] of store) {
    const { payables } = entry.aggregate;
    if (payables === null) continue;
    const target = [payables.parent, ...payables.children].find((p) => String(p.id) === payableId);
    if (target !== undefined) return { documentId, entry, payables, target };
  }
  return null;
};

export const createInMemoryPayableRepository = (
  store: DocumentStore,
  timelineStore?: TimelineStore,
  outbox: FinancialOutbox = createInMemoryOutbox().port,
): PayableRepository => {
  const writeOne = async (
    args: Readonly<{
      payableId: string;
      conflictError: Exclude<PayableRepositoryError, 'payable-repository-failure'>;
      holds: (target: Payable) => boolean;
      apply: (target: Payable) => Payable;
      timelineEntries: readonly FinancialTimelineEntry[];
      events: readonly DocumentEvent[];
    }>,
  ): Promise<Result<void, PayableRepositoryError>> => {
    const { payableId, conflictError, holds, apply, timelineEntries, events } = args;
    const found = locate(store, payableId);

    if (found === null) return err(conflictError);
    if (!holds(found.target)) return err(conflictError);

    const mutate = (p: Payable): Payable => (String(p.id) === payableId ? apply(p) : p);

    if (events.length > 0) {
      const appended = await outbox.append(events);
      if (!appended.ok) return err('payable-repository-failure');
    }

    store.set(found.documentId, {
      version: found.entry.version,
      aggregate: {
        document: found.entry.aggregate.document,
        payables: immutable<Payables>({
          parent: mutate(found.payables.parent),
          children: found.payables.children.map(mutate),
        }),
      },
    });

    if (timelineStore !== undefined && timelineEntries.length > 0) {
      for (const entry of timelineEntries) {
        const key = entry.documentId as unknown as string;
        timelineStore.getOrInsert(key, []).push(entry);
      }
    }

    return ok(undefined);
  };

  return immutable<PayableRepository>({
    markPaid: async (input: MarkPaidInput): Promise<Result<void, PayableRepositoryError>> =>
      writeOne({
        payableId: String(input.payableId),
        conflictError: 'payable-payment-conflict',
        holds: (target) => MANUALLY_PAYABLE_STATUSES.includes(target.status),
        apply: (p) => immutable<Payable>({ ...p, status: 'Paid', paidAt: input.paidAt }),
        timelineEntries: input.timelineEntries,
        events: input.events,
      }),

    reschedule: async (input: RescheduleInput): Promise<Result<void, PayableRepositoryError>> =>
      writeOne({
        payableId: String(input.payableId),
        conflictError: 'payable-reschedule-conflict',
        holds: (target) => target.dueDate.getTime() === input.expectedDueDate.getTime(),
        apply: (p) => immutable<Payable>({ ...p, dueDate: input.dueDate }),
        timelineEntries: input.timelineEntries,
        events: input.events,
      }),

    undoPaid: async (input: UndoPaidInput): Promise<Result<void, PayableRepositoryError>> =>
      writeOne({
        payableId: String(input.payableId),
        conflictError: 'payable-payment-undo-conflict',
        holds: (target) => target.status === 'Paid',
        apply: (p) => immutable<Payable>({ ...p, status: input.restoreTo, paidAt: null }),
        timelineEntries: input.timelineEntries,
        events: input.events,
      }),
  });
};
