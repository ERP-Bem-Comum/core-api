import type { Result } from '../../../../shared/primitives/result.ts';

/** Linha plana do orçado. */
export type PlannedAmountRow = Readonly<{
  budgetPlanId: string;
  costCenterId: string;
  costCenterName: string;
  categoryId: string;
  categoryName: string;
  subcategoryId: string;
  subcategoryName: string;
  /** Mês do exercício, 1..12. */
  month: number;
  /** Soma das Redes (`bgp_budgets`) que o filtro deixou entrar. */
  plannedCents: number;
}>;

/** Filtros combináveis em **AND**. */
export type PlannedAmountsFilter = Readonly<{
  programRef?: string;
  budgetPlanId?: string;
  year?: number;
  partnerStateRef?: string;
  partnerMunicipalityRef?: string;
}>;

export type BudgetPlansReadError = 'budget-plans-read-query-failed';

export type PlannedAmountsReadPort = Readonly<{
  listPlannedAmounts: (
    filter: PlannedAmountsFilter,
  ) => Promise<Result<readonly PlannedAmountRow[], BudgetPlansReadError>>;
}>;
