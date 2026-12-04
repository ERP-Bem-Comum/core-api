import type { Result } from '../../../../shared/primitives/result.ts';
import type { BudgetPlanId } from '../shared/budget-plan-id.ts';
import type { BudgetId } from '../shared/budget-id.ts';
import type { ProgramRef } from '../shared/refs.ts';
import type { BudgetPlan } from './types.ts';
import type { BudgetPlanStatus } from './status.ts';
import type { BudgetPlansModuleEvent } from '../../public-api/events.ts';
import type { OutboxAppendError } from '../../application/ports/outbox.ts';

export type BudgetPlanRepositoryError =
  | 'budget-plan-repo-unavailable'
  | 'budget-plan-already-exists'
  | OutboxAppendError;

export type ListBudgetPlansQuery = Readonly<{
  page: number;
  limit: number;
  year?: number;
  status?: BudgetPlanStatus;
  programRef?: ProgramRef;
  rootsOnly?: boolean;
}>;

export type BudgetPlanPage = Readonly<{
  items: readonly BudgetPlan[];
  total: number;
}>;

export type ListApprovedByYearQuery = Readonly<{
  year: number;
  programRef?: ProgramRef;
}>;

export type BudgetPlanRepository = Readonly<{
  findById: (id: BudgetPlanId) => Promise<Result<BudgetPlan | null, BudgetPlanRepositoryError>>;
  listChildren: (
    parentId: BudgetPlanId,
  ) => Promise<Result<readonly BudgetPlan[], BudgetPlanRepositoryError>>;
  findRootByYearAndProgram: (
    year: number,
    programRef: ProgramRef,
  ) => Promise<Result<BudgetPlan | null, BudgetPlanRepositoryError>>;
  listPaged: (
    query: ListBudgetPlansQuery,
  ) => Promise<Result<BudgetPlanPage, BudgetPlanRepositoryError>>;
  listApprovedByYear: (
    query: ListApprovedByYearQuery,
  ) => Promise<Result<readonly BudgetPlan[], BudgetPlanRepositoryError>>;
  listYears: () => Promise<Result<readonly number[], BudgetPlanRepositoryError>>;
  save: (
    plan: BudgetPlan,
    events: readonly BudgetPlansModuleEvent[],
  ) => Promise<Result<void, BudgetPlanRepositoryError>>;
  create: (
    plan: BudgetPlan,
    events: readonly BudgetPlansModuleEvent[],
  ) => Promise<Result<void, BudgetPlanRepositoryError>>;
  removeBudget: (
    plan: BudgetPlan,
    budgetId: BudgetId,
    events: readonly BudgetPlansModuleEvent[],
  ) => Promise<Result<void, BudgetPlanRepositoryError>>;
  remove: (
    planId: BudgetPlanId,
  ) => Promise<Result<void, BudgetPlanRepositoryError | 'budget-plan-has-children'>>;
}>;
