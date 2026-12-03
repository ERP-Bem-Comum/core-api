import type { Result } from '../../../../shared/primitives/result.ts';

export type PayableDocumentRow = Readonly<{
  payableId: string;
  documentId: string;
  kind: string;
  supplierRef: string | null;
  documentNumber: string | null;
  dueDate: Date | null;
  categoryRef: string | null;
  costCenterRef: string | null;
  budgetPlanRef: string | null;
  subcategoryRef: string | null;
  programRef: string | null;
  competencia: string | null;
  payeeKind: string | null;
}>;

export type PayableDocumentViewError = 'payable-document-view-failure';

export type PayableDocumentView = Readonly<{
  findByPayableIds: (
    ids: readonly string[],
  ) => Promise<Result<readonly PayableDocumentRow[], PayableDocumentViewError>>;
}>;
