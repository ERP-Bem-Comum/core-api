import { type Result, ok } from '../../../../../shared/primitives/result.ts';
import type {
  ContractNumberReadError,
  ContractNumberReadPort,
} from '../../../application/ports/contract-number-read.ts';

export const makeInMemoryContractNumberRead = (
  seed: ReadonlyMap<string, string> | Readonly<Record<string, string>> = {},
): ContractNumberReadPort => {
  const table = new Map<string, string>();
  if (seed instanceof Map) {
    for (const [id, num] of seed as ReadonlyMap<string, string>) table.set(id, num);
  } else {
    for (const [id, num] of Object.entries(seed as Readonly<Record<string, string>>)) {
      table.set(id, num);
    }
  }
  return {
    resolveContractNumbers: async (
      ids: readonly string[],
    ): Promise<Result<ReadonlyMap<string, string>, ContractNumberReadError>> => {
      const out = new Map<string, string>();
      for (const id of new Set(ids)) {
        const num = table.get(id);
        if (num !== undefined) out.set(id, num);
      }
      return ok(out);
    },
  };
};
