import type { Result } from '../../../../shared/primitives/result.ts';
import type { PayableSnapshot } from '../../domain/reconciliation/types.ts';

export type PayableReconciliationViewError = 'payable-view-failure';

export type PaidPayableView = Readonly<{
  id: string;
  documentId: string;
  valueCents: number;
  dueDate: Date;
  paymentMethod: string;
  kind: string;
  programRef: string | null;
  budgetPlanRef: string | null;
  costCenterRef: string | null;
  categoryRef: string | null;
  subcategoryRef: string | null;
}>;

export type PayableReconciliationView = Readonly<{
  findSnapshotsByIds: (
    ids: readonly string[],
  ) => Promise<Result<readonly PayableSnapshot[], PayableReconciliationViewError>>;
  searchPaid: () => Promise<Result<readonly PaidPayableView[], PayableReconciliationViewError>>;
}>;
