import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { BudgetPlan } from '../../../domain/budget-plan/types.ts';
import type { BudgetPlanId } from '../../../domain/shared/budget-plan-id.ts';
import type {
  BudgetPlanRepository,
  BudgetPlanRepositoryError,
  BudgetPlanSaveError,
  ListBudgetPlansQuery,
  BudgetPlanPage,
} from '../../../domain/budget-plan/repository.ts';
import type { BudgetResultRepository } from '../../../domain/budget-result/repository.ts';
import type { BudgetPlansModuleEvent } from '../../../public-api/events.ts';
import type { OutboxPort } from '../../../application/ports/outbox.ts';
import { InMemoryOutbox } from '../../outbox/outbox.in-memory.ts';

const matchesQuery = (p: BudgetPlan, query: ListBudgetPlansQuery): boolean => {
  if (query.year !== undefined && p.year !== query.year) return false;
  if (query.status !== undefined && p.status !== query.status) return false;
  if (query.programRef !== undefined && String(p.programRef) !== String(query.programRef)) {
    return false;
  }
  if (query.rootsOnly === true && p.parentId !== null) return false;
  return true;
};

export type InMemoryBudgetPlanRepositoryHandle = Readonly<{
  repo: BudgetPlanRepository;
  hasBudget: (budgetId: string) => boolean;
  planOfBudget: (budgetId: string) => string | null;
  clear: () => void;
}>;

export const InMemoryBudgetPlanRepository = (
  outbox: OutboxPort = InMemoryOutbox().port,
  budgetResultRepo?: BudgetResultRepository,
): InMemoryBudgetPlanRepositoryHandle => {
  const map = new Map<BudgetPlanId, BudgetPlan>();

  const put = async (
    plan: BudgetPlan,
    events: readonly BudgetPlansModuleEvent[],
  ): Promise<Result<void, BudgetPlanRepositoryError>> => {
    map.set(plan.id, plan);
    if (events.length > 0) {
      const appended = await outbox.append(events);
      if (!appended.ok) return err(appended.error);
    }
    return ok(undefined);
  };

  const save = async (
    plan: BudgetPlan,
    events: readonly BudgetPlansModuleEvent[],
  ): Promise<Result<void, BudgetPlanSaveError>> =>
    map.has(plan.id) ? put(plan, events) : err('budget-plan-not-found');

  const repo: BudgetPlanRepository = {
    findById: async (id) => ok(map.get(id) ?? null),

    listChildren: async (parentId) =>
      ok(
        [...map.values()].filter(
          (p) => p.parentId !== null && String(p.parentId) === String(parentId),
        ),
      ),

    findRootByYearAndProgram: async (year, programRef) =>
      ok(
        map
          .values()
          .find(
            (p) =>
              p.parentId === null && p.year === year && String(p.programRef) === String(programRef),
          ) ?? null,
      ),

    listPaged: async (query): Promise<Result<BudgetPlanPage, never>> => {
      const filtered = [...map.values()]
        .filter((p) => matchesQuery(p, query))
        .toSorted((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
      const offset = (query.page - 1) * query.limit;
      const items = filtered.slice(offset, offset + query.limit);
      return ok({ items, total: filtered.length });
    },

    listApprovedByYear: async (query) =>
      ok(
        [...map.values()]
          .filter(
            (p) =>
              p.status === 'APROVADO' &&
              p.year === query.year &&
              (query.programRef === undefined || String(p.programRef) === String(query.programRef)),
          )
          .toSorted((a, b) =>
            String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0,
          ),
      ),

    listYears: async () =>
      ok([...new Set(map.values().map((p) => p.year))].toSorted((a, b) => a - b)),

    save,

    create: async (plan, events) => {
      const clash = map
        .values()
        .some(
          (p) =>
            String(p.id) === String(plan.id) ||
            (p.year === plan.year &&
              String(p.programRef) === String(plan.programRef) &&
              p.version.major === plan.version.major &&
              p.version.minor === plan.version.minor),
        );
      if (clash) return err('budget-plan-already-exists');
      return put(plan, events);
    },

    removeBudget: async (plan, budgetId, events) => {
      const saved = await save(plan, events);
      if (!saved.ok) return saved;
      if (budgetResultRepo !== undefined) {
        const deleted = await budgetResultRepo.deleteByBudgetId(budgetId);
        if (!deleted.ok) return err('budget-plan-repo-unavailable');
      }
      return ok(undefined);
    },

    remove: async (planId) => {
      const plan = map.get(planId);
      if (plan === undefined) return ok(undefined);
      if (budgetResultRepo !== undefined) {
        for (const budget of plan.budgets) {
          const deleted = await budgetResultRepo.deleteByBudgetId(budget.id);
          if (!deleted.ok) return err('budget-plan-repo-unavailable');
        }
      }
      map.delete(planId);
      return ok(undefined);
    },
  };

  return {
    repo,
    hasBudget: (budgetId: string) =>
      map.values().some((plan) => plan.budgets.some((b) => String(b.id) === budgetId)),
    planOfBudget: (budgetId: string) => {
      const owner = map
        .values()
        .find((plan) => plan.budgets.some((b) => String(b.id) === budgetId));
      return owner === undefined ? null : String(owner.id);
    },
    clear: () => {
      map.clear();
    },
  };
};
