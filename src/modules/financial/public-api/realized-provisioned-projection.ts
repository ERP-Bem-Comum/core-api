import { and, eq, isNotNull, notExists, notInArray, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import {
  openMysqlFinancial,
  type FinancialMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';
import {
  finDocuments,
  finManualEntries,
  finPayables,
  finReconciliations,
  finReconciliationItems,
} from '../adapters/persistence/schemas/mysql.ts';

export type RealizedProvisionedRow = Readonly<{
  budgetPlanRef: string;
  categoryRef: string | null;
  subcategoryRef: string | null;
  month: string;
  realizedCents: number;
  provisionedCents: number;
}>;

export type RealizedProvisionedReadError = 'realized-provisioned-read-failure';

export type RealizedProvisionedReader = Readonly<{
  list: (
    filter: Readonly<{ budgetPlanRef?: string; year?: number }>,
  ) => Promise<Result<readonly RealizedProvisionedRow[], RealizedProvisionedReadError>>;
  close: () => Promise<void>;
}>;

const NULL_CATEGORY = '\u0000';
const NULL_SUBCATEGORY = NULL_CATEGORY;
const keyOf = (
  budgetPlanRef: string,
  categoryRef: string | null,
  subcategoryRef: string | null,
  month: string,
): string =>
  `${budgetPlanRef}|${categoryRef ?? NULL_CATEGORY}|${subcategoryRef ?? NULL_SUBCATEGORY}|${month}`;

type Grain = Readonly<{
  budgetPlanRef: string;
  categoryRef: string | null;
  subcategoryRef: string | null;
  month: string;
}>;

interface Bucket {
  budgetPlanRef: string;
  categoryRef: string | null;
  subcategoryRef: string | null;
  month: string;
  realizedCents: number;
  provisionedCents: number;
}

const bucketFor = (acc: Map<string, Bucket>, grain: Grain): Bucket => {
  const key = keyOf(grain.budgetPlanRef, grain.categoryRef, grain.subcategoryRef, grain.month);
  return acc.getOrInsertComputed(key, () => ({ ...grain, realizedCents: 0, provisionedCents: 0 }));
};

export const openRealizedProvisionedReader = async (
  opts: Readonly<{ connectionString: string }>,
): Promise<Result<RealizedProvisionedReader, FinancialMysqlDriverError>> => {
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
        const realizedMonth = sql<string>`date_format(${finReconciliations.reconciledAt}, '%Y-%m')`;
        const realizedRows = await db
          .select({
            budgetPlanRef: finDocuments.budgetPlanRef,
            categoryRef: finDocuments.categoryRef,
            subcategoryRef: finDocuments.subcategoryRef,
            month: realizedMonth,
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
          .where(
            and(
              filter.budgetPlanRef !== undefined
                ? eq(finDocuments.budgetPlanRef, filter.budgetPlanRef)
                : undefined,
              filter.year !== undefined
                ? sql`year(${finReconciliations.reconciledAt}) = ${filter.year}`
                : undefined,
            ),
          )
          .groupBy(
            finDocuments.budgetPlanRef,
            finDocuments.categoryRef,
            finDocuments.subcategoryRef,
            realizedMonth,
          );

        const provisionedMonth = sql<string>`date_format(${finPayables.dueDate}, '%Y-%m')`;
        const provisionedRows = await db
          .select({
            budgetPlanRef: finDocuments.budgetPlanRef,
            categoryRef: finDocuments.categoryRef,
            subcategoryRef: finDocuments.subcategoryRef,
            month: provisionedMonth,
            provisionedCents: sql<string>`sum(${finPayables.value})`,
          })
          .from(finPayables)
          .innerJoin(finDocuments, eq(finDocuments.id, finPayables.documentId))
          .where(
            and(
              eq(finPayables.status, 'Approved'),
              notExists(
                db
                  .select({ one: sql`1` })
                  .from(finReconciliationItems)
                  .innerJoin(
                    finReconciliations,
                    eq(finReconciliations.id, finReconciliationItems.reconciliationId),
                  )
                  .where(
                    and(
                      eq(finReconciliationItems.payableId, finPayables.id),
                      eq(finReconciliations.status, 'Active'),
                    ),
                  ),
              ),
              filter.budgetPlanRef !== undefined
                ? eq(finDocuments.budgetPlanRef, filter.budgetPlanRef)
                : undefined,
              filter.year !== undefined
                ? sql`year(${finPayables.dueDate}) = ${filter.year}`
                : undefined,
            ),
          )
          .groupBy(
            finDocuments.budgetPlanRef,
            finDocuments.categoryRef,
            finDocuments.subcategoryRef,
            provisionedMonth,
          );

        const manualMonth = sql<string>`date_format(${finReconciliations.reconciledAt}, '%Y-%m')`;
        const manualRows = await db
          .select({
            budgetPlanRef: finManualEntries.budgetPlanRef,
            subcategoryRef: finManualEntries.subcategoryRef,
            month: manualMonth,
            realizedCents: sql<string>`sum(${finManualEntries.valueCents})`,
          })
          .from(finManualEntries)
          .innerJoin(
            finReconciliations,
            and(
              eq(finReconciliations.id, finManualEntries.reconciliationId),
              eq(finReconciliations.status, 'Active'),
            ),
          )
          .where(
            and(
              isNotNull(finManualEntries.budgetPlanRef),
              notInArray(finManualEntries.type, ['Transfer', 'Investment', 'Redemption']),
              filter.budgetPlanRef !== undefined
                ? eq(finManualEntries.budgetPlanRef, filter.budgetPlanRef)
                : undefined,
              filter.year !== undefined
                ? sql`year(${finReconciliations.reconciledAt}) = ${filter.year}`
                : undefined,
            ),
          )
          .groupBy(finManualEntries.budgetPlanRef, finManualEntries.subcategoryRef, manualMonth);

        const acc = new Map<string, Bucket>();
        for (const row of realizedRows) {
          if (row.budgetPlanRef === null) continue;
          bucketFor(acc, {
            budgetPlanRef: row.budgetPlanRef,
            categoryRef: row.categoryRef,
            subcategoryRef: row.subcategoryRef,
            month: row.month,
          }).realizedCents += Number(row.realizedCents);
        }
        for (const row of provisionedRows) {
          if (row.budgetPlanRef === null) continue;
          bucketFor(acc, {
            budgetPlanRef: row.budgetPlanRef,
            categoryRef: row.categoryRef,
            subcategoryRef: row.subcategoryRef,
            month: row.month,
          }).provisionedCents += Number(row.provisionedCents);
        }
        for (const row of manualRows) {
          if (row.budgetPlanRef === null) continue;
          bucketFor(acc, {
            budgetPlanRef: row.budgetPlanRef,
            categoryRef: null,
            subcategoryRef: row.subcategoryRef,
            month: row.month,
          }).realizedCents += Number(row.realizedCents);
        }

        return ok([...acc.values()]);
      } catch (cause) {
        process.stderr.write(`[fin-realized-provisioned:list] ${String(cause)}\n`);
        return err('realized-provisioned-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
