import type { Result } from '#src/shared/primitives/result.ts';
import type { CollaboratorId } from '#src/modules/partners/domain/collaborator/collaborator-id.ts';
import type { Collaborator } from '#src/modules/partners/domain/collaborator/types.ts';

export type CollaboratorReadRecord = Readonly<{
  collaborator: Collaborator;
  createdAt: Date;
  updatedAt: Date;
}>;

export type CollaboratorReaderError = 'collaborator-read-unavailable';

export type CollaboratorReader = Readonly<{
  getById: (
    id: CollaboratorId,
  ) => Promise<Result<CollaboratorReadRecord | null, CollaboratorReaderError>>;
  /** Lista todos os read-records (filtro/paginação ficam na borda, ADR-0032 transitório). */
  list: () => Promise<Result<readonly CollaboratorReadRecord[], CollaboratorReaderError>>;
}>;
