import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { isValidDate } from '../../../../shared/utils/date.ts';
import { isBlank } from '../../../../shared/utils/string.ts';
import type { DocumentId } from '../shared/ids.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type {
  Amendment as AmendmentEntity,
  PendingWithoutDocumentAmendment,
  PendingWithDocumentAmendment,
  HomologatedAmendment,
  CreateAmendmentInput,
} from './types.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import type { AmendmentEvent } from './events.ts';
import * as AmendmentError from './errors.ts';

/** Narrowa para qualquer variante Pending (com ou sem documento). */
const parsePending = (
  a: AmendmentEntity,
): Result<
  PendingWithoutDocumentAmendment | PendingWithDocumentAmendment,
  AmendmentError.AmendmentNotPending
> => (a.status === 'Pending' ? ok(a) : err(AmendmentError.amendmentNotPending(a.status)));

/** Narrowa para `PendingWithoutDocumentAmendment` — estado correto para `attachSignedDocument`. */
const parsePendingWithoutDocument = (
  a: AmendmentEntity,
): Result<
  PendingWithoutDocumentAmendment,
  AmendmentError.AmendmentNotPending | AmendmentError.AmendmentDocumentAlreadyAttached
> => {
  if (a.status !== 'Pending') return err(AmendmentError.amendmentNotPending(a.status));
  if (a.signedDocumentRef !== null) return err(AmendmentError.amendmentDocumentAlreadyAttached());
  return ok(a);
};

/** Narrowa para `PendingWithDocumentAmendment` — estado correto para `homologate`. */
const parsePendingWithDocument = (
  a: AmendmentEntity,
): Result<
  PendingWithDocumentAmendment,
  AmendmentError.AmendmentNotPending | AmendmentError.AmendmentWithoutSignedDocument
> => {
  if (a.status !== 'Pending') return err(AmendmentError.amendmentNotPending(a.status));
  if (a.signedDocumentRef === null) return err(AmendmentError.amendmentWithoutSignedDocument());
  return ok(a);
};

const assertValidEventDate = (at: Date): Result<Date, AmendmentError.AmendmentInvalidEventDate> =>
  isValidDate(at) ? ok(at) : err(AmendmentError.amendmentInvalidEventDate());

const validateCommonInput = (
  input: CreateAmendmentInput,
): Result<true, AmendmentError.AmendmentError> => {
  if (isBlank(input.amendmentNumber)) {
    return err(AmendmentError.amendmentNumberRequired());
  }
  if (isBlank(input.description)) return err(AmendmentError.amendmentDescriptionRequired());
  if (!isValidDate(input.createdAt)) return err(AmendmentError.amendmentInvalidCreatedAt());
  return ok(true);
};

const validateVariantInput = (
  input: CreateAmendmentInput,
): Result<true, AmendmentError.AmendmentError> => {
  switch (input.kind) {
    case 'Addition':
    case 'Suppression':
      return ok(true);
    case 'TermChange':
      return ok(true);
    case 'Misc':
      return ok(true);
  }
};

/** Cria um novo aditivo no estado inicial `PendingWithoutDocumentAmendment`. */
const create = (
  input: CreateAmendmentInput,
): Result<
  { amendment: PendingWithoutDocumentAmendment; event: AmendmentEvent },
  AmendmentError.AmendmentError
> => {
  const common = validateCommonInput(input);
  if (!common.ok) return common;
  const variant = validateVariantInput(input);
  if (!variant.ok) return variant;

  const base = {
    id: input.id,
    contractId: input.contractId,
    amendmentNumber: input.amendmentNumber,
    description: input.description,
    createdAt: input.createdAt,
    status: 'Pending' as const,
    signedDocumentRef: null as null,
    homologatedAt: null as null,
    homologatedBy: null as null,
  };

  const amendment = immutable(
    input.kind === 'Addition'
      ? { ...base, kind: 'Addition' as const, impactValue: input.impactValue }
      : input.kind === 'Suppression'
        ? { ...base, kind: 'Suppression' as const, impactValue: input.impactValue }
        : input.kind === 'TermChange'
          ? { ...base, kind: 'TermChange' as const, newEndDate: input.newEndDate }
          : { ...base, kind: 'Misc' as const },
  ) as PendingWithoutDocumentAmendment;

  const event: AmendmentEvent = {
    type: 'AmendmentCreated',
    amendmentId: input.id,
    contractId: input.contractId,
    occurredAt: input.createdAt,
  };

  return ok({ amendment, event });
};

/** Anexa documento assinado a um aditivo `PendingWithoutDocumentAmendment`. */
const attachSignedDocument = (
  amendment: PendingWithoutDocumentAmendment,
  signedDocumentRef: DocumentId,
  signedAt: Date,
): Result<
  { amendment: PendingWithDocumentAmendment; event: AmendmentEvent },
  AmendmentError.AmendmentError
> => {
  const atCheck = assertValidEventDate(signedAt);
  if (!atCheck.ok) return atCheck;

  const next = immutable({
    ...amendment,
    signedDocumentRef,
    signedAt,
  }) as PendingWithDocumentAmendment;

  const event: AmendmentEvent = {
    type: 'AmendmentDocumentAttached',
    amendmentId: amendment.id,
    signedDocumentRef,
    occurredAt: amendment.createdAt,
  };

  return ok({ amendment: next, event });
};

/** Homologa um aditivo `PendingWithDocumentAmendment`. */
const homologate = (
  amendment: PendingWithDocumentAmendment,
  by: UserRef,
  at: Date,
): Result<
  { amendment: HomologatedAmendment; event: AmendmentEvent },
  AmendmentError.AmendmentError
> => {
  const atCheck = assertValidEventDate(at);
  if (!atCheck.ok) return atCheck;

  const next = immutable({
    ...amendment,
    status: 'Homologated' as const,
    homologatedAt: at,
    homologatedBy: by,
  }) as HomologatedAmendment;

  const event: AmendmentEvent = {
    type: 'AmendmentHomologated',
    amendmentId: amendment.id,
    homologatedBy: by,
    occurredAt: at,
  };

  return ok({ amendment: next, event });
};

export const Amendment = {
  create,
  parsePending,
  parsePendingWithoutDocument,
  parsePendingWithDocument,
  attachSignedDocument,
  homologate,
};
