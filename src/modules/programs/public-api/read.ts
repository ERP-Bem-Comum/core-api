import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  openProgramsMysql,
  type ProgramsMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleProgramReadStore } from '../adapters/persistence/repos/program-read.drizzle.ts';
import { createDrizzleProgramListReader } from '../adapters/persistence/repos/program-list-read.drizzle.ts';
import { createDrizzleProgramCatalogReader } from '../adapters/persistence/repos/program-catalog-read.drizzle.ts';
import type {
  ProgramReadPort,
  ProgramView,
  ProgramReadError,
} from '../application/ports/program-read.ts';
import type { ProgramCatalogReadPort } from '../application/ports/program-catalog-read.ts';

export type {
  ProgramReadPort,
  ProgramReadError,
  ProgramView,
} from '../application/ports/program-read.ts';
export type {
  ProgramCatalogReadPort,
  ProgramCatalogView,
  ProgramCatalogReadError,
} from '../application/ports/program-catalog-read.ts';

export type ProgramsReadPort = ProgramReadPort &
  ProgramCatalogReadPort &
  Readonly<{
    listAll: () => Promise<Result<readonly ProgramView[], ProgramReadError>>;
    close: () => Promise<void>;
  }>;

export type BuildProgramsReadPortOptions = Readonly<{ connectionString: string }>;

export type BuildProgramsReadPortError = ProgramsMysqlDriverError;

export const buildProgramsReadPort = async (
  opts: BuildProgramsReadPortOptions,
): Promise<Result<ProgramsReadPort, BuildProgramsReadPortError>> => {
  const handleR = await openProgramsMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;

  const store = createDrizzleProgramReadStore(handle);
  const listReader = createDrizzleProgramListReader(handle);
  const catalogReader = createDrizzleProgramCatalogReader(handle);

  return ok({
    ...store,
    listAll: listReader.listAll,
    listCatalog: catalogReader.listCatalog,
    close: async () => handle.close(),
  });
};
