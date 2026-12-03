import type { Result } from '../../../../shared/primitives/result.ts';

/** Linha plana do orçado. Só `string`/`number` — nunca VO, Money ou agregado (ADR-0006). */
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
  /** Soma das Redes (`bgp_budgets`) que o filtro deixou entrar. 0 quando não há lançamento. */
  plannedCents: number;
}>;

/**
 * Filtros combináveis em **AND**. Todos opcionais; ausente = sem restrição.
 * `partnerStateRef`/`partnerMunicipalityRef` são refs OPACOS (o módulo não resolve nome).
 * Não há filtro por status de plano nem escolha de "versão vigente" — quem escolhe o plano é
 * o consumidor, via `budgetPlanId`.
 */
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
