import process from 'node:process';
import { ok, err } from '#src/shared/primitives/result.ts';
import type { PlanCloneWriter } from '#src/modules/budget-plans/application/ports/plan-clone-writer.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import {
  insertNewPlanInTx,
  writeTreeInTx,
  insertResultsInTx,
  retryOnceOnDeadlock,
  isPlanVersionDuplicate,
  describeDbError,
} from './plan-writes-in-tx.drizzle.ts';

export const createDrizzlePlanCloneWriter = (
  handle: BudgetPlansMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): PlanCloneWriter => ({
  write: async ({ plan, events, structure, results }) => {
    try {
      await retryOnceOnDeadlock(async () =>
        handle.db.transaction(async (tx) => {
          await insertNewPlanInTx(tx, plan, events);
          await writeTreeInTx(tx, structure);
          await insertResultsInTx(tx, results);
        }),
      );
      return ok(undefined);
    } catch (cause) {
      if (isPlanVersionDuplicate(cause)) return err('budget-plan-already-exists');
      process.stderr.write(`[plan-clone-writer] ${describeDbError(cause)}\n`);
      return err('plan-clone-write-unavailable');
    }
  },
});
