import type { Result } from '#src/shared/primitives/result.ts';
import type { Collaborator } from '#src/modules/partners/domain/collaborator/types.ts';

export type CollaboratorHistoryError = 'collaborator-repo-unavailable';

/** Tipo de evento que originou o diff (rastreabilidade). */
export type CollaboratorHistoryEventType =
  | 'CollaboratorEdited'
  | 'CollaboratorDeactivated'
  | 'CollaboratorReactivated'
  | 'CollaboratorRegistrationCompleted';

/** Autor da alteração. */
export type HistoryAuthor = Readonly<{ userId: string | null; userName: string | null }>;

/** Entrada de histórico já materializada (uma por campo alterado). */
export type CollaboratorHistoryEntry = Readonly<{
  id: string;
  collaboratorId: string;
  eventType: CollaboratorHistoryEventType;
  fieldName: string;
  fieldLabel: string;
  valueBefore: string | null;
  valueAfter: string | null;
  occurredAt: Date;
  /** `null` nas linhas gravadas sem autor e nas de inativação/reativação. */
  changedByUserId: string | null;
  changedByName: string | null;
}>;

export type RecordHistoryInput = Readonly<{
  collaboratorId: string;
  eventType: CollaboratorHistoryEventType;
  before: Collaborator;
  after: Collaborator;
  occurredAt: Date;
  changedBy: HistoryAuthor | null;
  /** Restringe o diff a estes campos. */
  fields?: readonly string[];
}>;

export type CollaboratorHistoryRepository = Readonly<{
  record: (input: RecordHistoryInput) => Promise<Result<void, CollaboratorHistoryError>>;
  listByCollaborator: (
    collaboratorId: string,
  ) => Promise<Result<readonly CollaboratorHistoryEntry[], CollaboratorHistoryError>>;
}>;
