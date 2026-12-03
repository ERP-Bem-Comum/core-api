import { inArray, eq } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  PayableDocumentRow,
  PayableDocumentView,
  PayableDocumentViewError,
} from '#src/modules/financial/application/ports/payable-document-view.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finPayables, finDocuments } from '../schemas/mysql.ts';

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-payable-document-view] ${op} failed: ${String(cause)}\n`);
};

export const createDrizzlePayableDocumentView = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): PayableDocumentView => {
  const { db } = handle;

  return {
    findByPayableIds: async (
      ids: readonly string[],
    ): Promise<Result<readonly PayableDocumentRow[], PayableDocumentViewError>> => {
      if (ids.length === 0) return ok([]);

      try {
        const rows = await db
          .select({
            payableId: finPayables.id,
            documentId: finDocuments.id,
            kind: finPayables.kind,
            supplierRef: finDocuments.supplierRef,
            documentNumber: finDocuments.documentNumber,
            dueDate: finDocuments.dueDate,
            categoryRef: finDocuments.categoryRef,
            costCenterRef: finDocuments.costCenterRef,
            budgetPlanRef: finDocuments.budgetPlanRef,
            subcategoryRef: finDocuments.subcategoryRef,
            programRef: finDocuments.programRef,
            competencia: finDocuments.competencia,
            payeeKind: finDocuments.payeeKind,
          })
          .from(finPayables)
          .innerJoin(finDocuments, eq(finPayables.documentId, finDocuments.id))
          .where(inArray(finPayables.id, [...ids]));

        return ok(rows);
      } catch (cause) {
        logStore('findByPayableIds', cause);
        return err('payable-document-view-failure');
      }
    },
  };
};
