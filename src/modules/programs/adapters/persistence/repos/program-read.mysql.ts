import { type Database, Filter, Query } from '#external/database-kit/index.ts';
import { ok, err } from '#src/shared/primitives/result.ts';
import { recordDatabaseFailure } from '#src/shared/persistence/database.ts';
import type { ProgramReadPort } from '../../../application/ports/program-read.ts';
import { programSummaries } from '../schemas/tables.ts';

const LOG_SCOPE = 'program-read';

export const createMysqlProgramReadStore = (db: Database.Handle): ProgramReadPort => ({
  getProgramViews: async (ids) => {
    if (ids.length === 0) return ok(new Map());
    const found = await Query.from(programSummaries).where(Filter.oneOf('id', ids)).all(db);
    if (!found.ok) {
      recordDatabaseFailure(LOG_SCOPE, 'getProgramViews', found.error);
      return err('program-read-unavailable');
    }
    return ok(
      new Map(
        found.value.map(({ id, name, sigla, programNumber }) => [
          id,
          { id, name, sigla, programNumber },
        ]),
      ),
    );
  },
});
