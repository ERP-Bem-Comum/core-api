import type { DocumentId } from '../shared/document-id.ts';
import type { PayableId } from '../shared/payable-id.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { TimelineEventType } from '../document/events.ts';

export type FieldChange = Readonly<{
  field: string;
  before: string | null;
  after: string | null;
}>;

export type TimelineTarget =
  | Readonly<{ kind: 'Document'; id: DocumentId }>
  | Readonly<{ kind: 'Payable'; id: PayableId }>;

export type FinancialTimelineEntry = Readonly<{
  eventId: string;
  documentId: DocumentId;
  target: TimelineTarget;
  eventType: TimelineEventType;
  occurredAt: Date;
  actor: UserRef | null;
  reason: string | null;
  changes: readonly FieldChange[];
}>;
