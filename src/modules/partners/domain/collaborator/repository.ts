import type { Result } from '#src/shared/primitives/result.ts';
import type { Cpf } from '#src/shared/kernel/cpf.ts';
import type { CollaboratorId } from './collaborator-id.ts';
import type { Collaborator } from './types.ts';

export type CollaboratorRepositoryError =
  | 'collaborator-repo-unavailable'
  | 'collaborator-cpf-duplicate'
  | 'collaborator-email-duplicate';

export type CollaboratorRepository = Readonly<{
  findById: (
    id: CollaboratorId,
  ) => Promise<Result<Collaborator | null, CollaboratorRepositoryError>>;
  findByCpf: (cpf: Cpf) => Promise<Result<Collaborator | null, CollaboratorRepositoryError>>;
  findByEmail: (email: string) => Promise<Result<Collaborator | null, CollaboratorRepositoryError>>;
  list: () => Promise<Result<readonly Collaborator[], CollaboratorRepositoryError>>;
  save: (collaborator: Collaborator) => Promise<Result<void, CollaboratorRepositoryError>>;
}>;
