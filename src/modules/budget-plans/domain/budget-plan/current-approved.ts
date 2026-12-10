import type { BudgetPlan } from './types.ts';

const familyKey = (plan: BudgetPlan): string => `${plan.year}::${String(plan.programRef)}`;

const isNewer = (candidate: BudgetPlan, incumbent: BudgetPlan): boolean =>
  candidate.version.major !== incumbent.version.major
    ? candidate.version.major > incumbent.version.major
    : candidate.version.minor > incumbent.version.minor;

const byIdAsc = (a: BudgetPlan, b: BudgetPlan): number =>
  String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;

export const selectCurrentApprovedByFamily = (
  plans: readonly BudgetPlan[],
): readonly BudgetPlan[] => {
  const currentByFamily = new Map<string, BudgetPlan>();
  for (const plan of plans) {
    const key = familyKey(plan);
    const incumbent = currentByFamily.get(key);
    if (incumbent === undefined || isNewer(plan, incumbent)) {
      currentByFamily.set(key, plan);
    }
  }
  return [...currentByFamily.values()].toSorted(byIdAsc);
};
