import { ok, err } from '../../../../../shared/primitives/result.ts';
import type { SubcategoryId } from '../../../domain/cost-structure/subcategory-id.ts';
import type { BudgetId } from '../../../domain/shared/budget-id.ts';
import type { LaunchType } from '../../../domain/cost-structure/launch-type.ts';
import type { SubcategoryLaunchTypeReader } from '../../../application/ports/subcategory-launch-type-reader.ts';

export type PlanScope = Readonly<{
  ofSubcategory: (subcategoryId: string) => string | null;
  ofBudget: (budgetId: string) => string | null;
}>;

export const WITHOUT_PLAN_SCOPE: PlanScope = { ofSubcategory: () => null, ofBudget: () => null };

export const WITHOUT_TREE = (): string | null => null;

export const InMemorySubcategoryLaunchTypeReader = (
  seed: Readonly<Record<string, LaunchType>>,
  fromTree: (subcategoryId: string) => string | null,
  scope: PlanScope,
): SubcategoryLaunchTypeReader => ({
  launchTypeOf: async (id: SubcategoryId, budgetId: BudgetId) => {
    const launchType = seed[String(id)] ?? (fromTree(String(id)) as LaunchType | null);
    if (launchType === null) return err('subcategory-not-found');
    const subPlan = scope.ofSubcategory(String(id));
    const budgetPlan = scope.ofBudget(String(budgetId));
    if (subPlan !== null && budgetPlan !== null && subPlan !== budgetPlan) {
      return err('subcategory-not-in-budget-plan');
    }
    return ok(launchType);
  },
});
