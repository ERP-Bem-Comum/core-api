import { ok, err } from '../../../../../shared/primitives/result.ts';
import type { BudgetPlanId } from '../../../domain/shared/budget-plan-id.ts';
import type { BudgetPlanStatus } from '../../../domain/budget-plan/status.ts';
import type { CostStructure } from '../../../domain/cost-structure/types.ts';
import { empty } from '../../../domain/cost-structure/cost-structure.ts';
import type {
  CostStructureRepository,
  CostStructureMutation,
} from '../../../domain/cost-structure/repository.ts';

export type ReadPlanStatus = (id: BudgetPlanId) => Promise<BudgetPlanStatus | null>;

export type InMemoryCostStructureRepositoryHandle = Readonly<{
  repo: CostStructureRepository;
  launchTypeOf: (subcategoryId: string) => string | null;
  planOfSubcategory: (subcategoryId: string) => string | null;
  clear: () => void;
}>;

const NO_PLAN: ReadPlanStatus = async () => null;

export const InMemoryCostStructureRepository = (
  readPlanStatus: ReadPlanStatus = NO_PLAN,
): InMemoryCostStructureRepositoryHandle => {
  const map = new Map<string, CostStructure>();

  const repo: CostStructureRepository = {
    findByBudgetPlanId: async (id: BudgetPlanId) => ok(map.get(String(id)) ?? empty(id)),

    mutate: async (budgetPlanId: BudgetPlanId, apply: CostStructureMutation) => {
      const status = await readPlanStatus(budgetPlanId);
      if (status === null) return err('budget-plan-not-found');

      const current = map.get(String(budgetPlanId)) ?? empty(budgetPlanId);
      const applied = apply(current, status);
      if (!applied.ok) return applied;

      map.set(String(budgetPlanId), applied.value);
      return ok(applied.value);
    },

    save: async (structure: CostStructure) => {
      map.set(String(structure.budgetPlanId), structure);
      return ok(undefined);
    },
  };

  const find = (
    subcategoryId: string,
  ): Readonly<{
    sub: CostStructure['costCenters'][number]['categories'][number]['subcategories'][number];
    planId: string;
  }> | null => {
    for (const structure of map.values()) {
      for (const cc of structure.costCenters) {
        for (const cat of cc.categories) {
          const sub = cat.subcategories.find((s) => String(s.id) === subcategoryId);
          if (sub !== undefined) return { sub, planId: String(structure.budgetPlanId) };
        }
      }
    }
    return null;
  };

  return {
    repo,
    launchTypeOf: (subcategoryId) => find(subcategoryId)?.sub.launchType ?? null,
    planOfSubcategory: (subcategoryId) => find(subcategoryId)?.planId ?? null,
    clear: () => {
      map.clear();
    },
  };
};
