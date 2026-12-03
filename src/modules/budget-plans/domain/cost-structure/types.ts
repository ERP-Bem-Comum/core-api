import type { BudgetPlanId } from '../shared/budget-plan-id.ts';
import type { CostCenterId } from './cost-center-id.ts';
import type { CategoryId } from './category-id.ts';
import type { SubcategoryId } from './subcategory-id.ts';
import type { CostDirection } from './cost-direction.ts';
import type { LaunchType } from './launch-type.ts';

export type Subcategory = Readonly<{
  id: SubcategoryId;
  name: string;
  launchType: LaunchType;
  active: boolean;
}>;

export type Category = Readonly<{
  id: CategoryId;
  name: string;
  active: boolean;
  subcategories: readonly Subcategory[];
}>;

export type CostCenter = Readonly<{
  id: CostCenterId;
  name: string;
  direction: CostDirection;
  active: boolean;
  categories: readonly Category[];
}>;

export type CostStructure = Readonly<{
  budgetPlanId: BudgetPlanId;
  costCenters: readonly CostCenter[];
}>;
