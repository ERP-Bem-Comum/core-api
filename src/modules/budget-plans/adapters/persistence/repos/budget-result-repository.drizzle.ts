import { and, eq, inArray, sql } from 'drizzle-orm';
import process from 'node:process';
import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { BudgetId } from '#src/modules/budget-plans/domain/shared/budget-id.ts';
import type { BudgetResult } from '#src/modules/budget-plans/domain/budget-result/budget-result.ts';
import type {
  BudgetResultRepository,
  BudgetResultRepositoryError,
} from '#src/modules/budget-plans/domain/budget-result/repository.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import * as schema from '../schemas/mysql.ts';
import type { Money } from '#src/shared/kernel/money.ts';
import {
  budgetResultToInsert,
  budgetResultFromRow,
  budgetSumsFromRows,
} from '../mappers/budget-result.mapper.ts';
import { describeDbError } from './plan-writes-in-tx.drizzle.ts';

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, BudgetResultRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[budget-result-repo:${ctx}] ${describeDbError(cause)}\n`);
    return err('budget-result-repo-unavailable');
  }
};

/**
 * Repositório de lançamentos sobre o `db` do handle. Com lista de ids vazia, `sumByBudgetIds` e
 * `listByBudgetIds` devolvem vazio sem consultar o banco.
 *
 * @param handle - Conexão MySQL do módulo.
 * @see tests/modules/budget-plans/adapters/persistence/repos/budget-result-repository.drizzle.test.ts
 */
export const createDrizzleBudgetResultRepository = (
  handle: BudgetPlansMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): BudgetResultRepository => {
  const db = handle.db;

  return {
    save: async (
      result: BudgetResult,
    ): Promise<Result<BudgetResult, BudgetResultRepositoryError>> => {
      const row = budgetResultToInsert(result);
      const written = await safe('save', async () => {
        await db
          .insert(schema.budgetResults)
          .values(row)
          .onDuplicateKeyUpdate({ set: { valueCents: row.valueCents, model: row.model } });
      });
      if (!written.ok) return written;

      const persisted = await safe('save:reread', async () =>
        db
          .select()
          .from(schema.budgetResults)
          .where(
            and(
              eq(schema.budgetResults.budgetId, row.budgetId),
              eq(schema.budgetResults.subcategoryId, row.subcategoryId),
              eq(schema.budgetResults.month, row.month),
            ),
          )
          .limit(1),
      );
      if (!persisted.ok) return persisted;

      const found = persisted.value[0];
      if (found === undefined) return err('budget-result-repo-unavailable');

      const mapped = budgetResultFromRow(found);
      return mapped.ok ? mapped : err('budget-result-corrupt');
    },

    listByBudgetId: async (
      budgetId: BudgetId,
    ): Promise<Result<readonly BudgetResult[], BudgetResultRepositoryError>> => {
      try {
        const rows = await db
          .select()
          .from(schema.budgetResults)
          .where(eq(schema.budgetResults.budgetId, budgetId as unknown as string))
          .orderBy(schema.budgetResults.id);

        const results: BudgetResult[] = [];
        for (const row of rows) {
          const mapped = budgetResultFromRow(row);
          if (!mapped.ok) return err('budget-result-corrupt');
          results.push(mapped.value);
        }
        return ok(results);
      } catch (cause) {
        process.stderr.write(`[budget-result-repo:listByBudgetId] ${describeDbError(cause)}\n`);
        return err('budget-result-repo-unavailable');
      }
    },

    listByBudgetIds: async (budgetIds: readonly BudgetId[]) => {
      if (budgetIds.length === 0) return ok([]);
      try {
        const rows = await db
          .select()
          .from(schema.budgetResults)
          .where(
            inArray(
              schema.budgetResults.budgetId,
              budgetIds.map((id) => id as unknown as string),
            ),
          )
          .orderBy(schema.budgetResults.id);
        const results: BudgetResult[] = [];
        for (const row of rows) {
          const mapped = budgetResultFromRow(row);
          if (!mapped.ok) return err('budget-result-corrupt');
          results.push(mapped.value);
        }
        return ok(results);
      } catch (cause) {
        process.stderr.write(`[budget-result-repo:listByBudgetIds] ${describeDbError(cause)}\n`);
        return err('budget-result-repo-unavailable');
      }
    },

    deleteByBudgetId: async (budgetId: BudgetId) =>
      safe('deleteByBudgetId', async () => {
        await db
          .delete(schema.budgetResults)
          .where(eq(schema.budgetResults.budgetId, budgetId as unknown as string));
      }),

    sumByBudgetIds: async (budgetIds: readonly BudgetId[]) => {
      if (budgetIds.length === 0) return ok(new Map<string, Money>());
      const rows = await safe('sumByBudgetIds', async () =>
        db
          .select({
            budgetId: schema.budgetResults.budgetId,
            sumCents: sql<string>`sum(${schema.budgetResults.valueCents})`,
          })
          .from(schema.budgetResults)
          .where(
            inArray(
              schema.budgetResults.budgetId,
              budgetIds.map((id) => id as unknown as string),
            ),
          )
          .groupBy(schema.budgetResults.budgetId),
      );
      if (!rows.ok) return rows;
      return budgetSumsFromRows(rows.value);
    },
  };
};
