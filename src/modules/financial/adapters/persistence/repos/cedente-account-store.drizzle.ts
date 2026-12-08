import { eq, ne } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import {
  MYSQL_ERRNO_DUP_ENTRY,
  describeDriverError,
  readDriverError,
} from '#src/shared/persistence/driver-error.ts';
import {
  DEFAULT_DEADLOCK_RETRY,
  withDeadlockRetry,
} from '#src/shared/persistence/retry-on-deadlock.ts';
import type { CedenteAccount } from '#src/modules/financial/domain/cedente/types.ts';
import type { CedenteAccountId } from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import type {
  CedenteAccountCreateError,
  CedenteAccountNaturalKey,
  CedenteAccountSaveError,
  CedenteAccountStore,
  CedenteAccountStoreError,
  NsaAllocationError,
} from '#src/modules/financial/application/ports/cedente-account-store.ts';
import { isActive } from '#src/modules/financial/domain/cedente/cedente-account.ts';
import * as NsaSequence from '#src/modules/financial/domain/cedente/nsa-sequence.ts';
import { canonicalNaturalKey } from '#src/modules/financial/domain/cedente/natural-key.ts';
import * as Nsa from '#src/modules/financial/domain/cedente/nsa.ts';
import type { FinancialMysqlHandle } from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { finCedenteAccounts, finConvenioNsa, type NewCedenteAccountRow } from '../schemas/mysql.ts';
import { toRow, toDomain } from '../mappers/cedente-account.mapper.ts';

/** Nome do índice único de chave natural, como aparece na mensagem do `ER_DUP_ENTRY`. */
const NATURAL_KEY_INDEX = 'fin_cedente_accounts_natural_key_uq';

/**
 * Colunas que o UPDATE do `save` grava: todas as da linha, menos a PK e o contador `next_nsa`.
 *
 * @param row - a linha completa, vinda de `toRow`.
 * @returns a linha sem `id` e sem `nextNsa`.
 * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
 */
const updatableColumnsOf = (
  row: NewCedenteAccountRow,
): Omit<NewCedenteAccountRow, 'id' | 'nextNsa'> => {
  const { id: _id, nextNsa: _nextNsa, ...updatable } = row;
  return updatable;
};

/**
 * Verdadeiro quando a falha é `ER_DUP_ENTRY` no índice de chave natural.
 *
 * @param cause - o erro capturado na borda.
 * @returns se a gravação colidiu com outra conta na chave natural.
 * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
 */
const isNaturalKeyCollision = (cause: unknown): boolean => {
  const info = readDriverError(cause);
  return (
    info?.errno === MYSQL_ERRNO_DUP_ENTRY && (info.sqlMessage?.includes(NATURAL_KEY_INDEX) ?? false)
  );
};

/**
 * Verdadeiro quando a falha é `ER_DUP_ENTRY`, em qualquer índice único da tabela.
 *
 * @param cause - o erro capturado na borda.
 * @returns se a inserção colidiu com uma linha já gravada.
 * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
 */
const isDuplicateEntry = (cause: unknown): boolean =>
  readDriverError(cause)?.errno === MYSQL_ERRNO_DUP_ENTRY;

/**
 * Linhas que o `WHERE` de um `UPDATE` casou, alteradas ou não.
 *
 * @param result - o que o driver devolveu para o `UPDATE`.
 * @returns o `affectedRows` do cabeçalho do resultado.
 * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
 */
const matchedRowsOf = (result: unknown): number =>
  (result as [{ affectedRows: number }])[0].affectedRows;

const logStore = (op: string, cause: unknown): void => {
  process.stderr.write(`[fin-cedente-account-store] ${op} failed: ${describeDriverError(cause)}\n`);
};

export const createDrizzleCedenteAccountStore = (
  handle: FinancialMysqlHandle,
): CedenteAccountStore => {
  const { db } = handle;

  return {
    findById: async (
      id: CedenteAccountId,
    ): Promise<Result<CedenteAccount | null, CedenteAccountStoreError>> => {
      try {
        const rows = await db
          .select()
          .from(finCedenteAccounts)
          .where(eq(finCedenteAccounts.id, id))
          .limit(1);
        const row = rows[0];
        if (row === undefined) return ok(null);

        const mapped = toDomain(row);
        if (!mapped.ok) {
          logStore('findById:map', mapped.error);
          return err('cedente-account-store-unavailable');
        }
        return ok(mapped.value);
      } catch (cause) {
        logStore('findById', cause);
        return err('cedente-account-store-unavailable');
      }
    },

    findByNaturalKey: async (
      key: CedenteAccountNaturalKey,
    ): Promise<Result<CedenteAccount | null, CedenteAccountStoreError>> => {
      try {
        const rows = await db
          .select()
          .from(finCedenteAccounts)
          .where(ne(finCedenteAccounts.status, 'Deleted'));

        const wanted = canonicalNaturalKey(key);
        for (const row of rows) {
          const mapped = toDomain(row);
          if (!mapped.ok) {
            logStore('findByNaturalKey:map', mapped.error);
            continue;
          }
          if (canonicalNaturalKey(mapped.value) === wanted) return ok(mapped.value);
        }
        return ok(null);
      } catch (cause) {
        logStore('findByNaturalKey', cause);
        return err('cedente-account-store-unavailable');
      }
    },

    list: async (): Promise<Result<readonly CedenteAccount[], CedenteAccountStoreError>> => {
      try {
        const rows = await db
          .select()
          .from(finCedenteAccounts)
          .where(ne(finCedenteAccounts.status, 'Deleted'));
        const accounts: CedenteAccount[] = [];
        for (const row of rows) {
          const mapped = toDomain(row);
          if (!mapped.ok) {
            logStore('list:map', mapped.error);
            return err('cedente-account-store-unavailable');
          }
          accounts.push(mapped.value);
        }
        return ok(accounts);
      } catch (cause) {
        logStore('list', cause);
        return err('cedente-account-store-unavailable');
      }
    },

    create: async (account: CedenteAccount): Promise<Result<void, CedenteAccountCreateError>> => {
      try {
        const row = toRow(account);
        await withDeadlockRetry(
          async () => db.insert(finCedenteAccounts).values(row),
          DEFAULT_DEADLOCK_RETRY,
          { label: 'fin-cedente-account-store.create' },
        );
        return ok(undefined);
      } catch (cause) {
        logStore('create', cause);
        return err(
          isDuplicateEntry(cause)
            ? 'cedente-account-duplicate'
            : 'cedente-account-store-unavailable',
        );
      }
    },

    save: async (account: CedenteAccount): Promise<Result<void, CedenteAccountSaveError>> => {
      try {
        const row = toRow(account);
        const result = await withDeadlockRetry(
          async () =>
            db
              .update(finCedenteAccounts)
              .set(updatableColumnsOf(row))
              .where(eq(finCedenteAccounts.id, row.id)),
          DEFAULT_DEADLOCK_RETRY,
          { label: 'fin-cedente-account-store.save' },
        );
        if (matchedRowsOf(result) === 0) return err('cedente-account-not-found');
        return ok(undefined);
      } catch (cause) {
        logStore('save', cause);
        return err(
          isNaturalKeyCollision(cause)
            ? 'cedente-account-duplicate'
            : 'cedente-account-store-unavailable',
        );
      }
    },

    allocateNsa: async (id: CedenteAccountId): Promise<Result<Nsa.Nsa, NsaAllocationError>> => {
      try {
        return await db.transaction(async (tx) => {
          const accountRows = await tx
            .select()
            .from(finCedenteAccounts)
            .where(eq(finCedenteAccounts.id, id))
            .limit(1);

          const accountRow = accountRows[0];
          if (accountRow === undefined) return err('cedente-account-not-found');

          const account = toDomain(accountRow);
          if (!account.ok) {
            logStore('allocateNsa/toDomain', account.error);
            return err('cedente-account-store-unavailable');
          }

          if (!isActive(account.value)) return err('cedente-account-not-active');

          const convenio = account.value.convenio.trim();
          if (convenio === '') return err('cedente-account-not-found');

          await tx
            .insert(finConvenioNsa)
            .values({ convenio, nextNsa: Nsa.MIN })
            .onDuplicateKeyUpdate({ set: { convenio } });

          const sequenceRows = await tx
            .select()
            .from(finConvenioNsa)
            .where(eq(finConvenioNsa.convenio, convenio))
            .for('update')
            .limit(1);

          const sequenceRow = sequenceRows[0];
          if (sequenceRow === undefined) {
            logStore('allocateNsa', 'sequência do convênio ausente após o insert');
            return err('cedente-account-store-unavailable');
          }

          const allocation = NsaSequence.allocate({
            convenio: sequenceRow.convenio,
            nextNsa: sequenceRow.nextNsa,
          });
          if (!allocation.ok) return err('nsa-exhausted');

          await tx
            .update(finConvenioNsa)
            .set({ nextNsa: allocation.value.sequence.nextNsa })
            .where(eq(finConvenioNsa.convenio, convenio));

          return ok(allocation.value.nsa);
        });
      } catch (cause) {
        logStore('allocateNsa', cause);
        return err('cedente-account-store-unavailable');
      }
    },
  };
};
