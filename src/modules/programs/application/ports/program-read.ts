import type { Result } from '../../../../shared/primitives/result.ts';

export type ProgramView = Readonly<{
  id: string;
  name: string;
  sigla: string;
  programNumber: number;
}>;

export type ProgramReadError = 'program-read-unavailable';

export type ProgramReadPort = Readonly<{
  getProgramViews: (
    ids: readonly string[],
  ) => Promise<Result<ReadonlyMap<string, ProgramView>, ProgramReadError>>;
}>;
