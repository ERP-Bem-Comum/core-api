import type { BudgetPlansModuleEvent } from '#src/modules/budget-plans/public-api/events.ts';
import type { BudgetPlansMysqlHandle } from '../drivers/mysql-driver.ts';
import type * as schema from '../schemas/mysql.ts';
import { eventToOutboxInsert } from '../mappers/outbox.mapper.ts';

export const appendOutboxInTx = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  tx: { insert: BudgetPlansMysqlHandle['db']['insert'] },
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  schemaArg: typeof schema,
  events: readonly BudgetPlansModuleEvent[],
): Promise<void> => {
  if (events.length === 0) return;
  const now = new Date();
  const inserts = events.map((event) => eventToOutboxInsert(event, now));
  await tx.insert(schemaArg.bgpOutbox).values(inserts);
};
