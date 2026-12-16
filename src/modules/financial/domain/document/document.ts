import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import { type Money, ZERO } from '../../../../shared/kernel/money.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import * as PayableId from '../shared/payable-id.ts';
import type { DocumentId } from '../shared/document-id.ts';
import type { Competencia } from './competencia.ts';
import type {
  ContractRef,
  BudgetPlanRef,
  CategoryRef,
  SubcategoryRef,
  CostCenterRef,
  ProgramRef,
} from '../shared/refs.ts';
import type { Retention } from '../shared/retention.ts';
import type { RegisteredTax } from '../shared/registered-tax.ts';
import type { SourceFileRef } from './source-file-ref.ts';
import type {
  DocumentType,
  PaymentMethod,
  PayeeKind,
  DocumentCore,
  OpenDocument,
  ApprovedDocument,
  DraftDocument,
  Document,
  DocumentStatus,
} from './types.ts';
import type { Payable, Payables } from '../payable/types.ts';
import type { DocumentEvent, PayableSnapshot, PaymentOrigin } from './events.ts';
import type { DocumentError } from './errors.ts';
import { computeNetValue } from './financial-data.ts';
import { allowedRetentionsFor } from './document-type-metadata.ts';
import { normalizeAccessKey } from './document-identity.ts';
import { missingToSubmit } from './draft-completeness.ts';
import { checkPayoutReadiness } from '../payout/payout-readiness.ts';

export type CreateDocumentInput = Readonly<{
  id: DocumentId;
  documentNumber: string;
  series?: string | null;
  type: DocumentType;
  supplier: SupplierRef;
  payeeKind?: PayeeKind;
  contractRef?: ContractRef | null;
  budgetPlanRef?: BudgetPlanRef | null;
  categoryRef?: CategoryRef | null;
  subcategoryRef?: SubcategoryRef | null;
  costCenterRef?: CostCenterRef | null;
  programRef?: ProgramRef | null;
  paymentMethod: PaymentMethod;
  grossValue: Money;
  sourceDiscounts: Money;
  discounts: Money;
  penalty: Money;
  interest: Money;
  retentions: readonly Retention[];
  registeredTaxes: readonly RegisteredTax[];
  dueDate: Date;
  description?: string | null;
  issueDate?: Date | null;
  approverRef?: UserRef | null;
  accessKey?: string | null;
  competencia?: Competencia | null;
  debitAccountRef?: string | null;
  paymentDetail?: string | null;
  sourceFileRef?: SourceFileRef | null;
}>;

export type CreateDocumentOutput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

const retentionsAllowed = (type: DocumentType, retentions: readonly Retention[]): boolean => {
  const allowed = allowedRetentionsFor(type);
  return retentions.every((r) => allowed.includes(r.type));
};

const priorChildId = (
  prior: Payables | null,
  type: Retention['type'],
  occurrence: number,
): Payable['id'] | null => {
  if (prior === null) return null;
  return prior.children.filter((c) => c.retentionType === type)[occurrence]?.id ?? null;
};

const buildOpenPayables = (params: {
  readonly documentId: DocumentId;
  readonly retentions: readonly Retention[];
  readonly netValue: Money;
  readonly dueDate: Date;
  readonly paymentMethod: PaymentMethod;
  readonly paymentDetail: string | null;
  readonly prior: Payables | null;
}): Payables => {
  const parent: Payable = immutable<Payable>({
    id: params.prior?.parent.id ?? PayableId.generate(),
    origin: params.documentId,
    kind: 'Parent',
    retentionType: null,
    status: 'Open',
    value: params.netValue,
    dueDate: params.dueDate,
    paymentMethod: params.paymentMethod,
    paymentDetail: params.paymentDetail,
    paidAt: null,
    paymentMethodChangedAt: null,
  });
  const children: readonly Payable[] = params.retentions.map((r, index) => {
    const occurrence = params.retentions.slice(0, index).filter((x) => x.type === r.type).length;
    return immutable<Payable>({
      id: priorChildId(params.prior, r.type, occurrence) ?? PayableId.generate(),
      origin: params.documentId,
      kind: 'Child',
      retentionType: r.type,
      status: 'Open',
      value: r.value,
      dueDate: params.dueDate,
      paymentMethod: params.paymentMethod,
      paymentDetail: params.paymentDetail,
      paidAt: null,
      paymentMethodChangedAt: null,
    });
  });
  return immutable<Payables>({ parent, children });
};

type DocumentRefsSource = Readonly<{
  id: DocumentId;
  supplier: SupplierRef;
  contractRef: ContractRef | null;
  categoryRef: CategoryRef | null;
  budgetPlanRef: BudgetPlanRef | null;
  subcategoryRef: SubcategoryRef | null;
  costCenterRef: CostCenterRef | null;
  programRef: ProgramRef | null;
  debitAccountRef: string | null;
}>;

const payableSnapshot = (p: Payable): PayableSnapshot => ({
  payableId: p.id,
  kind: p.kind,
  retentionType: p.retentionType,
  valueCents: String(p.value.cents),
  dueDate: p.dueDate.toISOString().slice(0, 10),
  status: p.status,
});

const documentSavedEvents = (
  document: DocumentRefsSource,
  payables: Payables,
): readonly DocumentEvent[] => {
  const all = [payables.parent, ...payables.children];
  return [
    {
      type: 'DocumentSaved',
      documentId: document.id,
      payableIds: all.map((p) => p.id),
      supplierRef: document.supplier,
      contractRef: document.contractRef,
      categoryRef: document.categoryRef,
      budgetPlanRef: document.budgetPlanRef,
      subcategoryRef: document.subcategoryRef,
      costCenterRef: document.costCenterRef,
      programRef: document.programRef,
      debitAccountRef: document.debitAccountRef,
      payables: all.map(payableSnapshot),
    },
  ];
};

export const create = (input: CreateDocumentInput): Result<CreateDocumentOutput, DocumentError> => {
  if (!retentionsAllowed(input.type, input.retentions))
    return err('retention-not-allowed-for-type');

  const net = computeNetValue({
    grossValue: input.grossValue,
    sourceDiscounts: input.sourceDiscounts,
    discounts: input.discounts,
    penalty: input.penalty,
    interest: input.interest,
    retentions: input.retentions,
  });
  if (!net.ok) return err(net.error);

  const payables = buildOpenPayables({
    documentId: input.id,
    retentions: input.retentions,
    netValue: net.value,
    dueDate: input.dueDate,
    paymentMethod: input.paymentMethod,
    paymentDetail: input.paymentDetail ?? null,
    prior: null,
  });

  if (input.accessKey != null && !/^\d{44}$/.test(input.accessKey))
    return err('invalid-access-key');
  if (input.type === 'DANFE' && (input.accessKey == null || input.accessKey === ''))
    return err('access-key-required-for-danfe');

  const document: OpenDocument = immutable<OpenDocument>({
    id: input.id,
    documentNumber: input.documentNumber,
    series: input.series ?? null,
    type: input.type,
    supplier: input.supplier,
    payeeKind: input.payeeKind ?? 'supplier',
    contractRef: input.contractRef ?? null,
    budgetPlanRef: input.budgetPlanRef ?? null,
    categoryRef: input.categoryRef ?? null,
    subcategoryRef: input.subcategoryRef ?? null,
    costCenterRef: input.costCenterRef ?? null,
    programRef: input.programRef ?? null,
    paymentMethod: input.paymentMethod,
    grossValue: input.grossValue,
    sourceDiscounts: input.sourceDiscounts,
    retentions: input.retentions,
    registeredTaxes: input.registeredTaxes,
    discounts: input.discounts,
    penalty: input.penalty,
    interest: input.interest,
    netValue: net.value,
    description: input.description ?? null,
    dueDate: input.dueDate,
    issueDate: input.issueDate ?? null,
    approverRef: input.approverRef ?? null,
    accessKey: input.accessKey ?? null,
    competencia: input.competencia ?? null,
    debitAccountRef: input.debitAccountRef ?? null,
    paymentDetail: input.paymentDetail ?? null,
    sourceFileRef: input.sourceFileRef ?? null,
    status: 'Open',
  });

  return ok(
    immutable<CreateDocumentOutput>({
      document,
      payables,
      events: documentSavedEvents(document, payables),
    }),
  );
};

export type ApproveDocumentInput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  by: UserRef;
  at: Date;
}>;

export type ApproveDocumentOutput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

export const approve = (
  input: ApproveDocumentInput,
): Result<ApproveDocumentOutput, DocumentError> => {
  const toApproved = (p: Payable): Payable => immutable<Payable>({ ...p, status: 'Approved' });
  const parent = toApproved(input.payables.parent);
  const children = input.payables.children.map(toApproved);

  const document: ApprovedDocument = immutable<ApprovedDocument>({
    ...input.document,
    status: 'Approved',
    approvedAt: input.at,
    approvedBy: input.by,
  });

  const events: readonly DocumentEvent[] = [parent, ...children].map(
    (p): DocumentEvent => ({
      type: 'PayableApproved',
      documentId: input.document.id,
      payableId: p.id,
      approvedBy: input.by,
      approvedAt: input.at,
    }),
  );

  return ok(
    immutable<ApproveDocumentOutput>({
      document,
      payables: immutable<Payables>({ parent, children }),
      events,
    }),
  );
};

export type PayPayableManuallyInput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  payableId: PayableId.PayableId;
  by: UserRef;
  at: Date;
  reason?: string;
}>;

export type PayPayableManuallyOutput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

export const MANUALLY_PAYABLE_STATUSES: readonly DocumentStatus[] = ['Approved', 'Transmitted'];

export const payPayableManually = (
  input: PayPayableManuallyInput,
): Result<PayPayableManuallyOutput, DocumentError> => {
  const all = [input.payables.parent, ...input.payables.children];
  const target = all.find((p) => p.id === input.payableId);
  if (target === undefined) return err('payable-not-found');
  if (!MANUALLY_PAYABLE_STATUSES.includes(target.status)) return err('payable-not-approved');

  const pay = (p: Payable): Payable =>
    p.id === input.payableId ? immutable<Payable>({ ...p, status: 'Paid', paidAt: input.at }) : p;

  const event: DocumentEvent = {
    type: 'PayableManuallyPaid',
    documentId: input.document.id,
    payableId: input.payableId,
    paidBy: input.by,
    paidAt: input.at,
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
  };

  return ok(
    immutable<PayPayableManuallyOutput>({
      document: input.document,
      payables: immutable<Payables>({
        parent: pay(input.payables.parent),
        children: input.payables.children.map(pay),
      }),
      events: [event],
    }),
  );
};

const isBlankReason = (s: string): boolean => s.trim().length === 0;

export type UndoManualPaymentInput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  payableId: PayableId.PayableId;
  /** O status em que o título estava ANTES da baixa. */
  restoreTo: PaymentOrigin;
  by: UserRef;
  reason: string;
}>;

export type UndoPayableOutput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

const replacePayable = (
  payables: Payables,
  payableId: PayableId.PayableId,
  change: (p: Payable) => Payable,
): Payables => {
  const apply = (p: Payable): Payable => (p.id === payableId ? change(p) : p);
  return immutable<Payables>({
    parent: apply(payables.parent),
    children: payables.children.map(apply),
  });
};

const findPayable = (payables: Payables, payableId: PayableId.PayableId): Payable | undefined =>
  [payables.parent, ...payables.children].find((p) => p.id === payableId);

export const undoManualPayment = (
  input: UndoManualPaymentInput,
): Result<UndoPayableOutput, DocumentError> => {
  const target = findPayable(input.payables, input.payableId);
  if (target === undefined) return err('payable-not-found');
  if (target.status !== 'Paid') return err('payable-not-paid');
  if (isBlankReason(input.reason)) return err('undo-requires-reason');

  const reason = input.reason.trim();
  return ok(
    immutable<UndoPayableOutput>({
      document: input.document,
      payables: replacePayable(input.payables, input.payableId, (p) =>
        immutable<Payable>({ ...p, status: input.restoreTo, paidAt: null }),
      ),
      events: [
        {
          type: 'ManualPaymentUndone',
          documentId: input.document.id,
          payableId: input.payableId,
          restoredStatus: input.restoreTo,
          undoneBy: input.by,
          reason,
        },
      ],
    }),
  );
};

export type UpdatePayableDueDateInput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  payableId: PayableId.PayableId;
  dueDate: Date;
}>;

export type UpdatePayableDueDateOutput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

export const updatePayableDueDate = (
  input: UpdatePayableDueDateInput,
): Result<UpdatePayableDueDateOutput, DocumentError> => {
  const all = [input.payables.parent, ...input.payables.children];
  const target = all.find((p) => p.id === input.payableId);
  if (target === undefined) return err('payable-not-found');

  const retime = (p: Payable): Payable =>
    p.id === input.payableId ? immutable<Payable>({ ...p, dueDate: input.dueDate }) : p;

  const payables = immutable<Payables>({
    parent: retime(input.payables.parent),
    children: input.payables.children.map(retime),
  });

  return ok(
    immutable<UpdatePayableDueDateOutput>({
      document: input.document,
      payables,
      events: documentSavedEvents(input.document, payables),
    }),
  );
};

export type DocumentTaxonomy = Readonly<{
  programRef: ProgramRef | null;
  budgetPlanRef: BudgetPlanRef | null;
  costCenterRef: CostCenterRef | null;
  categoryRef: CategoryRef | null;
  subcategoryRef: SubcategoryRef | null;
}>;

export const taxonomyOf = (d: DocumentCore): DocumentTaxonomy => ({
  programRef: d.programRef,
  budgetPlanRef: d.budgetPlanRef,
  costCenterRef: d.costCenterRef,
  categoryRef: d.categoryRef,
  subcategoryRef: d.subcategoryRef,
});

export const sameTaxonomy = (a: DocumentTaxonomy, b: DocumentTaxonomy): boolean =>
  a.programRef === b.programRef &&
  a.budgetPlanRef === b.budgetPlanRef &&
  a.costCenterRef === b.costCenterRef &&
  a.categoryRef === b.categoryRef &&
  a.subcategoryRef === b.subcategoryRef;

export type ReclassifyTaxonomyInput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  sourcePayableId: PayableId.PayableId;
  taxonomy: DocumentTaxonomy;
}>;

export type ReclassifyTaxonomyOutput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

export const reclassifyTaxonomy = (
  input: ReclassifyTaxonomyInput,
): Result<ReclassifyTaxonomyOutput, DocumentError> => {
  if (input.payables.parent.id !== input.sourcePayableId) {
    const isChild = input.payables.children.some((c) => c.id === input.sourcePayableId);
    return err(isChild ? 'reclassification-source-not-parent' : 'payable-not-found');
  }

  const document = immutable<OpenDocument | ApprovedDocument>({
    ...input.document,
    programRef: input.taxonomy.programRef,
    budgetPlanRef: input.taxonomy.budgetPlanRef,
    costCenterRef: input.taxonomy.costCenterRef,
    categoryRef: input.taxonomy.categoryRef,
    subcategoryRef: input.taxonomy.subcategoryRef,
  });

  return ok(
    immutable<ReclassifyTaxonomyOutput>({
      document,
      payables: input.payables,
      events: documentSavedEvents(document, input.payables),
    }),
  );
};

export type UpdatePayablePaymentInput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  payableId: PayableId.PayableId;
  paymentMethod?: PaymentMethod;
  paymentDetail?: string | null;
}>;

export type UpdatePayablePaymentOutput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

export const updatePayablePayment = (
  input: UpdatePayablePaymentInput,
): Result<UpdatePayablePaymentOutput, DocumentError> => {
  const all = [input.payables.parent, ...input.payables.children];
  const target = all.find((p) => p.id === input.payableId);
  if (target === undefined) return err('payable-not-found');

  const paymentMethod = input.paymentMethod ?? target.paymentMethod;
  const paymentDetail =
    input.paymentDetail !== undefined ? input.paymentDetail : target.paymentDetail;

  const paysByBarcode = paymentMethod === 'Boleto' || paymentMethod === 'GuiaRecolhimento';
  if (paysByBarcode) {
    const readiness = checkPayoutReadiness({ paymentMethod, paymentDetail, payee: null });
    const barcodeIsBad =
      readiness.status === 'incomplete' && readiness.gaps.some((g) => g.field === 'payment-detail');
    if (barcodeIsBad) return err('payable-payment-detail-invalid');
  }

  const repay = (p: Payable): Payable =>
    p.id === input.payableId ? immutable<Payable>({ ...p, paymentMethod, paymentDetail }) : p;

  const payables = immutable<Payables>({
    parent: repay(input.payables.parent),
    children: input.payables.children.map(repay),
  });

  return ok(
    immutable<UpdatePayablePaymentOutput>({
      document: input.document,
      payables,
      events: documentSavedEvents(input.document, payables),
    }),
  );
};

export type AdjustDocumentChanges = Readonly<{
  grossValue?: Money;
  sourceDiscounts?: Money;
  discounts?: Money;
  penalty?: Money;
  interest?: Money;
  retentions?: readonly Retention[];
  dueDate?: Date;
  description?: string | null;
  paymentDetail?: string | null;
}>;

export type AdjustDocumentInput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  changes: AdjustDocumentChanges;
  heldPayableIds: readonly string[];
}>;

export type AdjustDocumentOutput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

export const adjust = (input: AdjustDocumentInput): Result<AdjustDocumentOutput, DocumentError> => {
  const d = input.document;
  const c = input.changes;

  const ownIds: readonly string[] = [
    input.payables.parent.id,
    ...input.payables.children.map((child) => child.id),
  ];
  if (input.heldPayableIds.some((heldId) => ownIds.includes(heldId))) {
    return err('document-has-held-payable');
  }

  const retentions = c.retentions ?? d.retentions;
  if (!retentionsAllowed(d.type, retentions)) return err('retention-not-allowed-for-type');

  const grossValue = c.grossValue ?? d.grossValue;
  const sourceDiscounts = c.sourceDiscounts ?? d.sourceDiscounts;
  const discounts = c.discounts ?? d.discounts;
  const penalty = c.penalty ?? d.penalty;
  const interest = c.interest ?? d.interest;
  const dueDate = c.dueDate ?? d.dueDate;
  const paymentDetail = c.paymentDetail !== undefined ? c.paymentDetail : d.paymentDetail;

  const net = computeNetValue({
    grossValue,
    sourceDiscounts,
    discounts,
    penalty,
    interest,
    retentions,
  });
  if (!net.ok) return err(net.error);

  const payables = buildOpenPayables({
    documentId: d.id,
    retentions,
    netValue: net.value,
    dueDate,
    paymentMethod: d.paymentMethod,
    paymentDetail,
    prior: input.payables,
  });

  const document: OpenDocument = immutable<OpenDocument>({
    ...d,
    grossValue,
    sourceDiscounts,
    discounts,
    penalty,
    interest,
    retentions,
    netValue: net.value,
    dueDate,
    description: c.description ?? d.description,
    paymentDetail,
    status: 'Open',
  });

  return ok(
    immutable<AdjustDocumentOutput>({
      document,
      payables,
      events: documentSavedEvents(document, payables),
    }),
  );
};

export type EditMetadataInput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  dueDate?: Date;
  description?: string | null;
  paymentDetail?: string | null;
}>;

export type EditMetadataOutput = Readonly<{
  document: OpenDocument | ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

export const editMetadata = (
  input: EditMetadataInput,
): Result<EditMetadataOutput, DocumentError> => {
  const d = input.document;
  const dueDate = input.dueDate ?? d.dueDate;
  const description = input.description !== undefined ? input.description : d.description;
  const paymentDetail = input.paymentDetail !== undefined ? input.paymentDetail : d.paymentDetail;

  const propagate = (p: Payable): Payable => immutable<Payable>({ ...p, dueDate });
  const payables = immutable<Payables>({
    parent: propagate(input.payables.parent),
    children: input.payables.children.map(propagate),
  });

  const document = immutable<OpenDocument | ApprovedDocument>({
    ...d,
    dueDate,
    description,
    paymentDetail,
  });
  const events = documentSavedEvents(document, payables);

  return ok(immutable<EditMetadataOutput>({ document, payables, events }));
};

export type EditApprovedInput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  description?: string | null;
  paymentMethod?: PaymentMethod;
  paymentDetail?: string | null;
  taxonomy?: DocumentTaxonomy;
  at: Date;
}>;

export type EditApprovedOutput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

const paysByBarcode = (m: PaymentMethod): boolean => m === 'Boleto' || m === 'GuiaRecolhimento';
const isBlankDetail = (s: string | null): boolean => s === null || s.trim().length === 0;

type ApprovedPayment = Readonly<{
  payables: Payables;
  paymentMethod: PaymentMethod;
  paymentDetail: string | null;
}>;

const isApprovedPayable = (p: Payable): boolean => p.status === 'Approved';

const editableAfterApproval = (input: EditApprovedInput): boolean => {
  const { parent, children } = input.payables;
  const touchesPayment = input.paymentMethod !== undefined || input.paymentDetail !== undefined;
  const touchesDocument = input.description !== undefined || input.taxonomy !== undefined;
  if (touchesPayment && !isApprovedPayable(parent)) return false;
  if (touchesDocument && ![parent, ...children].every(isApprovedPayable)) return false;
  return true;
};

const changeApprovedPayment = (
  input: EditApprovedInput,
): Result<ApprovedPayment, DocumentError> => {
  const parent = input.payables.parent;
  const current: ApprovedPayment = {
    payables: input.payables,
    paymentMethod: input.document.paymentMethod,
    paymentDetail: input.document.paymentDetail,
  };
  if (input.paymentMethod === undefined && input.paymentDetail === undefined) return ok(current);

  const method = input.paymentMethod ?? parent.paymentMethod;
  const methodChanges = method !== parent.paymentMethod;
  const fallbackDetail = methodChanges ? null : parent.paymentDetail;
  const detail = input.paymentDetail !== undefined ? input.paymentDetail : fallbackDetail;
  if (!methodChanges && detail === parent.paymentDetail) return ok(current);

  if (methodChanges) {
    if (parent.paymentMethodChangedAt !== null) return err('payment-method-already-changed');
    if (paysByBarcode(method)) return err('payment-method-not-allowed-after-approval');
  } else if (paysByBarcode(method)) {
    const fillsEmptyGuia = method === 'GuiaRecolhimento' && isBlankDetail(parent.paymentDetail);
    if (!fillsEmptyGuia) return err('payment-barcode-not-editable');
  }

  const repaid = updatePayablePayment({
    document: input.document,
    payables: input.payables,
    payableId: parent.id,
    paymentMethod: method,
    paymentDetail: detail,
  });
  if (!repaid.ok) return err(repaid.error);

  const payables = methodChanges
    ? immutable<Payables>({
        parent: immutable<Payable>({
          ...repaid.value.payables.parent,
          paymentMethodChangedAt: input.at,
        }),
        children: repaid.value.payables.children,
      })
    : repaid.value.payables;

  return ok({ payables, paymentMethod: method, paymentDetail: detail });
};

export const editApproved = (
  input: EditApprovedInput,
): Result<EditApprovedOutput, DocumentError> => {
  const d = input.document;
  if (!editableAfterApproval(input)) return err('document-edit-requires-approved-payables');
  const payment = changeApprovedPayment(input);
  if (!payment.ok) return err(payment.error);
  const { payables } = payment.value;

  const document = immutable<ApprovedDocument>({
    ...d,
    description: input.description !== undefined ? input.description : d.description,
    paymentMethod: payment.value.paymentMethod,
    paymentDetail: payment.value.paymentDetail,
    ...(input.taxonomy !== undefined
      ? {
          programRef: input.taxonomy.programRef,
          budgetPlanRef: input.taxonomy.budgetPlanRef,
          costCenterRef: input.taxonomy.costCenterRef,
          categoryRef: input.taxonomy.categoryRef,
          subcategoryRef: input.taxonomy.subcategoryRef,
        }
      : {}),
  });

  return ok(
    immutable<EditApprovedOutput>({
      document,
      payables,
      events: documentSavedEvents(document, payables),
    }),
  );
};

export type UndoApprovalInput = Readonly<{
  document: ApprovedDocument;
  payables: Payables;
}>;

export type UndoApprovalOutput = Readonly<{
  document: OpenDocument;
  payables: Payables;
  events: readonly DocumentEvent[];
}>;

export const undoApproval = (
  input: UndoApprovalInput,
): Result<UndoApprovalOutput, DocumentError> => {
  const progressed = [input.payables.parent, ...input.payables.children].some(
    (p) => p.status !== 'Approved',
  );
  if (progressed) return err('document-has-progressed-payable');

  const d = input.document;
  const toOpen = (p: Payable): Payable =>
    immutable<Payable>({ ...p, status: 'Open', paymentMethodChangedAt: null });
  const payables = immutable<Payables>({
    parent: toOpen(input.payables.parent),
    children: input.payables.children.map(toOpen),
  });

  const document: OpenDocument = immutable<OpenDocument>({
    id: d.id,
    documentNumber: d.documentNumber,
    series: d.series,
    type: d.type,
    supplier: d.supplier,
    payeeKind: d.payeeKind,
    contractRef: d.contractRef,
    budgetPlanRef: d.budgetPlanRef,
    categoryRef: d.categoryRef,
    subcategoryRef: d.subcategoryRef,
    costCenterRef: d.costCenterRef,
    programRef: d.programRef,
    paymentMethod: d.paymentMethod,
    grossValue: d.grossValue,
    sourceDiscounts: d.sourceDiscounts,
    retentions: d.retentions,
    registeredTaxes: d.registeredTaxes,
    discounts: d.discounts,
    penalty: d.penalty,
    interest: d.interest,
    netValue: d.netValue,
    description: d.description,
    dueDate: d.dueDate,
    issueDate: d.issueDate,
    approverRef: d.approverRef,
    accessKey: d.accessKey,
    competencia: d.competencia,
    debitAccountRef: d.debitAccountRef,
    paymentDetail: d.paymentDetail,
    sourceFileRef: d.sourceFileRef,
    status: 'Open',
  });

  const events: readonly DocumentEvent[] = [
    {
      type: 'ApprovalUndone',
      documentId: d.id,
      payableIds: [payables.parent.id, ...payables.children.map((c) => c.id)],
    },
  ];

  return ok(immutable<UndoApprovalOutput>({ document, payables, events }));
};

export type CancelDocumentInput = Readonly<{
  document: OpenDocument;
  payables: Payables;
}>;

export type CancelDocumentOutput = Readonly<{
  events: readonly DocumentEvent[];
}>;

export const cancel = (input: CancelDocumentInput): Result<CancelDocumentOutput, DocumentError> => {
  const payableIds = [input.payables.parent.id, ...input.payables.children.map((c) => c.id)];
  const events: readonly DocumentEvent[] = [
    { type: 'DocumentCancelled', documentId: input.document.id, payableIds },
  ];
  return ok(immutable<CancelDocumentOutput>({ events }));
};

export const cancelDraft = (draft: DraftDocument): Result<CancelDocumentOutput, DocumentError> => {
  const events: readonly DocumentEvent[] = [
    { type: 'DocumentCancelled', documentId: draft.id, payableIds: [] },
  ];
  return ok(immutable<CancelDocumentOutput>({ events }));
};

export type SaveDraftInput = Readonly<{
  id: DocumentId;
  documentNumber?: string | null;
  series?: string | null;
  type?: DocumentType | null;
  supplier?: SupplierRef | null;
  payeeKind?: PayeeKind | null;
  contractRef?: ContractRef | null;
  budgetPlanRef?: BudgetPlanRef | null;
  categoryRef?: CategoryRef | null;
  subcategoryRef?: SubcategoryRef | null;
  costCenterRef?: CostCenterRef | null;
  programRef?: ProgramRef | null;
  paymentMethod?: PaymentMethod | null;
  grossValue?: Money | null;
  sourceDiscounts?: Money | null;
  discounts?: Money | null;
  penalty?: Money | null;
  interest?: Money | null;
  retentions?: readonly Retention[];
  registeredTaxes?: readonly RegisteredTax[];
  dueDate?: Date | null;
  description?: string | null;
  issueDate?: Date | null;
  approverRef?: UserRef | null;
  accessKey?: string | null;
  competencia?: Competencia | null;
  debitAccountRef?: string | null;
  paymentDetail?: string | null;
  sourceFileRef?: SourceFileRef | null;
}>;

export type SaveDraftOutput = Readonly<{
  document: DraftDocument;
  events: readonly DocumentEvent[];
}>;

/** Quantidade de dígitos da chave de acesso da DANFE. */
const ACCESS_KEY_LENGTH = 44;

/**
 * A chave de acesso do rascunho: vazia ou ausente passa como veio; preenchida, é guardada só com os
 * dígitos e precisa ter 44.
 *
 * @param raw - chave como informada
 * @returns a chave a guardar, ou `invalid-access-key`
 * @see tests/modules/financial/domain/document/draft.test.ts
 */
const draftAccessKey = (raw: string | null): Result<string | null, 'invalid-access-key'> => {
  if (raw === null || raw === '') return ok(raw);
  const digits = normalizeAccessKey(raw);
  return digits.length === ACCESS_KEY_LENGTH ? ok(digits) : err('invalid-access-key');
};

export const saveDraft = (input: SaveDraftInput): Result<SaveDraftOutput, DocumentError> => {
  const accessKey = draftAccessKey(input.accessKey ?? null);
  if (!accessKey.ok) return err(accessKey.error);
  const document: DraftDocument = immutable<DraftDocument>({
    id: input.id,
    status: 'Draft',
    documentNumber: input.documentNumber ?? null,
    series: input.series ?? null,
    type: input.type ?? null,
    supplier: input.supplier ?? null,
    payeeKind: input.payeeKind ?? null,
    contractRef: input.contractRef ?? null,
    budgetPlanRef: input.budgetPlanRef ?? null,
    categoryRef: input.categoryRef ?? null,
    subcategoryRef: input.subcategoryRef ?? null,
    costCenterRef: input.costCenterRef ?? null,
    programRef: input.programRef ?? null,
    paymentMethod: input.paymentMethod ?? null,
    grossValue: input.grossValue ?? null,
    sourceDiscounts: input.sourceDiscounts ?? null,
    discounts: input.discounts ?? null,
    penalty: input.penalty ?? null,
    interest: input.interest ?? null,
    retentions: input.retentions ?? [],
    registeredTaxes: input.registeredTaxes ?? [],
    dueDate: input.dueDate ?? null,
    description: input.description ?? null,
    issueDate: input.issueDate ?? null,
    approverRef: input.approverRef ?? null,
    accessKey: accessKey.value,
    competencia: input.competencia ?? null,
    debitAccountRef: input.debitAccountRef ?? null,
    paymentDetail: input.paymentDetail ?? null,
    sourceFileRef: input.sourceFileRef ?? null,
  });
  const events: readonly DocumentEvent[] = [{ type: 'DocumentDraftSaved', documentId: input.id }];
  return ok(immutable<SaveDraftOutput>({ document, events }));
};

export const submit = (
  draft: DraftDocument,
  approverRefOverride?: UserRef,
): Result<CreateDocumentOutput, DocumentError> => {
  const { documentNumber, type, supplier, paymentMethod, grossValue, dueDate } = draft;
  if (
    missingToSubmit(draft).length > 0 ||
    documentNumber === null ||
    type === null ||
    supplier === null ||
    paymentMethod === null ||
    grossValue === null ||
    dueDate === null
  ) {
    return err('document-incomplete');
  }
  return create({
    id: draft.id,
    documentNumber,
    series: draft.series,
    type,
    supplier,
    payeeKind: draft.payeeKind ?? 'supplier',
    contractRef: draft.contractRef,
    budgetPlanRef: draft.budgetPlanRef,
    categoryRef: draft.categoryRef,
    subcategoryRef: draft.subcategoryRef,
    costCenterRef: draft.costCenterRef,
    programRef: draft.programRef,
    paymentMethod,
    grossValue,
    sourceDiscounts: draft.sourceDiscounts ?? ZERO,
    discounts: draft.discounts ?? ZERO,
    penalty: draft.penalty ?? ZERO,
    interest: draft.interest ?? ZERO,
    retentions: draft.retentions,
    registeredTaxes: draft.registeredTaxes,
    dueDate,
    issueDate: draft.issueDate,
    description: draft.description,
    approverRef: approverRefOverride ?? draft.approverRef,
    accessKey: draft.accessKey === '' ? null : draft.accessKey,
    competencia: draft.competencia,
    debitAccountRef: draft.debitAccountRef,
    paymentDetail: draft.paymentDetail,
    sourceFileRef: draft.sourceFileRef,
  });
};

export const parseOpen = (d: Document): Result<OpenDocument, DocumentError> =>
  d.status === 'Open' ? ok(d) : err('invalid-state-transition');

export const parseApproved = (d: Document): Result<ApprovedDocument, DocumentError> =>
  d.status === 'Approved' ? ok(d) : err('invalid-state-transition');

export const parseDraft = (d: Document): Result<DraftDocument, DocumentError> =>
  d.status === 'Draft' ? ok(d) : err('invalid-state-transition');
