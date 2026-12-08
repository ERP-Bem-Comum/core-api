import type { Clock } from '../../../shared/ports/clock.ts';
import { newUuid } from '../../../shared/utils/id.ts';
import type { UserRef } from '../../../shared/kernel/user-ref.ts';
import { projectEntry } from '../domain/timeline/projection.ts';
import type { FinancialTimelineEntry } from '../domain/timeline/types.ts';
import type { Document } from '../domain/document/types.ts';
import type { DocumentEvent } from '../domain/document/events.ts';
import type { Payables } from '../domain/payable/types.ts';

export type BuildTimelineEntriesArgs = Readonly<{
  event: DocumentEvent;
  before: Document | null;
  after: Document;
  payablesBefore: Payables | null;
  payablesAfter: Payables | null;
  actor: UserRef | null;
}>;

export const buildTimelineEntries = (
  clock: Clock,
  args: BuildTimelineEntriesArgs,
): readonly FinancialTimelineEntry[] =>
  projectEntry({
    eventId: newUuid(),
    event: args.event,
    before: args.before,
    after: args.after,
    payablesBefore: args.payablesBefore,
    payablesAfter: args.payablesAfter,
    actor: args.actor,
    occurredAt: clock.now(),
  });
