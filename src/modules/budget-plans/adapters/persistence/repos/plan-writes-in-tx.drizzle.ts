import { eq } from 'drizzle-orm';
import type { BudgetPlan } from '#src/modules/budget-plans/domain/budget-plan/types.ts';
import type { CostStructure } from '#src/modules/budget-plans/domain/cost-structure/types.ts';
import type { BudgetResult } from '#src/modules/budget-plans/domain/budget-result/budget-result.ts';
import type { BudgetPlansModuleEvent } from '#src/modules/budget-plans/public-api/events.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import * as schema from '../schemas/mysql.ts';
import { budgetPlanToInsert, budgetToInsert } from '../mappers/budget-plan.mapper.ts';
import { costStructureToRows } from '../mappers/cost-structure.mapper.ts';
import { budgetResultToInsert } from '../mappers/budget-result.mapper.ts';
import { appendOutboxInTx } from './outbox-repository.drizzle.ts';

type Db = BudgetPlansMysqlHandle['db'];
export type PlanTx = Parameters<Parameters<Db['transaction']>[0]>[0];

const replaceBudgetsInTx = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  tx: PlanTx,
  plan: BudgetPlan,
): Promise<void> => {
  const planId = plan.id as unknown as string;
  await tx.delete(schema.budgets).where(eq(schema.budgets.budgetPlanId, planId));
  if (plan.budgets.length > 0) {
    await tx.insert(schema.budgets).values(plan.budgets.map((b) => budgetToInsert(b, plan.id)));
  }
};

export const upsertPlanInTx = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  tx: PlanTx,
  plan: BudgetPlan,
  events: readonly BudgetPlansModuleEvent[],
): Promise<void> => {
  const row = budgetPlanToInsert(plan);
  const existing = await tx
    .select({ id: schema.budgetPlans.id })
    .from(schema.budgetPlans)
    .where(eq(schema.budgetPlans.id, row.id))
    .for('update');

  if (existing.length > 0) {
    await tx.update(schema.budgetPlans).set(row).where(eq(schema.budgetPlans.id, row.id));
  } else {
    await tx.insert(schema.budgetPlans).values(row);
  }
  await replaceBudgetsInTx(tx, plan);
  await appendOutboxInTx(tx, schema, events);
};

export const insertNewPlanInTx = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  tx: PlanTx,
  plan: BudgetPlan,
  events: readonly BudgetPlansModuleEvent[],
): Promise<void> => {
  await tx.insert(schema.budgetPlans).values(budgetPlanToInsert(plan));
  if (plan.budgets.length > 0) {
    await tx.insert(schema.budgets).values(plan.budgets.map((b) => budgetToInsert(b, plan.id)));
  }
  await appendOutboxInTx(tx, schema, events);
};

export const writeTreeInTx = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  tx: PlanTx,
  structure: CostStructure,
): Promise<void> => {
  const rows = costStructureToRows(structure);
  const planId = structure.budgetPlanId as unknown as string;

  await tx.delete(schema.costCenters).where(eq(schema.costCenters.budgetPlanId, planId));
  if (rows.costCenters.length > 0)
    await tx.insert(schema.costCenters).values([...rows.costCenters]);
  if (rows.categories.length > 0) await tx.insert(schema.categories).values([...rows.categories]);
  if (rows.subcategories.length > 0)
    await tx.insert(schema.subcategories).values([...rows.subcategories]);
};

const RESULTS_PER_INSERT = 500;

export const insertResultsInTx = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  tx: PlanTx,
  results: readonly BudgetResult[],
): Promise<void> => {
  const rows = results.map(budgetResultToInsert);
  for (let start = 0; start < rows.length; start += RESULTS_PER_INSERT) {
    await tx.insert(schema.budgetResults).values(rows.slice(start, start + RESULTS_PER_INSERT));
  }
};

export type MysqlErrorInfo = Readonly<{
  errno: number | null;
  code: string | null;
  key: string | null;
}>;

const constraintNameOf = (sqlMessage: string): string | null =>
  /for key '([^']+)'/.exec(sqlMessage)?.[1] ?? /CONSTRAINT `([^`]+)`/.exec(sqlMessage)?.[1] ?? null;

export const mysqlErrorOf = (e: unknown): MysqlErrorInfo => {
  for (const c of [e, e instanceof Error ? e.cause : undefined]) {
    if (typeof c !== 'object' || c === null) continue;
    const obj = c as Record<string, unknown>;
    if (typeof obj['errno'] !== 'number') continue;
    const message = typeof obj['sqlMessage'] === 'string' ? obj['sqlMessage'] : '';
    const key = constraintNameOf(message);
    return {
      errno: obj['errno'],
      code: typeof obj['code'] === 'string' ? obj['code'] : null,
      key,
    };
  }
  return { errno: null, code: null, key: null };
};

export const isPlanVersionDuplicate = (e: unknown): boolean => {
  const info = mysqlErrorOf(e);
  return (
    info.errno === 1062 && (info.key ?? '').endsWith('bgp_budget_plans_year_program_ref_version_uq')
  );
};

export const retryOnceOnDeadlock = async <T>(op: () => Promise<T>): Promise<T> => {
  try {
    return await op();
  } catch (cause) {
    if (mysqlErrorOf(cause).errno !== 1213) throw cause;
    return op();
  }
};

const DRIZZLE_QUERY_PREFIX = 'Failed query';

export const describeDbError = (e: unknown): string => {
  const info = mysqlErrorOf(e);
  if (info.errno !== null) {
    return `errno=${String(info.errno)} code=${info.code ?? '-'} key=${info.key ?? '-'}`;
  }
  if (!(e instanceof Error)) return 'erro desconhecido';
  if (!e.message.startsWith(DRIZZLE_QUERY_PREFIX)) return `${e.name}: ${e.message}`;
  const cause = e.cause;
  return cause instanceof Error
    ? `${cause.name}: ${cause.message}`
    : `${e.name}: falha de query sem causa do driver`;
};
