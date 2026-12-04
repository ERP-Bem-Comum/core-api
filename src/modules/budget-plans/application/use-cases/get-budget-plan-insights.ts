import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as BudgetPlanId from '../../domain/shared/budget-plan-id.ts';
import type {
  BudgetPlanRepository,
  BudgetPlanRepositoryError,
} from '../../domain/budget-plan/repository.ts';
import type {
  BudgetResultRepository,
  BudgetResultSumError,
} from '../../domain/budget-result/repository.ts';
import type {
  RealizedByPlanReader,
  RealizedByPlanReadError,
} from '../ports/realized-by-plan-reader.ts';
import { planTotal, budgetIdsOf, type PlanTotalError } from '../read-models/plan-total.ts';

export type YearTotal = Readonly<{
  year: number;
  totalInCents: number;
  realizedInCents: number;
}>;

export type BudgetPlanInsights = Readonly<{
  current: YearTotal;
  previousYears: readonly YearTotal[];
  networksCount: number;
}>;

export type GetBudgetPlanInsightsError =
  | BudgetPlanId.BudgetPlanIdError
  | 'budget-plan-not-found'
  | BudgetPlanRepositoryError
  | BudgetResultSumError
  | PlanTotalError
  | RealizedByPlanReadError;

export type GetBudgetPlanInsightsDeps = Readonly<{
  planRepo: BudgetPlanRepository;
  budgetResultRepo: BudgetResultRepository;
  realizedReader: RealizedByPlanReader;
}>;

const LOOKBACK_LIMIT = 100;

export const getBudgetPlanInsights =
  (deps: GetBudgetPlanInsightsDeps) =>
  async (planIdRaw: string): Promise<Result<BudgetPlanInsights, GetBudgetPlanInsightsError>> => {
    const planId = BudgetPlanId.rehydrate(planIdRaw);
    if (!planId.ok) return planId;

    const found = await deps.planRepo.findById(planId.value);
    if (!found.ok) return found;
    if (found.value === null) return err('budget-plan-not-found');
    const plan = found.value;

    const page = await deps.planRepo.listPaged({
      page: 1,
      limit: LOOKBACK_LIMIT,
      programRef: plan.programRef,
    });
    if (!page.ok) return page;

    const previousPlans = page.value.items
      .filter((p) => p.parentId === null && p.year < plan.year)
      .toSorted((a, b) => b.year - a.year);

    const refs = [String(plan.id), ...previousPlans.map((p) => String(p.id))];
    const realized = await deps.realizedReader.getByPlans(refs);
    if (!realized.ok) return realized;
    const realizedByRef = realized.value;

    const sums = await deps.budgetResultRepo.sumByBudgetIds(budgetIdsOf([plan, ...previousPlans]));
    if (!sums.ok) return sums;

    const previousYears: YearTotal[] = [];
    for (const p of previousPlans) {
      const total = planTotal(p, sums.value);
      if (!total.ok) return total;
      previousYears.push({
        year: p.year,
        totalInCents: total.value.cents,
        realizedInCents: realizedByRef.get(String(p.id)) ?? 0,
      });
    }

    const currentTotal = planTotal(plan, sums.value);
    if (!currentTotal.ok) return currentTotal;

    return ok({
      current: {
        year: plan.year,
        totalInCents: currentTotal.value.cents,
        realizedInCents: realizedByRef.get(String(plan.id)) ?? 0,
      },
      previousYears,
      networksCount: plan.budgets.length,
    });
  };
