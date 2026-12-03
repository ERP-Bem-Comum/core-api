import { ok, err } from '../../../../../shared/primitives/result.ts';
import type { BudgetId } from '../../../domain/shared/budget-id.ts';
import type { BudgetExistsReader } from '../../../application/ports/budget-exists-reader.ts';

export const InMemoryBudgetExistsReader = (
  existing: readonly string[],
  fromStore: (budgetId: string) => boolean = () => false,
): BudgetExistsReader => {
  const set = new Set(existing);
  return {
    exists: async (id: BudgetId) =>
      set.has(String(id)) || fromStore(String(id)) ? ok(undefined) : err('budget-not-found'),
  };
};
