import { eq, inArray, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  ContractCountStore,
  ContractCountStoreError,
} from '#src/modules/partners/application/ports/contract-count-store.ts';
import type { PartnersMysqlHandle } from '../drivers/mysql-driver.ts';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, ContractCountStoreError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[contract-count-store:${ctx}] ${String(cause)}\n`);
    return err('contract-count-store-unavailable');
  }
};

export const createDrizzleContractCountStore = (
  handle: PartnersMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): ContractCountStore => {
  const { db, schema } = handle;

  return {
    applyDelta: async ({ contractorRef, delta, eventId }) =>
      safe('applyDelta', async () => {
        await db.transaction(async (tx) => {
          const seen = await tx
            .select({ eventId: schema.parContractCountProcessed.eventId })
            .from(schema.parContractCountProcessed)
            .where(eq(schema.parContractCountProcessed.eventId, eventId))
            .limit(1);
          if (seen.length > 0) return;
          await tx
            .insert(schema.parContractCountProcessed)
            .values({ eventId, processedAt: new Date() });
          await tx
            .insert(schema.parContractCountView)
            .values({ contractorRef, activeCount: delta })
            .onDuplicateKeyUpdate({
              set: {
                activeCount: sql`${schema.parContractCountView.activeCount} + ${delta}`,
              },
            });
        });
      }),

    getCount: async (contractorRef) =>
      safe('getCount', async () => {
        const rows = await db
          .select({ activeCount: schema.parContractCountView.activeCount })
          .from(schema.parContractCountView)
          .where(eq(schema.parContractCountView.contractorRef, contractorRef))
          .limit(1);
        return rows[0]?.activeCount ?? 0;
      }),

    setCount: async ({ contractorRef, activeCount }) =>
      safe('setCount', async () => {
        await db
          .insert(schema.parContractCountView)
          .values({ contractorRef, activeCount })
          .onDuplicateKeyUpdate({ set: { activeCount } });
      }),

    getCounts: async (contractorRefs) =>
      safe('getCounts', async () => {
        const out = new Map<string, number>();
        if (contractorRefs.length === 0) return out;
        const rows = await db
          .select({
            contractorRef: schema.parContractCountView.contractorRef,
            activeCount: schema.parContractCountView.activeCount,
          })
          .from(schema.parContractCountView)
          .where(inArray(schema.parContractCountView.contractorRef, [...contractorRefs]));
        for (const row of rows) out.set(row.contractorRef, row.activeCount);
        return out;
      }),
  };
};
