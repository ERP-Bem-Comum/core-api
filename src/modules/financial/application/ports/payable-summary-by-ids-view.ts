import type { Result } from '../../../../shared/primitives/result.ts';

export type PayableSummaryRow = Readonly<{
  payableId: string;
  documentId: string;
  documentNumber: string | null;
  documentType: string | null;
  valueCents: number;
  dueDate: Date;
  status: string;
  paymentMethod: string | null;
  supplierRef: string | null;
  supplierName: string | null;
  supplierDocument: string | null;
  retentionType: string | null;
}>;

export type PayableSummaryByIdsViewError = 'payable-summary-by-ids-view-failure';

export type PayableSummaryByIdsView = Readonly<{
  getPayablesSummaryByIds: (
    refs: readonly string[],
  ) => Promise<Result<readonly PayableSummaryRow[], PayableSummaryByIdsViewError>>;
}>;
