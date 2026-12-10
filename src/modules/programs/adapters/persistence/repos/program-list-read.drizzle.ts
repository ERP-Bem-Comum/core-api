import { asc } from 'drizzle-orm';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { recordFailure } from '../../../../../shared/observability/event-log.ts';
import type { ProgramsMysqlHandle } from '../drivers/mysql-driver.ts';
import type { ProgramView, ProgramReadError } from '../../../application/ports/program-read.ts';

export type ProgramListReader = Readonly<{
  listAll: () => Promise<Result<readonly ProgramView[], ProgramReadError>>;
}>;

const LOG_SCOPE = 'program-list-read';

export const createDrizzleProgramListReader = (handle: ProgramsMysqlHandle): ProgramListReader => {
  const { db, schema } = handle;
  return {
    listAll: async (): Promise<Result<readonly ProgramView[], ProgramReadError>> => {
      try {
        const rows = await db
          .select({
            id: schema.programs.id,
            name: schema.programs.name,
            sigla: schema.programs.sigla,
            programNumber: schema.programs.programNumber,
          })
          .from(schema.programs)
          .orderBy(asc(schema.programs.programNumber));
        return ok(
          rows.map((r) => ({
            id: r.id,
            name: r.name,
            sigla: r.sigla,
            programNumber: r.programNumber,
          })),
        );
      } catch (cause) {
        recordFailure(LOG_SCOPE, 'listAll', cause);
        return err('program-read-unavailable');
      }
    },
  };
};
