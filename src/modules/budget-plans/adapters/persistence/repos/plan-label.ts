export type PlanLabelInput = Readonly<{
  scenarioName: string | null;
  programAbbreviation: string | null;
  programName: string | null;
  year: number;
  versionMajor: number;
  versionMinor: number;
}>;

const present = (v: string | null): v is string => v !== null && v.length > 0;

export const composePlanLabel = (input: PlanLabelInput): string => {
  if (present(input.scenarioName)) return input.scenarioName;
  if (present(input.programAbbreviation) && present(input.programName)) {
    return `${input.programAbbreviation} — ${input.programName}`;
  }
  if (present(input.programName)) return input.programName;
  return `Plano ${input.year} v${input.versionMajor}.${input.versionMinor}`;
};
