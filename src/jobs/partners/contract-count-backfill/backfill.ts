import { type Result, ok } from '#src/shared/primitives/result.ts';
import type { ContractCountStore } from '#src/modules/partners/application/ports/contract-count-store.ts';

export type ContractCountRecord = Readonly<{ contractorRef: string; activeCount: number }>;

export type BackfillResult = Readonly<{ applied: number; failed: number }>;

export const backfillContractCounts = async (
  records: readonly ContractCountRecord[],
  store: ContractCountStore,
): Promise<Result<BackfillResult, never>> => {
  let applied = 0;
  let failed = 0;
  for (const record of records) {
    const result = await store.setCount({
      contractorRef: record.contractorRef,
      activeCount: record.activeCount,
    });
    if (result.ok) applied += 1;
    else failed += 1;
  }
  return ok({ applied, failed });
};
