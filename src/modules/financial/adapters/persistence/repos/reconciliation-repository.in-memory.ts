import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { Reconciliation } from '#src/modules/financial/domain/reconciliation/types.ts';
import { deriveReconciledStatus } from '#src/modules/financial/domain/payable/reconciled-status.ts';
import type { ReconciliationId } from '#src/modules/financial/domain/reconciliation/reconciliation-id.ts';
import type { ReconciliationEvent } from '#src/modules/financial/domain/reconciliation/events.ts';
import type { StatementTransactionId } from '#src/modules/financial/domain/statement/statement-transaction-id.ts';
import type { ExpectedCounterpart } from '#src/modules/financial/domain/expected-counterpart/types.ts';
import type {
  ActiveReconciliationItem,
  ReconciliationReclassification,
  ReconciliationRepository,
  ReconciliationRepositoryError,
} from '#src/modules/financial/application/ports/reconciliation-repository.ts';
import type { DocumentStore } from './document-repository.in-memory.ts';
import type { TimelineStore } from './timeline-repository.in-memory.ts';
import type {
  FinancialOutbox,
  FinancialAppendableEvent,
} from '#src/modules/financial/application/ports/outbox.ts';
import { createInMemoryOutbox } from '#src/modules/financial/adapters/outbox/outbox.in-memory.ts';
import type { BankStatementStore } from './bank-statement-repository.in-memory.ts';
import type { PayableStore } from './payable-reconciliation-view.in-memory.ts';
import type { FinancialTimelineEntry } from '#src/modules/financial/domain/timeline/types.ts';
import type { DocumentId } from '#src/modules/financial/domain/shared/document-id.ts';
import type { PayableId } from '#src/modules/financial/domain/shared/payable-id.ts';
import { projectReconciliationStatus } from '#src/modules/financial/domain/timeline/projection.ts';
import * as UserRef from '#src/shared/kernel/user-ref.ts';
import { newUuid } from '#src/shared/utils/id.ts';

export type ReconciliationStore = Map<string, Reconciliation>;

export type InMemoryReconciliationStores = Readonly<{
  reconciliations?: ReconciliationStore;
  payables: PayableStore;
  statements: BankStatementStore;
  expectedCounterparts?: Map<string, ExpectedCounterpart>;
  documents?: DocumentStore;
  timeline?: TimelineStore;
}>;

const flipTransaction = (
  statements: BankStatementStore,
  transactionId: string,
  from: 'Pending' | 'Reconciled',
  to: 'Pending' | 'Reconciled',
): boolean => {
  for (const [sid, statement] of statements) {
    const idx = statement.transactions.findIndex((t) => String(t.id) === transactionId);
    if (idx < 0) continue;
    const tx = statement.transactions[idx];
    if (tx?.reconciliationStatus !== from) return false;
    const transactions = statement.transactions.map((t, i) =>
      i === idx ? { ...t, reconciliationStatus: to } : t,
    );
    statements.set(sid, { ...statement, transactions });
    return true;
  }
  return false;
};

const sumActiveReconciledFor = (
  reconciliations: ReconciliationStore,
  payableId: string,
): number => {
  let sum = 0;
  for (const rec of reconciliations.values()) {
    if (rec.status !== 'Active') continue;
    for (const item of rec.items) {
      if (String(item.payableId) === payableId) sum += item.reconciledValueCents;
    }
  }
  return sum;
};

const actorOf = (raw: string | null): UserRef.UserRef | null => {
  if (raw === null) return null;
  const r = UserRef.rehydrate(raw);
  return r.ok ? r.value : null;
};

export const createInMemoryReconciliationRepository = (
  stores: InMemoryReconciliationStores,
  outbox: FinancialOutbox = createInMemoryOutbox().port,
): ReconciliationRepository => {
  const reconciliations = stores.reconciliations ?? new Map<string, Reconciliation>();
  const { payables, statements } = stores;
  const expectedCounterparts =
    stores.expectedCounterparts ?? new Map<string, ExpectedCounterpart>();
  const { documents, timeline } = stores;

  const appendTrail = (entries: readonly FinancialTimelineEntry[]): void => {
    if (timeline === undefined) return;
    for (const e of entries) {
      const key = String(e.documentId);
      timeline.set(key, [...(timeline.get(key) ?? []), e]);
    }
  };

  const applyReclassifications = (
    reclassifications: readonly ReconciliationReclassification[] | undefined,
  ): Result<void, ReconciliationRepositoryError> => {
    if (reclassifications === undefined || reclassifications.length === 0) return ok(undefined);
    if (documents === undefined) return err('reconciliation-repository-failure');

    for (const r of reclassifications) {
      const entry = documents.get(r.documentId);
      if (entry === undefined) return err('reconciliation-repository-failure');
      if (entry.version !== r.expectedVersion) return err('document-version-conflict');
      documents.set(r.documentId, {
        ...entry,
        version: r.expectedVersion + 1,
        aggregate: {
          ...entry.aggregate,
          document: {
            ...entry.aggregate.document,
            programRef: r.programRef,
            budgetPlanRef: r.budgetPlanRef,
            costCenterRef: r.costCenterRef,
            categoryRef: r.categoryRef,
            subcategoryRef: r.subcategoryRef,
          },
        },
      } as typeof entry);

      if (timeline !== undefined) {
        for (const e of r.timeline) {
          const key = String(e.documentId);
          timeline.set(key, [...(timeline.get(key) ?? []), e]);
        }
      }
    }
    return ok(undefined);
  };

  const appendOrFail = async (
    events: readonly FinancialAppendableEvent[] | undefined,
  ): Promise<Result<void, ReconciliationRepositoryError>> => {
    if (events === undefined || events.length === 0) return ok(undefined);
    const appended = await outbox.append(events);
    return appended.ok ? ok(undefined) : err('reconciliation-repository-failure');
  };

  return {
    confirm: async (
      reconciliation: Reconciliation,
      transactionId: StatementTransactionId,
      events?: readonly ReconciliationEvent[],
      reclassifications?: readonly ReconciliationReclassification[],
    ): Promise<Result<void, ReconciliationRepositoryError>> => {
      for (const item of reconciliation.items) {
        const rec = payables.get(String(item.payableId));
        if (rec?.status !== 'Paid') {
          return err('reconciliation-repository-failure');
        }
      }
      const published = await appendOrFail(events);
      if (!published.ok) return published;
      const reclassPublished = await appendOrFail(
        (reclassifications ?? []).flatMap((r) => [...r.events]),
      );
      if (!reclassPublished.ok) return reclassPublished;
      const reclassified = applyReclassifications(reclassifications);
      if (!reclassified.ok) return reclassified;
      if (!flipTransaction(statements, String(transactionId), 'Pending', 'Reconciled')) {
        return err('reconciliation-repository-failure');
      }
      reconciliations.set(String(reconciliation.id), reconciliation);
      const eventId = newUuid();
      const trail: FinancialTimelineEntry[] = [];
      for (const item of reconciliation.items) {
        const rec = payables.get(String(item.payableId));
        if (rec === undefined) continue;
        const reconciledSum = sumActiveReconciledFor(reconciliations, String(item.payableId));
        const nextStatus = deriveReconciledStatus(rec.valueCents, reconciledSum);
        payables.set(String(item.payableId), { ...rec, status: nextStatus });
        trail.push(
          projectReconciliationStatus({
            eventType: 'PayableReconciled',
            eventId,
            documentId: rec.documentId as unknown as DocumentId,
            payableId: item.payableId as unknown as PayableId,
            statusBefore: rec.status,
            statusAfter: nextStatus,
            actor: actorOf(reconciliation.audit.reconciledBy),
            reason: null,
            occurredAt: reconciliation.audit.reconciledAt,
          }),
        );
      }
      appendTrail(trail);
      return ok(undefined);
    },

    confirmManualEntry: async (
      reconciliation: Reconciliation,
      transactionId: StatementTransactionId,
      events?: readonly ReconciliationEvent[],
    ): Promise<Result<void, ReconciliationRepositoryError>> => {
      const published = await appendOrFail(events);
      if (!published.ok) return published;
      if (!flipTransaction(statements, String(transactionId), 'Pending', 'Reconciled')) {
        return err('reconciliation-repository-failure');
      }
      reconciliations.set(String(reconciliation.id), reconciliation);
      return ok(undefined);
    },

    confirmCounterpartMatch: async (
      reconciliation: Reconciliation,
      counterpart: ExpectedCounterpart,
      transactionId: StatementTransactionId,
      events?: readonly FinancialAppendableEvent[],
    ): Promise<Result<void, ReconciliationRepositoryError>> => {
      const published = await appendOrFail(events);
      if (!published.ok) return published;
      if (!flipTransaction(statements, String(transactionId), 'Pending', 'Reconciled')) {
        return err('reconciliation-repository-failure');
      }
      reconciliations.set(String(reconciliation.id), reconciliation);
      expectedCounterparts.set(String(counterpart.id), counterpart);
      return ok(undefined);
    },

    findById: async (
      id: ReconciliationId,
    ): Promise<Result<Reconciliation | null, ReconciliationRepositoryError>> =>
      Promise.resolve(ok(reconciliations.get(String(id)) ?? null)),

    findActiveByTransaction: async (
      transactionId: StatementTransactionId,
    ): Promise<Result<Reconciliation | null, ReconciliationRepositoryError>> => {
      for (const rec of reconciliations.values()) {
        if (rec.status === 'Active' && String(rec.transactionId) === String(transactionId)) {
          return Promise.resolve(ok(rec));
        }
      }
      return Promise.resolve(ok(null));
    },

    findActiveItemsByTransactions: async (
      transactionIds: readonly string[],
    ): Promise<Result<readonly ActiveReconciliationItem[], ReconciliationRepositoryError>> => {
      const wanted = new Set(transactionIds);
      const items = [...reconciliations.values()]
        .filter((rec) => rec.status === 'Active' && wanted.has(String(rec.transactionId)))
        .flatMap((rec) =>
          rec.items.map((item) => ({
            transactionId: String(rec.transactionId),
            reconciliationId: String(rec.id),
            payableId: String(item.payableId),
            reconciledValueCents: item.reconciledValueCents,
          })),
        );
      return Promise.resolve(ok(items));
    },

    undo: async (
      reconciliation: Reconciliation,
      events?: readonly ReconciliationEvent[],
    ): Promise<Result<void, ReconciliationRepositoryError>> => {
      const published = await appendOrFail(events);
      if (!published.ok) return published;
      reconciliations.set(String(reconciliation.id), reconciliation);
      const eventId = newUuid();
      const trail: FinancialTimelineEntry[] = [];
      for (const item of reconciliation.items) {
        const rec = payables.get(String(item.payableId));
        if (rec === undefined) continue;
        if (rec.status !== 'Reconciled' && rec.status !== 'PartiallyReconciled') continue;
        const reconciledSum = sumActiveReconciledFor(reconciliations, String(item.payableId));
        const nextStatus =
          reconciledSum <= 0 ? 'Paid' : deriveReconciledStatus(rec.valueCents, reconciledSum);
        payables.set(String(item.payableId), { ...rec, status: nextStatus });
        trail.push(
          projectReconciliationStatus({
            eventType: 'ReconciliationUndone',
            eventId,
            documentId: rec.documentId as unknown as DocumentId,
            payableId: item.payableId as unknown as PayableId,
            statusBefore: rec.status,
            statusAfter: nextStatus,
            actor: actorOf(reconciliation.audit.undoneBy),
            reason: reconciliation.audit.undoReason,
            occurredAt: reconciliation.audit.undoneAt ?? new Date(),
          }),
        );
      }
      appendTrail(trail);
      flipTransaction(statements, String(reconciliation.transactionId), 'Reconciled', 'Pending');
      return ok(undefined);
    },

    undoCounterpartOrigin: async (
      origin: Reconciliation,
      counterpart: ExpectedCounterpart,
      matchedLeg: Reconciliation | null,
      events?: readonly FinancialAppendableEvent[],
    ): Promise<Result<void, ReconciliationRepositoryError>> => {
      const published = await appendOrFail(events);
      if (!published.ok) return published;
      reconciliations.set(String(origin.id), origin);
      flipTransaction(statements, String(origin.transactionId), 'Reconciled', 'Pending');
      expectedCounterparts.set(String(counterpart.id), counterpart);
      if (matchedLeg !== null) {
        reconciliations.set(String(matchedLeg.id), matchedLeg);
        flipTransaction(statements, String(matchedLeg.transactionId), 'Reconciled', 'Pending');
      }
      return ok(undefined);
    },

    undoCounterpartDestination: async (
      undone: Reconciliation,
      reopened: ExpectedCounterpart,
      events?: readonly FinancialAppendableEvent[],
    ): Promise<Result<void, ReconciliationRepositoryError>> => {
      const published = await appendOrFail(events);
      if (!published.ok) return published;
      reconciliations.set(String(undone.id), undone);
      flipTransaction(statements, String(undone.transactionId), 'Reconciled', 'Pending');
      expectedCounterparts.set(String(reopened.id), reopened);
      return ok(undefined);
    },
  };
};
