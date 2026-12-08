import { type Result, ok } from '../../../../shared/primitives/result.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import type { LaunchType } from '../cost-structure/launch-type.ts';
import type { BudgetId } from '../shared/budget-id.ts';
import type { ExerciseMonth } from '../shared/exercise-month.ts';
import type { SubcategoryId } from '../cost-structure/subcategory-id.ts';
import type { BudgetResultId } from './budget-result-id.ts';
import {
  type CalcModelInput,
  type CalcError,
  type CalcMismatchError,
  calculate,
  ensureMatchesLaunchType,
} from './calc-model.ts';

export type BudgetResult = Readonly<{
  id: BudgetResultId;
  budgetId: BudgetId;
  subcategoryId: SubcategoryId;
  month: ExerciseMonth;
  model: LaunchType;
  value: Money;
}>;

export type CreateBudgetResultParams = Readonly<{
  id: BudgetResultId;
  budgetId: BudgetId;
  subcategoryId: SubcategoryId;
  month: ExerciseMonth;
  input: CalcModelInput;
  subcategoryLaunchType: LaunchType;
}>;

export type BudgetResultError = CalcMismatchError | CalcError;

export const create = (
  params: CreateBudgetResultParams,
): Result<BudgetResult, BudgetResultError> => {
  const matched = ensureMatchesLaunchType(params.input, params.subcategoryLaunchType);
  if (!matched.ok) return matched;

  const value = calculate(params.input);
  if (!value.ok) return value;

  return ok({
    id: params.id,
    budgetId: params.budgetId,
    subcategoryId: params.subcategoryId,
    month: params.month,
    model: params.input.kind,
    value: value.value,
  });
};

export type CloneBudgetResultParams = Readonly<{
  id: BudgetResultId;
  budgetId: BudgetId;
  subcategoryId: SubcategoryId;
}>;

export const clone = (source: BudgetResult, params: CloneBudgetResultParams): BudgetResult => ({
  id: params.id,
  budgetId: params.budgetId,
  subcategoryId: params.subcategoryId,
  month: source.month,
  model: source.model,
  value: source.value,
});
