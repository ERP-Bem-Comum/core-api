import { and, asc, count, desc, eq, gte, inArray, like, lte, or, sql } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import * as Money from '../../../../../shared/kernel/money.ts';
import type {
  DocumentCreateError,
  DocumentRepository,
  DocumentRepositoryError,
  LoadedDocument,
  StoredDocument,
} from '../../../domain/document/repository.ts';
import type { DocumentId } from '../../../domain/shared/document-id.ts';
import type { DocumentListFilter, DocumentListItem, Page } from '../../../domain/document/query.ts';
import type { DocumentStatus, DocumentType } from '../../../domain/document/types.ts';
import {
  duplicateErrorOf,
  identityReservationsOf,
  type DocumentIdentityKind,
} from '../../../domain/document/document-identity.ts';
import type { FinancialTimelineEntry } from '../../../domain/timeline/types.ts';
import type { FinancialMysqlHandle } from '../drivers/mysql-driver.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import {
  isDocumentType,
  isStatus,
  mapRowToDocument,
  mapPayableRows,
  mapDocumentToRow,
  mapPayablesToRows,
  mapRetentionsToRows,
  mapRegisteredTaxesToRows,
} from '../mappers/document.mapper.ts';
import { mapEntryToRows } from '../mappers/timeline.mapper.ts';
import type { NewDocumentRow } from '../schemas/mysql.ts';
import { appendFinOutboxInTx } from './fin-outbox-helpers.ts';
import {
  describeDriverError,
  isDuplicateEntry,
  readDriverError,
} from '../../../../../shared/persistence/driver-error.ts';
import {
  DEFAULT_DEADLOCK_RETRY,
  withDeadlockRetry,
} from '../../../../../shared/persistence/retry-on-deadlock.ts';
import { sameIdSet, sameRowSet, taxLikeKey, payableKey } from './child-rows-diff.ts';
import { makeVersionConflict, isVersionConflict } from './version-conflict.ts';
import { dateWindowPredicates } from './date-window-predicates.ts';
import type { DocumentEvent } from '../../../domain/document/events.ts';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, DocumentRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[document-repo:${ctx}] ${describeDriverError(cause)}\n`);
    return err('document-repository-failure');
  }
};

const DUPLICATE_IDENTITY_SYMBOL = Symbol('duplicate-identity');

type DuplicateIdentitySentinel = Error &
  Readonly<{ [DUPLICATE_IDENTITY_SYMBOL]: DocumentIdentityKind }>;

const makeDuplicateIdentity = (kind: DocumentIdentityKind): DuplicateIdentitySentinel => {
  const e = new Error(`duplicate-identity:${kind}`) as DuplicateIdentitySentinel;
  (e as unknown as Record<symbol, DocumentIdentityKind>)[DUPLICATE_IDENTITY_SYMBOL] = kind;
  return e;
};

const duplicateIdentityKindOf = (cause: unknown): DocumentIdentityKind | null => {
  if (!(cause instanceof Error)) return null;
  const kind = (cause as unknown as Record<symbol, unknown>)[DUPLICATE_IDENTITY_SYMBOL];
  return kind === 'access-key' || kind === 'supplier-number' ? kind : null;
};

/** A PK de `fin_documents`, como aparece na mensagem do `ER_DUP_ENTRY`. */
const DOCUMENT_PRIMARY_KEY = 'fin_documents.PRIMARY';

const isDocumentIdCollision = (cause: unknown): boolean =>
  isDuplicateEntry(cause) &&
  (readDriverError(cause)?.sqlMessage?.includes(DOCUMENT_PRIMARY_KEY) ?? false);

const writeErrorOf = (ctx: 'create' | 'save', cause: unknown): DocumentRepositoryError => {
  if (isVersionConflict(cause)) return 'document-version-conflict';
  const duplicateKind = duplicateIdentityKindOf(cause);
  if (duplicateKind !== null) return duplicateErrorOf(duplicateKind);
  process.stderr.write(`[document-repo:${ctx}] ${describeDriverError(cause)}\n`);
  return 'document-repository-failure';
};

/**
 * Colunas que o UPDATE do `save` grava: todas as da linha, menos a PK e a data de criação.
 *
 * @param row - a linha completa, vinda de `mapDocumentToRow`
 * @returns a linha sem `id` e sem `createdAt`
 * @see tests/modules/financial/adapters/persistence/document-repository.drizzle-mysql.test.ts
 */
const updatableColumnsOf = (row: NewDocumentRow): Omit<NewDocumentRow, 'id' | 'createdAt'> => {
  const { id: _id, createdAt: _createdAt, ...updatable } = row;
  return updatable;
};

type PersistedIdentityColumns = Readonly<{
  status: string;
  type: string | null;
  supplierRef: string | null;
  documentNumber: string | null;
  series: string | null;
  accessKey: string | null;
}>;

/**
 * As chaves de identidade fiscal da linha já gravada, derivadas pela mesma regra do domínio.
 *
 * @param id - id do documento da linha
 * @param row - colunas gravadas que compõem a identidade
 * @returns as chaves; vazio quando o fornecedor gravado não é uma referência válida
 * @see tests/modules/financial/adapters/persistence/document-identity-reservation.drizzle-mysql.test.ts
 */
const persistedIdentityKeysOf = (
  id: DocumentId,
  row: PersistedIdentityColumns,
): ReadonlySet<string> => {
  const supplier = row.supplierRef === null ? null : SupplierRef.rehydrate(row.supplierRef);
  if (!isStatus(row.status) || (row.type !== null && !isDocumentType(row.type))) return new Set();
  if (supplier !== null && !supplier.ok) return new Set();
  return new Set(
    identityReservationsOf({
      id,
      status: row.status,
      type: row.type,
      supplier: supplier === null ? null : supplier.value,
      documentNumber: row.documentNumber,
      series: row.series,
      accessKey: row.accessKey,
    }).map((r) => r.key),
  );
};

/** O que se grava junto com a linha do documento, na mesma transação. */
type DependentWrites = Readonly<{
  aggregate: StoredDocument;
  timelineEntries: readonly FinancialTimelineEntry[];
  events: readonly DocumentEvent[];
  persistedKeys: ReadonlySet<string>;
}>;

/** Opções do repositório Drizzle de documentos. */
export type DrizzleDocumentRepositoryOptions = Readonly<{
  /**
   * `enforce`: o `save` grava as reservas de identidade fiscal do documento e recusa a que outro
   * documento já ocupa.
   * @defaultValue 'enforce'
   */
  identityReservation?: 'enforce' | 'skip';
}>;

export const createDrizzleDocumentRepository = (
  handle: FinancialMysqlHandle,
  options: DrizzleDocumentRepositoryOptions = {},
): DocumentRepository => {
  const { db, schema } = handle;
  const reserveIdentities = options.identityReservation !== 'skip';

  const findById = async (
    id: DocumentId,
  ): Promise<Result<LoadedDocument, DocumentRepositoryError>> => {
    try {
      const docRows = await db
        .select()
        .from(schema.finDocuments)
        .where(eq(schema.finDocuments.id, id as unknown as string))
        .limit(1);

      const docRow = docRows[0];
      if (docRow === undefined) return err('document-not-found');

      const [retentionRows, registeredTaxRows, payableRows] = await Promise.all([
        db
          .select()
          .from(schema.finRetentions)
          .where(eq(schema.finRetentions.documentId, id as unknown as string)),
        db
          .select()
          .from(schema.finRegisteredTaxes)
          .where(eq(schema.finRegisteredTaxes.documentId, id as unknown as string)),
        db
          .select()
          .from(schema.finPayables)
          .where(eq(schema.finPayables.documentId, id as unknown as string)),
      ]);

      const documentR = mapRowToDocument({ documentRow: docRow, retentionRows, registeredTaxRows });
      if (!documentR.ok) {
        process.stderr.write(`[document-repo:findById:mapper] ${documentR.error}\n`);
        return err('document-repository-failure');
      }

      const payablesR = mapPayableRows(payableRows);
      if (!payablesR.ok) {
        process.stderr.write(`[document-repo:findById:payable-mapper] ${payablesR.error}\n`);
        return err('document-repository-failure');
      }

      return ok({
        document: documentR.value,
        payables: payablesR.value,
        version: docRow.version,
        submittedVersion: docRow.submittedVersion,
      });
    } catch (cause) {
      process.stderr.write(`[document-repo:findById] ${describeDriverError(cause)}\n`);
      return err('document-repository-failure');
    }
  };

  const writeDependents = async (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    { aggregate, timelineEntries, events, persistedKeys }: DependentWrites,
  ): Promise<void> => {
    const { document, payables } = aggregate;
    const documentId = document.id as unknown as string;

    if (reserveIdentities) {
      const ids = schema.finDocumentIdentities;
      const wanted = identityReservationsOf(document);
      const current = await tx
        .select({ identityKey: ids.identityKey })
        .from(ids)
        .where(eq(ids.documentId, documentId));

      const wantedKeys = new Set(wanted.map((r) => r.key));
      const stale = current.map((r) => r.identityKey).filter((k) => !wantedKeys.has(k));
      if (stale.length > 0) await tx.delete(ids).where(inArray(ids.identityKey, stale));

      const currentKeys = new Set(current.map((r) => r.identityKey));
      for (const reservation of wanted) {
        if (currentKeys.has(reservation.key)) continue;
        try {
          await tx
            .insert(ids)
            .values({ identityKey: reservation.key, documentId, kind: reservation.kind });
        } catch (cause) {
          if (!isDuplicateEntry(cause)) throw cause;
          if (!persistedKeys.has(reservation.key)) {
            throw makeDuplicateIdentity(reservation.kind);
          }
          process.stderr.write(
            `[document-repo:save] identidade gravada já reservada por outro documento: documentId=${documentId} kind=${reservation.kind}\n`,
          );
        }
      }
    }

    const existingPayables = await tx
      .select({
        id: schema.finPayables.id,
        kind: schema.finPayables.kind,
        retentionType: schema.finPayables.retentionType,
        status: schema.finPayables.status,
        value: schema.finPayables.value,
        dueDate: schema.finPayables.dueDate,
        paymentMethod: schema.finPayables.paymentMethod,
        paymentDetail: schema.finPayables.paymentDetail,
        paidAt: schema.finPayables.paidAt,
        paymentMethodChangedAt: schema.finPayables.paymentMethodChangedAt,
        createdAt: schema.finPayables.createdAt,
      })
      .from(schema.finPayables)
      .where(eq(schema.finPayables.documentId, documentId));

    const payableRows = payables !== null ? mapPayablesToRows(payables, documentId) : [];

    if (!sameRowSet(existingPayables, payableRows, payableKey)) {
      if (sameIdSet(existingPayables, payableRows)) {
        const existingKeys = new Set(existingPayables.map(payableKey));
        for (const row of payableRows) {
          if (existingKeys.has(payableKey(row))) continue;
          const { id: rowId, createdAt: _createdAt, ...cols } = row;
          await tx.update(schema.finPayables).set(cols).where(eq(schema.finPayables.id, rowId));
        }
      } else {
        if (existingPayables.length > 0) {
          await tx.delete(schema.finPayables).where(
            inArray(
              schema.finPayables.id,
              existingPayables.map((r) => r.id),
            ),
          );
        }
        if (payableRows.length > 0) {
          const bornAt = new Map(existingPayables.map((r) => [r.id, r.createdAt]));
          await tx.insert(schema.finPayables).values(
            payableRows.map((row) => ({
              ...row,
              createdAt: bornAt.get(row.id) ?? row.createdAt,
            })),
          );
        }
      }
    }

    const existingRetentions = await tx
      .select({
        id: schema.finRetentions.id,
        type: schema.finRetentions.type,
        base: schema.finRetentions.base,
        rateBps: schema.finRetentions.rateBps,
        value: schema.finRetentions.value,
      })
      .from(schema.finRetentions)
      .where(eq(schema.finRetentions.documentId, documentId));

    const retentionRows = mapRetentionsToRows(document.retentions, documentId);

    if (!sameRowSet(existingRetentions, retentionRows, taxLikeKey)) {
      if (existingRetentions.length > 0) {
        await tx.delete(schema.finRetentions).where(
          inArray(
            schema.finRetentions.id,
            existingRetentions.map((r) => r.id),
          ),
        );
      }
      if (retentionRows.length > 0) {
        await tx.insert(schema.finRetentions).values([...retentionRows]);
      }
    }

    const existingTaxes = await tx
      .select({
        id: schema.finRegisteredTaxes.id,
        type: schema.finRegisteredTaxes.type,
        base: schema.finRegisteredTaxes.base,
        rateBps: schema.finRegisteredTaxes.rateBps,
        value: schema.finRegisteredTaxes.value,
      })
      .from(schema.finRegisteredTaxes)
      .where(eq(schema.finRegisteredTaxes.documentId, documentId));

    const taxRows = mapRegisteredTaxesToRows(document.registeredTaxes, documentId);

    if (!sameRowSet(existingTaxes, taxRows, taxLikeKey)) {
      if (existingTaxes.length > 0) {
        await tx.delete(schema.finRegisteredTaxes).where(
          inArray(
            schema.finRegisteredTaxes.id,
            existingTaxes.map((r) => r.id),
          ),
        );
      }
      if (taxRows.length > 0) {
        await tx.insert(schema.finRegisteredTaxes).values([...taxRows]);
      }
    }

    if (timelineEntries.length > 0) {
      const mapped = timelineEntries.map(mapEntryToRows);
      const entryRows = mapped.map((m) => m.entryRow);
      await tx.insert(schema.finDocumentTimeline).values([...entryRows]);

      const changeRows = mapped.flatMap((m) => [...m.changeRows]);
      if (changeRows.length > 0) {
        await tx.insert(schema.finTimelineFieldChanges).values(changeRows);
      }
    }

    await appendFinOutboxInTx(tx, events);
  };

  const create = async (
    aggregate: StoredDocument,
    timelineEntries: readonly FinancialTimelineEntry[],
    events: readonly DocumentEvent[] = [],
  ): Promise<Result<void, DocumentCreateError>> => {
    try {
      await withDeadlockRetry(
        async () =>
          db.transaction(async (tx) => {
            await tx.insert(schema.finDocuments).values(mapDocumentToRow(aggregate.document, 0));
            await writeDependents(tx, {
              aggregate,
              timelineEntries,
              events,
              persistedKeys: new Set(),
            });
          }),
        DEFAULT_DEADLOCK_RETRY,
        { label: 'fin-document-repository.create' },
      );
      return ok(undefined);
    } catch (cause) {
      return err(
        isDocumentIdCollision(cause) ? 'document-already-exists' : writeErrorOf('create', cause),
      );
    }
  };

  const save = async (
    aggregate: StoredDocument,
    timelineEntries: readonly FinancialTimelineEntry[],
    expectedVersion: number,
    events: readonly DocumentEvent[] = [],
  ): Promise<Result<void, DocumentRepositoryError>> => {
    const { document } = aggregate;
    const documentId = document.id as unknown as string;
    const nextVersion = expectedVersion + 1;
    try {
      await withDeadlockRetry(
        async () =>
          db.transaction(async (tx) => {
            const persisted = await tx
              .select({
                status: schema.finDocuments.status,
                type: schema.finDocuments.type,
                supplierRef: schema.finDocuments.supplierRef,
                documentNumber: schema.finDocuments.documentNumber,
                series: schema.finDocuments.series,
                accessKey: schema.finDocuments.accessKey,
              })
              .from(schema.finDocuments)
              .where(eq(schema.finDocuments.id, documentId))
              .for('update');
            const persistedRow = persisted[0];

            const columns = updatableColumnsOf(mapDocumentToRow(document, nextVersion));
            const submitsDraft = persistedRow?.status === 'Draft' && document.status !== 'Draft';
            const updateResult = await tx
              .update(schema.finDocuments)
              .set(submitsDraft ? { ...columns, submittedVersion: nextVersion } : columns)
              .where(
                and(
                  eq(schema.finDocuments.id, documentId),
                  eq(schema.finDocuments.version, expectedVersion),
                ),
              );
            const affectedRows = (updateResult as unknown as [{ affectedRows: number }])[0]
              .affectedRows;
            if (persistedRow === undefined || affectedRows === 0) {
              throw makeVersionConflict(documentId, expectedVersion);
            }

            await writeDependents(tx, {
              aggregate,
              timelineEntries,
              events,
              persistedKeys: persistedIdentityKeysOf(document.id, persistedRow),
            });
          }),
        DEFAULT_DEADLOCK_RETRY,
        { label: 'fin-document-repository.save' },
      );
      return ok(undefined);
    } catch (cause) {
      return err(writeErrorOf('save', cause));
    }
  };

  const deleteDoc = async (
    id: DocumentId,
    expectedVersion: number,
    events?: readonly DocumentEvent[],
  ): Promise<Result<void, DocumentRepositoryError>> => {
    const documentId = id as unknown as string;
    try {
      await db.transaction(async (tx) => {
        await tx
          .select({ version: schema.finDocuments.version })
          .from(schema.finDocuments)
          .where(eq(schema.finDocuments.id, documentId))
          .for('update');

        const deleteResult = await tx
          .delete(schema.finDocuments)
          .where(
            and(
              eq(schema.finDocuments.id, documentId),
              eq(schema.finDocuments.version, expectedVersion),
            ),
          );

        const affectedRows = (deleteResult as unknown as [{ affectedRows: number }])[0]
          .affectedRows;
        if (affectedRows === 0) {
          throw makeVersionConflict(documentId, expectedVersion);
        }

        await appendFinOutboxInTx(tx, events ?? []);
      });
      return ok(undefined);
    } catch (cause) {
      if (isVersionConflict(cause)) {
        return err('document-version-conflict');
      }
      process.stderr.write(`[document-repo:delete] ${describeDriverError(cause)}\n`);
      return err('document-repository-failure');
    }
  };

  const likeContains = (term: string): string => `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

  const findPaged = async (
    filter: DocumentListFilter,
    page: number,
    pageSize: number,
  ): Promise<Result<Page<DocumentListItem>, DocumentRepositoryError>> =>
    safe('findPaged', async () => {
      const { finDocuments, finSupplierView, finPayables } = schema;

      const recon = db
        .select({
          documentId: finPayables.documentId,
          total: sql<number>`count(*)`.as('total'),
          reconciled: sql<number>`sum(${finPayables.status} = 'Reconciled')`.as('reconciled'),
        })
        .from(finPayables)
        .groupBy(finPayables.documentId)
        .as('recon');

      const isReconciled = sql`${finDocuments.status} = 'Paid' and ${recon.total} is not null and ${recon.total} = ${recon.reconciled}`;
      const displayStatus = sql<string>`case when ${isReconciled} then 'Reconciled' else ${finDocuments.status} end`;

      const statusCondition =
        filter.status === 'Reconciled'
          ? isReconciled
          : filter.status === 'Paid'
            ? sql`${finDocuments.status} = 'Paid' and (${recon.total} is null or ${recon.total} <> ${recon.reconciled})`
            : filter.status !== undefined
              ? eq(finDocuments.status, filter.status)
              : undefined;

      const conditions = [
        statusCondition,
        filter.supplierRefs !== undefined
          ? inArray(finDocuments.supplierRef, filter.supplierRefs)
          : filter.supplierRef !== undefined
            ? eq(finDocuments.supplierRef, filter.supplierRef)
            : undefined,
        filter.types !== undefined
          ? inArray(finDocuments.type, filter.types)
          : filter.type !== undefined
            ? eq(finDocuments.type, filter.type)
            : undefined,
        filter.contractRef !== undefined
          ? eq(finDocuments.contractRef, filter.contractRef)
          : undefined,
        filter.programRef !== undefined
          ? eq(finDocuments.programRef, filter.programRef)
          : undefined,
        filter.valorMin !== undefined ? gte(finDocuments.netValue, filter.valorMin) : undefined,
        filter.valorMax !== undefined ? lte(finDocuments.netValue, filter.valorMax) : undefined,
        ...dateWindowPredicates(finDocuments.dueDate, filter.dueFrom, filter.dueTo),
        ...dateWindowPredicates(finDocuments.issueDate, filter.issuedFrom, filter.issuedTo),
        filter.q !== undefined
          ? or(
              like(finDocuments.documentNumber, likeContains(filter.q)),
              like(finSupplierView.name, likeContains(filter.q)),
              like(finSupplierView.document, likeContains(filter.q)),
            )
          : undefined,
      ].filter((c): c is NonNullable<typeof c> => c !== undefined);

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const countRows = await db
        .select({ value: count() })
        .from(finDocuments)
        .leftJoin(recon, eq(recon.documentId, finDocuments.id))
        .leftJoin(finSupplierView, eq(finDocuments.supplierRef, finSupplierView.supplierRef))
        .where(whereClause);

      const total = countRows[0]?.value ?? 0;

      if (total === 0) {
        return { items: [], page, pageSize, total: 0 };
      }

      const rows = await db
        .select({
          id: finDocuments.id,
          status: displayStatus,
          documentNumber: finDocuments.documentNumber,
          type: finDocuments.type,
          supplierRef: finDocuments.supplierRef,
          series: finDocuments.series,
          grossValue: finDocuments.grossValue,
          paymentMethod: finDocuments.paymentMethod,
          contractRef: finDocuments.contractRef,
          netValue: finDocuments.netValue,
          dueDate: finDocuments.dueDate,
          issueDate: finDocuments.issueDate,
          version: finDocuments.version,
          supplierName: finSupplierView.name,
          supplierDocument: finSupplierView.document,
        })
        .from(finDocuments)
        .leftJoin(recon, eq(recon.documentId, finDocuments.id))
        .leftJoin(finSupplierView, eq(finDocuments.supplierRef, finSupplierView.supplierRef))
        .where(whereClause)
        .orderBy(
          (filter.order === 'desc' ? desc : asc)(
            filter.sort === 'netValue'
              ? finDocuments.netValue
              : filter.sort === 'supplierName'
                ? finSupplierView.name
                : finDocuments.dueDate,
          ),
          asc(finDocuments.id),
        )
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      const items: DocumentListItem[] = [];
      for (const row of rows) {
        let netValue: DocumentListItem['netValue'] = null;
        if (row.netValue !== null) {
          const moneyResult = Money.fromCents(row.netValue);
          if (!moneyResult.ok) {
            process.stderr.write(
              `[document-repo:findPaged:mapper] invalid netValue=${String(row.netValue)} id=${row.id}: ${moneyResult.error}\n`,
            );
            throw new Error(`corrupt-net-value:${row.id}`);
          }
          netValue = moneyResult.value;
        }

        let grossValue: DocumentListItem['grossValue'] = null;
        if (row.grossValue !== null) {
          const grossResult = Money.fromCents(row.grossValue);
          if (!grossResult.ok) {
            process.stderr.write(
              `[document-repo:findPaged:mapper] invalid grossValue=${String(row.grossValue)} id=${row.id}: ${grossResult.error}\n`,
            );
            throw new Error(`corrupt-gross-value:${row.id}`);
          }
          grossValue = grossResult.value;
        }

        items.push({
          id: row.id,
          status: row.status as DocumentStatus,
          documentNumber: row.documentNumber,
          type: row.type as DocumentType | null,
          supplierRef: row.supplierRef,
          series: row.series,
          grossValue,
          paymentMethod: row.paymentMethod as DocumentListItem['paymentMethod'],
          contractRef: row.contractRef,
          netValue,
          dueDate: row.dueDate,
          issueDate: row.issueDate,
          version: row.version,
          supplierName: row.supplierName,
          supplierDocument: row.supplierDocument,
        });
      }

      return { items, page, pageSize, total };
    });

  return {
    findById,

    create,

    save,

    delete: deleteDoc,

    findPaged,
  };
};
