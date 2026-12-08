import { and, eq, gte, lt, ne, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { Clock } from '#src/shared/ports/clock.ts';
import { toISOString as plainDateToISO } from '#src/shared/kernel/plain-date.ts';
import { openMysqlFinancial } from '../adapters/persistence/drivers/mysql-driver.ts';
import {
  finPayableView,
  finSupplierView,
  finCostCenters,
  finCategories,
  finDocuments,
} from '../adapters/persistence/schemas/mysql.ts';

export type PaymentPositionFilter = Readonly<{
  budgetPlanRef?: string;
  dueFrom?: string;
  dueTo?: string;
  cedenteAccountRef?: string;
  status?: string;
  costCenterRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
  supplierRef?: string;
}>;

export type PaymentPositionRow = Readonly<{
  supplierRef: string | null;
  supplierName: string | null;
  costCenterRef: string | null;
  costCenterName: string | null;
  categoryRef: string | null;
  categoryName: string | null;
  pendingCents: number;
  paidCents: number;
  overdueCents: number;
}>;

export type PaymentPositionReader = Readonly<{
  list: (filter?: PaymentPositionFilter) => Promise<Result<readonly PaymentPositionRow[], string>>;
  close: () => Promise<void>;
}>;

export const openPaymentPositionReader = async (
  opts: Readonly<{ connectionString: string; clock: Clock }>,
): Promise<Result<PaymentPositionReader, string>> => {
  const handleR = await openMysqlFinancial({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  const { db } = handle;

  return ok({
    list: async (filter) => {
      try {
        const today = plainDateToISO(opts.clock.today());
        const f = filter ?? {};
        const rows = await db
          .select({
            supplierRef: finPayableView.supplierRef,
            supplierName: finSupplierView.name,
            costCenterRef: finPayableView.costCenterRef,
            costCenterName: finCostCenters.name,
            categoryRef: finPayableView.categoryRef,
            categoryName: finCategories.name,
            pendingCents: sql<string>`sum(case when ${finPayableView.status} in ('Open','Approved','Transmitted') then ${finPayableView.valueCents} else 0 end)`,
            paidCents: sql<string>`sum(case when ${finPayableView.status} = 'Paid' then ${finPayableView.valueCents} else 0 end)`,
            overdueCents: sql<string>`sum(case when ${finPayableView.status} in ('Open','Approved','Transmitted') and ${finPayableView.dueDate} < ${today} then ${finPayableView.valueCents} else 0 end)`,
          })
          .from(finPayableView)
          .leftJoin(finSupplierView, eq(finPayableView.supplierRef, finSupplierView.supplierRef))
          .leftJoin(finCostCenters, eq(finPayableView.costCenterRef, finCostCenters.id))
          .leftJoin(finCategories, eq(finPayableView.categoryRef, finCategories.id))
          .leftJoin(finDocuments, eq(finPayableView.documentId, finDocuments.id))
          .where(
            and(
              ne(finPayableView.status, 'Cancelled'),
              f.budgetPlanRef !== undefined
                ? eq(finPayableView.budgetPlanRef, f.budgetPlanRef)
                : undefined,
              f.dueFrom !== undefined ? gte(finPayableView.dueDate, f.dueFrom) : undefined,
              f.dueTo !== undefined ? lt(finPayableView.dueDate, f.dueTo) : undefined,
              f.cedenteAccountRef !== undefined
                ? eq(finPayableView.debitAccountRef, f.cedenteAccountRef)
                : undefined,
              f.costCenterRef !== undefined
                ? eq(finPayableView.costCenterRef, f.costCenterRef)
                : undefined,
              f.categoryRef !== undefined
                ? eq(finPayableView.categoryRef, f.categoryRef)
                : undefined,
              f.subcategoryRef !== undefined
                ? eq(finPayableView.subcategoryRef, f.subcategoryRef)
                : undefined,
              f.supplierRef !== undefined
                ? eq(finPayableView.supplierRef, f.supplierRef)
                : undefined,
              f.status !== undefined ? eq(finDocuments.status, f.status) : undefined,
            ),
          )
          .groupBy(
            finPayableView.supplierRef,
            finSupplierView.name,
            finPayableView.costCenterRef,
            finCostCenters.name,
            finPayableView.categoryRef,
            finCategories.name,
          );

        return ok(
          rows.map((row) => ({
            supplierRef: row.supplierRef,
            supplierName: row.supplierName,
            costCenterRef: row.costCenterRef,
            costCenterName: row.costCenterName,
            categoryRef: row.categoryRef,
            categoryName: row.categoryName,
            pendingCents: Number(row.pendingCents),
            paidCents: Number(row.paidCents),
            overdueCents: Number(row.overdueCents),
          })),
        );
      } catch (cause) {
        process.stderr.write(`[fin-payment-position:list] ${String(cause)}\n`);
        return err('payment-position-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
