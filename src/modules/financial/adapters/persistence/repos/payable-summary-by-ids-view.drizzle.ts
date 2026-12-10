import { inArray, eq } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  PayableSummaryRow,
  PayableSummaryByIdsView,
  PayableSummaryByIdsViewError,
} from '#src/modules/financial/application/ports/payable-summary-by-ids-view.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finPayables, finDocuments, finSupplierView } from '../schemas/mysql.ts';

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-payable-summary-by-ids-view] ${op} failed: ${String(cause)}\n`);
};

type SelectedRow = Readonly<{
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

const toPayableSummaryRow = (
  row: SelectedRow,
): Result<PayableSummaryRow, PayableSummaryByIdsViewError> => {
  if (!(row.dueDate instanceof Date)) return err('payable-summary-by-ids-view-failure');

  return ok({
    payableId: row.payableId,
    documentId: row.documentId,
    documentNumber: row.documentNumber,
    documentType: row.documentType,
    valueCents: row.valueCents,
    dueDate: row.dueDate,
    status: row.status,
    paymentMethod: row.paymentMethod,
    supplierRef: row.supplierRef,
    supplierName: row.supplierName,
    supplierDocument: row.supplierDocument,
    retentionType: row.retentionType,
  });
};

export const createDrizzlePayableSummaryByIdsView = (
  handle: FinancialMysqlHandle,
): PayableSummaryByIdsView => {
  const { db } = handle;

  return {
    getPayablesSummaryByIds: async (
      refs: readonly string[],
    ): Promise<Result<readonly PayableSummaryRow[], PayableSummaryByIdsViewError>> => {
      if (refs.length === 0) return ok([]);

      try {
        const rows = await db
          .select({
            payableId: finPayables.id,
            documentId: finPayables.documentId,
            documentNumber: finDocuments.documentNumber,
            documentType: finDocuments.type,
            valueCents: finPayables.value,
            dueDate: finPayables.dueDate,
            status: finPayables.status,
            paymentMethod: finDocuments.paymentMethod,
            supplierRef: finDocuments.supplierRef,
            supplierName: finSupplierView.name,
            supplierDocument: finSupplierView.document,
            retentionType: finPayables.retentionType,
          })
          .from(finPayables)
          .innerJoin(finDocuments, eq(finPayables.documentId, finDocuments.id))
          .leftJoin(finSupplierView, eq(finDocuments.supplierRef, finSupplierView.supplierRef))
          .where(inArray(finPayables.id, [...refs]));

        const items: PayableSummaryRow[] = [];
        for (const row of rows) {
          const mapped = toPayableSummaryRow(row);
          if (!mapped.ok) {
            logStore('getPayablesSummaryByIds:map', mapped.error);
            return err('payable-summary-by-ids-view-failure');
          }
          items.push(mapped.value);
        }
        return ok(items);
      } catch (cause) {
        logStore('getPayablesSummaryByIds', cause);
        return err('payable-summary-by-ids-view-failure');
      }
    },
  };
};
