import { type Database, Query } from '#external/database-kit/index.ts';
import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { recordDatabaseFailure } from '#src/shared/persistence/database.ts';
import type { ProgramView, ProgramReadError } from '../../../application/ports/program-read.ts';
import { programSummaries } from '../schemas/tables.ts';

export type ProgramListReader = Readonly<{
  listAll: () => Promise<Result<readonly ProgramView[], ProgramReadError>>;
}>;

const LOG_SCOPE = 'program-list-read';

export const createMysqlProgramListReader = (db: Database.Handle): ProgramListReader => ({
  listAll: async () => {
    const found = await Query.from(programSummaries).orderBy('programNumber').all(db);
    if (!found.ok) {
      recordDatabaseFailure(LOG_SCOPE, 'listAll', found.error);
      return err('program-read-unavailable');
    }
    return ok(
      found.value.map(({ id, name, sigla, programNumber }) => ({ id, name, sigla, programNumber })),
    );
  },
});
