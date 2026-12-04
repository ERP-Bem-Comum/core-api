import type { Result } from '../../../../shared/primitives/result.ts';

export type RejectedSuggestionRepositoryError = 'rejected-suggestion-repository-failure';

export type RejectSuggestionRecord = Readonly<{
  transactionId: string;
  payableId: string;
  rejectedBy: string;
  occurredAt: Date;
}>;

export type RejectedSuggestionRepository = Readonly<{
  save: (
    record: RejectSuggestionRecord,
  ) => Promise<Result<void, RejectedSuggestionRepositoryError>>;
  listByTransaction: (
    transactionId: string,
  ) => Promise<Result<ReadonlySet<string>, RejectedSuggestionRepositoryError>>;
}>;
