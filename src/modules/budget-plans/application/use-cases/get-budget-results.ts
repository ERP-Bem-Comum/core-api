import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as Money from '../../../../shared/kernel/money.ts';
import * as BudgetId from '../../domain/shared/budget-id.ts';
import * as ExerciseMonth from '../../domain/shared/exercise-month.ts';
import type { BudgetResult } from '../../domain/budget-result/budget-result.ts';
import type {
  BudgetResultRepository,
  BudgetResultRepositoryError,
} from '../../domain/budget-result/repository.ts';

export type GetBudgetResultsError =
  | BudgetId.BudgetIdError
  | ExerciseMonth.ExerciseMonthError
  | BudgetResultRepositoryError
  | 'budget-results-total-exceeds-safe-integer';

export type GetBudgetResultsView = Readonly<{
  items: readonly BudgetResult[];
  total: Money.Money;
}>;

export type GetBudgetResultsDeps = Readonly<{ budgetResultRepo: BudgetResultRepository }>;

export const getBudgetResults =
  (deps: GetBudgetResultsDeps) =>
  async (
    budgetIdRaw: string,
    monthRaw?: number,
  ): Promise<Result<GetBudgetResultsView, GetBudgetResultsError>> => {
    const budgetId = BudgetId.rehydrate(budgetIdRaw);
    if (!budgetId.ok) return budgetId;

    let month: ExerciseMonth.ExerciseMonth | undefined = undefined;
    if (monthRaw !== undefined) {
      const parsed = ExerciseMonth.parse(monthRaw);
      if (!parsed.ok) return parsed;
      month = parsed.value;
    }

    const list = await deps.budgetResultRepo.listByBudgetId(budgetId.value);
    if (!list.ok) return list;

    const items = month === undefined ? list.value : list.value.filter((r) => r.month === month);

    const total = Money.sum(items.map((r) => r.value));
    if (!total.ok) return err('budget-results-total-exceeds-safe-integer');
    return ok({ items, total: total.value });
  };
