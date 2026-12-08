import type { Budget } from '#src/modules/budget-plans/domain/budget-plan/types.ts';
import type { BudgetResponseDto } from './schemas.ts';

export const budgetToDto = (budget: Budget, valueInCents: number): BudgetResponseDto => ({
  id: String(budget.id),
  partner: { kind: budget.partner.kind, ref: String(budget.partner.ref) },
  valueInCents,
});
