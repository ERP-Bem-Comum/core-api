import { inArray } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type {
  ContractNumberReadError,
  ContractNumberReadPort,
} from '../../../application/ports/contract-number-read.ts';
import type { MysqlHandle } from '../drivers/mysql-driver.ts';

const logRead = (scope: string, cause: unknown): void => {
  process.stderr.write(`[contract-number-read:${scope}] ${String(cause)}\n`);
};

export const createDrizzleContractNumberReadStore = (
  handle: MysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): ContractNumberReadPort => ({
  resolveContractNumbers: async (
    ids: readonly string[],
  ): Promise<Result<ReadonlyMap<string, string>, ContractNumberReadError>> => {
    if (ids.length === 0) return ok(new Map());
    try {
      const distinctIds = [...new Set(ids)];
      const rows = await handle.db
        .select({
          id: handle.schema.contracts.id,
          sequentialNumber: handle.schema.contracts.sequentialNumber,
        })
        .from(handle.schema.contracts)
        .where(inArray(handle.schema.contracts.id, distinctIds));

      const out = new Map<string, string>();
      for (const row of rows) out.set(row.id, row.sequentialNumber);
      return ok(out);
    } catch (cause) {
      logRead('resolveContractNumbers', cause);
      return err('contract-number-read-unavailable');
    }
  },
});
