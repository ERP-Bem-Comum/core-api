import type { Result } from '../../../../shared/primitives/result.ts';
import type { BudgetPlansReadError } from './planned-amounts-read.ts';

export type TaxonomyPathRow = Readonly<{
  subcategoryRef: string;
  categoryRef: string;
  costCenterRef: string;
  budgetPlanRef: string;
  programRef: string;
  active: boolean;
}>;

export type TaxonomyPathReadPort = Readonly<{
  findPathBySubcategory: (
    subcategoryRef: string,
  ) => Promise<Result<TaxonomyPathRow | null, BudgetPlansReadError>>;
}>;
