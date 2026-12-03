import { and, inArray, isNull, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  QuarantinedObject,
  ReturnQuarantineReason,
  VanReturnQuarantineError,
  VanReturnQuarantineStore,
} from '#src/modules/financial/application/ports/van-return-quarantine-store.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finVanReturnQuarantine, type FinVanReturnQuarantineRow } from '../schemas/mysql.ts';
import { toIsoDateTime, toMysqlDateTime } from './remittance-repository.drizzle.ts';

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-van-return-quarantine] ${op} failed: ${String(cause)}\n`);
};

const incoming = (column: string): ReturnType<typeof sql.raw> => sql.raw(`values(\`${column}\`)`);

const toDomain = (row: Readonly<FinVanReturnQuarantineRow>): QuarantinedObject => ({
  key: row.objectKey,
  reason: row.reason as ReturnQuarantineReason,
  observedSha256: row.observedSha256,
  ...(row.expectedSha256 !== null ? { expectedSha256: row.expectedSha256 } : {}),
  firstSeenAt: toIsoDateTime(row.firstSeenAt),
  lastSeenAt: toIsoDateTime(row.lastSeenAt),
  ...(row.releasedAt !== null ? { releasedAt: toIsoDateTime(row.releasedAt) } : {}),
});

export const createDrizzleVanReturnQuarantineStore = (
  handle: FinancialMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): VanReturnQuarantineStore => {
  const { db } = handle;

  return {
    record: async (observations): Promise<Result<void, VanReturnQuarantineError>> => {
      if (observations.length === 0) return ok(undefined);

      try {
        await db
          .insert(finVanReturnQuarantine)
          .values(
            observations.map((o) => ({
              objectKey: o.key,
              reason: o.reason,
              observedSha256: o.observedSha256,
              expectedSha256: o.expectedSha256 ?? null,
              firstSeenAt: toMysqlDateTime(o.seenAt),
              lastSeenAt: toMysqlDateTime(o.seenAt),
            })),
          )
          .onDuplicateKeyUpdate({
            set: {
              reason: incoming('reason'),
              observedSha256: incoming('observed_sha256'),
              expectedSha256: incoming('expected_sha256'),
              lastSeenAt: incoming('last_seen_at'),
              releasedAt: sql`null`,
            },
          });
        return ok(undefined);
      } catch (cause) {
        logStore('record', cause);
        return err('van-quarantine-unavailable');
      }
    },

    release: async (keys, at): Promise<Result<void, VanReturnQuarantineError>> => {
      if (keys.length === 0) return ok(undefined);

      try {
        await db
          .update(finVanReturnQuarantine)
          .set({ releasedAt: toMysqlDateTime(at) })
          .where(
            and(
              inArray(finVanReturnQuarantine.objectKey, [...keys]),
              isNull(finVanReturnQuarantine.releasedAt),
            ),
          );
        return ok(undefined);
      } catch (cause) {
        logStore('release', cause);
        return err('van-quarantine-unavailable');
      }
    },

    list: async (
      filter,
    ): Promise<Result<readonly QuarantinedObject[], VanReturnQuarantineError>> => {
      try {
        const base = db.select().from(finVanReturnQuarantine);
        const rows =
          filter?.includeReleased === true
            ? await base.orderBy(finVanReturnQuarantine.objectKey)
            : await base
                .where(isNull(finVanReturnQuarantine.releasedAt))
                .orderBy(finVanReturnQuarantine.objectKey);

        return ok(rows.map(toDomain));
      } catch (cause) {
        logStore('list', cause);
        return err('van-quarantine-unavailable');
      }
    },
  };
};
