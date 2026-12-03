export type PlanVersion = Readonly<{ major: number; minor: number }>;

export const initial = (): PlanVersion => ({ major: 1, minor: 0 });

export const format = (v: PlanVersion): string => `${String(v.major)}.${String(v.minor)}`;
