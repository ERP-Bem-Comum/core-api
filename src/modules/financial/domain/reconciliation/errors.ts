export type ReconciliationError =
  | 'title-not-paid'
  | 'reconciliation-not-balanced'
  | 'reconciliation-already-undone'
  | 'empty-reconciliation'
  | 'difference-sign-invalid';
