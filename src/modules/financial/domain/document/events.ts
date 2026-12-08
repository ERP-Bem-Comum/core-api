import type { DocumentId } from '../shared/document-id.ts';
import type { PayableId } from '../shared/payable-id.ts';
import type { RemittanceId } from '../remittance/remittance-id.ts';
import type { ReconciliationEvent } from '../reconciliation/events.ts';
import type { DocumentStatus } from './types.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import { exhaustiveStringUnion } from '../../../../shared/primitives/exhaustive.ts';

export type PayableSnapshot = Readonly<{
  payableId: string;
  kind: 'Parent' | 'Child';
  retentionType: string | null;
  valueCents: string;
  dueDate: string;
  status: DocumentStatus;
}>;

export type DocumentSaved = Readonly<{
  type: 'DocumentSaved';
  documentId: DocumentId;
  payableIds: readonly PayableId[];
  supplierRef: string;
  contractRef: string | null;
  categoryRef: string | null;
  budgetPlanRef: string | null;
  subcategoryRef: string | null;
  costCenterRef: string | null;
  programRef: string | null;
  debitAccountRef: string | null;
  payables: readonly PayableSnapshot[];
}>;

export type PayableApproved = Readonly<{
  type: 'PayableApproved';
  documentId: DocumentId;
  payableId: PayableId;
  approvedBy: UserRef;
  approvedAt: Date;
}>;

export type ApprovalUndone = Readonly<{
  type: 'ApprovalUndone';
  documentId: DocumentId;
  payableIds: readonly PayableId[];
}>;

export type DocumentDraftSaved = Readonly<{
  type: 'DocumentDraftSaved';
  documentId: DocumentId;
}>;

export type DocumentCancelled = Readonly<{
  type: 'DocumentCancelled';
  documentId: DocumentId;
  payableIds: readonly PayableId[];
}>;

export type PayableManuallyPaid = Readonly<{
  type: 'PayableManuallyPaid';
  documentId: DocumentId;
  payableId: PayableId;
  paidBy: UserRef;
  paidAt: Date;
  reason?: string;
}>;

export type ManualPaymentUndone = Readonly<{
  type: 'ManualPaymentUndone';
  documentId: DocumentId;
  payableId: PayableId;
  restoredStatus: PaymentOrigin;
  undoneBy: UserRef;
  reason: string;
}>;

export type PaymentOrigin = 'Approved' | 'Transmitted';

export type PayableTransmitted = Readonly<{
  type: 'PayableTransmitted';
  documentId: string;
  payableId: string;
  remittanceId: RemittanceId;
  nsa: number;
  fileName: string;
  occurredAt: Date;
}>;

export type PayableTransmissionDiscarded = Readonly<{
  type: 'PayableTransmissionDiscarded';
  documentId: string;
  payableId: string;
  remittanceId: RemittanceId;
  reason: string;
  occurredAt: Date;
}>;

export type ApproverEscalated = Readonly<{
  type: 'ApproverEscalated';
  documentId: string;
  indicatedApproverRef: UserRef;
  effectiveApproverRef: UserRef;
}>;

export type DocumentEvent =
  | DocumentSaved
  | PayableApproved
  | ApprovalUndone
  | DocumentDraftSaved
  | DocumentCancelled
  | PayableManuallyPaid
  | ManualPaymentUndone
  | PayableTransmitted
  | PayableTransmissionDiscarded
  | ApproverEscalated;

/**
 * Fonte única dos literais de `DocumentEvent['type']` (anti-drift) — consumida pelos adapters
 * (schema HTTP do `z.enum`, guard de reidratação do timeline mapper).
 */
export const DOCUMENT_EVENT_TYPES = exhaustiveStringUnion<DocumentEvent['type']>()([
  'DocumentSaved',
  'PayableApproved',
  'ApprovalUndone',
  'DocumentDraftSaved',
  'DocumentCancelled',
  'PayableManuallyPaid',
  'ManualPaymentUndone',
  'PayableTransmitted',
  'PayableTransmissionDiscarded',
  'ApproverEscalated',
] as const);

/**
 * Subconjunto dos tipos que aparecem NA TRILHA (#56b): exclui `DocumentCancelled`, inalcançável na
 * leitura — cancelar faz hard-delete + cascade, a trilha some junto.
 */
export type TimelineEventType =
  | Exclude<
      DocumentEvent['type'],
      'DocumentCancelled' | 'ApproverEscalated' | 'PayableTransmissionDiscarded'
    >
  | Extract<ReconciliationEvent['type'], 'PayableReconciled' | 'ReconciliationUndone'>;

export const TIMELINE_EVENT_TYPES = exhaustiveStringUnion<TimelineEventType>()([
  'DocumentSaved',
  'PayableApproved',
  'ApprovalUndone',
  'DocumentDraftSaved',
  'PayableManuallyPaid',
  'ManualPaymentUndone',
  'PayableTransmitted',
  'PayableReconciled',
  'ReconciliationUndone',
] as const);
