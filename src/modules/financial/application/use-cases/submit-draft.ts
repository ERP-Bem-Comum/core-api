import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as UserRef from '../../../../shared/kernel/user-ref.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import * as Document from '../../domain/document/document.ts';
import type { DocumentError } from '../../domain/document/errors.ts';
import type { DocumentEvent } from '../../domain/document/events.ts';
import type { DraftDocument } from '../../domain/document/types.ts';
import {
  missingToSubmit,
  type DraftRequiredField,
} from '../../domain/document/draft-completeness.ts';
import {
  checkDraftVersion,
  staleDraftReason,
  type StaleDraftError,
} from '../../domain/document/draft-version.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
} from '../../domain/document/repository.ts';
import {
  checkApprover,
  escalate,
  type ApprovalError,
} from '../../domain/document/approval-policy.ts';
import type {
  ApproverAuthorityReader,
  ApproverAuthorityReadError,
} from '../ports/approver-authority-reader.ts';
import type { CedenteAccountStore } from '../ports/cedente-account-store.ts';
import type { DuplicateDocumentError } from '../../domain/document/document-identity.ts';
import type {
  DocumentIdentityReader,
  DocumentIdentityReadError,
} from '../ports/document-identity-reader.ts';
import { ensureDebitAccountUsable, type DebitAccountError } from '../debit-account-guard.ts';
import { buildDraft, type DraftFields, type DraftFieldsError } from '../draft-fields.ts';
import { explainLostRace } from '../draft-write-conflict.ts';
import { ensureNotDuplicate } from '../duplicate-document-guard.ts';
import { buildTimelineEntries } from '../timeline-recording.ts';

export type SubmitDraftDeps = Readonly<{
  repo: DocumentRepository;
  clock: Clock;
  documentIdentityReader: DocumentIdentityReader;
  cedenteAccountStore: CedenteAccountStore;
  approverAuthorityReader?: ApproverAuthorityReader;
}>;

export type SubmitDraftCommand = Readonly<{
  documentId: string;
  /** Versão do rascunho que o usuário abriu. */
  expectedVersion: number;
  /** Formulário inteiro a gravar junto com a conclusão; ausente, conclui o que está gravado. */
  corrections?: DraftFields;
}>;

export type SubmitDraftError =
  | DocumentError
  | DocumentRepositoryError
  | DocumentId.DocumentIdError
  | DraftFieldsError
  | StaleDraftError
  | DebitAccountError
  | ApprovalError
  | ApproverAuthorityReadError
  | UserRef.UserRefError
  | DuplicateDocumentError
  | DocumentIdentityReadError;

/** Por que o rascunho não foi concluído, com os campos que faltam quando o motivo é esse. */
export type SubmitDraftFailure =
  | Readonly<{ kind: 'plain'; error: SubmitDraftError }>
  | Readonly<{
      kind: 'incomplete';
      error: 'document-incomplete';
      missingFields: readonly DraftRequiredField[];
    }>;

const plain = (error: SubmitDraftError): SubmitDraftFailure => ({ kind: 'plain', error });

type Submission = Readonly<{
  outcome: Document.CreateDocumentOutput;
  cascadeEvents: readonly DocumentEvent[];
}>;

const submitWithApprover = async (
  deps: SubmitDraftDeps,
  draft: DraftDocument,
  submitted: Document.CreateDocumentOutput,
): Promise<Result<Submission, SubmitDraftError>> => {
  const asIndicated: Submission = { outcome: submitted, cascadeEvents: [] };
  if (draft.approverRef === null || deps.approverAuthorityReader === undefined) {
    return ok(asIndicated);
  }

  const authority = await deps.approverAuthorityReader.get(String(draft.approverRef));
  if (!authority.ok) return err(authority.error);
  const check = checkApprover(submitted.document.netValue, authority.value);
  if (check.ok) return ok(asIndicated);
  if (check.error !== 'approver-limit-exceeded') return err(check.error);

  const candidates = await deps.approverAuthorityReader.list();
  if (!candidates.ok) return err(candidates.error);
  const escalated = escalate(submitted.document.netValue, candidates.value);
  if (!escalated.ok) return err(escalated.error);
  const effectiveApproverRef = UserRef.rehydrate(escalated.value.userId);
  if (!effectiveApproverRef.ok) return err(effectiveApproverRef.error);

  const outcome = Document.submit(draft, effectiveApproverRef.value);
  if (!outcome.ok) return err(outcome.error);
  return ok({
    outcome: outcome.value,
    cascadeEvents: [
      {
        type: 'ApproverEscalated',
        documentId: String(outcome.value.document.id),
        indicatedApproverRef: draft.approverRef,
        effectiveApproverRef: effectiveApproverRef.value,
      },
    ],
  });
};

/**
 * Conclui um rascunho: grava as correções e o documento `Open` com os títulos numa gravação só.
 *
 * @param deps - repositório, relógio, leitor de identidade fiscal, cadastro de contas e alçada
 * @returns `ok`, ou o motivo da recusa, sem nada gravado
 * @see tests/modules/financial/adapters/http/draft-lifecycle.http.test.ts
 */
export const submitDraft =
  (deps: SubmitDraftDeps) =>
  async (cmd: SubmitDraftCommand): Promise<Result<void, SubmitDraftFailure>> => {
    const id = DocumentId.rehydrate(cmd.documentId);
    if (!id.ok) return err(plain(id.error));

    const found = await deps.repo.findById(id.value);
    if (!found.ok) return err(plain(found.error));
    const stored = checkDraftVersion(found.value, cmd.expectedVersion);
    if (!stored.ok) return err(plain(stored.error));

    const corrected =
      cmd.corrections === undefined
        ? ok({ document: stored.value })
        : buildDraft(id.value, cmd.corrections, stored.value.sourceFileRef);
    if (!corrected.ok) return err(plain(corrected.error));
    const draft = corrected.value.document;

    const missingFields = missingToSubmit(draft);
    if (missingFields.length > 0) {
      return err({ kind: 'incomplete', error: 'document-incomplete', missingFields });
    }

    const account = await ensureDebitAccountUsable(deps.cedenteAccountStore, draft.debitAccountRef);
    if (!account.ok) return err(plain(account.error));

    const submitted = Document.submit(draft);
    if (!submitted.ok) return err(plain(submitted.error));

    const unique = await ensureNotDuplicate(deps.documentIdentityReader, submitted.value.document);
    if (!unique.ok) return err(plain(unique.error));

    const submission = await submitWithApprover(deps, draft, submitted.value);
    if (!submission.ok) return err(plain(submission.error));
    const { outcome, cascadeEvents } = submission.value;

    const event = outcome.events[0];
    if (event === undefined) return err(plain('document-repository-failure'));
    const entries = buildTimelineEntries(deps.clock, {
      event,
      before: stored.value,
      after: outcome.document,
      payablesBefore: null,
      payablesAfter: outcome.payables,
      actor: null,
    });

    const saved = await deps.repo.save(
      { document: outcome.document, payables: outcome.payables },
      entries,
      cmd.expectedVersion,
      [...outcome.events, ...cascadeEvents],
    );
    if (saved.ok) return ok(undefined);

    const lost = await explainLostRace(deps.repo, id.value, saved.error, (loaded) =>
      staleDraftReason(loaded, cmd.expectedVersion),
    );
    return lost.ok ? lost : err(plain(lost.error));
  };
