import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import * as Document from '../../domain/document/document.ts';
import { wasSubmittedAfter, type StaleDraftError } from '../../domain/document/draft-version.ts';
import type { DocumentError } from '../../domain/document/errors.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
  LoadedDocument,
} from '../../domain/document/repository.ts';
import { explainLostRace } from '../draft-write-conflict.ts';

export type CancelDocumentDeps = Readonly<{ repo: DocumentRepository }>;
export type CancelDocumentCommand = Readonly<{ documentId: string; expectedVersion: number }>;
export type CancelDocumentError =
  | DocumentError
  | DocumentRepositoryError
  | DocumentId.DocumentIdError
  | StaleDraftError;

const cancelStored = (
  stored: LoadedDocument,
): Result<Document.CancelDocumentOutput, DocumentError | DocumentRepositoryError> => {
  if (stored.document.status === 'Draft') return Document.cancelDraft(stored.document);
  const open = Document.parseOpen(stored.document);
  if (!open.ok) return err(open.error);
  if (stored.payables === null) return err('document-repository-failure');
  return Document.cancel({ document: open.value, payables: stored.payables });
};

/**
 * Exclui um rascunho ou um documento `Open`.
 *
 * @param deps - repositório de documentos
 * @returns `ok`; `document-already-submitted` quando a versão aberta ainda era rascunho e ele já foi
 * concluído, `document-version-conflict`, `document-not-found` ou `invalid-state-transition`
 * @see tests/modules/financial/adapters/http/draft-lifecycle.http.test.ts
 */
export const cancelDocument =
  (deps: CancelDocumentDeps) =>
  async (cmd: CancelDocumentCommand): Promise<Result<void, CancelDocumentError>> => {
    const id = DocumentId.rehydrate(cmd.documentId);
    if (!id.ok) return err(id.error);

    const submittedMeanwhile = (loaded: LoadedDocument): StaleDraftError | null =>
      wasSubmittedAfter(loaded, cmd.expectedVersion) ? 'document-already-submitted' : null;

    const found = await deps.repo.findById(id.value);
    if (!found.ok) return err(found.error);
    const stale = submittedMeanwhile(found.value);
    if (stale !== null) return err(stale);

    const cancelled = cancelStored(found.value);
    if (!cancelled.ok) return err(cancelled.error);

    const deleted = await deps.repo.delete(id.value, cmd.expectedVersion, cancelled.value.events);
    return deleted.ok
      ? ok(undefined)
      : explainLostRace(deps.repo, id.value, deleted.error, submittedMeanwhile);
  };
