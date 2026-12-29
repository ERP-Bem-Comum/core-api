import type { Result } from '../../../../shared/primitives/result.ts';
import type { ProgramId } from '../shared/program-id.ts';
import type { Program } from './types.ts';
import type { ProgramStatus } from './status.ts';
import type { ProgramsModuleEvent } from '../../public-api/events.ts';
import type { OutboxAppendError } from '../../application/ports/outbox.ts';

export type ProgramRepositoryError =
  'program-repo-unavailable' | 'program-repo-conflict' | OutboxAppendError;

/** Erros de `save`: os do repositório, mais a ausência do programa a atualizar. */
export type ProgramSaveError = ProgramRepositoryError | 'program-not-found';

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
  /**
   * Insere um programa novo.
   *
   * @param program - o programa que ainda não foi gravado.
   * @param events - os eventos de domínio do programa.
   * @returns `ok` quando inseriu; `'program-repo-conflict'` quando o id ou uma chave única já está
   * gravada, sem alterar o existente; `'program-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/programs/adapters/persistence/inmemory.test.ts
   * @see tests/modules/programs/adapters/persistence/program-repository.mysql.test.ts
   */
  create: (
    program: Program,
    events: readonly ProgramsModuleEvent[],
  ) => Promise<Result<void, ProgramRepositoryError>>;
  /**
   * Atualiza um programa já gravado.
   *
   * @param program - o snapshot a gravar.
   * @param events - os eventos de domínio da alteração.
   * @returns `ok` quando atualizou; `'program-not-found'` quando o id não está gravado, sem gravar
   * nada; `'program-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/programs/adapters/persistence/inmemory.test.ts
   * @see tests/modules/programs/adapters/persistence/program-repository.mysql.test.ts
   */
  save: (
    program: Program,
    events: readonly ProgramsModuleEvent[],
  ) => Promise<Result<void, ProgramSaveError>>;
}>;
