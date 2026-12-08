import type { ContractId, AmendmentId } from '../shared/ids.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { ContractEvent } from '../contract/events.ts';
import type { AmendmentEvent } from '../amendment/events.ts';
import type { DocumentEvent } from '../document/events.ts';

export type TimelineSourceEvent = ContractEvent | AmendmentEvent | DocumentEvent;

export type TimelineEntryKind = TimelineSourceEvent['type'];

export type TimelineEntry = Readonly<{
  eventId: string;
  contractId: ContractId;
  kind: TimelineEntryKind;
  occurredAt: Date;
  actor: UserRef | null;
  subjectAmendmentId: AmendmentId | null;
}>;
