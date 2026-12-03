import type { Result } from '../../../../shared/primitives/result.ts';
import type { ProgramStatus } from '../../domain/program/status.ts';

export type ProgramCatalogView = Readonly<{
  ref: string;
  name: string;
  sigla: string;
  status: ProgramStatus;
}>;

export type ProgramCatalogReadError = 'program-catalog-read-unavailable';

export type ProgramCatalogReadPort = Readonly<{
  listCatalog: () => Promise<Result<readonly ProgramCatalogView[], ProgramCatalogReadError>>;
}>;
