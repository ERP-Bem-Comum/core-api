import type { Result } from '../../../../shared/primitives/result.ts';
import type { Reconciliation } from '../../domain/reconciliation/types.ts';
import type { ReconciliationId } from '../../domain/reconciliation/reconciliation-id.ts';
import type { ReconciliationEvent } from '../../domain/reconciliation/events.ts';
import type { StatementTransactionId } from '../../domain/statement/statement-transaction-id.ts';
import type { ExpectedCounterpart } from '../../domain/expected-counterpart/types.ts';
import type { FinancialTimelineEntry } from '../../domain/timeline/types.ts';
import type { FinancialAppendableEvent } from './outbox.ts';

export type ReconciliationRepositoryError =
  | 'reconciliation-repository-failure'
  | 'document-version-conflict';

export type ReconciliationReclassification = Readonly<{
  documentId: string;
  expectedVersion: number;
  programRef: string | null;
  budgetPlanRef: string | null;
  costCenterRef: string | null;
  categoryRef: string | null;
  subcategoryRef: string | null;
  events: readonly FinancialAppendableEvent[];
  timeline: readonly FinancialTimelineEntry[];
}>;

export type ActiveReconciliationItem = Readonly<{
  transactionId: string;
  reconciliationId: string;
  payableId: string;
  reconciledValueCents: number;
}>;

export type ReconciliationRepository = Readonly<{
  confirm: (
    reconciliation: Reconciliation,
    transactionId: StatementTransactionId,
    events?: readonly ReconciliationEvent[],
    reclassifications?: readonly ReconciliationReclassification[],
  ) => Promise<Result<void, ReconciliationRepositoryError>>;
  confirmManualEntry: (
    reconciliation: Reconciliation,
    transactionId: StatementTransactionId,
    events?: readonly ReconciliationEvent[],
  ) => Promise<Result<void, ReconciliationRepositoryError>>;
  confirmCounterpartMatch: (
    reconciliation: Reconciliation,
    counterpart: ExpectedCounterpart,
    transactionId: StatementTransactionId,
    events?: readonly FinancialAppendableEvent[],
  ) => Promise<Result<void, ReconciliationRepositoryError>>;
  findById: (
    id: ReconciliationId,
  ) => Promise<Result<Reconciliation | null, ReconciliationRepositoryError>>;
  findActiveByTransaction: (
    transactionId: StatementTransactionId,
  ) => Promise<Result<Reconciliation | null, ReconciliationRepositoryError>>;
  findActiveItemsByTransactions: (
    transactionIds: readonly string[],
  ) => Promise<Result<readonly ActiveReconciliationItem[], ReconciliationRepositoryError>>;
  undo: (
    reconciliation: Reconciliation,
    events?: readonly ReconciliationEvent[],
  ) => Promise<Result<void, ReconciliationRepositoryError>>;
  undoCounterpartOrigin: (
    origin: Reconciliation,
    counterpart: ExpectedCounterpart,
    matchedLeg: Reconciliation | null,
    events?: readonly FinancialAppendableEvent[],
  ) => Promise<Result<void, ReconciliationRepositoryError>>;
  undoCounterpartDestination: (
    undone: Reconciliation,
    reopened: ExpectedCounterpart,
    events?: readonly FinancialAppendableEvent[],
  ) => Promise<Result<void, ReconciliationRepositoryError>>;
}>;
