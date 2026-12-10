import { and, eq, inArray, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { openMysqlFinancial } from '../adapters/persistence/drivers/mysql-driver.ts';
import {
  finDocuments,
  finPayables,
  finReconciliations,
  finReconciliationItems,
} from '../adapters/persistence/schemas/mysql.ts';

export type RealizedByPlanReader = Readonly<{
  getByPlans: (refs: readonly string[]) => Promise<Result<ReadonlyMap<string, number>, string>>;
  close: () => Promise<void>;
}>;

export const openRealizedByPlanReader = async (
  opts: Readonly<{ connectionString: string }>,
): Promise<Result<RealizedByPlanReader, string>> => {
  const handleR = await openMysqlFinancial({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  const { db } = handle;

  return ok({
    getByPlans: async (refs) => {
      if (refs.length === 0) return ok(new Map<string, number>());
      try {
        const rows = await db
          .select({
            ref: finDocuments.budgetPlanRef,
            realizedCents: sql<string>`sum(${finReconciliationItems.reconciledValueCents})`,
          })
          .from(finReconciliationItems)
          .innerJoin(
            finReconciliations,
            and(
              eq(finReconciliations.id, finReconciliationItems.reconciliationId),
              eq(finReconciliations.status, 'Active'),
            ),
          )
          .innerJoin(finPayables, eq(finPayables.id, finReconciliationItems.payableId))
          .innerJoin(finDocuments, eq(finDocuments.id, finPayables.documentId))
          .where(inArray(finDocuments.budgetPlanRef, refs))
          .groupBy(finDocuments.budgetPlanRef);

        const result = new Map<string, number>();
        for (const row of rows) {
          if (row.ref === null) continue;
          result.set(row.ref, Number(row.realizedCents));
        }
        return ok(result);
      } catch (cause) {
        process.stderr.write(`[fin-realized-by-plan:getByPlans] ${String(cause)}\n`);
        return err('realized-by-plan-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
