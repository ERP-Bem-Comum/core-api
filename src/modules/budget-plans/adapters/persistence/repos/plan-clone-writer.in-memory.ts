import { ok, err } from '../../../../../shared/primitives/result.ts';
import { empty } from '../../../domain/cost-structure/cost-structure.ts';
import type { BudgetPlanRepository } from '../../../domain/budget-plan/repository.ts';
import type { CostStructureRepository } from '../../../domain/cost-structure/repository.ts';
import type { BudgetResultRepository } from '../../../domain/budget-result/repository.ts';
import type {
  ClonedPlanContent,
  PlanCloneWriter,
} from '../../../application/ports/plan-clone-writer.ts';

const resultKey = (r: ClonedPlanContent['results'][number]): string =>
  `${String(r.budgetId)}|${String(r.subcategoryId)}|${String(r.month)}`;

export const InMemoryPlanCloneWriter = (
  repos: Readonly<{
    planRepo: BudgetPlanRepository;
    costStructureRepo: CostStructureRepository;
    budgetResultRepo: BudgetResultRepository;
  }>,
): PlanCloneWriter => ({
  write: async ({ plan, events, structure, results }) => {
    const keys = new Set(results.map(resultKey));
    if (keys.size !== results.length) return err('plan-clone-write-unavailable');

    const undo = async (): Promise<void> => {
      for (const budget of plan.budgets) {
        await repos.budgetResultRepo.deleteByBudgetId(budget.id);
      }
      await repos.planRepo.remove(plan.id);
      await repos.costStructureRepo.save(empty(plan.id));
    };

    const savedPlan = await repos.planRepo.create(plan, events);
    if (!savedPlan.ok) {
      return err(
        savedPlan.error === 'budget-plan-already-exists'
          ? 'budget-plan-already-exists'
          : 'plan-clone-write-unavailable',
      );
    }
    const savedStructure = await repos.costStructureRepo.save(structure);
    if (!savedStructure.ok) {
      await undo();
      return err('plan-clone-write-unavailable');
    }
    for (const result of results) {
      const saved = await repos.budgetResultRepo.save(result);
      if (!saved.ok) {
        await undo();
        return err('plan-clone-write-unavailable');
      }
    }
    return ok(undefined);
  },
});
