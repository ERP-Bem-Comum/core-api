import { eq, asc, inArray } from 'drizzle-orm';
import type { MySql2Database } from 'drizzle-orm/mysql2';
import process from 'node:process';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { DocumentId } from '../../../domain/shared/document-id.ts';
import type { FinancialTimelineEntry } from '../../../domain/timeline/types.ts';
import type {
  FinancialTimelineRepository,
  TimelineRepositoryError,
} from '../../../domain/timeline/repository.ts';
import type * as schema from '../schemas/mysql.ts';
import { mapEntryToRows, mapRowToTimelineEntry } from '../mappers/timeline.mapper.ts';

type DbOrTx = MySql2Database<typeof schema>;

const appendWithDb = async (
  db: DbOrTx, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  s: typeof schema, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  entries: readonly FinancialTimelineEntry[],
): Promise<Result<void, TimelineRepositoryError>> => {
  if (entries.length === 0) return ok(undefined);

  try {
    const mapped = entries.map(mapEntryToRows);

    const entryRows = mapped.map((m) => m.entryRow);
    await db.insert(s.finDocumentTimeline).values([...entryRows]);

    const changeRows = mapped.flatMap((m) => [...m.changeRows]);
    if (changeRows.length > 0) {
      await db.insert(s.finTimelineFieldChanges).values(changeRows);
    }

    return ok(undefined);
  } catch (cause) {
    process.stderr.write(`[timeline-repo:append] ${String(cause)}\n`);
    return err('timeline-repository-failure');
  }
};

const findByDocumentWithDb = async (
  db: DbOrTx, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  s: typeof schema, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  id: DocumentId,
): Promise<Result<readonly FinancialTimelineEntry[], TimelineRepositoryError>> => {
  try {
    const entryRows = await db
      .select()
      .from(s.finDocumentTimeline)
      .where(eq(s.finDocumentTimeline.documentId, id as unknown as string))
      .orderBy(asc(s.finDocumentTimeline.occurredAt));

    if (entryRows.length === 0) {
      return ok([]);
    }

    const entryIds = entryRows.map((r) => r.id);
    const changeRows = await db
      .select()
      .from(s.finTimelineFieldChanges)
      .where(inArray(s.finTimelineFieldChanges.timelineEntryId, entryIds));

    const changesByEntry = Map.groupBy(changeRows, (cr) => cr.timelineEntryId);

    const entries: FinancialTimelineEntry[] = [];
    for (const entryRow of entryRows) {
      const entryChangeRows = changesByEntry.get(entryRow.id) ?? [];
      const mapped = mapRowToTimelineEntry({ entryRow, changeRows: entryChangeRows });
      if (!mapped.ok) {
        process.stderr.write(
          `[timeline-repo:findByDocument:mapper] entry=${entryRow.id} error=${mapped.error}\n`,
        );
        return err('timeline-repository-failure');
      }
      entries.push(mapped.value);
    }

    return ok(entries);
  } catch (cause) {
    process.stderr.write(`[timeline-repo:findByDocument] ${String(cause)}\n`);
    return err('timeline-repository-failure');
  }
};

export const createDrizzleTimelineRepository = (
  handle: Readonly<{ db: DbOrTx; schema: typeof schema }>, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): FinancialTimelineRepository => ({
  append: async (entries) => appendWithDb(handle.db, handle.schema, entries),
  findByDocument: async (id) => findByDocumentWithDb(handle.db, handle.schema, id),
});

export const createDrizzleTimelineRepositoryForTx = (
  tx: DbOrTx, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  s: typeof schema, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
): FinancialTimelineRepository => ({
  append: async (entries) => appendWithDb(tx, s, entries),
  findByDocument: async (id) => findByDocumentWithDb(tx, s, id),
});
