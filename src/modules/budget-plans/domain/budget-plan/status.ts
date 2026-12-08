export type BudgetPlanStatus = 'RASCUNHO' | 'EM_CALIBRACAO' | 'APROVADO';

export const BUDGET_PLAN_STATUSES: readonly BudgetPlanStatus[] = [
  'RASCUNHO',
  'EM_CALIBRACAO',
  'APROVADO',
] as const;

export const isBudgetPlanStatus = (raw: string): raw is BudgetPlanStatus =>
  (BUDGET_PLAN_STATUSES as readonly string[]).includes(raw);
