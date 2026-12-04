import type { Result } from '../../../../shared/primitives/result.ts';
import type { BudgetId } from '../../domain/shared/budget-id.ts';

export type BudgetExistsReadError = 'budget-not-found' | 'budget-reader-unavailable';

export type BudgetExistsReader = Readonly<{
  exists: (id: BudgetId) => Promise<Result<void, BudgetExistsReadError>>;
}>;
