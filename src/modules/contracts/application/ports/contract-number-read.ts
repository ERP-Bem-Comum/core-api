import type { Result } from '../../../../shared/primitives/result.ts';

export type ContractNumberReadError = 'contract-number-read-unavailable';

export type ContractNumberReadPort = Readonly<{
  resolveContractNumbers: (
    ids: readonly string[],
  ) => Promise<Result<ReadonlyMap<string, string>, ContractNumberReadError>>;
}>;
