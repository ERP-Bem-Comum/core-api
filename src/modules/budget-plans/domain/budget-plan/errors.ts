export type BudgetPlanError =
  | 'budget-plan-invalid-year'
  | 'budget-plan-duplicate-partner'
  | 'budget-not-found'
  | 'budget-plan-not-approved'
  | 'budget-plan-is-scenario'
  | 'budget-plan-already-approved'
  | 'budget-plan-calibration-open'
  | 'budget-plan-scenery-limit'
  | 'budget-plan-has-children'
  | 'budget-plan-import-same-year'
  | 'budget-plan-import-source-not-approved';
