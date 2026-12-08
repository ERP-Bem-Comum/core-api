import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';

import * as ReconciliationId from '../../domain/reconciliation/reconciliation-id.ts';
import type { ReconciliationId as ReconciliationIdT } from '../../domain/reconciliation/reconciliation-id.ts';
import { confirm } from '../../domain/reconciliation/reconciliation.ts';
import * as PayableId from '../../domain/shared/payable-id.ts';
import type { ReconciliationError } from '../../domain/reconciliation/errors.ts';
import type {
  Difference,
  ReconciliationAllocation,
  ReconciliationType,
} from '../../domain/reconciliation/types.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import { isClosed } from '../../domain/cedente/cedente-account.ts';
import type {
  CedenteAccountStore,
  CedenteAccountStoreError,
} from '../ports/cedente-account-store.ts';
import type {
  BankStatementRepository,
  BankStatementRepositoryError,
} from '../ports/bank-statement-repository.ts';
import type {
  PayableReconciliationView,
  PayableReconciliationViewError,
} from '../ports/payable-reconciliation-view.ts';
import type {
  ReconciliationRepository,
  ReconciliationRepositoryError,
} from '../ports/reconciliation-repository.ts';
import type {
  ReconciliationPeriodStore,
  ReconciliationPeriodStoreError,
} from '../ports/reconciliation-period-store.ts';
import type {
  PayableDocumentView,
  PayableDocumentViewError,
} from '../ports/payable-document-view.ts';
import type { TaxonomyPathError, TaxonomyPathRead } from '../ports/taxonomy-path-read.ts';
import type { ReconciliationReclassification } from '../ports/reconciliation-repository.ts';
import * as Document from '../../domain/document/document.ts';
import type { DocumentTaxonomy } from '../../domain/document/document.ts';
import type { DocumentError } from '../../domain/document/errors.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
} from '../../domain/document/repository.ts';
import * as DocumentId from '../../domain/shared/document-id.ts';
import { projectReclassification } from '../../domain/timeline/projection.ts';
import { resolveTaxonomyPath, type TaxonomyPathInput } from '../resolve-taxonomy-path.ts';
import * as UserRefVO from '../../../../shared/kernel/user-ref.ts';
import { newUuid } from '../../../../shared/utils/id.ts';

export type ConfirmReconciliationDeps = Readonly<{
  reconciliationRepo: Pick<ReconciliationRepository, 'confirm'>;
  payables: Pick<PayableReconciliationView, 'findSnapshotsByIds'>;
  statements: Pick<BankStatementRepository, 'findTransaction'>;
  cedenteStore: Pick<CedenteAccountStore, 'findById'>;
  periods: Pick<ReconciliationPeriodStore, 'isClosed'>;
  clock: Pick<Clock, 'now'>;
  documents: Pick<DocumentRepository, 'findById'>;
  payableDocs: Pick<PayableDocumentView, 'findByPayableIds'>;
  taxonomyPaths: TaxonomyPathRead;
}>;

export type ConfirmReconciliationAllocationInput = Readonly<{
  payableId: string;
  reconciledValueCents: number;
}>;

export type ConfirmReconciliationTaxonomyInput = TaxonomyPathInput;

export type ConfirmReconciliationInput = Readonly<{
  transactionId: string;
  payableIds: readonly string[];
  difference?: Difference;
  allocations?: readonly ConfirmReconciliationAllocationInput[];
  taxonomy?: ConfirmReconciliationTaxonomyInput;
  reconciledBy: string;
}>;

export type ConfirmReconciliationOutput = Readonly<{
  reconciliationId: ReconciliationIdT;
  type: ReconciliationType;
  itemCount: number;
}>;

export type ConfirmReconciliationError =
  | ReconciliationError
  | 'statement-transaction-not-found'
  | 'transaction-already-reconciled'
  | 'cedente-account-not-found'
  | 'account-closed'
  | 'period-closed'
  | 'payable-not-found'
  | 'taxonomy-path-invalid'
  | 'reclassification-requires-parent-payable'
  | DocumentError
  | DocumentRepositoryError
  | PayableDocumentViewError
  | TaxonomyPathError
  | ReconciliationRepositoryError
  | PayableReconciliationViewError
  | BankStatementRepositoryError
  | CedenteAccountStoreError
  | ReconciliationPeriodStoreError;

const mapAllocations = (
  raw: readonly ConfirmReconciliationAllocationInput[] | undefined,
): Result<readonly ReconciliationAllocation[] | undefined, 'payable-not-found'> => {
  if (raw === undefined) return ok(undefined);
  const mapped: ReconciliationAllocation[] = [];
  for (const a of raw) {
    const pid = PayableId.rehydrate(a.payableId);
    if (!pid.ok) return err('payable-not-found');
    mapped.push({ payableId: pid.value, reconciledValueCents: a.reconciledValueCents });
  }
  return ok(mapped);
};

const buildReclassifications = async (
  deps: ConfirmReconciliationDeps,
  cmd: Readonly<{
    payableIds: readonly string[];
    taxonomy: DocumentTaxonomy;
    actor: string;
    occurredAt: Date;
  }>,
): Promise<Result<readonly ReconciliationReclassification[], ConfirmReconciliationError>> => {
  const { payableIds, taxonomy, actor, occurredAt } = cmd;
  const rowsR = await deps.payableDocs.findByPayableIds(payableIds);
  if (!rowsR.ok) return err(rowsR.error);

  const parents = rowsR.value.filter((r) => r.kind === 'Parent');
  if (parents.length === 0) return err('reclassification-requires-parent-payable');

  const seen = new Set<string>();
  const actorRef = UserRefVO.rehydrate(actor);
  const out: ReconciliationReclassification[] = [];

  for (const row of parents) {
    if (seen.has(row.documentId)) continue;
    seen.add(row.documentId);

    const docIdR = DocumentId.rehydrate(row.documentId);
    if (!docIdR.ok) return err('document-not-found');
    const loadedR = await deps.documents.findById(docIdR.value);
    if (!loadedR.ok) return err(loadedR.error);
    const { document, payables, version } = loadedR.value;
    if (document.status === 'Draft' || payables === null) return err('document-not-found');

    const before = Document.taxonomyOf(document);
    const payableIdR = PayableId.rehydrate(row.payableId);
    if (!payableIdR.ok) return err('payable-not-found');

    const reclassified = Document.reclassifyTaxonomy({
      document,
      payables,
      sourcePayableId: payableIdR.value,
      taxonomy,
    });
    if (!reclassified.ok) return err(reclassified.error);

    out.push({
      documentId: row.documentId,
      expectedVersion: version,
      programRef: taxonomy.programRef,
      budgetPlanRef: taxonomy.budgetPlanRef,
      costCenterRef: taxonomy.costCenterRef,
      categoryRef: taxonomy.categoryRef,
      subcategoryRef: taxonomy.subcategoryRef,
      events: reclassified.value.events,
      timeline: projectReclassification({
        eventId: newUuid(),
        documentId: document.id,
        before,
        after: taxonomy,
        payableIds: [payables.parent.id, ...payables.children.map((child) => child.id)],
        actor: actorRef.ok ? actorRef.value : null,
        occurredAt,
      }),
    });
  }

  return ok(out);
};

export const confirmReconciliation =
  (deps: ConfirmReconciliationDeps) =>
  async (
    input: ConfirmReconciliationInput,
  ): Promise<Result<ConfirmReconciliationOutput, ConfirmReconciliationError>> => {
    const txR = await deps.statements.findTransaction(input.transactionId);
    if (!txR.ok) return err(txR.error);
    if (txR.value === null) return err('statement-transaction-not-found');
    const { transaction, debitAccountRef } = txR.value;
    if (transaction.reconciliationStatus !== 'Pending')
      return err('transaction-already-reconciled');

    const accId = CedenteAccountId.rehydrate(debitAccountRef);
    if (!accId.ok) return err('cedente-account-not-found');
    const accR = await deps.cedenteStore.findById(accId.value);
    if (!accR.ok) return err(accR.error);
    if (accR.value === null) return err('cedente-account-not-found');
    if (isClosed(accR.value)) return err('account-closed');

    const periodClosedR = await deps.periods.isClosed(debitAccountRef, transaction.date);
    if (!periodClosedR.ok) return err(periodClosedR.error);
    if (periodClosedR.value) return err('period-closed');

    const snapsR = await deps.payables.findSnapshotsByIds(input.payableIds);
    if (!snapsR.ok) return err(snapsR.error);
    if (snapsR.value.length !== input.payableIds.length) return err('payable-not-found');

    const allocationsR = mapAllocations(input.allocations);
    if (!allocationsR.ok) return err(allocationsR.error);
    const allocations = allocationsR.value;

    const occurredAt = deps.clock.now();
    let reclassifications: readonly ReconciliationReclassification[] = [];
    if (input.taxonomy !== undefined) {
      const taxonomyR = await resolveTaxonomyPath(deps.taxonomyPaths, input.taxonomy);
      if (!taxonomyR.ok) return err(taxonomyR.error);
      const builtR = await buildReclassifications(deps, {
        payableIds: input.payableIds,
        taxonomy: taxonomyR.value,
        actor: input.reconciledBy,
        occurredAt,
      });
      if (!builtR.ok) return err(builtR.error);
      reclassifications = builtR.value;
    }

    const confirmed = confirm({
      reconciliationId: ReconciliationId.generate(),
      transactionId: transaction.id,
      transactionValueCents: transaction.valueCents,
      payables: snapsR.value,
      ...(input.difference !== undefined ? { difference: input.difference } : {}),
      ...(allocations !== undefined ? { allocations } : {}),
      reconciledBy: input.reconciledBy,
      occurredAt,
    });
    if (!confirmed.ok) return err(confirmed.error);

    const saved = await deps.reconciliationRepo.confirm(
      confirmed.value.reconciliation,
      transaction.id,
      confirmed.value.events,
      reclassifications,
    );
    if (!saved.ok) return err(saved.error);

    return ok({
      reconciliationId: confirmed.value.reconciliation.id,
      type: confirmed.value.reconciliation.type,
      itemCount: confirmed.value.reconciliation.items.length,
    });
  };
