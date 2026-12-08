import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import process from 'node:process';
import type { BudgetPlan } from '#src/modules/budget-plans/domain/budget-plan/types.ts';
import type {
  BudgetPlanRepository,
  BudgetPlanRepositoryError,
  BudgetPlanSaveError,
  ListBudgetPlansQuery,
  BudgetPlanPage,
} from '#src/modules/budget-plans/domain/budget-plan/repository.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import * as schema from '../schemas/mysql.ts';
import { budgetPlanFromRow } from '../mappers/budget-plan.mapper.ts';
import {
  updatePlanInTx,
  insertNewPlanInTx,
  retryOnceOnDeadlock,
  isPlanVersionDuplicate,
  describeDbError,
  mysqlErrorOf,
} from './plan-writes-in-tx.drizzle.ts';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, BudgetPlanRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    if (isPlanVersionDuplicate(cause)) return err('budget-plan-already-exists');
    process.stderr.write(`[budget-plan-repo:${ctx}] ${describeDbError(cause)}\n`);
    return err('budget-plan-repo-unavailable');
  }
};

const isParentRestrictViolation = (e: unknown): boolean => {
  const info = mysqlErrorOf(e);
  return info.errno === 1451 && info.key === 'bgp_budget_plans_parent_id_fk';
};

const safeRemove = async (
  op: () => Promise<void>,
): Promise<Result<void, BudgetPlanRepositoryError | 'budget-plan-has-children'>> => {
  try {
    await op();
    return ok(undefined);
  } catch (cause) {
    if (isParentRestrictViolation(cause)) return err('budget-plan-has-children');
    process.stderr.write(`[budget-plan-repo:remove] ${describeDbError(cause)}\n`);
    return err('budget-plan-repo-unavailable');
  }
};

const listWhere = (query: ListBudgetPlansQuery): SQL | undefined => {
  const clauses: SQL[] = [];
  if (query.year !== undefined) {
    clauses.push(eq(schema.budgetPlans.year, query.year));
  }
  if (query.status !== undefined) {
    clauses.push(eq(schema.budgetPlans.status, query.status));
  }
  if (query.programRef !== undefined) {
    clauses.push(eq(schema.budgetPlans.programRef, query.programRef as unknown as string));
  }
  if (query.rootsOnly === true) {
    clauses.push(isNull(schema.budgetPlans.parentId));
  }
  return clauses.length === 0 ? undefined : and(...clauses);
};

const hydrate = (
  row: Readonly<typeof schema.budgetPlans.$inferSelect>,
  budgetRows: readonly Readonly<typeof schema.budgets.$inferSelect>[],
): BudgetPlan => {
  const mapped = budgetPlanFromRow(row, budgetRows);
  if (!mapped.ok) throw new Error(`budget-plan-mapper: ${mapped.error}`);
  return mapped.value;
};

export const createDrizzleBudgetPlanRepository = (
  handle: BudgetPlansMysqlHandle,
): BudgetPlanRepository => {
  const db = handle.db;

  const budgetsOf = async (
    budgetPlanId: string,
  ): Promise<readonly Readonly<typeof schema.budgets.$inferSelect>[]> =>
    db.select().from(schema.budgets).where(eq(schema.budgets.budgetPlanId, budgetPlanId));

  const hydrateWithBudgets = async (
    planRows: readonly Readonly<typeof schema.budgetPlans.$inferSelect>[],
  ): Promise<BudgetPlan[]> => {
    if (planRows.length === 0) return [];
    const ids = planRows.map((r) => r.id);
    const budgetRows = await db
      .select()
      .from(schema.budgets)
      .where(inArray(schema.budgets.budgetPlanId, ids));
    const budgetsByPlan = Map.groupBy(budgetRows, (b) => b.budgetPlanId);
    return planRows.map((row) => hydrate(row, budgetsByPlan.get(row.id) ?? []));
  };

  return {
    findById: async (id) =>
      safe('findById', async () => {
        const rows = await db
          .select()
          .from(schema.budgetPlans)
          .where(eq(schema.budgetPlans.id, id as unknown as string))
          .limit(1);
        const row = rows[0];
        if (row === undefined) return null;
        return hydrate(row, await budgetsOf(row.id));
      }),

    listChildren: async (parentId) =>
      safe('listChildren', async () => {
        const rows = await db
          .select()
          .from(schema.budgetPlans)
          .where(eq(schema.budgetPlans.parentId, parentId as unknown as string));
        const children: BudgetPlan[] = [];
        for (const row of rows) {
          children.push(hydrate(row, await budgetsOf(row.id)));
        }
        return children;
      }),

    findRootByYearAndProgram: async (year, programRef) =>
      safe('findRootByYearAndProgram', async () => {
        const rows = await db
          .select()
          .from(schema.budgetPlans)
          .where(
            and(
              isNull(schema.budgetPlans.parentId),
              eq(schema.budgetPlans.year, year),
              eq(schema.budgetPlans.programRef, programRef as unknown as string),
            ),
          )
          .limit(1);
        const row = rows[0];
        if (row === undefined) return null;
        return hydrate(row, await budgetsOf(row.id));
      }),

    listPaged: async (query): Promise<Result<BudgetPlanPage, BudgetPlanRepositoryError>> =>
      safe('listPaged', async () => {
        const where = listWhere(query);
        const totalRows = await db
          .select({ total: sql<number>`count(*)` })
          .from(schema.budgetPlans)
          .where(where);
        const total = totalRows[0]?.total ?? 0;

        const offset = (query.page - 1) * query.limit;
        const planRows = await db
          .select()
          .from(schema.budgetPlans)
          .where(where)
          .orderBy(desc(schema.budgetPlans.updatedAt))
          .limit(query.limit)
          .offset(offset);

        if (planRows.length === 0) return { items: [], total };
        return { items: await hydrateWithBudgets(planRows), total };
      }),

    listApprovedByYear: async (query) =>
      safe('listApprovedByYear', async () => {
        const clauses: SQL[] = [
          eq(schema.budgetPlans.status, 'APROVADO'),
          eq(schema.budgetPlans.year, query.year),
        ];
        if (query.programRef !== undefined) {
          clauses.push(eq(schema.budgetPlans.programRef, query.programRef as unknown as string));
        }
        const planRows = await db
          .select()
          .from(schema.budgetPlans)
          .where(and(...clauses))
          .orderBy(asc(schema.budgetPlans.id));
        return hydrateWithBudgets(planRows);
      }),

    listYears: async () =>
      safe('listYears', async () => {
        const rows = await db
          .selectDistinct({ year: schema.budgetPlans.year })
          .from(schema.budgetPlans)
          .orderBy(asc(schema.budgetPlans.year));
        return rows.map((r) => r.year);
      }),

    save: async (plan, events): Promise<Result<void, BudgetPlanSaveError>> => {
      const updated = await safe('save', async () =>
        db.transaction(async (tx) => updatePlanInTx(tx, plan, events)),
      );
      if (!updated.ok) return updated;
      return updated.value ? ok(undefined) : err('budget-plan-not-found');
    },

    create: async (plan, events) =>
      safe('create', async () => {
        await retryOnceOnDeadlock(async () =>
          db.transaction(async (tx) => {
            await insertNewPlanInTx(tx, plan, events);
          }),
        );
      }),

    removeBudget: async (plan, budgetId, events): Promise<Result<void, BudgetPlanSaveError>> => {
      const removed = await safe('removeBudget', async () =>
        db.transaction(async (tx) => {
          if (!(await updatePlanInTx(tx, plan, events))) return false;
          await tx
            .delete(schema.budgetResults)
            .where(eq(schema.budgetResults.budgetId, budgetId as unknown as string));
          return true;
        }),
      );
      if (!removed.ok) return removed;
      return removed.value ? ok(undefined) : err('budget-plan-not-found');
    },

    remove: async (planId) =>
      safeRemove(async () => {
        const id = planId as unknown as string;
        await db.transaction(async (tx) => {
          await tx
            .select({ id: schema.budgetPlans.id })
            .from(schema.budgetPlans)
            .where(eq(schema.budgetPlans.id, id))
            .for('update');

          const budgetRows = await tx
            .select({ id: schema.budgets.id })
            .from(schema.budgets)
            .where(eq(schema.budgets.budgetPlanId, id));

          if (budgetRows.length > 0) {
            await tx.delete(schema.budgetResults).where(
              inArray(
                schema.budgetResults.budgetId,
                budgetRows.map((b) => b.id),
              ),
            );
          }

          await tx.delete(schema.budgetPlans).where(eq(schema.budgetPlans.id, id));
        });
      }),
  };
};
