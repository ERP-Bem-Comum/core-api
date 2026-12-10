import type { Result } from '#src/shared/primitives/result.ts';

export type CategoryCount = Readonly<{
  id: string;
  label: string;
  count: number;
}>;

export type TeamDemographics = Readonly<{
  totalActive: number;
  gender: readonly CategoryCount[];
  ageRange: readonly CategoryCount[];
  race: readonly CategoryCount[];
}>;

export type TeamDemographicsReadError =
  | 'team-demographics-read-unavailable'
  | 'team-demographics-invalid-reference-date';

export type TeamDemographicsReadPort = Readonly<{
  list: () => Promise<Result<TeamDemographics, TeamDemographicsReadError>>;
}>;
