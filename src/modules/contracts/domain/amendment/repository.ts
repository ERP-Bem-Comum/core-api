import type { Result } from '../../../../shared/primitives/result.ts';
import type { AmendmentId, ContractId } from '../shared/ids.ts';
import type { Amendment } from './types.ts';
import type { OutboxAppendError } from '../../application/ports/outbox.ts';
import type { ContractsModuleEvent } from '../../application/ports/event-bus.ts';

export type AmendmentRepositoryError =
  | 'amendment-repo-unavailable'
  | 'amendment-repo-conflict'
  | 'amendment-repo-duplicate'
  | 'amendment-repo-not-found'
  | OutboxAppendError;

export type AmendmentRepository = Readonly<{
  findById: (id: AmendmentId) => Promise<Result<Amendment | null, AmendmentRepositoryError>>;
  nextAmendmentNumber: (
    contractId: ContractId,
    year: number,
  ) => Promise<Result<string, AmendmentRepositoryError>>;
  findByContractId: (
    contractId: ContractId,
  ) => Promise<Result<readonly Amendment[], AmendmentRepositoryError>>;
  /**
   * Insere um aditivo novo, com os eventos na mesma transação.
   *
   * @param amendment - o aditivo que ainda não foi gravado.
   * @param events - os eventos a gravar na outbox junto com o aditivo.
   * @returns `ok` quando inseriu; `'amendment-repo-duplicate'` quando o id já está gravado, sem
   * alterar o existente; `'amendment-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/contracts/adapters/persistence/inmemory.test.ts
   * @see tests/modules/contracts/adapters/persistence/drizzle-mysql.test.ts
   */
  create: (
    amendment: Amendment,
    events: readonly ContractsModuleEvent[],
  ) => Promise<Result<void, AmendmentRepositoryError>>;
  /**
   * Atualiza um aditivo já gravado, com os eventos na mesma transação.
   *
   * @param amendment - o snapshot a gravar.
   * @param events - os eventos a gravar na outbox junto com a atualização.
   * @returns `ok` quando atualizou; `'amendment-repo-not-found'` quando o id não está gravado, sem
   * gravar nada; `'amendment-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/contracts/adapters/persistence/inmemory.test.ts
   * @see tests/modules/contracts/adapters/persistence/drizzle-mysql.test.ts
   */
  save: (
    amendment: Amendment,
    events: readonly ContractsModuleEvent[],
  ) => Promise<Result<void, AmendmentRepositoryError>>;
}>;
