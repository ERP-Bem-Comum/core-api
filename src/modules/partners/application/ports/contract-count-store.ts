import type { Result } from '#src/shared/primitives/result.ts';

export type ContractCountStoreError = 'contract-count-store-unavailable';

export type ContractCountStore = Readonly<{
  applyDelta: (
    input: Readonly<{ contractorRef: string; delta: number; eventId: string }>,
  ) => Promise<Result<void, ContractCountStoreError>>;
  getCount: (contractorRef: string) => Promise<Result<number, ContractCountStoreError>>;
  /** Define a contagem **absoluta** de um `contractorRef` (recomputada da fonte da verdade). */
  setCount: (
    input: Readonly<{ contractorRef: string; activeCount: number }>,
  ) => Promise<Result<void, ContractCountStoreError>>;
  /** Batch: contagem de vários refs numa única leitura (anti-N+1 nos grids paginados). */
  getCounts: (
    contractorRefs: readonly string[],
  ) => Promise<Result<ReadonlyMap<string, number>, ContractCountStoreError>>;
}>;
