import type { Result } from '../../../../shared/primitives/result.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import type { BudgetId } from '../shared/budget-id.ts';
import type { BudgetResult } from './budget-result.ts';

export type BudgetResultRepositoryError =
  | 'budget-result-repo-unavailable'
  | 'budget-result-corrupt';

/**
 * Erros de {@link BudgetResultRepository.sumByBudgetIds}: os do repositório mais
 * `'budget-result-sum-exceeds-safe-integer'`, quando a soma de um orçamento passa de
 * `Number.MAX_SAFE_INTEGER`.
 */
export type BudgetResultSumError =
  | BudgetResultRepositoryError
  | 'budget-result-sum-exceeds-safe-integer';

export type BudgetResultRepository = Readonly<{
  save: (result: BudgetResult) => Promise<Result<BudgetResult, BudgetResultRepositoryError>>;
  listByBudgetId: (
    budgetId: BudgetId,
  ) => Promise<Result<readonly BudgetResult[], BudgetResultRepositoryError>>;
  /**
   * Lançamentos de vários orçamentos numa consulta só.
   *
   * @param budgetIds - Orçamentos a ler.
   * @returns Os lançamentos dos orçamentos pedidos; lista vazia devolve lista vazia.
   */
  listByBudgetIds: (
    budgetIds: readonly BudgetId[],
  ) => Promise<Result<readonly BudgetResult[], BudgetResultRepositoryError>>;
  /**
   * Soma os lançamentos de cada orçamento pedido, de todos os meses.
   *
   * @param budgetIds - Orçamentos a somar.
   * @returns Mapa id do orçamento → soma; orçamento sem lançamento não aparece no mapa, e lista
   *   vazia devolve mapa vazio. `'budget-result-sum-exceeds-safe-integer'` quando a soma de um
   *   orçamento passa de `Number.MAX_SAFE_INTEGER`.
   */
  sumByBudgetIds: (
    budgetIds: readonly BudgetId[],
  ) => Promise<Result<ReadonlyMap<string, Money>, BudgetResultSumError>>;
  deleteByBudgetId: (budgetId: BudgetId) => Promise<Result<void, BudgetResultRepositoryError>>;
}>;
