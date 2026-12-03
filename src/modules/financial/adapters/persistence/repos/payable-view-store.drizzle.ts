import { inArray, sql, eq, and, desc, isNotNull } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { Clock } from '#src/shared/ports/clock.ts';
import type {
  PayableViewStore,
  PayableViewStoreError,
} from '#src/modules/financial/application/ports/payable-view-store.ts';
import type { PayableView } from '#src/modules/financial/domain/payable-view/types.ts';
import { rowToPayableView } from '#src/modules/financial/adapters/persistence/mappers/payable-view.mapper.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finPayableView } from '../schemas/mysql.ts';

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-payable-view-store] ${op} failed: ${String(cause)}\n`);
};

const incoming = (column: string): ReturnType<typeof sql.raw> => sql.raw(`values(\`${column}\`)`);

export const createDrizzlePayableViewStore = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  clock: Clock,
): PayableViewStore => {
  const { db } = handle;

  return {
    upsert: async (viewRows, occurredAt): Promise<Result<void, PayableViewStoreError>> => {
      if (viewRows.length === 0) return ok(undefined);
      try {
        const now = clock.now();
        const fresher = sql`${incoming('occurred_at')} >= ${finPayableView.occurredAt}`;
        await db
          .insert(finPayableView)
          .values(
            viewRows.map((r) => ({
              payableId: r.payableId,
              documentId: r.documentId,
              kind: r.kind,
              retentionType: r.retentionType,
              supplierRef: r.supplierRef,
              contractRef: r.contractRef,
              categoryRef: r.categoryRef,
              budgetPlanRef: r.budgetPlanRef,
              subcategoryRef: r.subcategoryRef,
              costCenterRef: r.costCenterRef,
              programRef: r.programRef,
              valueCents: r.valueCents,
              dueDate: r.dueDate,
              status: r.status,
              debitAccountRef: r.debitAccountRef,
              paidAt: r.paidAt,
              updatedAt: now,
              occurredAt,
            })),
          )
          .onDuplicateKeyUpdate({
            set: {
              documentId: sql`if(${fresher}, ${incoming('document_id')}, ${finPayableView.documentId})`,
              kind: sql`if(${fresher}, ${incoming('kind')}, ${finPayableView.kind})`,
              retentionType: sql`if(${fresher}, ${incoming('retention_type')}, ${finPayableView.retentionType})`,
              supplierRef: sql`if(${fresher}, ${incoming('supplier_ref')}, ${finPayableView.supplierRef})`,
              contractRef: sql`if(${fresher}, ${incoming('contract_ref')}, ${finPayableView.contractRef})`,
              categoryRef: sql`if(${fresher}, ${incoming('category_ref')}, ${finPayableView.categoryRef})`,
              budgetPlanRef: sql`if(${fresher}, ${incoming('budget_plan_ref')}, ${finPayableView.budgetPlanRef})`,
              subcategoryRef: sql`if(${fresher}, ${incoming('subcategory_ref')}, ${finPayableView.subcategoryRef})`,
              costCenterRef: sql`if(${fresher}, ${incoming('cost_center_ref')}, ${finPayableView.costCenterRef})`,
              programRef: sql`if(${fresher}, ${incoming('program_ref')}, ${finPayableView.programRef})`,
              valueCents: sql`if(${fresher}, ${incoming('value_cents')}, ${finPayableView.valueCents})`,
              dueDate: sql`if(${fresher}, ${incoming('due_date')}, ${finPayableView.dueDate})`,
              debitAccountRef: sql`if(${fresher}, ${incoming('debit_account_ref')}, ${finPayableView.debitAccountRef})`,
              updatedAt: sql`if(${fresher}, ${incoming('updated_at')}, ${finPayableView.updatedAt})`,
              occurredAt: sql`if(${fresher}, ${incoming('occurred_at')}, ${finPayableView.occurredAt})`,
            },
          });
        return ok(undefined);
      } catch (cause) {
        logStore('upsert', cause);
        return err('payable-view-store-unavailable');
      }
    },

    updateStatus: async (payableIds, status): Promise<Result<void, PayableViewStoreError>> => {
      if (payableIds.length === 0) return ok(undefined);
      try {
        await db
          .update(finPayableView)
          .set({ status, updatedAt: clock.now() })
          .where(inArray(finPayableView.payableId, [...payableIds]));
        return ok(undefined);
      } catch (cause) {
        logStore('updateStatus', cause);
        return err('payable-view-store-unavailable');
      }
    },

    markPaid: async (payableIds, paidAt): Promise<Result<void, PayableViewStoreError>> => {
      if (payableIds.length === 0) return ok(undefined);
      try {
        await db
          .update(finPayableView)
          .set({ status: 'Paid', paidAt, updatedAt: clock.now() })
          .where(inArray(finPayableView.payableId, [...payableIds]));
        return ok(undefined);
      } catch (cause) {
        logStore('markPaid', cause);
        return err('payable-view-store-unavailable');
      }
    },

    unmarkPaid: async (payableIds, status): Promise<Result<void, PayableViewStoreError>> => {
      if (payableIds.length === 0) return ok(undefined);
      try {
        await db
          .update(finPayableView)
          .set({ status, paidAt: null, updatedAt: clock.now() })
          .where(inArray(finPayableView.payableId, [...payableIds]));
        return ok(undefined);
      } catch (cause) {
        logStore('unmarkPaid', cause);
        return err('payable-view-store-unavailable');
      }
    },

    list: async (): Promise<Result<readonly PayableView[], PayableViewStoreError>> => {
      try {
        const dbRows = await db.select().from(finPayableView);
        const out: PayableView[] = [];
        for (const row of dbRows) {
          const mapped = rowToPayableView(row);
          if (!mapped.ok) {
            logStore('list:map', mapped.error);
            return err('payable-view-row-invalid');
          }
          out.push(mapped.value);
        }
        return ok(out);
      } catch (cause) {
        logStore('list', cause);
        return err('payable-view-store-unavailable');
      }
    },

    listRecentPaid: async (
      limit,
    ): Promise<Result<readonly PayableView[], PayableViewStoreError>> => {
      try {
        const dbRows = await db
          .select()
          .from(finPayableView)
          .where(and(eq(finPayableView.status, 'Paid'), isNotNull(finPayableView.paidAt)))
          .orderBy(desc(finPayableView.paidAt))
          .limit(limit);
        const out: PayableView[] = [];
        for (const row of dbRows) {
          const mapped = rowToPayableView(row);
          if (!mapped.ok) {
            logStore('listRecentPaid:map', mapped.error);
            return err('payable-view-row-invalid');
          }
          out.push(mapped.value);
        }
        return ok(out);
      } catch (cause) {
        logStore('listRecentPaid', cause);
        return err('payable-view-store-unavailable');
      }
    },
  };
};
