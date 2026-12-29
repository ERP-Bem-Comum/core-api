import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  openProgramsMysql,
  type ProgramsMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';
import { createMysqlProgramReadStore } from '../adapters/persistence/repos/program-read.mysql.ts';
import { createMysqlProgramListReader } from '../adapters/persistence/repos/program-list-read.mysql.ts';
import { createMysqlProgramCatalogReader } from '../adapters/persistence/repos/program-catalog-read.mysql.ts';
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

  const store = createMysqlProgramReadStore(handle);
  const listReader = createMysqlProgramListReader(handle);
  const catalogReader = createMysqlProgramCatalogReader(handle);

  return ok({
    ...store,
    listAll: listReader.listAll,
    listCatalog: catalogReader.listCatalog,
    close: async () => handle.close(),
  });
};
