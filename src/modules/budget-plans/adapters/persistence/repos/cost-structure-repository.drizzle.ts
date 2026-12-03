import { eq, inArray } from 'drizzle-orm';
import process from 'node:process';
import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { BudgetPlanId } from '#src/modules/budget-plans/domain/shared/budget-plan-id.ts';
import { isBudgetPlanStatus } from '#src/modules/budget-plans/domain/budget-plan/status.ts';
import type { CostStructure } from '#src/modules/budget-plans/domain/cost-structure/types.ts';
import { empty } from '#src/modules/budget-plans/domain/cost-structure/cost-structure.ts';
import type {
  CostStructureRepository,
  CostStructureRepositoryError,
  CostStructureMutation,
  CostStructureMutateError,
} from '#src/modules/budget-plans/domain/cost-structure/repository.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import * as schema from '../schemas/mysql.ts';
import { costStructureFromRows } from '../mappers/cost-structure.mapper.ts';
import { writeTreeInTx, describeDbError, type PlanTx } from './plan-writes-in-tx.drizzle.ts';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, CostStructureRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[cost-structure-repo:${ctx}] ${describeDbError(cause)}\n`);
    return err('cost-structure-repo-unavailable');
  }
};

type Db = BudgetPlansMysqlHandle['db'];
type ReadExec = Db | PlanTx;

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
const selectTree = async (exec: ReadExec, id: BudgetPlanId): Promise<CostStructure> => {
  const planId = id as unknown as string;

  const costCenterRows = await exec
    .select()
    .from(schema.costCenters)
    .where(eq(schema.costCenters.budgetPlanId, planId))
    .orderBy(schema.costCenters.name, schema.costCenters.id);
  if (costCenterRows.length === 0) return empty(id);

  const ccIds = costCenterRows.map((r) => r.id);
  const categoryRows = await exec
    .select()
    .from(schema.categories)
    .where(inArray(schema.categories.costCenterId, ccIds))
    .orderBy(schema.categories.name, schema.categories.id);

  const subcategoryRows =
    categoryRows.length === 0
      ? []
      : await exec
          .select()
          .from(schema.subcategories)
          .where(
            inArray(
              schema.subcategories.categoryId,
              categoryRows.map((r) => r.id),
            ),
          )
          .orderBy(schema.subcategories.name, schema.subcategories.id);

  const mapped = costStructureFromRows(id, {
    costCenters: costCenterRows,
    categories: categoryRows,
    subcategories: subcategoryRows,
  });
  if (!mapped.ok) throw new Error(`cost-structure-mapper: ${mapped.error}`);
  return mapped.value;
};

export const createDrizzleCostStructureRepository = (
  handle: BudgetPlansMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): CostStructureRepository => {
  const db = handle.db;

  return {
    findByBudgetPlanId: async (id: BudgetPlanId) =>
      safe('findByBudgetPlanId', async () => selectTree(db, id)),

    mutate: async (
      budgetPlanId: BudgetPlanId,
      apply: CostStructureMutation,
    ): Promise<Result<CostStructure, CostStructureMutateError>> => {
      const planId = budgetPlanId as unknown as string;
      try {
        return await db.transaction(async (tx) => {
          const statusRows = await tx
            .select({ status: schema.budgetPlans.status })
            .from(schema.budgetPlans)
            .where(eq(schema.budgetPlans.id, planId))
            .for('update');

          const statusRaw = statusRows[0]?.status;
          if (statusRaw === undefined) return err('budget-plan-not-found');
          if (!isBudgetPlanStatus(statusRaw)) {
            throw new Error(`cost-structure-repo:mutate status inválido no banco: ${statusRaw}`);
          }

          const structure = await selectTree(tx, budgetPlanId);
          const applied = apply(structure, statusRaw);
          if (!applied.ok) return applied;

          await writeTreeInTx(tx, applied.value);
          return ok(applied.value);
        });
      } catch (cause) {
        process.stderr.write(`[cost-structure-repo:mutate] ${describeDbError(cause)}\n`);
        return err('cost-structure-repo-unavailable');
      }
    },

    save: async (structure: CostStructure) =>
      safe('save', async () => {
        await db.transaction(async (tx) => {
          await writeTreeInTx(tx, structure);
        });
      }),
  };
};
