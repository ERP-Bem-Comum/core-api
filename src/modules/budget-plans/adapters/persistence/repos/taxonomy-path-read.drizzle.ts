import { eq } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  TaxonomyPathReadPort,
  TaxonomyPathRow,
} from '#src/modules/budget-plans/application/ports/taxonomy-path-read.ts';
import type { BudgetPlansReadError } from '#src/modules/budget-plans/application/ports/planned-amounts-read.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import * as schema from '../schemas/mysql.ts';

export const createDrizzleTaxonomyPathReader = (
  handle: BudgetPlansMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): TaxonomyPathReadPort => {
  const { db } = handle;

  return {
    findPathBySubcategory: async (
      subcategoryRef: string,
    ): Promise<Result<TaxonomyPathRow | null, BudgetPlansReadError>> => {
      if (subcategoryRef.length === 0) return ok(null);
      try {
        const rows = await db
          .select({
            subcategoryRef: schema.subcategories.id,
            subcategoryActive: schema.subcategories.active,
            categoryRef: schema.categories.id,
            categoryActive: schema.categories.active,
            costCenterRef: schema.costCenters.id,
            costCenterActive: schema.costCenters.active,
            budgetPlanRef: schema.budgetPlans.id,
            programRef: schema.budgetPlans.programRef,
          })
          .from(schema.subcategories)
          .innerJoin(schema.categories, eq(schema.categories.id, schema.subcategories.categoryId))
          .innerJoin(schema.costCenters, eq(schema.costCenters.id, schema.categories.costCenterId))
          .innerJoin(schema.budgetPlans, eq(schema.budgetPlans.id, schema.costCenters.budgetPlanId))
          .where(eq(schema.subcategories.id, subcategoryRef))
          .limit(1);

        const row = rows[0];
        if (row === undefined) return ok(null);

        return ok({
          subcategoryRef: row.subcategoryRef,
          categoryRef: row.categoryRef,
          costCenterRef: row.costCenterRef,
          budgetPlanRef: row.budgetPlanRef,
          programRef: row.programRef,
          active: row.subcategoryActive && row.categoryActive && row.costCenterActive,
        });
      } catch (cause) {
        process.stderr.write(`[budget-plans-read:findPathBySubcategory] ${String(cause)}\n`);
        return err('budget-plans-read-query-failed');
      }
    },
  };
};
