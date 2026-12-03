import { and, asc, desc, eq, gte, like, lt, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { Page } from '../domain/document/query.ts';
import { openMysqlFinancial } from '../adapters/persistence/drivers/mysql-driver.ts';
import {
  finPayableView,
  finSupplierView,
  finCostCenters,
  finCategories,
  finDocuments,
  finPayables,
} from '../adapters/persistence/schemas/mysql.ts';

export type GeneralReportOrder = 'dueDate:asc' | 'dueDate:desc';

export type GeneralReportFilter = Readonly<{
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
  search?: string;
  order?: GeneralReportOrder;
}>;

export type GeneralReportPagination = Readonly<{ page: number; limit: number }>;

export type GeneralReportPayeeKind = 'supplier' | 'financier' | 'act' | 'collaborator';

const toPayeeKind = (raw: string | null): GeneralReportPayeeKind =>
  raw === 'financier' || raw === 'act' || raw === 'collaborator' ? raw : 'supplier';

export type GeneralReportRow = Readonly<{
  payableId: string;
  documentId: string;
  code: string | null;
  tipo: 'a-pagar';
  status: string;
  dueDate: string;
  payeeKind: GeneralReportPayeeKind;
  supplierRef: string | null;
  supplierName: string | null;
  costCenterRef: string | null;
  costCenterName: string | null;
  categoryRef: string | null;
  categoryName: string | null;
  subcategoryRef: string | null;
  subcategoryName: string | null;
  valueCents: number;
  contractRef: string | null;
}>;

export type GeneralReportReader = Readonly<{
  list: (
    filter: GeneralReportFilter,
    pagination: GeneralReportPagination,
  ) => Promise<Result<Page<GeneralReportRow>, string>>;
  close: () => Promise<void>;
}>;

const likeContains = (term: string): string => `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export const openGeneralReportReader = async (
  opts: Readonly<{ connectionString: string }>,
): Promise<Result<GeneralReportReader, string>> => {
  const handleR = await openMysqlFinancial({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  const { db } = handle;

  const subcategory = alias(finCategories, 'fin_subcategories');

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

  const buildWhere = (f: GeneralReportFilter): SQL | undefined =>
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
      f.status !== undefined ? sql`${displayStatus} = ${f.status}` : undefined,
      f.search !== undefined
        ? or(
            like(finDocuments.documentNumber, likeContains(f.search)),
            like(finSupplierView.name, likeContains(f.search)),
          )
        : undefined,
    );

  return ok({
    list: async (filter, pagination) => {
      try {
        const where = buildWhere(filter);
        const page = pagination.page;
        const pageSize = pagination.limit;

        const totalRows = await db
          .select({ n: sql<number>`count(*)` })
          .from(finPayableView)
          .leftJoin(finDocuments, eq(finPayableView.documentId, finDocuments.id))
          .leftJoin(recon, eq(recon.documentId, finPayableView.documentId))
          .leftJoin(finSupplierView, eq(finPayableView.supplierRef, finSupplierView.supplierRef))
          .where(where);
        const total = totalRows[0]?.n ?? 0;

        const direction = filter.order === 'dueDate:asc' ? asc : desc;

        const rows = await db
          .select({
            payableId: finPayableView.payableId,
            documentId: finPayableView.documentId,
            code: finDocuments.documentNumber,
            status: displayStatus,
            dueDate: finPayableView.dueDate,
            payeeKind: finDocuments.payeeKind,
            supplierRef: finPayableView.supplierRef,
            supplierName: finSupplierView.name,
            costCenterRef: finPayableView.costCenterRef,
            costCenterName: finCostCenters.name,
            categoryRef: finPayableView.categoryRef,
            categoryName: finCategories.name,
            subcategoryRef: finPayableView.subcategoryRef,
            subcategoryName: subcategory.name,
            valueCents: finPayableView.valueCents,
            contractRef: finPayableView.contractRef,
          })
          .from(finPayableView)
          .leftJoin(finDocuments, eq(finPayableView.documentId, finDocuments.id))
          .leftJoin(recon, eq(recon.documentId, finPayableView.documentId))
          .leftJoin(finSupplierView, eq(finPayableView.supplierRef, finSupplierView.supplierRef))
          .leftJoin(finCostCenters, eq(finPayableView.costCenterRef, finCostCenters.id))
          .leftJoin(finCategories, eq(finPayableView.categoryRef, finCategories.id))
          .leftJoin(subcategory, eq(finPayableView.subcategoryRef, subcategory.id))
          .where(where)
          .orderBy(direction(finPayableView.dueDate), direction(finPayableView.payableId))
          .limit(pageSize)
          .offset((page - 1) * pageSize);

        const items: GeneralReportRow[] = rows.map((row) => ({
          payableId: row.payableId,
          documentId: row.documentId,
          code: row.code,
          tipo: 'a-pagar',
          status: row.status,
          dueDate: row.dueDate,
          payeeKind: toPayeeKind(row.payeeKind),
          supplierRef: row.supplierRef,
          supplierName: row.supplierName,
          costCenterRef: row.costCenterRef,
          costCenterName: row.costCenterName,
          categoryRef: row.categoryRef,
          categoryName: row.categoryName,
          subcategoryRef: row.subcategoryRef,
          subcategoryName: row.subcategoryName,
          valueCents: row.valueCents,
          contractRef: row.contractRef,
        }));

        return ok({ items, page, pageSize, total });
      } catch (cause) {
        process.stderr.write(`[fin-general-report:list] ${String(cause)}\n`);
        return err('general-report-read-failure');
      }
    },
    close: async () => handle.close(),
  });
};
