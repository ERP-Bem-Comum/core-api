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
 * Fonte única dos literais de `DocumentEvent['type']` (anti-drift) — consumida pelos
 * adapters (schema HTTP do `z.enum`, guard de reidratação do timeline mapper).
 *
 * `exhaustiveStringUnion` força cobertura EXATA da union em tempo de compilação:
 *   - no extra: um literal fora de `DocumentEvent['type']` não compila;
 *   - no missing: adicionar um novo membro à union sem listá-lo aqui QUEBRA `pnpm run typecheck`.
 *
 * O tipo preserva os literais (`as const`), portanto serve direto a `z.enum([...])`,
 * que exige `readonly [string, ...string[]]`.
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
 * Subconjunto dos tipos que aparecem NA TRILHA (#56b): exclui `DocumentCancelled`, inalcançável
 * na leitura — cancelar faz hard-delete + cascade, a trilha some junto. Exclui também
 * `ApproverEscalated` (#289/CASCADE) — não é marco de estado do Document, vai só pro outbox
 * (sem migration nova: o CHECK `ck_fin_tl_event_type` permanece intocado). Consumido pelo response
 * schema (`z.enum`) e pelo CHECK da tabela de trilha. `Exclude<...>` preserva a exaustividade:
 * adicionar um evento novo à union sem listá-lo aqui QUEBRA `pnpm run typecheck`.
 *
 * #823 (ADR-0065 §2): `PayableTransmitted` entra — "em qual remessa o título foi", com NSA e o
 * `your_number`. Não passa pelo `projectEntry`: quem o grava é o `saveAll` da remessa, na transação
 * da transição (`projectTransmission`).
 *
 * #406: `PayableReconciled` e `ReconciliationUndone` vêm do domínio da CONCILIAÇÃO, não do documento
 * — por isso entram por `Extract` em vez de pela union de `DocumentEvent`. Quem os grava é o
 * repositório da conciliação, que é onde o status anterior e o seguinte do título são conhecidos
 * (`projectReconciliationStatus`).
 *
 * `PayableTransmissionDiscarded` segue FORA: o descarte de remessa (ADR-0065 §4) está pendente de
 * decisão da P.O. sobre existir no produto.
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
