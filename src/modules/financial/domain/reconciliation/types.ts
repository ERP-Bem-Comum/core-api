import type { PayableId } from '../shared/payable-id.ts';
import type { StatementTransactionId } from '../statement/statement-transaction-id.ts';
import type { DocumentStatus } from '../document/types.ts';
import type { ReconciliationId } from './reconciliation-id.ts';
import type { ManualEntryId } from './manual-entry-id.ts';
import type { ReconciliationEvent } from './events.ts';

export type ReconciliationType = 'Individual' | 'Multiple' | 'Partial' | 'ManualEntry';
export type ReconciliationStatus = 'Active' | 'Undone';
export type DifferenceTreatment = 'Interest' | 'Penalty' | 'Discount' | 'Fee' | 'Partial';

export type ManualEntryType =
  | 'Payment'
  | 'Receipt'
  | 'Transfer'
  | 'FeePenaltyInterest'
  | 'Investment'
  | 'Redemption';

export type ManualEntry = Readonly<{
  id: ManualEntryId;
  type: ManualEntryType;
  valueCents: number;
  supplierRef: string | null;
  budgetPlanRef: string | null;
  subcategoryRef: string | null;
  categoryRef: string | null;
  costCenterRef: string | null;
  programRef: string | null;
  description: string | null;
  destinationAccountRef: string | null;
  productLabel: string | null;
  documentNumber: string | null;
  documentType: string | null;
  issueDate: Date | null;
  documentValueCents: number | null;
}>;

export type PayableSnapshot = Readonly<{
  id: PayableId;
  status: DocumentStatus;
  valueCents: number;
}>;

export type ReconciliationItem = Readonly<{
  payableId: PayableId;
  reconciledValueCents: number;
}>;

export type Difference = Readonly<{
  valueCents: number;
  treatment: DifferenceTreatment;
  categoryRef?: string;
  costCenterRef?: string;
  note?: string;
}>;

export type ReconciliationAudit = Readonly<{
  reconciledAt: Date;
  reconciledBy: string;
  undoneAt: Date | null;
  undoneBy: string | null;
  undoReason: string | null;
}>;

export type Reconciliation = Readonly<{
  id: ReconciliationId;
  transactionId: StatementTransactionId;
  type: ReconciliationType;
  status: ReconciliationStatus;
  items: readonly ReconciliationItem[];
  difference: Difference | null;
  manualEntry: ManualEntry | null;
  audit: ReconciliationAudit;
}>;

export type ReconciliationAllocation = Readonly<{
  payableId: PayableId;
  reconciledValueCents: number;
}>;

export type ConfirmInput = Readonly<{
  reconciliationId: ReconciliationId;
  transactionId: StatementTransactionId;
  transactionValueCents: number;
  payables: readonly PayableSnapshot[];
  difference?: Difference;
  allocations?: readonly ReconciliationAllocation[];
  reconciledBy: string;
  occurredAt: Date;
}>;

export type ConfirmOutput = Readonly<{
  reconciliation: Reconciliation;
  events: readonly ReconciliationEvent[];
}>;

export type UndoInput = Readonly<{
  undoneBy: string;
  occurredAt: Date;
  reason?: string;
}>;

export type UndoOutput = Readonly<{
  reconciliation: Reconciliation;
  events: readonly ReconciliationEvent[];
}>;
