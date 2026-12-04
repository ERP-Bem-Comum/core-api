import type { Result } from '../../../../shared/primitives/result.ts';
import type { DocumentId } from '../shared/document-id.ts';
import type { FinancialTimelineEntry } from './types.ts';

export type TimelineRepositoryError = 'timeline-repository-failure' | 'timeline-document-not-found';

export type FinancialTimelineRepository = Readonly<{
  append: (
    entries: readonly FinancialTimelineEntry[],
  ) => Promise<Result<void, TimelineRepositoryError>>;

  findByDocument: (
    id: DocumentId,
  ) => Promise<Result<readonly FinancialTimelineEntry[], TimelineRepositoryError>>;
}>;
