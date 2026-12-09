import { inArray } from 'drizzle-orm';

import { ok, err } from '../../../../../shared/primitives/result.ts';
import { recordFailure } from '../../../../../shared/observability/event-log.ts';
import type { ProgramsMysqlHandle } from '../drivers/mysql-driver.ts';
import type { ProgramReadPort, ProgramView } from '../../../application/ports/program-read.ts';

const LOG_SCOPE = 'program-read';

export const createDrizzleProgramReadStore = (handle: ProgramsMysqlHandle): ProgramReadPort => {
  const { db, schema } = handle;
  return {
    getProgramViews: async (ids) => {
      if (ids.length === 0) return ok(new Map<string, ProgramView>());
      try {
        const rows = await db
          .select({
            id: schema.programs.id,
            name: schema.programs.name,
            sigla: schema.programs.sigla,
            programNumber: schema.programs.programNumber,
          })
          .from(schema.programs)
          .where(inArray(schema.programs.id, [...ids]));
        const map = new Map<string, ProgramView>();
        for (const r of rows) {
          map.set(r.id, {
            id: r.id,
            name: r.name,
            sigla: r.sigla,
            programNumber: r.programNumber,
          });
        }
        return ok(map);
      } catch (cause) {
        recordFailure(LOG_SCOPE, 'getProgramViews', cause);
        return err('program-read-unavailable');
      }
    },
  };
};
