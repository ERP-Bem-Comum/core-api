import type { Result } from '../../../../shared/primitives/result.ts';

export type DocumentSummaryRow = Readonly<{
  documentId: string;
  documentNumber: string | null;
  type: string | null;
  status: string;
  supplierRef: string | null;
  netValueCents: number | null;
  dueDate: Date | null;
  supplierName: string | null;
  supplierDocument: string | null;
}>;

export type DocumentSummaryByIdsViewError = 'document-summary-by-ids-view-failure';

export type DocumentSummaryByIdsView = Readonly<{
  getDocumentsSummaryByIds: (
    refs: readonly string[],
  ) => Promise<Result<readonly DocumentSummaryRow[], DocumentSummaryByIdsViewError>>;
}>;
