import { type Result, ok } from '#src/shared/primitives/result.ts';
import type {
  PayableDocumentRow,
  PayableDocumentView,
  PayableDocumentViewError,
} from '#src/modules/financial/application/ports/payable-document-view.ts';

export const createInMemoryPayableDocumentView = (
  source: readonly PayableDocumentRow[] | (() => readonly PayableDocumentRow[]),
): PayableDocumentView => ({
  findByPayableIds: async (
    ids: readonly string[],
  ): Promise<Result<readonly PayableDocumentRow[], PayableDocumentViewError>> => {
    if (ids.length === 0) return ok([]);

    const rows = typeof source === 'function' ? source() : source;
    const idSet = new Set(ids);
    const filtered = rows.filter((row) => idSet.has(row.payableId));
    return ok(filtered);
  },
});
