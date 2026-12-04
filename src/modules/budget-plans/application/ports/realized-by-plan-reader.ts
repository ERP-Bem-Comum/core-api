import type { Result } from '#src/shared/primitives/result.ts';

export type RealizedByPlanReadError = 'realized-by-plan-read-unavailable';

export type RealizedByPlanReader = Readonly<{
  getByPlans: (
    refs: readonly string[],
  ) => Promise<Result<ReadonlyMap<string, number>, RealizedByPlanReadError>>;
}>;
