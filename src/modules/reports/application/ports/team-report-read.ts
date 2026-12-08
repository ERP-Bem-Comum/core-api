import type { Result } from '#src/shared/primitives/result.ts';

export type TeamMember = Readonly<{
  id: string;
  name: string;
  program: string | null;
  role: string;
  employmentRelationship: string;
  startOfContract: string;
  registrationStatus: string;
  active: boolean;
  education: string | null;
  experienceInPublicSector: boolean | null;
  genderIdentity: string | null;
  race: string | null;
  age: number | null;
  generation: string;
  pwdAnswer: string | null;
  pwdTypes: readonly string[];
}>;

export type TeamReportReadError = 'team-report-read-unavailable';

export type TeamReportReadPort = Readonly<{
  list: () => Promise<Result<readonly TeamMember[], TeamReportReadError>>;
}>;
