import type { Money } from '../../../../shared/kernel/money.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { Document } from '../document/types.ts';
import type { DocumentId } from '../shared/document-id.ts';
import type { PayableId } from '../shared/payable-id.ts';
import type { DocumentEvent } from '../document/events.ts';
import type { DocumentTaxonomy } from '../document/document.ts';
import type { Payable, Payables } from '../payable/types.ts';
import type { FieldChange, FinancialTimelineEntry } from './types.ts';

const fromMoney = (m: Money | null): string | null => (m === null ? null : String(m.cents));
const fromDate = (d: Date | null): string | null => (d === null ? null : d.toISOString());

const documentSnapshot = (d: Document): Readonly<Record<string, string | null>> => ({
  documentNumber: d.documentNumber ?? null,
  type: d.type ?? null,
  status: d.status,
  supplierRef: d.supplier === null ? null : String(d.supplier),
  paymentMethod: d.paymentMethod ?? null,
  grossValue: fromMoney(d.grossValue),
  netValue: d.status === 'Draft' ? null : fromMoney(d.netValue),
  dueDate: fromDate(d.dueDate),
  description: d.description ?? null,
  paymentDetail: d.paymentDetail ?? null,
});

const payableSnapshot = (p: Payable): Readonly<Record<string, string | null>> => ({
  status: p.status,
  value: fromMoney(p.value),
  retentionType: p.retentionType,
  paymentMethod: p.paymentMethod,
  paymentDetail: p.paymentDetail,
});

const diffSnapshots = (
  before: Readonly<Record<string, string | null>> | null,
  after: Readonly<Record<string, string | null>>,
): readonly FieldChange[] => {
  const changes: FieldChange[] = [];
  for (const field of Object.keys(after)) {
    const beforeV = before === null ? null : (before[field] ?? null);
    const afterV = after[field] ?? null;
    if (beforeV !== afterV) changes.push({ field, before: beforeV, after: afterV });
  }
  return changes;
};

export const diffDocument = (before: Document | null, after: Document): readonly FieldChange[] =>
  diffSnapshots(before === null ? null : documentSnapshot(before), documentSnapshot(after));

const allPayables = (p: Payables | null): readonly Payable[] =>
  p === null ? [] : [p.parent, ...p.children];

const taxonomySnapshot = (t: DocumentTaxonomy): Readonly<Record<string, string | null>> => ({
  programRef: t.programRef,
  budgetPlanRef: t.budgetPlanRef,
  costCenterRef: t.costCenterRef,
  categoryRef: t.categoryRef,
  subcategoryRef: t.subcategoryRef,
});

export type ProjectReclassificationInput = Readonly<{
  eventId: string;
  documentId: DocumentId;
  before: DocumentTaxonomy;
  after: DocumentTaxonomy;
  payableIds: readonly PayableId[];
  actor: UserRef | null;
  occurredAt: Date;
}>;

export const projectReclassification = (
  input: ProjectReclassificationInput,
): readonly FinancialTimelineEntry[] => {
  const changes = diffSnapshots(taxonomySnapshot(input.before), taxonomySnapshot(input.after));
  if (changes.length === 0) return [];

  const base = {
    eventId: input.eventId,
    documentId: input.documentId,
    reason: null,
    eventType: 'DocumentSaved' as const,
    occurredAt: input.occurredAt,
    actor: input.actor,
    changes,
  };

  return [
    { ...base, target: { kind: 'Document' as const, id: input.documentId } },
    ...input.payableIds.map((id) => ({ ...base, target: { kind: 'Payable' as const, id } })),
  ];
};

export type WithReclassificationInput = Readonly<{
  before: DocumentTaxonomy;
  after: DocumentTaxonomy;
  payableIds: readonly PayableId[];
}>;

export const withReclassification = (
  entries: readonly FinancialTimelineEntry[],
  input: WithReclassificationInput,
): readonly FinancialTimelineEntry[] => {
  const first = entries[0];
  if (first === undefined) return entries;
  const extra = projectReclassification({
    eventId: first.eventId,
    documentId: first.documentId,
    before: input.before,
    after: input.after,
    payableIds: input.payableIds,
    actor: first.actor,
    occurredAt: first.occurredAt,
  }).map((e) => ({ ...e, eventType: first.eventType, reason: first.reason }));

  const sameTarget = (a: FinancialTimelineEntry, b: FinancialTimelineEntry): boolean =>
    a.target.kind === b.target.kind && a.target.id === b.target.id;

  const merged = entries.map((entry) => {
    const add = extra.find((e) => sameTarget(e, entry));
    return add === undefined ? entry : { ...entry, changes: [...entry.changes, ...add.changes] };
  });
  const missing = extra.filter((e) => !entries.some((entry) => sameTarget(entry, e)));
  return [...merged, ...missing];
};

export type ProjectTransmissionInput = Readonly<{
  eventId: string;
  documentId: DocumentId;
  payableId: PayableId;
  nsa: number;
  yourNumber: string;
  actor: UserRef | null;
  occurredAt: Date;
}>;

export const projectTransmission = (input: ProjectTransmissionInput): FinancialTimelineEntry => ({
  eventId: input.eventId,
  documentId: input.documentId,
  target: { kind: 'Payable', id: input.payableId },
  eventType: 'PayableTransmitted',
  occurredAt: input.occurredAt,
  actor: input.actor,
  reason: null,
  changes: [
    { field: 'status', before: 'Approved', after: 'Transmitted' },
    { field: 'remittanceNsa', before: null, after: String(input.nsa) },
    { field: 'remittanceYourNumber', before: null, after: input.yourNumber },
  ],
});

export type ProjectReconciliationStatusInput = Readonly<{
  eventType: 'PayableReconciled' | 'ReconciliationUndone';
  eventId: string;
  documentId: DocumentId;
  payableId: PayableId;
  statusBefore: string;
  statusAfter: string;
  actor: UserRef | null;
  reason: string | null;
  occurredAt: Date;
}>;

export const projectReconciliationStatus = (
  input: ProjectReconciliationStatusInput,
): FinancialTimelineEntry => ({
  eventId: input.eventId,
  documentId: input.documentId,
  target: { kind: 'Payable', id: input.payableId },
  eventType: input.eventType,
  occurredAt: input.occurredAt,
  actor: input.actor,
  reason: input.reason,
  changes:
    input.statusBefore === input.statusAfter
      ? []
      : [{ field: 'status', before: input.statusBefore, after: input.statusAfter }],
});

export type ProjectEntryInput = Readonly<{
  eventId: string;
  event: DocumentEvent;
  before: Document | null;
  after: Document;
  payablesBefore: Payables | null;
  payablesAfter: Payables | null;
  actor: UserRef | null;
  occurredAt: Date;
}>;

export const projectEntry = (input: ProjectEntryInput): readonly FinancialTimelineEntry[] => {
  const eventType = input.event.type;
  if (
    eventType === 'DocumentCancelled' ||
    eventType === 'ApproverEscalated' ||
    eventType === 'PayableTransmitted' ||
    eventType === 'PayableTransmissionDiscarded'
  ) {
    return [];
  }

  const documentId = input.after.id;
  const reason = 'reason' in input.event ? (input.event.reason ?? null) : null;
  const entries: FinancialTimelineEntry[] = [
    {
      eventId: input.eventId,
      documentId,
      target: { kind: 'Document', id: documentId },
      eventType,
      occurredAt: input.occurredAt,
      actor: input.actor,
      reason,
      changes: diffDocument(input.before, input.after),
    },
  ];

  const beforeById = new Map<string, Payable>(
    allPayables(input.payablesBefore).map((p) => [p.id, p]),
  );
  for (const after of allPayables(input.payablesAfter)) {
    const before = beforeById.get(after.id) ?? null;
    const changes = diffSnapshots(
      before === null ? null : payableSnapshot(before),
      payableSnapshot(after),
    );
    if (changes.length === 0) continue;
    entries.push({
      eventId: input.eventId,
      documentId,
      target: { kind: 'Payable', id: after.id },
      eventType,
      occurredAt: input.occurredAt,
      actor: input.actor,
      reason,
      changes,
    });
  }

  return entries;
};
