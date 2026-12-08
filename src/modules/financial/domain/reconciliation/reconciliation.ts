import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';

import * as ManualEntryId from './manual-entry-id.ts';
import type { ReconciliationError } from './errors.ts';
import type { PayableReconciled, ReconciliationEvent } from './events.ts';
import type {
  ConfirmInput,
  ConfirmOutput,
  Difference,
  ManualEntry,
  Reconciliation,
  ReconciliationItem,
  ReconciliationType,
  UndoInput,
  UndoOutput,
} from './types.ts';

const deriveType = (itemCount: number, hasDifference: boolean): ReconciliationType => {
  if (hasDifference) return 'Partial';
  if (itemCount > 1) return 'Multiple';
  return 'Individual';
};

const isSignCoherent = (difference: Difference): boolean => {
  switch (difference.treatment) {
    case 'Discount':
    case 'Partial':
      return difference.valueCents < 0;
    case 'Interest':
    case 'Penalty':
    case 'Fee':
      return difference.valueCents > 0;
  }
};

const buildDifferenceManualEntry = (difference: Difference): ManualEntry | null => {
  if (difference.treatment === 'Partial') return null;
  return immutable<ManualEntry>({
    id: ManualEntryId.generate(),
    type: 'FeePenaltyInterest',
    valueCents: difference.valueCents,
    supplierRef: null,
    budgetPlanRef: null,
    subcategoryRef: null,
    categoryRef: difference.categoryRef ?? null,
    costCenterRef: difference.costCenterRef ?? null,
    programRef: null,
    description: difference.note ?? null,
    destinationAccountRef: null,
    productLabel: null,
    documentNumber: null,
    documentType: null,
    issueDate: null,
    documentValueCents: null,
  });
};

export const confirm = (input: ConfirmInput): Result<ConfirmOutput, ReconciliationError> => {
  if (input.payables.length === 0) return err('empty-reconciliation');

  if (!input.payables.every((payable) => payable.status === 'Paid')) {
    return err('title-not-paid');
  }

  if (input.difference !== undefined && !isSignCoherent(input.difference)) {
    return err('difference-sign-invalid');
  }

  const allocationByPayable = new Map(
    (input.allocations ?? []).map((a) => [String(a.payableId), a.reconciledValueCents]),
  );
  const items: readonly ReconciliationItem[] = input.payables.map((payable) => ({
    payableId: payable.id,
    reconciledValueCents: allocationByPayable.get(String(payable.id)) ?? payable.valueCents,
  }));

  const itemsSum = items.reduce((acc, item) => acc + item.reconciledValueCents, 0);
  const balanceContribution =
    input.difference !== undefined && input.difference.treatment !== 'Partial'
      ? input.difference.valueCents
      : 0;
  if (itemsSum + balanceContribution !== input.transactionValueCents) {
    return err('reconciliation-not-balanced');
  }

  const manualEntry =
    input.difference !== undefined ? buildDifferenceManualEntry(input.difference) : null;

  const reconciliation: Reconciliation = immutable<Reconciliation>({
    id: input.reconciliationId,
    transactionId: input.transactionId,
    type: deriveType(items.length, input.difference !== undefined),
    status: 'Active',
    items,
    difference: input.difference ?? null,
    manualEntry,
    audit: {
      reconciledAt: input.occurredAt,
      reconciledBy: input.reconciledBy,
      undoneAt: null,
      undoneBy: null,
      undoReason: null,
    },
  });

  const events: readonly ReconciliationEvent[] = items.map(
    (item): PayableReconciled => ({
      type: 'PayableReconciled',
      payableId: item.payableId,
      reconciliationId: input.reconciliationId,
      transactionId: input.transactionId,
      reconciledValueCents: item.reconciledValueCents,
      occurredAt: input.occurredAt,
    }),
  );

  return ok(immutable<ConfirmOutput>({ reconciliation, events }));
};

export const undo = (
  reconciliation: Reconciliation,
  undoInput: UndoInput,
): Result<UndoOutput, ReconciliationError> => {
  if (reconciliation.status === 'Undone') return err('reconciliation-already-undone');

  const undone: Reconciliation = immutable<Reconciliation>({
    ...reconciliation,
    status: 'Undone',
    audit: {
      ...reconciliation.audit,
      undoneAt: undoInput.occurredAt,
      undoneBy: undoInput.undoneBy,
      undoReason: undoInput.reason ?? null,
    },
  });

  const events: readonly ReconciliationEvent[] = [
    {
      type: 'ReconciliationUndone',
      reconciliationId: reconciliation.id,
      transactionId: reconciliation.transactionId,
      payableIds: reconciliation.items.map((item) => item.payableId),
      occurredAt: undoInput.occurredAt,
    },
  ];

  return ok(immutable<UndoOutput>({ reconciliation: undone, events }));
};
