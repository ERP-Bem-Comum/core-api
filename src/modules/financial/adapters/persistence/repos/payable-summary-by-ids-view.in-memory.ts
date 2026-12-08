import { type Result, ok } from '#src/shared/primitives/result.ts';
import type { PayableListItem } from '#src/modules/financial/domain/payable/query.ts';
import type {
  PayableSummaryRow,
  PayableSummaryByIdsView,
  PayableSummaryByIdsViewError,
} from '#src/modules/financial/application/ports/payable-summary-by-ids-view.ts';

export const payableListItemToSummaryRow = (item: PayableListItem): PayableSummaryRow => ({
  payableId: item.payableId,
  documentId: item.documentId,
  documentNumber: item.documentNumber,
  documentType: item.documentType,
  valueCents: item.valueCents,
  dueDate: item.dueDate,
  status: item.status,
  paymentMethod: item.paymentMethod,
  supplierRef: item.supplierRef,
  supplierName: null,
  supplierDocument: null,
  retentionType: item.retentionType,
});

export const createInMemoryPayableSummaryByIdsView = (
  getRows: () => readonly PayableSummaryRow[],
): PayableSummaryByIdsView => ({
  getPayablesSummaryByIds: async (
    refs: readonly string[],
  ): Promise<Result<readonly PayableSummaryRow[], PayableSummaryByIdsViewError>> => {
    if (refs.length === 0) return ok([]);

    const rows = getRows();
    const refSet = new Set(refs);
    const filtered = rows.filter((row) => refSet.has(row.payableId));
    return ok(filtered);
  },
});
