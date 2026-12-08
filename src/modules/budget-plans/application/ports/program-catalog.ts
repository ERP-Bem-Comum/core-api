import type { Result } from '../../../../shared/primitives/result.ts';
import type { ProgramRef } from '../../domain/shared/refs.ts';

export type ProgramSnapshot = Readonly<{
  ref: string;
  name: string;
  abbreviation: string;
  active: boolean;
}>;

export type ProgramCatalogError = 'program-catalog-unavailable';

export type ProgramCatalogPort = Readonly<{
  getByRef: (ref: ProgramRef) => Promise<Result<ProgramSnapshot | null, ProgramCatalogError>>;
  listActive: () => Promise<Result<readonly ProgramSnapshot[], ProgramCatalogError>>;
}>;
