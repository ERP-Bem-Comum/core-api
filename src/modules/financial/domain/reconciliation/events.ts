import type { PayableId } from '../shared/payable-id.ts';
import type { StatementTransactionId } from '../statement/statement-transaction-id.ts';
import type { ReconciliationId } from './reconciliation-id.ts';
import type { ManualEntryId } from './manual-entry-id.ts';
import type { ManualEntryType } from './types.ts';

export type PayableReconciled = Readonly<{
  type: 'PayableReconciled';
  payableId: PayableId;
  reconciliationId: ReconciliationId;
  transactionId: StatementTransactionId;
  reconciledValueCents: number;
  occurredAt: Date;
}>;

export type ReconciliationUndone = Readonly<{
  type: 'ReconciliationUndone';
  reconciliationId: ReconciliationId;
  transactionId: StatementTransactionId;
  payableIds: readonly PayableId[];
  occurredAt: Date;
}>;

export type ManualEntryRecorded = Readonly<{
  type: 'ManualEntryRecorded';
  reconciliationId: ReconciliationId;
  transactionId: StatementTransactionId;
  manualEntryId: ManualEntryId;
  manualEntryType: ManualEntryType;
  valueCents: number;
  occurredAt: Date;
}>;

export type ReconciliationEvent = PayableReconciled | ReconciliationUndone | ManualEntryRecorded;
