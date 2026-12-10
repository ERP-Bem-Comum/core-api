import { type Result, err } from '../../../../shared/primitives/result.ts';
import * as BudgetPlanId from '../../domain/shared/budget-plan-id.ts';
import { BudgetPlan } from '../../domain/budget-plan/budget-plan.ts';
import type { BudgetPlanError } from '../../domain/budget-plan/errors.ts';
import type {
  BudgetPlanRepository,
  BudgetPlanRepositoryError,
} from '../../domain/budget-plan/repository.ts';

export type DeleteBudgetPlanCommand = Readonly<{
  budgetPlanId: string;
}>;

export type DeleteBudgetPlanError =
  | BudgetPlanId.BudgetPlanIdError
  | 'budget-plan-not-found'
  | BudgetPlanError
  | BudgetPlanRepositoryError;

export type DeleteBudgetPlanDeps = Readonly<{
  planRepo: BudgetPlanRepository;
}>;

export const deleteBudgetPlan =
  (deps: DeleteBudgetPlanDeps) =>
  async (cmd: DeleteBudgetPlanCommand): Promise<Result<void, DeleteBudgetPlanError>> => {
    const planId = BudgetPlanId.rehydrate(cmd.budgetPlanId);
    if (!planId.ok) return planId;

    const found = await deps.planRepo.findById(planId.value);
    if (!found.ok) return found;
    if (found.value === null) return err('budget-plan-not-found');

    const children = await deps.planRepo.listChildren(planId.value);
    if (!children.ok) return children;

    const allowed = BudgetPlan.remove(found.value, children.value);
    if (!allowed.ok) return allowed;

    return deps.planRepo.remove(planId.value);
  };
