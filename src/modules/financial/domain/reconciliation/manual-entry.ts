import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';

import * as ManualEntryId from './manual-entry-id.ts';
import type { ReconciliationId } from './reconciliation-id.ts';
import type { StatementTransactionId } from '../statement/statement-transaction-id.ts';
import type { ManualEntryRecorded, ReconciliationEvent } from './events.ts';
import type { ManualEntry, ManualEntryType, Reconciliation } from './types.ts';

export type ManualEntryError =
  | 'manual-entry-value-not-positive'
  | 'manual-entry-classification-required'
  | 'transfer-requires-destination'
  | 'investment-requires-product'
  | 'realloc-forbids-supplier';

export const isCapitalReallocation = (type: ManualEntryType): boolean =>
  type === 'Transfer' || type === 'Investment' || type === 'Redemption';

export type ConfirmManualEntryInput = Readonly<{
  reconciliationId: ReconciliationId;
  transactionId: StatementTransactionId;
  type: ManualEntryType;
  valueCents: number;
  supplierRef?: string;
  budgetPlanRef?: string;
  subcategoryRef?: string;
  categoryRef?: string;
  costCenterRef?: string;
  programRef?: string;
  description?: string;
  destinationAccountRef?: string;
  productLabel?: string;
  documentNumber?: string;
  documentType?: string;
  issueDate?: Date;
  documentValueCents?: number;
  reconciledBy: string;
  occurredAt: Date;
}>;

export type ConfirmManualEntryOutput = Readonly<{
  reconciliation: Reconciliation;
  manualEntry: ManualEntry;
  events: readonly ReconciliationEvent[];
}>;

export const confirmManualEntry = (
  input: ConfirmManualEntryInput,
): Result<ConfirmManualEntryOutput, ManualEntryError> => {
  if (input.valueCents <= 0) return err('manual-entry-value-not-positive');

  if (isCapitalReallocation(input.type) && input.supplierRef !== undefined) {
    return err('realloc-forbids-supplier');
  }
  if (input.type === 'Transfer' && input.destinationAccountRef === undefined) {
    return err('transfer-requires-destination');
  }
  if (
    (input.type === 'Investment' || input.type === 'Redemption') &&
    input.productLabel === undefined
  ) {
    return err('investment-requires-product');
  }

  if (
    !isCapitalReallocation(input.type) &&
    (input.categoryRef === undefined || input.costCenterRef === undefined)
  ) {
    return err('manual-entry-classification-required');
  }

  const manualEntry: ManualEntry = immutable<ManualEntry>({
    id: ManualEntryId.generate(),
    type: input.type,
    valueCents: input.valueCents,
    supplierRef: input.supplierRef ?? null,
    budgetPlanRef: input.budgetPlanRef ?? null,
    subcategoryRef: input.subcategoryRef ?? null,
    categoryRef: input.categoryRef ?? null,
    costCenterRef: input.costCenterRef ?? null,
    programRef: input.programRef ?? null,
    description: input.description ?? null,
    destinationAccountRef: input.destinationAccountRef ?? null,
    productLabel: input.productLabel ?? null,
    documentNumber: input.documentNumber ?? null,
    documentType: input.documentType ?? null,
    issueDate: input.issueDate ?? null,
    documentValueCents: input.documentValueCents ?? input.valueCents,
  });

  const reconciliation: Reconciliation = immutable<Reconciliation>({
    id: input.reconciliationId,
    transactionId: input.transactionId,
    type: 'ManualEntry',
    status: 'Active',
    items: [],
    difference: null,
    manualEntry,
    audit: {
      reconciledAt: input.occurredAt,
      reconciledBy: input.reconciledBy,
      undoneAt: null,
      undoneBy: null,
      undoReason: null,
    },
  });

  const events: readonly ReconciliationEvent[] = [
    {
      type: 'ManualEntryRecorded',
      reconciliationId: input.reconciliationId,
      transactionId: input.transactionId,
      manualEntryId: manualEntry.id,
      manualEntryType: manualEntry.type,
      valueCents: manualEntry.valueCents,
      occurredAt: input.occurredAt,
    } satisfies ManualEntryRecorded,
  ];

  return ok(immutable<ConfirmManualEntryOutput>({ reconciliation, manualEntry, events }));
};
