import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import * as SourceFileRef from '../../domain/document/source-file-ref.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
} from '../../domain/document/repository.ts';
import { buildDraft, type DraftFields, type DraftFieldsError } from '../draft-fields.ts';
import { buildTimelineEntries } from '../timeline-recording.ts';

export type SaveDraftDeps = Readonly<{
  repo: DocumentRepository;
  clock: Clock;
}>;

export type SaveDraftCommand = DraftFields &
  Readonly<{
    id?: DocumentId.DocumentId;
    sourceFile?: SourceFileRef.SourceFileRefInput | null;
  }>;

export type SaveDraftOutput = Readonly<{ documentId: DocumentId.DocumentId }>;

export type SaveDraftError =
  | SourceFileRef.SourceFileRefError
  | DraftFieldsError
  | DocumentRepositoryError;

export const saveDraft =
  (deps: SaveDraftDeps) =>
  async (cmd: SaveDraftCommand): Promise<Result<SaveDraftOutput, SaveDraftError>> => {
    const sourceFileRef = cmd.sourceFile == null ? ok(null) : SourceFileRef.create(cmd.sourceFile);
    if (!sourceFileRef.ok) return err(sourceFileRef.error);

    const id = cmd.id ?? DocumentId.generate();
    const draft = buildDraft(id, cmd, sourceFileRef.value);
    if (!draft.ok) return err(draft.error);

    const event = draft.value.events[0];
    if (event === undefined) return err('document-repository-failure');
    const entries = buildTimelineEntries(deps.clock, {
      event,
      before: null,
      after: draft.value.document,
      payablesBefore: null,
      payablesAfter: null,
      actor: null,
    });

    const saved = await deps.repo.save(
      { document: draft.value.document, payables: null },
      entries,
      undefined,
      draft.value.events,
    );
    if (!saved.ok) return err(saved.error);

    return ok({ documentId: id });
  };
