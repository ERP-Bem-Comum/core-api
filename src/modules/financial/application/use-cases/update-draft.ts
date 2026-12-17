import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as UserRef from '../../../../shared/kernel/user-ref.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import {
  checkDraftVersion,
  staleDraftReason,
  type StaleDraftError,
} from '../../domain/document/draft-version.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
} from '../../domain/document/repository.ts';
import { buildDraft, type DraftFields, type DraftFieldsError } from '../draft-fields.ts';
import { explainLostRace } from '../draft-write-conflict.ts';
import { buildTimelineEntries } from '../timeline-recording.ts';

export type UpdateDraftDeps = Readonly<{
  repo: DocumentRepository;
  clock: Clock;
}>;

/** O formulário inteiro do rascunho, com a versão que o usuário abriu. */
export type UpdateDraftCommand = Readonly<{
  documentId: string;
  expectedVersion: number;
  actor: string;
  fields: DraftFields;
}>;

export type UpdateDraftError =
  | DocumentId.DocumentIdError
  | UserRef.UserRefError
  | DraftFieldsError
  | DocumentRepositoryError
  | StaleDraftError;

/**
 * Salva de novo um rascunho já gravado, trocando o formulário inteiro e mantendo o comprovante.
 *
 * @param deps - repositório de documentos e relógio
 * @returns `ok`; `document-not-found`, `document-already-submitted`, `document-version-conflict`,
 * `invalid-state-transition` ou o erro do primeiro valor inválido
 * @see tests/modules/financial/adapters/http/draft-lifecycle.http.test.ts
 */
export const updateDraft =
  (deps: UpdateDraftDeps) =>
  async (cmd: UpdateDraftCommand): Promise<Result<void, UpdateDraftError>> => {
    const id = DocumentId.rehydrate(cmd.documentId);
    if (!id.ok) return err(id.error);
    const actor = UserRef.rehydrate(cmd.actor);
    if (!actor.ok) return err(actor.error);

    const found = await deps.repo.findById(id.value);
    if (!found.ok) return err(found.error);
    const current = checkDraftVersion(found.value, cmd.expectedVersion);
    if (!current.ok) return err(current.error);

    const draft = buildDraft(id.value, cmd.fields, current.value.sourceFileRef);
    if (!draft.ok) return err(draft.error);

    const event = draft.value.events[0];
    if (event === undefined) return err('document-repository-failure');
    const entries = buildTimelineEntries(deps.clock, {
      event,
      before: current.value,
      after: draft.value.document,
      payablesBefore: null,
      payablesAfter: null,
      actor: actor.value,
    });

    const saved = await deps.repo.save(
      { document: draft.value.document, payables: null },
      entries,
      cmd.expectedVersion,
      draft.value.events,
    );
    return saved.ok
      ? ok(undefined)
      : explainLostRace(deps.repo, id.value, saved.error, (loaded) =>
          staleDraftReason(loaded, cmd.expectedVersion),
        );
  };
