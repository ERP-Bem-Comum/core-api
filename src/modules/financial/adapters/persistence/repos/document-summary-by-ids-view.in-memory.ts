import { type Result, ok } from '#src/shared/primitives/result.ts';
import type { LoadedDocument } from '#src/modules/financial/domain/document/repository.ts';
import type {
  DocumentSummaryRow,
  DocumentSummaryByIdsView,
  DocumentSummaryByIdsViewError,
} from '#src/modules/financial/application/ports/document-summary-by-ids-view.ts';

export const loadedDocumentToSummaryRow = (ld: LoadedDocument): DocumentSummaryRow => {
  const doc = ld.document;
  const netValue = doc.status === 'Draft' ? null : doc.netValue;
  return {
    documentId: doc.id,
    documentNumber: doc.documentNumber ?? null,
    type: doc.type ?? null,
    status: doc.status,
    supplierRef: doc.supplier === null ? null : String(doc.supplier),
    netValueCents: netValue === null ? null : netValue.cents,
    dueDate: doc.dueDate ?? null,
    supplierName: null,
    supplierDocument: null,
  };
};

export const createInMemoryDocumentSummaryByIdsView = (
  getRows: () => readonly DocumentSummaryRow[],
): DocumentSummaryByIdsView => ({
  getDocumentsSummaryByIds: async (
    refs: readonly string[],
  ): Promise<Result<readonly DocumentSummaryRow[], DocumentSummaryByIdsViewError>> => {
    if (refs.length === 0) return ok([]);

    const rows = getRows();
    const refSet = new Set(refs);
    const filtered = rows.filter((row) => refSet.has(row.documentId));
    return ok(filtered);
  },
});
