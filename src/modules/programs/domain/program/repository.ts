import type { Result } from '../../../../shared/primitives/result.ts';
import type { ProgramId } from '../shared/program-id.ts';
import type { Program } from './types.ts';
import type { ProgramStatus } from './status.ts';
import type { ProgramsModuleEvent } from '../../public-api/events.ts';
import type { OutboxAppendError } from '../../application/ports/outbox.ts';

export type ProgramRepositoryError =
  | 'program-repo-unavailable'
  | 'program-repo-conflict'
  | OutboxAppendError;

export type ListProgramsQuery = Readonly<{
  page: number;
  limit: number;
  order: 'ASC' | 'DESC';
  search?: string;
  status?: ProgramStatus;
}>;

export type ProgramPage = Readonly<{
  items: readonly Program[];
  total: number;
}>;

export type ProgramRepository = Readonly<{
  findById: (id: ProgramId) => Promise<Result<Program | null, ProgramRepositoryError>>;
  findBySigla: (siglaNormalized: string) => Promise<Result<Program | null, ProgramRepositoryError>>;
  listPaged: (query: ListProgramsQuery) => Promise<Result<ProgramPage, ProgramRepositoryError>>;
  nextProgramNumber: () => Promise<Result<number, ProgramRepositoryError>>;
  save: (
    program: Program,
    events: readonly ProgramsModuleEvent[],
  ) => Promise<Result<void, ProgramRepositoryError>>;
}>;
