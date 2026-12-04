import type { Result } from '#src/shared/primitives/result.ts';

export type CashflowFilter = Readonly<{
  programRef?: string;
  budgetPlanRef?: string;
  dueFrom?: string;
  dueTo?: string;
  debitAccountRef?: string;
  costCenterRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
  supplierRef?: string;
  status?: string;
}>;

export type CashflowRow = Readonly<{
  categoryRef: string | null;
  categoryName: string | null;
  subcategoryRef: string | null;
  subcategoryName: string | null;
  realizedCents: number;
  expectedCents: number;
}>;

export type CashflowChartRow = CashflowRow & Readonly<{ installmentsDueDate: string }>;

export type CashflowReadError = 'cashflow-read-unavailable';

export type CashflowReadPort = Readonly<{
  list: (filter?: CashflowFilter) => Promise<Result<readonly CashflowRow[], CashflowReadError>>;
  listChart: (
    filter?: CashflowFilter,
  ) => Promise<Result<readonly CashflowChartRow[], CashflowReadError>>;
}>;
