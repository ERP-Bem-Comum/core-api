import { type Result, ok, err } from '#src/shared/primitives/result.ts';

export type OccupationArea = 'PARC' | 'DDI' | 'DCE' | 'EPV';
export type OccupationAreaError = 'invalid-occupation-area';

const VALUES: ReadonlySet<string> = new Set<OccupationArea>(['PARC', 'DDI', 'DCE', 'EPV']);

export const parse = (raw: string): Result<OccupationArea, OccupationAreaError> =>
  VALUES.has(raw) ? ok(raw as OccupationArea) : err('invalid-occupation-area');
