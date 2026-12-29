import { type Database, Query } from '#external/database-kit/index.ts';
import { ok, err } from '#src/shared/primitives/result.ts';
import { recordDatabaseFailure } from '#src/shared/persistence/database.ts';
import type { ProgramCatalogReadPort } from '../../../application/ports/program-catalog-read.ts';
import { programSummaries } from '../schemas/tables.ts';

const LOG_SCOPE = 'program-catalog-read';

export const createMysqlProgramCatalogReader = (db: Database.Handle): ProgramCatalogReadPort => ({
  listCatalog: async () => {
    const found = await Query.from(programSummaries).orderBy('programNumber').all(db);
    if (!found.ok) {
      recordDatabaseFailure(LOG_SCOPE, 'listCatalog', found.error);
      return err('program-catalog-read-unavailable');
    }
    return ok(found.value.map(({ id, name, sigla, status }) => ({ ref: id, name, sigla, status })));
  },
});
