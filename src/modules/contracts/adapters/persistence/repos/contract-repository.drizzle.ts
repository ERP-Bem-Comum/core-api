import { and, asc, desc, eq, inArray, like, lt, notInArray, or, sql, type SQL } from 'drizzle-orm';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type {
  ContractRepository,
  ContractRepositoryError,
  ExpirableBatch,
  ListContractsQuery,
  UnreadableContract,
} from '../../../domain/contract/repository.ts';
import type { Contract, ActiveContract } from '../../../domain/contract/types.ts';
import type { ContractId } from '../../../domain/shared/ids.ts';
import type { PlainDate as PlainDateType } from '../../../../../shared/kernel/plain-date.ts';
import type { ContractsModuleEvent } from '../../../application/ports/event-bus.ts';
import type { MysqlHandle } from '../drivers/mysql-driver.ts';
import { contractFromRow, contractToInsert, type ContractRow } from '../mappers/contract.mapper.ts';
import { appendOutboxInTx } from './outbox-repository.drizzle.ts';
import { duplicateKeyOf, isPrimaryKeyDup, matchedRowsOf } from './write-outcome.ts';
import { contracts as contractsTable } from '../schemas/mysql.ts';
import {
  firstFreeSequence,
  formatSequentialNumber,
} from '../../../domain/contract/sequential-number.ts';
import process from 'node:process';

const SEQUENTIAL_NUMBER_UNIQUE = contractsTable.sequentialNumber.uniqueName;

const CONTRACTS_TABLE_NAME = 'ctr_contracts';

/**
 * A violação é do `UNIQUE(sequential_number)` — e não da PK do contrato, da outbox ou
 * de outra chave da transação — quando o erro do mysql2 é `errno` 1062 e a CHAVE da `sqlMessage` é
 * esse índice.
 */
export const isSequentialNumberDup = (cause: unknown): boolean => {
  if (SEQUENTIAL_NUMBER_UNIQUE === undefined) return false;
  const key = duplicateKeyOf(cause);
  return (
    key === SEQUENTIAL_NUMBER_UNIQUE ||
    key === `${CONTRACTS_TABLE_NAME}.${SEQUENTIAL_NUMBER_UNIQUE}`
  );
};

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, ContractRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[contract-repo:${ctx}] ${String(cause)}\n`);
    return err('contract-repo-unavailable');
  }
};

const buildContract = (
  row: Readonly<ContractRow>,
  homologatedRows: readonly Readonly<{ amendmentId: string }>[],
): Result<Contract, ContractRepositoryError> => {
  const ids = homologatedRows.map((r) => r.amendmentId);
  const r = contractFromRow(row, ids);
  if (!r.ok) {
    process.stderr.write(`[contract-repo:mapper] ${r.error.tag}\n`);
    return err('contract-repo-unavailable');
  }
  return ok(r.value);
};

export const createDrizzleContractRepository = (handle: MysqlHandle): ContractRepository => {
  const { db, schema } = handle;

  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

  const insertHomologatedLinksInTx = async (
    tx: Tx,
    contractId: string,
    amendmentIds: readonly string[],
  ): Promise<void> => {
    if (amendmentIds.length === 0) return;
    await tx
      .insert(schema.contractHomologatedAmendments)
      .values(amendmentIds.map((amendmentId) => ({ contractId, amendmentId })));
  };

  const insertContractInTx = async (tx: Tx, c: Contract): Promise<void> => {
    const { row, homologatedAmendmentIds } = contractToInsert(c);
    await tx.insert(schema.contracts).values(row);
    await insertHomologatedLinksInTx(tx, row.id, homologatedAmendmentIds);
  };

  const updateContractInTx = async (tx: Tx, c: Contract): Promise<boolean> => {
    const { row, homologatedAmendmentIds } = contractToInsert(c);
    const updated = await tx
      .update(schema.contracts)
      .set(row)
      .where(eq(schema.contracts.id, row.id));
    if (matchedRowsOf(updated) === 0) return false;
    await tx
      .delete(schema.contractHomologatedAmendments)
      .where(eq(schema.contractHomologatedAmendments.contractId, row.id));
    await insertHomologatedLinksInTx(tx, row.id, homologatedAmendmentIds);
    return true;
  };

  const loadContract = async (
    id: string,
  ): Promise<Result<Contract | null, ContractRepositoryError>> => {
    const rows = await db.select().from(schema.contracts).where(eq(schema.contracts.id, id));
    const row = rows[0];
    if (row === undefined) return ok(null);
    const homologatedRows = await db
      .select({ amendmentId: schema.contractHomologatedAmendments.amendmentId })
      .from(schema.contractHomologatedAmendments)
      .where(eq(schema.contractHomologatedAmendments.contractId, id));
    return buildContract(row, homologatedRows);
  };

  const loadBySequentialNumber = async (
    sequentialNumber: string,
  ): Promise<Result<Contract | null, ContractRepositoryError>> => {
    const rows = await db
      .select()
      .from(schema.contracts)
      .where(eq(schema.contracts.sequentialNumber, sequentialNumber));
    const row = rows[0];
    if (row === undefined) return ok(null);
    const homologatedRows = await db
      .select({ amendmentId: schema.contractHomologatedAmendments.amendmentId })
      .from(schema.contractHomologatedAmendments)
      .where(eq(schema.contractHomologatedAmendments.contractId, row.id));
    return buildContract(row, homologatedRows);
  };

  const readContracts = async (
    ctx: string,
    rows: readonly Readonly<ContractRow>[],
  ): Promise<Readonly<{ contracts: Contract[]; unreadable: UnreadableContract[] }>> => {
    const contracts: Contract[] = [];
    const unreadable: UnreadableContract[] = [];
    if (rows.length === 0) return { contracts, unreadable };

    const links = await db
      .select({
        contractId: schema.contractHomologatedAmendments.contractId,
        amendmentId: schema.contractHomologatedAmendments.amendmentId,
      })
      .from(schema.contractHomologatedAmendments)
      .where(
        inArray(
          schema.contractHomologatedAmendments.contractId,
          rows.map((r) => r.id),
        ),
      );
    const byContract = new Map<string, string[]>();
    for (const link of links) {
      byContract.getOrInsert(link.contractId, []).push(link.amendmentId);
    }

    for (const row of rows) {
      const r = contractFromRow(row, byContract.get(row.id) ?? []);
      if (r.ok) {
        contracts.push(r.value);
        continue;
      }
      const cause = JSON.stringify(r.error);
      process.stderr.write(
        `[contract-repo:${ctx}] contrato ${row.id} ignorado: linha corrompida no banco — ${cause}\n`,
      );
      unreadable.push({ contractId: row.id, cause });
    }
    return { contracts, unreadable };
  };

  const listWhere = (query: ListContractsQuery): SQL | undefined => {
    const clauses: SQL[] = [];
    if (query.status !== undefined) {
      clauses.push(eq(schema.contracts.status, query.status));
    }
    if (query.contractorId !== undefined) {
      clauses.push(eq(schema.contracts.contractorId, String(query.contractorId)));
    }
    if (query.contractorType !== undefined) {
      clauses.push(eq(schema.contracts.contractorType, query.contractorType));
    }
    if (query.search !== undefined && query.search.length > 0) {
      const escaped = query.search.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      const pattern = `%${escaped}%`;
      const textMatch = or(
        like(schema.contracts.title, pattern),
        like(schema.contracts.objective, pattern),
        like(schema.contracts.sequentialNumber, pattern),
      );
      if (textMatch !== undefined) clauses.push(textMatch);
    }
    return clauses.length === 0 ? undefined : and(...clauses);
  };

  return {
    findById: async (id: ContractId) =>
      safe('findById', async () => {
        const inner = await loadContract(id as unknown as string);
        if (!inner.ok) throw new Error(JSON.stringify(inner.error));
        return inner.value;
      }),

    findBySequentialNumber: async (sequentialNumber: string) =>
      safe('findBySequentialNumber', async () => {
        const inner = await loadBySequentialNumber(sequentialNumber);
        if (!inner.ok) throw new Error(JSON.stringify(inner.error));
        return inner.value;
      }),

    nextSequentialNumber: async (year: number) =>
      safe('nextSequentialNumber', async () =>
        db.transaction(async (tx) => {
          await tx
            .insert(schema.ctrContractSeq)
            .values({ year, lastSeq: 0 })
            .onDuplicateKeyUpdate({ set: { year } });

          const rows = await tx
            .select({ lastSeq: schema.ctrContractSeq.lastSeq })
            .from(schema.ctrContractSeq)
            .where(eq(schema.ctrContractSeq.year, year))
            .for('update');

          const occupied = await tx
            .select({ sequentialNumber: schema.contracts.sequentialNumber })
            .from(schema.contracts)
            .where(like(schema.contracts.sequentialNumber, `%/${String(year)}`));
          const nextSeq = firstFreeSequence(
            (rows[0]?.lastSeq ?? 0) + 1,
            year,
            occupied.map((r) => r.sequentialNumber),
          );
          await tx
            .update(schema.ctrContractSeq)
            .set({ lastSeq: nextSeq })
            .where(eq(schema.ctrContractSeq.year, year));

          return formatSequentialNumber(nextSeq, year);
        }),
      ),

    list: async () =>
      safe('list', async () => {
        const rows = await db.select().from(schema.contracts);
        const { contracts } = await readContracts('list', rows);
        return contracts as readonly Contract[];
      }),

    listPaged: async (query: ListContractsQuery) =>
      safe('listPaged', async () => {
        const where = listWhere(query);

        const totalRows = await db
          .select({ total: sql<number>`count(*)` })
          .from(schema.contracts)
          .where(where);
        const total = totalRows[0]?.total ?? 0;

        const offset = (query.page - 1) * query.limit;
        const orderBy =
          query.order === 'DESC'
            ? desc(schema.contracts.sequentialNumber)
            : asc(schema.contracts.sequentialNumber);
        const rows = await db
          .select()
          .from(schema.contracts)
          .where(where)
          .orderBy(orderBy)
          .limit(query.limit)
          .offset(offset);

        const { contracts } = await readContracts('listPaged', rows);
        return { items: contracts as readonly Contract[], total };
      }),

    create: async (contract: Contract, events: readonly ContractsModuleEvent[]) => {
      try {
        await db.transaction(async (tx) => {
          await insertContractInTx(tx, contract);
          await appendOutboxInTx(tx, schema, events, contract.contractor);
        });
        return ok(undefined);
      } catch (cause) {
        if (isSequentialNumberDup(cause)) return err('contract-repo-conflict');
        if (isPrimaryKeyDup(cause, CONTRACTS_TABLE_NAME)) return err('contract-repo-duplicate');
        process.stderr.write(`[contract-repo:create] ${String(cause)}\n`);
        return err('contract-repo-unavailable');
      }
    },

    save: async (contract: Contract, events: readonly ContractsModuleEvent[]) => {
      try {
        const found = await db.transaction(async (tx) => {
          if (!(await updateContractInTx(tx, contract))) return false;
          await appendOutboxInTx(tx, schema, events, contract.contractor);
          return true;
        });
        return found ? ok(undefined) : err('contract-repo-not-found');
      } catch (cause) {
        if (isSequentialNumberDup(cause)) return err('contract-repo-conflict');
        process.stderr.write(`[contract-repo:save] ${String(cause)}\n`);
        return err('contract-repo-unavailable');
      }
    },

    findExpirable: async (cutoff: PlainDateType, limit: number) =>
      safe('findExpirable', async () => {
        const cutoffDate = new Date(Date.UTC(cutoff.year, cutoff.month - 1, cutoff.day));

        const unreadable: UnreadableContract[] = [];
        for (;;) {
          const knownBad = unreadable.map((u) => u.contractId);
          const rows = await db
            .select()
            .from(schema.contracts)
            .where(
              and(
                eq(schema.contracts.status, 'Active'),
                eq(schema.contracts.currentPeriodKind, 'Fixed'),
                lt(schema.contracts.currentPeriodEnd, cutoffDate),
                knownBad.length > 0 ? notInArray(schema.contracts.id, knownBad) : undefined,
              ),
            )
            .orderBy(asc(schema.contracts.currentPeriodEnd), asc(schema.contracts.id))
            .limit(limit);

          const page = await readContracts('findExpirable', rows);
          const active: ActiveContract[] = [];
          for (const c of page.contracts) {
            if (c.status === 'Active') {
              active.push(c);
              continue;
            }
            const cause = `status=${c.status} inesperado`;
            process.stderr.write(
              `[contract-repo:findExpirable] contrato ${String(c.id)} ignorado: linha corrompida no banco — ${cause}\n`,
            );
            page.unreadable.push({ contractId: String(c.id), cause });
          }
          unreadable.push(...page.unreadable);
          if (page.unreadable.length === 0 || rows.length < limit) {
            return { contracts: active, unreadable } satisfies ExpirableBatch;
          }
        }
      }),
  };
};
