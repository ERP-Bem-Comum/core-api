import { and, asc, eq, or, sql, type SQL } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  PlannedAmountsReadPort,
  PlannedAmountsFilter,
  PlannedAmountRow,
  BudgetPlansReadError,
} from '#src/modules/budget-plans/application/ports/planned-amounts-read.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import * as schema from '../schemas/mysql.ts';

const MONTHS_CALENDAR: SQL = sql`(
  SELECT 1 AS m UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
  UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
  UNION ALL SELECT 9 UNION ALL SELECT 10 UNION ALL SELECT 11 UNION ALL SELECT 12
) AS cal`;

const CALENDAR_MONTH: SQL<string | number> = sql<string | number>`cal.m`;

export const createDrizzlePlannedAmountsReader = (
  handle: BudgetPlansMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): PlannedAmountsReadPort => {
  const { db } = handle;

  const listPlannedAmounts = async (
    filter: PlannedAmountsFilter,
  ): Promise<Result<readonly PlannedAmountRow[], BudgetPlansReadError>> => {
    const planConditions: SQL[] = [];
    if (filter.budgetPlanId !== undefined) {
      planConditions.push(eq(schema.budgetPlans.id, filter.budgetPlanId));
    }
    if (filter.year !== undefined) {
      planConditions.push(eq(schema.budgetPlans.year, filter.year));
    }
    if (filter.programRef !== undefined) {
      planConditions.push(eq(schema.budgetPlans.programRef, filter.programRef));
    }

    const networkConditions: SQL[] = [];
    if (filter.partnerStateRef !== undefined) {
      const stateCondition = and(
        eq(schema.budgets.partnerKind, 'state'),
        eq(schema.budgets.partnerRef, filter.partnerStateRef),
      );
      if (stateCondition !== undefined) networkConditions.push(stateCondition);
    }
    if (filter.partnerMunicipalityRef !== undefined) {
      const municipalityCondition = and(
        eq(schema.budgets.partnerKind, 'municipality'),
        eq(schema.budgets.partnerRef, filter.partnerMunicipalityRef),
      );
      if (municipalityCondition !== undefined) networkConditions.push(municipalityCondition);
    }

    const budgetJoinConditions: SQL[] = [eq(schema.budgets.budgetPlanId, schema.budgetPlans.id)];
    if (networkConditions.length > 0) {
      const networkOr = or(...networkConditions);
      if (networkOr !== undefined) budgetJoinConditions.push(networkOr);
    }

    try {
      const rows = await db
        .select({
          budgetPlanId: schema.budgetPlans.id,
          costCenterId: schema.costCenters.id,
          costCenterName: schema.costCenters.name,
          categoryId: schema.categories.id,
          categoryName: schema.categories.name,
          subcategoryId: schema.subcategories.id,
          subcategoryName: schema.subcategories.name,
          month: CALENDAR_MONTH,
          plannedCents: sql<string | number>`coalesce(sum(${schema.budgetResults.valueCents}), 0)`,
        })
        .from(schema.budgetPlans)
        .innerJoin(schema.costCenters, eq(schema.costCenters.budgetPlanId, schema.budgetPlans.id))
        .innerJoin(schema.categories, eq(schema.categories.costCenterId, schema.costCenters.id))
        .innerJoin(schema.subcategories, eq(schema.subcategories.categoryId, schema.categories.id))
        .crossJoin(MONTHS_CALENDAR)
        .leftJoin(schema.budgets, and(...budgetJoinConditions))
        .leftJoin(
          schema.budgetResults,
          and(
            eq(schema.budgetResults.subcategoryId, schema.subcategories.id),
            eq(schema.budgetResults.budgetId, schema.budgets.id),
            sql`${schema.budgetResults.month} = cal.m`,
          ),
        )
        .where(planConditions.length > 0 ? and(...planConditions) : undefined)
        .groupBy(
          schema.budgetPlans.id,
          schema.costCenters.id,
          schema.costCenters.name,
          schema.categories.id,
          schema.categories.name,
          schema.subcategories.id,
          schema.subcategories.name,
          CALENDAR_MONTH,
        )
        .orderBy(
          asc(schema.costCenters.name),
          asc(schema.costCenters.id),
          asc(schema.categories.name),
          asc(schema.categories.id),
          asc(schema.subcategories.name),
          asc(schema.subcategories.id),
          asc(CALENDAR_MONTH),
        );

      return ok(
        rows.map((r) => ({
          budgetPlanId: r.budgetPlanId,
          costCenterId: r.costCenterId,
          costCenterName: r.costCenterName,
          categoryId: r.categoryId,
          categoryName: r.categoryName,
          subcategoryId: r.subcategoryId,
          subcategoryName: r.subcategoryName,
          month: Number(r.month),
          plannedCents: Number(r.plannedCents),
        })),
      );
    } catch (cause) {
      process.stderr.write(`[budget-plans-read:listPlannedAmounts] ${String(cause)}\n`);
      return err('budget-plans-read-query-failed');
    }
  };

  return { listPlannedAmounts };
};
