import * as BudgetPlanId from '#src/modules/budget-plans/domain/shared/budget-plan-id.ts';
import type { BudgetPlanStatus } from '#src/modules/budget-plans/domain/budget-plan/status.ts';
import { InMemoryCostStructureRepository } from '#src/modules/budget-plans/adapters/persistence/repos/cost-structure-repository.in-memory.ts';
import type { CostStructureRepository } from '#src/modules/budget-plans/domain/cost-structure/repository.ts';

export const RASCUNHO_PLAN = BudgetPlanId.generate();
export const CALIBRACAO_PLAN = BudgetPlanId.generate();
export const APROVADO_PLAN = BudgetPlanId.generate();

export const UNKNOWN_PLAN = '00000000-0000-4000-8000-000000000000';
export const MALFORMED_PLAN = 'nao-e-uuid';

const STATUS: Readonly<Record<string, BudgetPlanStatus>> = {
  [String(RASCUNHO_PLAN)]: 'RASCUNHO',
  [String(CALIBRACAO_PLAN)]: 'EM_CALIBRACAO',
  [String(APROVADO_PLAN)]: 'APROVADO',
};

/**
 * Repo de estrutura de custo com status semeado. Persiste entre chamadas (mutate encadeado):
 * um teste pode adicionar cost-center e, na sequência, categoria filha na MESMA instância.
 */
export const makeCostStructureRepo = (): CostStructureRepository =>
  InMemoryCostStructureRepository((id) => Promise.resolve(STATUS[String(id)] ?? null)).repo;
