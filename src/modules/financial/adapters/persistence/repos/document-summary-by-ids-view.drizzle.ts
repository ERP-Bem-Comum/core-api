import { inArray, eq, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  DocumentSummaryRow,
  DocumentSummaryByIdsView,
  DocumentSummaryByIdsViewError,
} from '#src/modules/financial/application/ports/document-summary-by-ids-view.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finDocuments, finPayables, finSupplierView } from '../schemas/mysql.ts';

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-document-summary-by-ids-view] ${op} failed: ${String(cause)}\n`);
};

type SelectedRow = Readonly<{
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

const toDocumentSummaryRow = (
  row: SelectedRow,
): Result<DocumentSummaryRow, DocumentSummaryByIdsViewError> => {
  if (row.dueDate !== null && !(row.dueDate instanceof Date)) {
    return err('document-summary-by-ids-view-failure');
  }

  return ok({
    documentId: row.documentId,
    documentNumber: row.documentNumber,
    type: row.type,
    status: row.status,
    supplierRef: row.supplierRef,
    netValueCents: row.netValueCents,
    dueDate: row.dueDate,
    supplierName: row.supplierName,
    supplierDocument: row.supplierDocument,
  });
};

export const createDrizzleDocumentSummaryByIdsView = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): DocumentSummaryByIdsView => {
  const { db } = handle;

  return {
    getDocumentsSummaryByIds: async (
      refs: readonly string[],
    ): Promise<Result<readonly DocumentSummaryRow[], DocumentSummaryByIdsViewError>> => {
      if (refs.length === 0) return ok([]);

      try {
        const recon = db
          .select({
            documentId: finPayables.documentId,
            total: sql<number>`count(*)`.as('total'),
            reconciled: sql<number>`sum(${finPayables.status} = 'Reconciled')`.as('reconciled'),
          })
          .from(finPayables)
          .groupBy(finPayables.documentId)
          .as('recon');

        const isReconciled = sql`${finDocuments.status} = 'Paid' and ${recon.total} is not null and ${recon.total} = ${recon.reconciled}`;
        const displayStatus = sql<string>`case when ${isReconciled} then 'Reconciled' else ${finDocuments.status} end`;

        const rows = await db
          .select({
            documentId: finDocuments.id,
            documentNumber: finDocuments.documentNumber,
            type: finDocuments.type,
            status: displayStatus,
            supplierRef: finDocuments.supplierRef,
            netValueCents: finDocuments.netValue,
            dueDate: finDocuments.dueDate,
            supplierName: finSupplierView.name,
            supplierDocument: finSupplierView.document,
          })
          .from(finDocuments)
          .leftJoin(recon, eq(recon.documentId, finDocuments.id))
          .leftJoin(finSupplierView, eq(finDocuments.supplierRef, finSupplierView.supplierRef))
          .where(inArray(finDocuments.id, [...refs]));

        const items: DocumentSummaryRow[] = [];
        for (const row of rows) {
          const mapped = toDocumentSummaryRow(row);
          if (!mapped.ok) {
            logStore('getDocumentsSummaryByIds:map', mapped.error);
            return err('document-summary-by-ids-view-failure');
          }
          items.push(mapped.value);
        }
        return ok(items);
      } catch (cause) {
        logStore('getDocumentsSummaryByIds', cause);
        return err('document-summary-by-ids-view-failure');
      }
    },
  };
};
