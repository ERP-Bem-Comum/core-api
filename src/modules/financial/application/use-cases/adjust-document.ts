import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as Money from '../../../../shared/kernel/money.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import * as Retention from '../../domain/shared/retention.ts';
import * as Document from '../../domain/document/document.ts';
import type { DocumentError } from '../../domain/document/errors.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
  LoadedDocument,
} from '../../domain/document/repository.ts';
import type { PaymentMethod } from '../../domain/document/types.ts';
import type { Payables } from '../../domain/payable/types.ts';
import { withReclassification } from '../../domain/timeline/projection.ts';
import * as UserRefVO from '../../../../shared/kernel/user-ref.ts';
import { buildTimelineEntries } from '../timeline-recording.ts';
import {
  resolveTaxonomyPath,
  type ResolveTaxonomyPathError,
  type TaxonomyPathInput,
} from '../resolve-taxonomy-path.ts';
import type { TaxonomyPathRead } from '../ports/taxonomy-path-read.ts';
import type {
  HeldPayable,
  RemittanceRepository,
  RemittanceRepositoryError,
} from '../ports/remittance-repository.ts';

export type HeldPayablesReader = Pick<RemittanceRepository, 'findHeldPayables'>;

export type AdjustDocumentDeps = Readonly<{
  repo: DocumentRepository;
  clock: Clock;
  remittances: HeldPayablesReader;
  taxonomyPaths: TaxonomyPathRead;
}>;

export type AdjustDocumentCommand = Readonly<{
  documentId: string;
  actor: string;
  expectedVersion: number;
  grossValueCents?: number;
  sourceDiscountsCents?: number;
  discountsCents?: number;
  penaltyCents?: number;
  interestCents?: number;
  retentions?: readonly Retention.RetentionInput[];
  dueDate?: Date;
  description?: string | null;
  paymentDetail?: string | null;
  paymentMethod?: PaymentMethod;
  taxonomy?: TaxonomyPathInput;
}>;

export type AdjustDocumentError =
  | DocumentError
  | DocumentRepositoryError
  | DocumentId.DocumentIdError
  | Money.MoneyError
  | Retention.RetentionError
  | RemittanceRepositoryError
  | ResolveTaxonomyPathError
  | UserRefVO.UserRefError;

export type AdjustDocumentFailure =
  | Readonly<{ kind: 'plain'; error: AdjustDocumentError }>
  | Readonly<{
      kind: 'held-payables';
      error: 'document-has-held-payable';
      held: readonly HeldPayable[];
    }>;

const plain = (error: AdjustDocumentError): AdjustDocumentFailure => ({ kind: 'plain', error });

type ChangesError = Money.MoneyError | Retention.RetentionError;

const buildRetentions = (
  inputs: readonly Retention.RetentionInput[] | undefined,
): Result<readonly Retention.Retention[] | undefined, Retention.RetentionError> => {
  if (inputs === undefined) return ok(undefined);
  const built: Retention.Retention[] = [];
  for (const r of inputs) {
    const created = Retention.create(r);
    if (!created.ok) return err(created.error);
    built.push(created.value);
  }
  return ok(built);
};

const buildChanges = (
  cmd: AdjustDocumentCommand,
): Result<Document.AdjustDocumentChanges, ChangesError> => {
  const optionalMoney = (
    cents: number | undefined,
  ): Result<Money.Money, Money.MoneyError> | null =>
    cents === undefined ? null : Money.fromCents(cents);

  const gross = optionalMoney(cmd.grossValueCents);
  if (gross !== null && !gross.ok) return err(gross.error);
  const sourceDiscounts = optionalMoney(cmd.sourceDiscountsCents);
  if (sourceDiscounts !== null && !sourceDiscounts.ok) return err(sourceDiscounts.error);
  const discounts = optionalMoney(cmd.discountsCents);
  if (discounts !== null && !discounts.ok) return err(discounts.error);
  const penalty = optionalMoney(cmd.penaltyCents);
  if (penalty !== null && !penalty.ok) return err(penalty.error);
  const interest = optionalMoney(cmd.interestCents);
  if (interest !== null && !interest.ok) return err(interest.error);

  const retentions = buildRetentions(cmd.retentions);
  if (!retentions.ok) return err(retentions.error);

  return ok({
    ...(gross?.ok ? { grossValue: gross.value } : {}),
    ...(sourceDiscounts?.ok ? { sourceDiscounts: sourceDiscounts.value } : {}),
    ...(discounts?.ok ? { discounts: discounts.value } : {}),
    ...(penalty?.ok ? { penalty: penalty.value } : {}),
    ...(interest?.ok ? { interest: interest.value } : {}),
    ...(retentions.value !== undefined ? { retentions: retentions.value } : {}),
    ...(cmd.dueDate !== undefined ? { dueDate: cmd.dueDate } : {}),
    ...(cmd.description !== undefined ? { description: cmd.description } : {}),
    ...(cmd.paymentDetail !== undefined ? { paymentDetail: cmd.paymentDetail } : {}),
  });
};

const ownPayableIds = (payables: Payables): readonly string[] => [
  payables.parent.id,
  ...payables.children.map((child) => child.id),
];

const editApprovedDocument = async (
  deps: AdjustDocumentDeps,
  cmd: AdjustDocumentCommand,
  actor: UserRefVO.UserRef,
  loaded: LoadedDocument,
): Promise<Result<void, AdjustDocumentFailure>> => {
  const approved = Document.parseApproved(loaded.document);
  if (!approved.ok) return err(plain(approved.error));
  if (loaded.payables === null) return err(plain('document-repository-failure'));
  const payables = loaded.payables;

  const taxonomy =
    cmd.taxonomy === undefined ? null : await resolveTaxonomyPath(deps.taxonomyPaths, cmd.taxonomy);
  if (taxonomy !== null && !taxonomy.ok) return err(plain(taxonomy.error));

  const retimed =
    cmd.dueDate === undefined
      ? ok({ document: approved.value, payables })
      : Document.editMetadata({ document: approved.value, payables, dueDate: cmd.dueDate });
  if (!retimed.ok) return err(plain(retimed.error));
  const retimedApproved = Document.parseApproved(retimed.value.document);
  if (!retimedApproved.ok) return err(plain(retimedApproved.error));

  const edited = Document.editApproved({
    document: retimedApproved.value,
    payables: retimed.value.payables,
    ...(cmd.description !== undefined ? { description: cmd.description } : {}),
    ...(cmd.paymentMethod !== undefined ? { paymentMethod: cmd.paymentMethod } : {}),
    ...(cmd.paymentDetail !== undefined ? { paymentDetail: cmd.paymentDetail } : {}),
    ...(taxonomy !== null ? { taxonomy: taxonomy.value } : {}),
    at: deps.clock.now(),
  });
  if (!edited.ok) return err(plain(edited.error));

  const event = edited.value.events[0];
  if (event === undefined) return err(plain('document-repository-failure'));
  const baseEntries = buildTimelineEntries(deps.clock, {
    event,
    before: approved.value,
    after: edited.value.document,
    payablesBefore: payables,
    payablesAfter: edited.value.payables,
    actor,
  });
  const entries =
    taxonomy === null
      ? baseEntries
      : withReclassification(baseEntries, {
          before: Document.taxonomyOf(approved.value),
          after: taxonomy.value,
          payableIds: [payables.parent.id, ...payables.children.map((child) => child.id)],
        });

  const saved = await deps.repo.save(
    { document: edited.value.document, payables: edited.value.payables },
    entries,
    cmd.expectedVersion,
    edited.value.events,
  );
  if (!saved.ok) return err(plain(saved.error));

  return ok(undefined);
};

export const adjustDocument =
  (deps: AdjustDocumentDeps) =>
  async (cmd: AdjustDocumentCommand): Promise<Result<void, AdjustDocumentFailure>> => {
    const id = DocumentId.rehydrate(cmd.documentId);
    if (!id.ok) return err(plain(id.error));

    const actor = UserRefVO.rehydrate(cmd.actor);
    if (!actor.ok) return err(plain(actor.error));

    const found = await deps.repo.findById(id.value);
    if (!found.ok) return err(plain(found.error));

    const hasValueChanges =
      cmd.grossValueCents !== undefined ||
      cmd.sourceDiscountsCents !== undefined ||
      cmd.discountsCents !== undefined ||
      cmd.penaltyCents !== undefined ||
      cmd.interestCents !== undefined ||
      cmd.retentions !== undefined;

    if (found.value.document.status === 'Approved') {
      if (hasValueChanges) return err(plain('invalid-state-transition'));
      return editApprovedDocument(deps, cmd, actor.value, found.value);
    }

    if (cmd.paymentMethod !== undefined || cmd.taxonomy !== undefined) {
      return err(plain('invalid-state-transition'));
    }

    if (!hasValueChanges) {
      const doc = found.value.document;
      if (doc.status !== 'Open') return err(plain('invalid-state-transition'));
      if (found.value.payables === null) return err(plain('document-repository-failure'));

      const edited = Document.editMetadata({
        document: doc,
        payables: found.value.payables,
        ...(cmd.dueDate !== undefined ? { dueDate: cmd.dueDate } : {}),
        ...(cmd.description !== undefined ? { description: cmd.description } : {}),
        ...(cmd.paymentDetail !== undefined ? { paymentDetail: cmd.paymentDetail } : {}),
      });
      if (!edited.ok) return err(plain(edited.error));

      const event = edited.value.events[0];
      if (event === undefined) return err(plain('document-repository-failure'));
      const entries = buildTimelineEntries(deps.clock, {
        event,
        before: doc,
        after: edited.value.document,
        payablesBefore: found.value.payables,
        payablesAfter: edited.value.payables,
        actor: actor.value,
      });

      const saved = await deps.repo.save(
        { document: edited.value.document, payables: edited.value.payables },
        entries,
        cmd.expectedVersion,
        edited.value.events,
      );
      if (!saved.ok) return err(plain(saved.error));

      return ok(undefined);
    }

    const open = Document.parseOpen(found.value.document);
    if (!open.ok) return err(plain(open.error));
    if (found.value.payables === null) return err(plain('document-repository-failure'));

    const changes = buildChanges(cmd);
    if (!changes.ok) return err(plain(changes.error));

    const held = await deps.remittances.findHeldPayables(ownPayableIds(found.value.payables));
    if (!held.ok) return err(plain(held.error));

    const adjusted = Document.adjust({
      document: open.value,
      payables: found.value.payables,
      changes: changes.value,
      heldPayableIds: [...new Set(held.value.map((h) => h.payableId))],
    });
    if (!adjusted.ok) {
      return err(
        adjusted.error === 'document-has-held-payable'
          ? {
              kind: 'held-payables',
              error: 'document-has-held-payable',
              held: held.value,
            }
          : plain(adjusted.error),
      );
    }

    const event = adjusted.value.events[0];
    if (event === undefined) return err(plain('document-repository-failure'));
    const entries = buildTimelineEntries(deps.clock, {
      event,
      before: open.value,
      after: adjusted.value.document,
      payablesBefore: found.value.payables,
      payablesAfter: adjusted.value.payables,
      actor: actor.value,
    });

    const saved = await deps.repo.save(
      {
        document: adjusted.value.document,
        payables: adjusted.value.payables,
      },
      entries,
      cmd.expectedVersion,
      adjusted.value.events,
    );
    if (!saved.ok) return err(plain(saved.error));

    return ok(undefined);
  };
