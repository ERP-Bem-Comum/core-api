import type { Result } from '../../../../shared/primitives/result.ts';
import type { BudgetPlanId } from '../shared/budget-plan-id.ts';
import type { BudgetPlanStatus } from '../budget-plan/status.ts';
import type { CostStructure } from './types.ts';
import type { CostStructureError } from './errors.ts';

export type CostStructureRepositoryError = 'cost-structure-repo-unavailable';

export type CostStructureMutation = (
  structure: CostStructure,
  planStatus: BudgetPlanStatus,
) => Result<CostStructure, CostStructureError>;

export type CostStructureMutateError =
  | CostStructureRepositoryError
  | CostStructureError
  | 'budget-plan-not-found';

export type CostStructureRepository = Readonly<{
  findByBudgetPlanId: (
    id: BudgetPlanId,
  ) => Promise<Result<CostStructure, CostStructureRepositoryError>>;
  mutate: (
    budgetPlanId: BudgetPlanId,
    apply: CostStructureMutation,
  ) => Promise<Result<CostStructure, CostStructureMutateError>>;
  save: (structure: CostStructure) => Promise<Result<void, CostStructureRepositoryError>>;
}>;
