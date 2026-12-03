import { and, eq, gte, lt, ne, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { openMysqlFinancial } from '../adapters/persistence/drivers/mysql-driver.ts';
import { finPayableView, finCostCenters } from '../adapters/persistence/schemas/mysql.ts';

export type PayablesAnalysisFilter = Readonly<{
  dueStart: string;
  dueEnd: string;
  status?: string;
  programRef?: string;
  debitAccountRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
}>;

export type PayablesAnalysisRow = Readonly<{
  budgetPlanRef: string | null;
  costCenterRef: string | null;
  costCenterName: string | null;
  monthYear: string;
  totalCents: number;
}>;

export type PayablesAnalysisReader = Readonly<{
  list: (filter: PayablesAnalysisFilter) => Promise<Result<readonly PayablesAnalysisRow[], string>>;
  close: () => Promise<void>;
}>;

export const openPayablesAnalysisReader = async (
  opts: Readonly<{ connectionString: string }>,
): Promise<Result<PayablesAnalysisReader, string>> => {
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
        const monthYear = sql<string>`date_format(${finPayableView.dueDate}, '%Y-%m')`;
        const rows = await db
          .select({
            budgetPlanRef: finPayableView.budgetPlanRef,
            costCenterRef: finPayableView.costCenterRef,
            costCenterName: finCostCenters.name,
            monthYear,
            totalCents: sql<string>`sum(${finPayableView.valueCents})`,
          })
          .from(finPayableView)
          .leftJoin(finCostCenters, eq(finPayableView.costCenterRef, finCostCenters.id))
          .where(
            and(
              gte(finPayableView.dueDate, filter.dueStart),
              lt(finPayableView.dueDate, filter.dueEnd),
              ne(finPayableView.status, 'Cancelled'),
              filter.status !== undefined ? eq(finPayableView.status, filter.status) : undefined,
              filter.programRef !== undefined
                ? eq(finPayableView.programRef, filter.programRef)
                : undefined,
              filter.debitAccountRef !== undefined
                ? eq(finPayableView.debitAccountRef, filter.debitAccountRef)
                : undefined,
              filter.categoryRef !== undefined
                ? eq(finPayableView.categoryRef, filter.categoryRef)
                : undefined,
              filter.subcategoryRef !== undefined
                ? eq(finPayableView.subcategoryRef, filter.subcategoryRef)
                : undefined,
            ),
          )
          .groupBy(
            finPayableView.budgetPlanRef,
            finPayableView.costCenterRef,
            finCostCenters.name,
            monthYear,
          );

        return ok(
          rows.map((row) => ({
            budgetPlanRef: row.budgetPlanRef,
            costCenterRef: row.costCenterRef,
            costCenterName: row.costCenterName,
            monthYear: row.monthYear,
            totalCents: Number(row.totalCents),
          })),
        );
      } catch (cause) {
        process.stderr.write(`[fin-payables-analysis:list] ${String(cause)}\n`);
        return err('payables-analysis-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
