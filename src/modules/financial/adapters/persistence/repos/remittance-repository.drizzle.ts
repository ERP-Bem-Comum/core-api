import { eq, inArray, and, desc, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  Remittance,
  RemittancePayable,
  RemittanceStatus,
} from '#src/modules/financial/domain/remittance/types.ts';
import type { RemittanceSaveEvent } from '#src/modules/financial/application/ports/remittance-repository.ts';
import * as RemittanceId from '#src/modules/financial/domain/remittance/remittance-id.ts';
import * as CedenteAccountId from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import type {
  HeldPayable,
  RemittanceRepository,
  RemittanceRepositoryError,
  RemittanceSaveError,
} from '#src/modules/financial/application/ports/remittance-repository.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finRemittances, finRemittancePayables, finPayables } from '../schemas/mysql.ts';
import { appendFinOutboxInTx } from './fin-outbox-helpers.ts';
import { appendTimelineInTx } from './timeline-helpers.ts';
import type { FinancialTimelineEntry } from '#src/modules/financial/domain/timeline/types.ts';
import {
  DEFAULT_DEADLOCK_RETRY,
  withDeadlockRetry,
} from '#src/shared/persistence/retry-on-deadlock.ts';
import type { FinRemittanceRow } from '../schemas/mysql.ts';

const logRepo = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-remittance-repository] ${op} failed: ${String(cause)}\n`);
};

const PAYABLES_ALREADY_HELD = new Error('remittance-payables-already-held');

const PAYABLE_NOT_APPROVED = new Error('remittance-payable-not-approved');

const REMITTANCE_NOT_FOUND = new Error('remittance-not-found');

const affectedRowsOf = (result: unknown): number =>
  (result as unknown as [{ affectedRows: number }])[0].affectedRows;

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

export const toMysqlDateTime = (iso: string): string => {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return (
    `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())} ` +
    `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}.` +
    pad(at.getUTCMilliseconds(), 3)
  );
};

export const toIsoDateTime = (stored: string): string =>
  stored.includes('T') ? stored : `${stored.replace(' ', 'T')}Z`;

export const HOLDING: readonly RemittanceStatus[] = ['Queued', 'Transmitted', 'Failed'];

const toDomain = (
  row: Readonly<FinRemittanceRow>,
  payables: readonly RemittancePayable[],
): Result<Remittance, 'remittance-row-invalid'> => {
  const id = RemittanceId.rehydrate(row.id);
  if (!id.ok) return err('remittance-row-invalid');

  const cedenteAccountId = CedenteAccountId.rehydrate(row.cedenteAccountId);
  if (!cedenteAccountId.ok) return err('remittance-row-invalid');

  return ok({
    id: id.value,
    cedenteAccountId: cedenteAccountId.value,
    nsa: row.nsa,
    fileName: row.fileName,
    contentHash: row.contentHash,
    payables,
    status: row.status as RemittanceStatus,
    generatedAt: toIsoDateTime(row.generatedAt),
    ...(row.settledAt !== null ? { settledAt: toIsoDateTime(row.settledAt) } : {}),
    ...(row.detail !== null ? { detail: row.detail } : {}),
  });
};

export const createDrizzleRemittanceRepository = (
  handle: FinancialMysqlHandle,
): RemittanceRepository => {
  const { db } = handle;

  const loadPayables = async (remittanceId: string): Promise<readonly RemittancePayable[]> => {
    const rows = await db
      .select({
        payableId: finRemittancePayables.payableId,
        documentId: finRemittancePayables.documentId,
        yourNumber: finRemittancePayables.yourNumber,
      })
      .from(finRemittancePayables)
      .where(eq(finRemittancePayables.remittanceId, remittanceId));
    return rows
      .map((r) => ({
        payableId: r.payableId,
        documentId: r.documentId,
        yourNumber: r.yourNumber,
      }))
      .sort((a, b) => a.payableId.localeCompare(b.payableId));
  };

  const repo: RemittanceRepository = {
    createAll: async (
      remittances: readonly Remittance[],
      events: readonly RemittanceSaveEvent[] = [],
      timeline: readonly FinancialTimelineEntry[] = [],
    ): Promise<Result<void, RemittanceSaveError>> => {
      try {
        await withDeadlockRetry(
          async () =>
            db.transaction(async (tx) => {
              const payableIds = remittances.flatMap((r) => r.payables.map((p) => p.payableId));

              if (payableIds.length > 0) {
                await tx
                  .select({ id: finPayables.id })
                  .from(finPayables)
                  .where(inArray(finPayables.id, payableIds))
                  .for('update');

                const heldNow = await tx
                  .select({ payableId: finRemittancePayables.payableId })
                  .from(finRemittancePayables)
                  .innerJoin(
                    finRemittances,
                    eq(finRemittances.id, finRemittancePayables.remittanceId),
                  )
                  .where(
                    and(
                      inArray(finRemittancePayables.payableId, payableIds),
                      inArray(finRemittances.status, [...HOLDING]),
                    ),
                  );

                if (heldNow.length > 0) throw PAYABLES_ALREADY_HELD;

                const transitioned = await tx
                  .update(finPayables)
                  .set({ status: 'Transmitted' })
                  .where(
                    and(inArray(finPayables.id, payableIds), eq(finPayables.status, 'Approved')),
                  );

                if (affectedRowsOf(transitioned) !== payableIds.length) {
                  throw PAYABLE_NOT_APPROVED;
                }

                for (const remittance of remittances) {
                  await tx.insert(finRemittances).values({
                    id: remittance.id,
                    cedenteAccountId: remittance.cedenteAccountId,
                    nsa: remittance.nsa,
                    fileName: remittance.fileName,
                    contentHash: remittance.contentHash,
                    status: remittance.status,
                    generatedAt: toMysqlDateTime(remittance.generatedAt),
                    settledAt:
                      remittance.settledAt === undefined
                        ? null
                        : toMysqlDateTime(remittance.settledAt),
                    detail: remittance.detail ?? null,
                  });

                  for (const { payableId, documentId, yourNumber } of remittance.payables) {
                    await tx
                      .insert(finRemittancePayables)
                      .values({ remittanceId: remittance.id, payableId, documentId, yourNumber });
                  }
                }

                await appendTimelineInTx(tx, timeline);
              }

              await appendFinOutboxInTx(tx, events);
            }),
          DEFAULT_DEADLOCK_RETRY,
          { label: 'fin-remittance-repository.createAll' },
        );
        return ok(undefined);
      } catch (cause) {
        if (cause === PAYABLES_ALREADY_HELD) return err('remittance-payables-already-held');
        if (cause === PAYABLE_NOT_APPROVED) return err('remittance-payable-not-approved');
        logRepo('createAll', cause);
        return err('remittance-repository-unavailable');
      }
    },

    save: async (
      remittance: Remittance,
      events: readonly RemittanceSaveEvent[] = [],
    ): Promise<Result<void, RemittanceSaveError>> => {
      try {
        await withDeadlockRetry(
          async () =>
            db.transaction(async (tx) => {
              const payableIds = remittance.payables.map((p) => p.payableId);
              if (payableIds.length > 0) {
                await tx
                  .select({ id: finPayables.id })
                  .from(finPayables)
                  .where(inArray(finPayables.id, payableIds))
                  .for('update');
              }

              const updated = await tx
                .update(finRemittances)
                .set({
                  status: remittance.status,
                  settledAt:
                    remittance.settledAt === undefined
                      ? null
                      : toMysqlDateTime(remittance.settledAt),
                  detail: remittance.detail ?? null,
                })
                .where(eq(finRemittances.id, remittance.id));

              if (affectedRowsOf(updated) === 0) throw REMITTANCE_NOT_FOUND;

              if (remittance.status === 'Discarded' && payableIds.length > 0) {
                await tx
                  .update(finPayables)
                  .set({ status: 'Approved' })
                  .where(
                    and(inArray(finPayables.id, payableIds), eq(finPayables.status, 'Transmitted')),
                  );
              }

              await appendFinOutboxInTx(tx, events);
            }),
          DEFAULT_DEADLOCK_RETRY,
          { label: 'fin-remittance-repository.save' },
        );
        return ok(undefined);
      } catch (cause) {
        if (cause === REMITTANCE_NOT_FOUND) return err('remittance-not-found');
        logRepo('save', cause);
        return err('remittance-repository-unavailable');
      }
    },

    findById: async (id): Promise<Result<Remittance | null, RemittanceRepositoryError>> => {
      try {
        const rows = await db
          .select()
          .from(finRemittances)
          .where(eq(finRemittances.id, id))
          .limit(1);
        const row = rows[0];
        if (row === undefined) return ok(null);

        const mapped = toDomain(row, await loadPayables(row.id));
        if (!mapped.ok) {
          logRepo('findById:map', mapped.error);
          return err('remittance-repository-unavailable');
        }
        return ok(mapped.value);
      } catch (cause) {
        logRepo('findById', cause);
        return err('remittance-repository-unavailable');
      }
    },

    findByFileName: async (
      fileName: string,
    ): Promise<Result<Remittance | null, RemittanceRepositoryError>> => {
      try {
        const rows = await db
          .select()
          .from(finRemittances)
          .where(eq(finRemittances.fileName, fileName))
          .limit(1);
        const row = rows[0];
        if (row === undefined) return ok(null);

        const mapped = toDomain(row, await loadPayables(row.id));
        if (!mapped.ok) {
          logRepo('findByFileName:map', mapped.error);
          return err('remittance-repository-unavailable');
        }
        return ok(mapped.value);
      } catch (cause) {
        logRepo('findByFileName', cause);
        return err('remittance-repository-unavailable');
      }
    },

    findHeldPayables: async (
      payableIds: readonly string[],
    ): Promise<Result<readonly HeldPayable[], RemittanceRepositoryError>> => {
      if (payableIds.length === 0) return ok([]);

      try {
        const rows = await db
          .select({
            payableId: finRemittancePayables.payableId,
            remittanceId: finRemittances.id,
            nsa: finRemittances.nsa,
          })
          .from(finRemittancePayables)
          .innerJoin(finRemittances, eq(finRemittances.id, finRemittancePayables.remittanceId))
          .where(
            and(
              inArray(finRemittancePayables.payableId, [...payableIds]),
              inArray(finRemittances.status, [...HOLDING]),
            ),
          );

        return ok([...rows].sort((a, b) => a.payableId.localeCompare(b.payableId)));
      } catch (cause) {
        logRepo('findHeldPayables', cause);
        return err('remittance-repository-unavailable');
      }
    },

    listByStatus: async (
      status: RemittanceStatus,
    ): Promise<Result<readonly Remittance[], RemittanceRepositoryError>> => {
      try {
        const rows = await db
          .select()
          .from(finRemittances)
          .where(eq(finRemittances.status, status));
        const out: Remittance[] = [];

        for (const row of rows) {
          const mapped = toDomain(row, await loadPayables(row.id));
          if (!mapped.ok) {
            logRepo('listByStatus:map', mapped.error);
            return err('remittance-repository-unavailable');
          }
          out.push(mapped.value);
        }
        return ok(out);
      } catch (cause) {
        logRepo('listByStatus', cause);
        return err('remittance-repository-unavailable');
      }
    },

    listPaged: async (
      pagination: Readonly<{ limit: number; offset: number }>,
    ): Promise<
      Result<Readonly<{ items: readonly Remittance[]; total: number }>, RemittanceRepositoryError>
    > => {
      try {
        const totalRows = await db.select({ n: sql<number>`count(*)` }).from(finRemittances);
        const total = totalRows[0]?.n ?? 0;

        const rows = await db
          .select()
          .from(finRemittances)
          .orderBy(desc(finRemittances.generatedAt), desc(finRemittances.id))
          .limit(pagination.limit)
          .offset(pagination.offset);

        const ids = rows.map((r) => r.id);
        const linkRows =
          ids.length === 0
            ? []
            : await db
                .select({
                  remittanceId: finRemittancePayables.remittanceId,
                  payableId: finRemittancePayables.payableId,
                  documentId: finRemittancePayables.documentId,
                  yourNumber: finRemittancePayables.yourNumber,
                })
                .from(finRemittancePayables)
                .where(inArray(finRemittancePayables.remittanceId, ids));

        const payablesByRemittance = new Map<string, RemittancePayable[]>();
        for (const link of linkRows) {
          const payable = {
            payableId: link.payableId,
            documentId: link.documentId,
            yourNumber: link.yourNumber,
          };
          payablesByRemittance.getOrInsert(link.remittanceId, []).push(payable);
        }

        const items: Remittance[] = [];
        for (const row of rows) {
          const payables = (payablesByRemittance.get(row.id) ?? []).sort((a, b) =>
            a.payableId.localeCompare(b.payableId),
          );
          const mapped = toDomain(row, payables);
          if (!mapped.ok) {
            logRepo('listPaged:map', mapped.error);
            return err('remittance-repository-unavailable');
          }
          items.push(mapped.value);
        }
        return ok({ items, total });
      } catch (cause) {
        logRepo('listPaged', cause);
        return err('remittance-repository-unavailable');
      }
    },
  };

  return repo;
};
