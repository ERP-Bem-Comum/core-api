import type { Result } from '../../../../shared/primitives/result.ts';
import type { ContractId } from '../shared/ids.ts';
import type { ContractorId, ContractorType } from '../shared/contractor.ts';
import type { Contract, ContractStatus, ActiveContract } from './types.ts';
import type { PlainDate } from '../../../../shared/kernel/plain-date.ts';
import type { OutboxAppendError } from '../../application/ports/outbox.ts';
import type { ContractsModuleEvent } from '../../application/ports/event-bus.ts';

export type ListContractsQuery = Readonly<{
  page: number;
  limit: number;
  order: 'ASC' | 'DESC';
  search?: string;
  status?: ContractStatus;
  contractorId?: ContractorId;
  contractorType?: ContractorType;
}>;

/** Resultado paginado: a página de itens + o total absoluto (para `meta`). */
export type ContractPage = Readonly<{
  items: readonly Contract[];
  total: number;
}>;

/** Contrato elegível que o adapter não conseguiu reidratar: a linha está corrompida no banco. */
export type UnreadableContract = Readonly<{
  /** Id da linha, como gravado. */
  contractId: string;
  /** Causa legível por máquina: o erro do mapper, com coluna e motivo. */
  cause: string;
}>;

/** Lote do `findExpirable`: os elegíveis reidratados e os que foram pulados por corrupção. */
export type ExpirableBatch = Readonly<{
  contracts: readonly ActiveContract[];
  unreadable: readonly UnreadableContract[];
}>;

export type ContractRepositoryError =
  | 'contract-repo-unavailable'
  | 'contract-repo-conflict'
  | OutboxAppendError;

export type ContractRepository = Readonly<{
  findById: (id: ContractId) => Promise<Result<Contract | null, ContractRepositoryError>>;
  findBySequentialNumber: (
    sequentialNumber: string,
  ) => Promise<Result<Contract | null, ContractRepositoryError>>;
  nextSequentialNumber: (year: number) => Promise<Result<string, ContractRepositoryError>>;
  list: () => Promise<Result<readonly Contract[], ContractRepositoryError>>;
  listPaged: (query: ListContractsQuery) => Promise<Result<ContractPage, ContractRepositoryError>>;
  save: (
    contract: Contract,
    events: readonly ContractsModuleEvent[],
  ) => Promise<Result<void, ContractRepositoryError>>;
  findExpirable: (
    cutoff: PlainDate,
    limit: number,
  ) => Promise<Result<ExpirableBatch, ContractRepositoryError>>;
}>;
