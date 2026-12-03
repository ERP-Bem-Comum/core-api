import type { Result } from '#src/shared/primitives/result.ts';
import type { Collaborator } from '#src/modules/partners/domain/collaborator/types.ts';

export type CollaboratorHistoryError = 'collaborator-repo-unavailable';

/** Tipo de evento que originou o diff (rastreabilidade). */
export type CollaboratorHistoryEventType =
  | 'CollaboratorEdited'
  | 'CollaboratorDeactivated'
  | 'CollaboratorReactivated'
  | 'CollaboratorRegistrationCompleted';

/**
 * Autor da alteração (#1029). `userName` é o nome NO MOMENTO da ação, desnormalizado na linha
 * (imutabilidade histórica, como o `fieldLabel`); `null` quando o auth não respondeu — o `userId`
 * continua sendo a referência autoritativa. `userId` é `null` só no autocadastro (spec 131): quem
 * responde é o próprio colaborador, que não é usuário do sistema — o nome registra a origem.
 */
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
  /** `null` nas linhas anteriores à #1029 e nas de inativação/reativação (autor nelas: #1040). */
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
  /**
   * Restringe o diff a estes campos. Ausente = todos os rastreados. Usado ao completar o cadastro
   * (spec 131), em que só o PcD entra — os demais campos pessoais seguem fora do histórico ali.
   */
  fields?: readonly string[];
}>;

export type CollaboratorHistoryRepository = Readonly<{
  record: (input: RecordHistoryInput) => Promise<Result<void, CollaboratorHistoryError>>;
  listByCollaborator: (
    collaboratorId: string,
  ) => Promise<Result<readonly CollaboratorHistoryEntry[], CollaboratorHistoryError>>;
}>;
