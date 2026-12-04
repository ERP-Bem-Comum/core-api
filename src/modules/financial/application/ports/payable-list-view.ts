import type { Result } from '../../../../shared/primitives/result.ts';
import type { PayableListFilter, PayableListItem, Page } from '../../domain/payable/query.ts';
import type { DocumentStatus } from '../../domain/document/types.ts';

export type PayableListViewError = 'payable-list-view-failure';

export type PayableStatusCounts = Readonly<{
  total: number;
  byStatus: Readonly<Partial<Record<DocumentStatus, number>>>;
}>;

export type PayableListView = Readonly<{
  findPaged: (
    filter: PayableListFilter,
    page: number,
    pageSize: number,
  ) => Promise<Result<Page<PayableListItem>, PayableListViewError>>;
  countByStatus: (
    filter: PayableListFilter,
  ) => Promise<Result<PayableStatusCounts, PayableListViewError>>;
}>;
