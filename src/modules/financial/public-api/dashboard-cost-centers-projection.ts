import { and, eq, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { openMysqlFinancial } from '../adapters/persistence/drivers/mysql-driver.ts';
import { finPayableView, finCostCenters } from '../adapters/persistence/schemas/mysql.ts';

export type DashboardCostCenterRow = Readonly<{
  ref: string | null;
  name: string | null;
  m1Cents: number;
  m2Cents: number;
}>;

export type DashboardCostCentersWindows = Readonly<{
  m1Start: Date;
  m1End: Date;
  m2Start: Date;
  m2End: Date;
}>;

export type DashboardCostCentersReader = Readonly<{
  list: (
    windows: DashboardCostCentersWindows,
  ) => Promise<Result<readonly DashboardCostCenterRow[], string>>;
  close: () => Promise<void>;
}>;

const toDateOnly = (d: Date): string => d.toISOString().slice(0, 10);

export const openDashboardCostCentersReader = async (
  opts: Readonly<{ connectionString: string }>,
): Promise<Result<DashboardCostCentersReader, string>> => {
  const handleR = await openMysqlFinancial({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  const { db } = handle;

  type AggregationRow = Readonly<{
    ref: string | null;
    name: string | null;
    m1Cents: string;
    m2Cents: string;
  }>;

  return ok({
    list: async (windows) => {
      try {
        const m1Start = toDateOnly(windows.m1Start);
        const m1End = toDateOnly(windows.m1End);
        const m2Start = toDateOnly(windows.m2Start);
        const m2End = toDateOnly(windows.m2End);
        const m1Sum = sql<string>`sum(case when ${finPayableView.paidAt} >= ${m1Start} and ${finPayableView.paidAt} < ${m1End} then ${finPayableView.valueCents} else 0 end)`;
        const m2Sum = sql<string>`sum(case when ${finPayableView.paidAt} >= ${m2Start} and ${finPayableView.paidAt} < ${m2End} then ${finPayableView.valueCents} else 0 end)`;

        const rows: readonly AggregationRow[] = await db
          .select({
            ref: finPayableView.costCenterRef,
            name: finCostCenters.name,
            m1Cents: m1Sum,
            m2Cents: m2Sum,
          })
          .from(finPayableView)
          .leftJoin(finCostCenters, eq(finPayableView.costCenterRef, finCostCenters.id))
          .where(and(eq(finPayableView.status, 'Paid')))
          .groupBy(finPayableView.costCenterRef, finCostCenters.name);

        return ok(
          rows.map((row) => ({
            ref: row.ref,
            name: row.name,
            m1Cents: Number(row.m1Cents),
            m2Cents: Number(row.m2Cents),
          })),
        );
      } catch (cause) {
        process.stderr.write(`[fin-dashboard-cost-centers:list] ${String(cause)}\n`);
        return err('dashboard-cost-centers-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
