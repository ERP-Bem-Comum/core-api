import { type Result, ok } from '../../../../../shared/primitives/result.ts';
import type { DocumentId } from '../../../domain/shared/document-id.ts';
import type { FinancialTimelineEntry } from '../../../domain/timeline/types.ts';
import type {
  FinancialTimelineRepository,
  TimelineRepositoryError,
} from '../../../domain/timeline/repository.ts';

export type TimelineStore = Map<string, FinancialTimelineEntry[]>;

export const createInMemoryTimelineRepository = (
  store: TimelineStore,
): FinancialTimelineRepository => ({
  append: async (
    entries: readonly FinancialTimelineEntry[],
  ): Promise<Result<void, TimelineRepositoryError>> => {
    for (const entry of entries) {
      const key = entry.documentId as unknown as string;
      store.getOrInsert(key, []).push(entry);
    }
    return Promise.resolve(ok(undefined));
  },

  findByDocument: async (
    id: DocumentId,
  ): Promise<Result<readonly FinancialTimelineEntry[], TimelineRepositoryError>> => {
    const key = id as unknown as string;
    const entries = store.get(key) ?? [];
    const sorted = [...entries].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    return Promise.resolve(ok(sorted));
  },
});
