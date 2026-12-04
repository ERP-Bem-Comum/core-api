import type { Result } from '../../../../shared/primitives/result.ts';
import type { AmendmentId, ContractId } from '../shared/ids.ts';
import type { Amendment } from './types.ts';
import type { OutboxAppendError } from '../../application/ports/outbox.ts';
import type { ContractsModuleEvent } from '../../application/ports/event-bus.ts';

export type AmendmentRepositoryError =
  | 'amendment-repo-unavailable'
  | 'amendment-repo-conflict'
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
  save: (
    amendment: Amendment,
    events: readonly ContractsModuleEvent[],
  ) => Promise<Result<void, AmendmentRepositoryError>>;
}>;
