import type { Result } from '../../../../shared/primitives/result.ts';
import type { BudgetPlansReadError } from './planned-amounts-read.ts';

export type PlanLabelsReadPort = Readonly<{
  resolvePlanLabels: (
    ids: readonly string[],
  ) => Promise<Result<ReadonlyMap<string, string>, BudgetPlansReadError>>;
}>;
