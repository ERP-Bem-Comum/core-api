import type { Result } from '../../../../shared/primitives/result.ts';

export type ProgramView = Readonly<{ id: string; name: string }>;

export type ProgramReadError = 'program-read-unavailable';

export type ProgramReadPort = Readonly<{
  list: () => Promise<Result<readonly ProgramView[], ProgramReadError>>;
}>;
