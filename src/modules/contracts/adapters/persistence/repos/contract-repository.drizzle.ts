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
import { contracts as contractsTable } from '../schemas/mysql.ts';
import {
  firstFreeSequence,
  formatSequentialNumber,
} from '../../../domain/contract/sequential-number.ts';
import process from 'node:process';

const SEQUENTIAL_NUMBER_UNIQUE = contractsTable.sequentialNumber.uniqueName;

const DUP_KEY_RE = / for key '([^']+)'$/;

/**
 * #1024/#1071: a violação é do `UNIQUE(sequential_number)` — e não da PK do contrato, da outbox ou de
 * outra chave da transação — quando o erro do mysql2 é `errno` 1062 e a CHAVE da `sqlMessage` é esse
 * índice. O Drizzle encadeia o erro do mysql2 em `cause`; a camada de cima é um `DrizzleQueryError`
 * cuja mensagem é o SQL do INSERT, que cita `sequential_number` em toda criação — por isso a mensagem
 * de topo não decide nada.
 */
export const isSequentialNumberDup = (cause: unknown): boolean => {
  if (SEQUENTIAL_NUMBER_UNIQUE === undefined) return false;
  const candidates: unknown[] = [cause];
  if (cause instanceof Error && cause.cause !== undefined) candidates.push(cause.cause);
  return candidates.some((c) => {
    if (typeof c !== 'object' || c === null) return false;
    const obj = c as Record<string, unknown>;
    const sqlMessage = obj['sqlMessage'];
    if (obj['errno'] !== 1062 || typeof sqlMessage !== 'string') return false;
    const key = DUP_KEY_RE.exec(sqlMessage)?.[1];
    return key === SEQUENTIAL_NUMBER_UNIQUE || key === `ctr_contracts.${SEQUENTIAL_NUMBER_UNIQUE}`;
  });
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

export const createDrizzleContractRepository = (
  handle: MysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): ContractRepository => {
  const { db, schema } = handle;

  const persistContractInTx = async (
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    c: Contract,
  ): Promise<void> => {
    const { row, homologatedAmendmentIds } = contractToInsert(c);

    const existing = await tx
      .select({ id: schema.contracts.id })
      .from(schema.contracts)
      .where(eq(schema.contracts.id, row.id))
      .for('update');

    if (existing.length > 0) {
      await tx.update(schema.contracts).set(row).where(eq(schema.contracts.id, row.id));
    } else {
      await tx.insert(schema.contracts).values(row);
    }

    await tx
      .delete(schema.contractHomologatedAmendments)
      .where(eq(schema.contractHomologatedAmendments.contractId, row.id));
    if (homologatedAmendmentIds.length > 0) {
      await tx.insert(schema.contractHomologatedAmendments).values(
        homologatedAmendmentIds.map((amendmentId) => ({
          contractId: row.id,
          amendmentId,
        })),
      );
    }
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

    save: async (contract: Contract, events: readonly ContractsModuleEvent[]) => {
      try {
        await db.transaction(async (tx) => {
          await persistContractInTx(tx, contract);
          await appendOutboxInTx(tx, schema, events, contract.contractor);
        });
        return ok(undefined);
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
