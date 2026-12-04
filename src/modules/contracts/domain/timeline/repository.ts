import type { Result } from '../../../../shared/primitives/result.ts';
import type { ContractId, AmendmentId } from '../shared/ids.ts';
import type { TimelineEntry } from './types.ts';

export type TimelineRepositoryError = 'timeline-repo-unavailable';

export type TimelineRepository = Readonly<{
  append: (entry: TimelineEntry) => Promise<Result<void, TimelineRepositoryError>>;
  listByContract: (
    contractId: ContractId,
  ) => Promise<Result<readonly TimelineEntry[], TimelineRepositoryError>>;
  findContractIdByAmendment: (
    amendmentId: AmendmentId,
  ) => Promise<Result<ContractId | null, TimelineRepositoryError>>;
}>;
