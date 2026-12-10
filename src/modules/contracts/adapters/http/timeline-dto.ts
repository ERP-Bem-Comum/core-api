import type { TimelineEntry } from '../../domain/timeline/types.ts';
import type { TimelineEntryDto } from './schemas.ts';

export const timelineEntryToDto = (e: TimelineEntry): TimelineEntryDto => ({
  eventId: e.eventId,
  contractId: e.contractId,
  kind: e.kind,
  occurredAt: e.occurredAt.toISOString(),
  actor: e.actor,
  subjectAmendmentId: e.subjectAmendmentId,
});
