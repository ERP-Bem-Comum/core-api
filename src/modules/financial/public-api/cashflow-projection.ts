import { and, eq, gte, lt, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { openMysqlFinancial } from '../adapters/persistence/drivers/mysql-driver.ts';
import {
  finPayableView,
  finCategories,
  finDocuments,
} from '../adapters/persistence/schemas/mysql.ts';

export type CashflowFilter = Readonly<{
  programRef?: string;
  budgetPlanRef?: string;
  dueFrom?: string;
  dueTo?: string;
  debitAccountRef?: string;
  costCenterRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
  supplierRef?: string;
  status?: string;
}>;

export type CashflowRow = Readonly<{
  categoryRef: string | null;
  categoryName: string | null;
  subcategoryRef: string | null;
  subcategoryName: string | null;
  realizedCents: number;
  expectedCents: number;
}>;

export type CashflowChartRow = CashflowRow & Readonly<{ installmentsDueDate: string }>;

export type CashflowReader = Readonly<{
  list: (filter?: CashflowFilter) => Promise<Result<readonly CashflowRow[], string>>;
  listChart: (filter?: CashflowFilter) => Promise<Result<readonly CashflowChartRow[], string>>;
  close: () => Promise<void>;
}>;

export const openCashflowReader = async (
  opts: Readonly<{ connectionString: string }>,
): Promise<Result<CashflowReader, string>> => {
  const handleR = await openMysqlFinancial({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  const { db } = handle;

  const subcategory = alias(finCategories, 'fin_subcategories');

  const expectedCents = sql<string>`sum(case when ${finPayableView.status} in ('Open','Approved','Transmitted') then ${finPayableView.valueCents} else 0 end)`;
  const realizedCents = sql<string>`sum(case when ${finPayableView.status} = 'Paid' then ${finPayableView.valueCents} else 0 end)`;

  const whereClause = (f: CashflowFilter): SQL | undefined =>
    and(
      ne(finPayableView.status, 'Cancelled'),
      f.programRef !== undefined ? eq(finPayableView.programRef, f.programRef) : undefined,
      f.budgetPlanRef !== undefined ? eq(finPayableView.budgetPlanRef, f.budgetPlanRef) : undefined,
      f.dueFrom !== undefined ? gte(finPayableView.dueDate, f.dueFrom) : undefined,
      f.dueTo !== undefined ? lt(finPayableView.dueDate, f.dueTo) : undefined,
      f.debitAccountRef !== undefined
        ? eq(finPayableView.debitAccountRef, f.debitAccountRef)
        : undefined,
      f.costCenterRef !== undefined ? eq(finPayableView.costCenterRef, f.costCenterRef) : undefined,
      f.categoryRef !== undefined ? eq(finPayableView.categoryRef, f.categoryRef) : undefined,
      f.subcategoryRef !== undefined
        ? eq(finPayableView.subcategoryRef, f.subcategoryRef)
        : undefined,
      f.supplierRef !== undefined ? eq(finPayableView.supplierRef, f.supplierRef) : undefined,
      f.status !== undefined ? eq(finDocuments.status, f.status) : undefined,
    );

  return ok({
    list: async (filter) => {
      try {
        const rows = await db
          .select({
            categoryRef: finPayableView.categoryRef,
            categoryName: finCategories.name,
            subcategoryRef: finPayableView.subcategoryRef,
            subcategoryName: subcategory.name,
            expectedCents,
            realizedCents,
          })
          .from(finPayableView)
          .leftJoin(finCategories, eq(finPayableView.categoryRef, finCategories.id))
          .leftJoin(subcategory, eq(finPayableView.subcategoryRef, subcategory.id))
          .leftJoin(finDocuments, eq(finPayableView.documentId, finDocuments.id))
          .where(whereClause(filter ?? {}))
          .groupBy(
            finPayableView.categoryRef,
            finCategories.name,
            finPayableView.subcategoryRef,
            subcategory.name,
          );

        return ok(
          rows.map((row) => ({
            categoryRef: row.categoryRef,
            categoryName: row.categoryName,
            subcategoryRef: row.subcategoryRef,
            subcategoryName: row.subcategoryName,
            realizedCents: Number(row.realizedCents),
            expectedCents: Number(row.expectedCents),
          })),
        );
      } catch (cause) {
        process.stderr.write(`[fin-cashflow:list] ${String(cause)}\n`);
        return err('cashflow-read-failure');
      }
    },
    listChart: async (filter) => {
      try {
        const installmentsDueDate = sql<string>`date_format(${finPayableView.dueDate}, '%Y-%m-01')`;
        const rows = await db
          .select({
            categoryRef: finPayableView.categoryRef,
            categoryName: finCategories.name,
            subcategoryRef: finPayableView.subcategoryRef,
            subcategoryName: subcategory.name,
            installmentsDueDate,
            expectedCents,
            realizedCents,
          })
          .from(finPayableView)
          .leftJoin(finCategories, eq(finPayableView.categoryRef, finCategories.id))
          .leftJoin(subcategory, eq(finPayableView.subcategoryRef, subcategory.id))
          .leftJoin(finDocuments, eq(finPayableView.documentId, finDocuments.id))
          .where(whereClause(filter ?? {}))
          .groupBy(
            installmentsDueDate,
            finPayableView.categoryRef,
            finCategories.name,
            finPayableView.subcategoryRef,
            subcategory.name,
          )
          .orderBy(installmentsDueDate, finPayableView.categoryRef, finPayableView.subcategoryRef);

        return ok(
          rows.map((row) => ({
            categoryRef: row.categoryRef,
            categoryName: row.categoryName,
            subcategoryRef: row.subcategoryRef,
            subcategoryName: row.subcategoryName,
            installmentsDueDate: row.installmentsDueDate,
            realizedCents: Number(row.realizedCents),
            expectedCents: Number(row.expectedCents),
          })),
        );
      } catch (cause) {
        process.stderr.write(`[fin-cashflow:listChart] ${String(cause)}\n`);
        return err('cashflow-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
