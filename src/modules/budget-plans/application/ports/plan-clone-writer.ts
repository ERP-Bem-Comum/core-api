import type { Result } from '../../../../shared/primitives/result.ts';
import type { BudgetPlan } from '../../domain/budget-plan/types.ts';
import type { CostStructure } from '../../domain/cost-structure/types.ts';
import type { BudgetResult } from '../../domain/budget-result/budget-result.ts';
import type { BudgetPlansModuleEvent } from '../../public-api/events.ts';

export type PlanCloneWriteError = 'plan-clone-write-unavailable' | 'budget-plan-already-exists';

export type ClonedPlanContent = Readonly<{
  plan: BudgetPlan;
  events: readonly BudgetPlansModuleEvent[];
  structure: CostStructure;
  results: readonly BudgetResult[];
}>;

export type PlanCloneWriter = Readonly<{
  write: (content: ClonedPlanContent) => Promise<Result<void, PlanCloneWriteError>>;
}>;
