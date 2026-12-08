import { asc, eq } from 'drizzle-orm';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type {
  AmendmentRepository,
  AmendmentRepositoryError,
} from '../../../domain/amendment/repository.ts';
import type { Amendment } from '../../../domain/amendment/types.ts';
import type { AmendmentId, ContractId } from '../../../domain/shared/ids.ts';
import type { ContractsModuleEvent } from '../../../application/ports/event-bus.ts';
import type { MysqlHandle } from '../drivers/mysql-driver.ts';
import { amendmentFromRow, amendmentToInsert } from '../mappers/amendment.mapper.ts';
import { appendOutboxInTx } from './outbox-repository.drizzle.ts';
import { isPrimaryKeyDup, matchedRowsOf } from './write-outcome.ts';
import { formatAmendmentNumber } from '../../../domain/amendment/amendment-number.ts';
import process from 'node:process';

const AMENDMENTS_TABLE_NAME = 'ctr_amendments';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, AmendmentRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[amendment-repo:${ctx}] ${String(cause)}\n`);
    return err('amendment-repo-unavailable');
  }
};

export const createDrizzleAmendmentRepository = (handle: MysqlHandle): AmendmentRepository => {
  const { db, schema } = handle;

  return {
    nextAmendmentNumber: async (contractId: ContractId, year: number) =>
      safe('nextAmendmentNumber', async () =>
        db.transaction(async (tx) => {
          const cid = contractId as unknown as string;
          await tx
            .insert(schema.ctrAmendmentSeq)
            .values({ contractId: cid, lastSeq: 0 })
            .onDuplicateKeyUpdate({ set: { contractId: cid } });

          const rows = await tx
            .select({ lastSeq: schema.ctrAmendmentSeq.lastSeq })
            .from(schema.ctrAmendmentSeq)
            .where(eq(schema.ctrAmendmentSeq.contractId, cid))
            .for('update');

          const nextSeq = (rows[0]?.lastSeq ?? 0) + 1;
          await tx
            .update(schema.ctrAmendmentSeq)
            .set({ lastSeq: nextSeq })
            .where(eq(schema.ctrAmendmentSeq.contractId, cid));

          return formatAmendmentNumber(nextSeq, year);
        }),
      ),

    findById: async (id: AmendmentId) =>
      safe('findById', async () => {
        const rows = await db
          .select()
          .from(schema.amendments)
          .where(eq(schema.amendments.id, id as unknown as string));
        const row = rows[0];
        if (row === undefined) return null;
        const r = amendmentFromRow(row);
        if (!r.ok) throw new Error(JSON.stringify(r.error));
        return r.value as Amendment | null;
      }),

    findByContractId: async (contractId: ContractId) =>
      safe('findByContractId', async () => {
        const rows = await db
          .select()
          .from(schema.amendments)
          .where(eq(schema.amendments.contractId, contractId as unknown as string))
          .orderBy(asc(schema.amendments.amendmentNumber));
        const amendments: Amendment[] = [];
        for (const row of rows) {
          const r = amendmentFromRow(row);
          if (!r.ok) throw new Error(JSON.stringify(r.error));
          amendments.push(r.value);
        }
        return amendments as readonly Amendment[];
      }),

    create: async (amendment: Amendment, events: readonly ContractsModuleEvent[]) => {
      try {
        const row = amendmentToInsert(amendment);
        await db.transaction(async (tx) => {
          await tx.insert(schema.amendments).values(row);
          await appendOutboxInTx(tx, schema, events);
        });
        return ok(undefined);
      } catch (cause) {
        if (isPrimaryKeyDup(cause, AMENDMENTS_TABLE_NAME)) return err('amendment-repo-duplicate');
        process.stderr.write(`[amendment-repo:create] ${String(cause)}\n`);
        return err('amendment-repo-unavailable');
      }
    },

    save: async (amendment: Amendment, events: readonly ContractsModuleEvent[]) => {
      try {
        const row = amendmentToInsert(amendment);
        const found = await db.transaction(async (tx) => {
          const updated = await tx
            .update(schema.amendments)
            .set(row)
            .where(eq(schema.amendments.id, row.id));
          if (matchedRowsOf(updated) === 0) return false;
          await appendOutboxInTx(tx, schema, events);
          return true;
        });
        return found ? ok(undefined) : err('amendment-repo-not-found');
      } catch (cause) {
        process.stderr.write(`[amendment-repo:save] ${String(cause)}\n`);
        return err('amendment-repo-unavailable');
      }
    },
  };
};
