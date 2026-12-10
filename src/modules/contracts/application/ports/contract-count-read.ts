import type { Result } from '../../../../shared/primitives/result.ts';

export type ContractCountByContractor = Readonly<{
  contractorRef: string;
  activeCount: number;
}>;

export type ContractCountReadError = 'contract-count-read-unavailable';

export type ContractCountReadPort = Readonly<{
  listActiveContractCountsByContractor: () => Promise<
    Result<readonly ContractCountByContractor[], ContractCountReadError>
  >;
}>;
