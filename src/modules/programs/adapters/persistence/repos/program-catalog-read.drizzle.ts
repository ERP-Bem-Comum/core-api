import { asc } from 'drizzle-orm';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { recordFailure } from '../../../../../shared/observability/event-log.ts';
import type { ProgramsMysqlHandle } from '../drivers/mysql-driver.ts';
import type {
  ProgramCatalogReadPort,
  ProgramCatalogView,
  ProgramCatalogReadError,
} from '../../../application/ports/program-catalog-read.ts';

const LOG_SCOPE = 'program-catalog-read';

export const createDrizzleProgramCatalogReader = (
  handle: ProgramsMysqlHandle,
): ProgramCatalogReadPort => {
  const { db, schema } = handle;
  return {
    listCatalog: async (): Promise<
      Result<readonly ProgramCatalogView[], ProgramCatalogReadError>
    > => {
      try {
        const rows = await db
          .select({
            id: schema.programs.id,
            name: schema.programs.name,
            sigla: schema.programs.sigla,
            status: schema.programs.status,
          })
          .from(schema.programs)
          .orderBy(asc(schema.programs.programNumber));
        return ok(
          rows.map((r) => ({
            ref: r.id,
            name: r.name,
            sigla: r.sigla,
            status: r.status === 'ATIVO' ? ('ATIVO' as const) : ('INATIVO' as const),
          })),
        );
      } catch (cause) {
        recordFailure(LOG_SCOPE, 'listCatalog', cause);
        return err('program-catalog-read-unavailable');
      }
    },
  };
};
