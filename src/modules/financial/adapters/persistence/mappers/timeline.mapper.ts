import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { newUuid } from '../../../../../shared/utils/id.ts';
import * as UserRef from '../../../../../shared/kernel/user-ref.ts';
import type { DocumentId } from '../../../domain/shared/document-id.ts';
import type { PayableId } from '../../../domain/shared/payable-id.ts';
import { TIMELINE_EVENT_TYPES } from '../../../domain/document/events.ts';
import type { TimelineEventType } from '../../../domain/document/events.ts';
import type {
  FieldChange,
  FinancialTimelineEntry,
  TimelineTarget,
} from '../../../domain/timeline/types.ts';
import type {
  TimelineEntryRow,
  NewTimelineEntryRow,
  TimelineFieldChangeRow,
  NewTimelineFieldChangeRow,
} from '../schemas/mysql.ts';

export type TimelineMapperError =
  | 'timeline-invalid-entry-id'
  | 'timeline-invalid-event-type'
  | 'timeline-invalid-target-kind'
  | 'timeline-invalid-actor-ref'
  | 'timeline-corrupt-row';

export type EntryWithChanges = Readonly<{
  entryRow: Readonly<TimelineEntryRow>;
  changeRows: readonly Readonly<TimelineFieldChangeRow>[];
}>;

const VALID_EVENT_TYPES: ReadonlySet<string> = new Set(TIMELINE_EVENT_TYPES);

const isValidEventType = (s: string): s is TimelineEventType => VALID_EVENT_TYPES.has(s);

const mapChangeRow = (row: Readonly<TimelineFieldChangeRow>): FieldChange => ({
  field: row.field,
  before: row.beforeValue ?? null,
  after: row.afterValue ?? null,
});

export const mapRowToTimelineEntry = (
  input: EntryWithChanges,
): Result<FinancialTimelineEntry, TimelineMapperError> => {
  const { entryRow, changeRows } = input;

  if (!isValidEventType(entryRow.eventType)) {
    return err('timeline-invalid-event-type');
  }

  if (entryRow.targetKind !== 'Document' && entryRow.targetKind !== 'Payable') {
    return err('timeline-invalid-target-kind');
  }

  let actor: UserRef.UserRef | null = null;
  if (entryRow.actorRef !== null) {
    const actorR = UserRef.rehydrate(entryRow.actorRef);
    if (!actorR.ok) return err('timeline-invalid-actor-ref');
    actor = actorR.value;
  }

  const target: TimelineTarget =
    entryRow.targetKind === 'Document'
      ? { kind: 'Document', id: entryRow.targetId as unknown as DocumentId }
      : { kind: 'Payable', id: entryRow.targetId as unknown as PayableId };

  const documentId = entryRow.documentId as unknown as DocumentId;

  const changes: readonly FieldChange[] = changeRows.map(mapChangeRow);

  return ok({
    eventId: entryRow.eventId,
    documentId,
    target,
    eventType: entryRow.eventType,
    occurredAt: entryRow.occurredAt,
    actor,
    reason: entryRow.reason ?? null,
    changes,
  });
};

export type EntryRows = Readonly<{
  entryRow: NewTimelineEntryRow;
  changeRows: readonly NewTimelineFieldChangeRow[];
}>;

export const mapEntryToRows = (entry: FinancialTimelineEntry): EntryRows => {
  const entryId = newUuid();

  const entryRow: NewTimelineEntryRow = {
    id: entryId,
    eventId: entry.eventId,
    documentId: entry.documentId as unknown as string,
    targetKind: entry.target.kind,
    targetId: entry.target.id as unknown as string,
    eventType: entry.eventType,
    occurredAt: entry.occurredAt,
    actorRef: entry.actor !== null ? (entry.actor as unknown as string) : null,
    reason: entry.reason,
  };

  const changeRows: NewTimelineFieldChangeRow[] = entry.changes.map((change) => ({
    id: newUuid(),
    timelineEntryId: entryId,
    field: change.field,
    beforeValue: change.before,
    afterValue: change.after,
  }));

  return { entryRow, changeRows };
};
