import type { ProgramsModuleEvent } from '#src/modules/programs/public-api/events.ts';
import type { ProgramsMysqlHandle } from '../drivers/mysql-driver.ts';
import type * as schema from '../schemas/mysql.ts';
import { eventToOutboxInsert } from '../mappers/outbox.mapper.ts';

export const appendOutboxInTx = async (
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  tx: { insert: ProgramsMysqlHandle['db']['insert'] },
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  schemaArg: typeof schema,
  events: readonly ProgramsModuleEvent[],
): Promise<void> => {
  if (events.length === 0) return;
  const now = new Date();
  const inserts = events.map((event) => eventToOutboxInsert(event, now));
  await tx.insert(schemaArg.prgOutbox).values(inserts);
};
