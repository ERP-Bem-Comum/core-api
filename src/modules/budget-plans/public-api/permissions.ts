export const BUDGET_PLAN_PERMISSION = {
  read: 'budget-plan:read',
  write: 'budget-plan:write',
} as const;

export type BudgetPlanPermission =
  (typeof BUDGET_PLAN_PERMISSION)[keyof typeof BUDGET_PLAN_PERMISSION];
