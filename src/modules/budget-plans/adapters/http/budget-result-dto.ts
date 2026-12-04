import type { BudgetResult } from '#src/modules/budget-plans/domain/budget-result/budget-result.ts';
import type { BudgetResultResponseDto } from './schemas.ts';

export const budgetResultToDto = (result: BudgetResult): BudgetResultResponseDto => ({
  id: String(result.id),
  budgetId: String(result.budgetId),
  subcategoryId: String(result.subcategoryId),
  month: result.month,
  model: result.model,
  valueInCents: result.value.cents,
});
