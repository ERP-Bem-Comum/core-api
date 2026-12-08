import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import * as BudgetId from '../../domain/shared/budget-id.ts';
import * as CostCenterId from '../../domain/cost-structure/cost-center-id.ts';
import * as CategoryId from '../../domain/cost-structure/category-id.ts';
import * as SubcategoryId from '../../domain/cost-structure/subcategory-id.ts';
import * as BudgetResultId from '../../domain/budget-result/budget-result-id.ts';
import { BudgetPlan } from '../../domain/budget-plan/budget-plan.ts';
import type { BudgetPlan as BudgetPlanEntity } from '../../domain/budget-plan/types.ts';
import type { BudgetPlanError } from '../../domain/budget-plan/errors.ts';
import * as Money from '../../../../shared/kernel/money.ts';
import type { BudgetPlansModuleEvent } from '../../public-api/events.ts';
import { planTotal, type PlanTotalError } from '../read-models/plan-total.ts';
import * as CostStructure from '../../domain/cost-structure/cost-structure.ts';
import type {
  CostStructureRepository,
  CostStructureRepositoryError,
} from '../../domain/cost-structure/repository.ts';
import * as BudgetResult from '../../domain/budget-result/budget-result.ts';
import type {
  BudgetResultRepository,
  BudgetResultRepositoryError,
  BudgetResultSumError,
} from '../../domain/budget-result/repository.ts';
import type { PlanCloneWriter, PlanCloneWriteError } from '../ports/plan-clone-writer.ts';

export type ClonePlanContentError =
  | BudgetPlanError
  | CostStructureRepositoryError
  | BudgetResultRepositoryError
  | PlanCloneWriteError
  | 'budget-result-orphan-subcategory'
  | BudgetResultSumError
  | PlanTotalError;

export type ClonePlanContentOutcome = Readonly<{ plan: BudgetPlanEntity; totalInCents: number }>;

export type ClonePlanContentDeps = Readonly<{
  costStructureRepo: CostStructureRepository;
  budgetResultRepo: BudgetResultRepository;
  planCloneWriter: PlanCloneWriter;
}>;

export type ClonePlanContentInput = Readonly<{
  source: BudgetPlanEntity;
  target: BudgetPlanEntity;
  now: Date;
  actor: UserRef;
  events?: readonly BudgetPlansModuleEvent[];
}>;

export const clonePlanContent =
  (deps: ClonePlanContentDeps) =>
  async ({
    source,
    target,
    now,
    actor,
    events = [],
  }: ClonePlanContentInput): Promise<Result<ClonePlanContentOutcome, ClonePlanContentError>> => {
    const budgetPairs: Readonly<{ sourceId: string; newId: BudgetId.BudgetId }>[] = [];
    let plan = target;
    for (const budget of source.budgets) {
      const newBudgetId = BudgetId.generate();
      budgetPairs.push({ sourceId: String(budget.id), newId: newBudgetId });
      const added = BudgetPlan.addBudget(
        plan,
        { id: newBudgetId, partner: budget.partner },
        now,
        actor,
      );
      if (!added.ok) return added;
      plan = added.value.plan;
    }

    const sourceResults = await deps.budgetResultRepo.listByBudgetIds(
      source.budgets.map((b) => b.id),
    );
    if (!sourceResults.ok) return sourceResults;

    const sourceStructure = await deps.costStructureRepo.findByBudgetPlanId(source.id);
    if (!sourceStructure.ok) return sourceStructure;
    const cloned = CostStructure.clone(sourceStructure.value, target.id, {
      costCenter: () => CostCenterId.generate(),
      category: () => CategoryId.generate(),
      subcategory: () => SubcategoryId.generate(),
    });

    const resultsBySourceBudget = Map.groupBy(sourceResults.value, (result) =>
      String(result.budgetId),
    );

    const results: BudgetResult.BudgetResult[] = [];
    const sums = new Map<string, Money.Money>();
    for (const { sourceId, newId } of budgetPairs) {
      const group = resultsBySourceBudget.get(sourceId) ?? [];
      for (const result of group) {
        const newSubcategoryId = cloned.subcategoryIdMap.get(String(result.subcategoryId));
        if (newSubcategoryId === undefined) return err('budget-result-orphan-subcategory');
        results.push(
          BudgetResult.clone(result, {
            id: BudgetResultId.generate(),
            budgetId: newId,
            subcategoryId: newSubcategoryId,
          }),
        );
      }
      const summed = Money.sum(group.map((r) => r.value));
      if (!summed.ok) return err('budget-result-sum-exceeds-safe-integer');
      sums.set(String(newId), summed.value);
    }

    const total = planTotal(plan, sums);
    if (!total.ok) return total;

    const written = await deps.planCloneWriter.write({
      plan,
      events,
      structure: cloned.structure,
      results,
    });
    if (!written.ok) return written;

    return ok({ plan, totalInCents: total.value.cents });
  };
