import type { Result } from '../../../../shared/primitives/result.ts';
import type { SubcategoryId } from '../../domain/cost-structure/subcategory-id.ts';
import type { BudgetId } from '../../domain/shared/budget-id.ts';
import type { LaunchType } from '../../domain/cost-structure/launch-type.ts';

export type SubcategoryLaunchTypeReadError =
  | 'subcategory-not-found'
  | 'subcategory-not-in-budget-plan'
  | 'subcategory-reader-unavailable';

export type SubcategoryLaunchTypeReader = Readonly<{
  launchTypeOf: (
    id: SubcategoryId,
    budgetId: BudgetId,
  ) => Promise<Result<LaunchType, SubcategoryLaunchTypeReadError>>;
}>;
