import { and, asc, desc, eq, gte, isNull, isNotNull, lt, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { openMysqlFinancial } from '../adapters/persistence/drivers/mysql-driver.ts';
import { finPayableView, finSupplierView } from '../adapters/persistence/schemas/mysql.ts';

export type SupplierWithoutContractRow = Readonly<{
  supplierRef: string;
  name: string | null;
  totalCents: number;
  payableCount: number;
}>;

export type SupplierWithoutContractPlanRow = SupplierWithoutContractRow &
  Readonly<{ budgetPlanRef: string | null }>;

export type SuppliersWithoutContractFilter = Readonly<{
  programRef?: string;
  budgetPlanRef?: string;
  costCenterRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
  dueFrom?: string;
  dueTo?: string;
}>;

export type SuppliersWithoutContractReader = Readonly<{
  list: (
    filter?: SuppliersWithoutContractFilter,
  ) => Promise<Result<readonly SupplierWithoutContractPlanRow[], string>>;
  /**
   * Top-N por total decrescente — widget "Fornecedores sem Contrato" do Dashboard (DASH-F5 · #242).
   * Corte no SQL (`ORDER BY sum DESC, supplier_ref ASC LIMIT ?`), nunca em memória: `supplier_ref ASC`
   * é o desempate ESTÁVEL (resultado determinístico sob empate de total). Reusa a MESMA agregação/
   * WHERE/JOIN do `list()` (que segue intocado — contrato do `reports`/REP-2).
   */
  listTop: (limit: number) => Promise<Result<readonly SupplierWithoutContractRow[], string>>;
  close: () => Promise<void>;
}>;

export const openSuppliersWithoutContractReader = async (
  opts: Readonly<{ connectionString: string }>,
): Promise<Result<SuppliersWithoutContractReader, string>> => {
  const handleR = await openMysqlFinancial({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  const { db } = handle;

  const sumExpr = sql<string>`sum(${finPayableView.valueCents})`;
  const selectShape = {
    supplierRef: finPayableView.supplierRef,
    name: finSupplierView.name,
    totalCents: sumExpr,
    payableCount: sql<number>`count(*)`,
  };
  const whereClause = and(
    isNull(finPayableView.contractRef),
    isNotNull(finPayableView.supplierRef),
  );

  type AggregationRow = Readonly<{
    supplierRef: string | null;
    name: string | null;
    totalCents: string;
    payableCount: number;
  }>;
  const toRows = (rows: readonly AggregationRow[]): SupplierWithoutContractRow[] => {
    const items: SupplierWithoutContractRow[] = [];
    for (const row of rows) {
      if (row.supplierRef === null) continue;
      items.push({
        supplierRef: row.supplierRef,
        name: row.name,
        totalCents: Number(row.totalCents),
        payableCount: row.payableCount,
      });
    }
    return items;
  };

  return ok({
    list: async (filter = {}) => {
      try {
        const rows = await db
          .select({ ...selectShape, budgetPlanRef: finPayableView.budgetPlanRef })
          .from(finPayableView)
          .leftJoin(finSupplierView, eq(finPayableView.supplierRef, finSupplierView.supplierRef))
          .where(
            and(
              whereClause,
              filter.programRef !== undefined
                ? eq(finPayableView.programRef, filter.programRef)
                : undefined,
              filter.budgetPlanRef !== undefined
                ? eq(finPayableView.budgetPlanRef, filter.budgetPlanRef)
                : undefined,
              filter.costCenterRef !== undefined
                ? eq(finPayableView.costCenterRef, filter.costCenterRef)
                : undefined,
              filter.categoryRef !== undefined
                ? eq(finPayableView.categoryRef, filter.categoryRef)
                : undefined,
              filter.subcategoryRef !== undefined
                ? eq(finPayableView.subcategoryRef, filter.subcategoryRef)
                : undefined,
              filter.dueFrom !== undefined
                ? gte(finPayableView.dueDate, filter.dueFrom)
                : undefined,
              filter.dueTo !== undefined ? lt(finPayableView.dueDate, filter.dueTo) : undefined,
            ),
          )
          .groupBy(finPayableView.supplierRef, finSupplierView.name, finPayableView.budgetPlanRef);
        return ok(
          rows
            .filter((row): row is typeof row & { supplierRef: string } => row.supplierRef !== null)
            .map((row) => ({
              supplierRef: row.supplierRef,
              name: row.name,
              totalCents: Number(row.totalCents),
              payableCount: row.payableCount,
              budgetPlanRef: row.budgetPlanRef,
            })),
        );
      } catch (cause) {
        process.stderr.write(`[fin-suppliers-without-contract:list] ${String(cause)}\n`);
        return err('suppliers-without-contract-read-failure');
      }
    },
    listTop: async (limit: number) => {
      try {
        const rows = await db
          .select(selectShape)
          .from(finPayableView)
          .leftJoin(finSupplierView, eq(finPayableView.supplierRef, finSupplierView.supplierRef))
          .where(whereClause)
          .groupBy(finPayableView.supplierRef, finSupplierView.name)
          .orderBy(desc(sumExpr), asc(finPayableView.supplierRef))
          .limit(limit);
        return ok(toRows(rows));
      } catch (cause) {
        process.stderr.write(`[fin-suppliers-without-contract:listTop] ${String(cause)}\n`);
        return err('suppliers-without-contract-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
