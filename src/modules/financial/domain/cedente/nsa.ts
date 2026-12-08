import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type Nsa = Brand<number, 'Nsa'>;
export type NsaError = 'nsa-out-of-range';

export const MIN = 1;
export const MAX = 999_999;

const inRange = (raw: number): boolean => Number.isInteger(raw) && raw >= MIN && raw <= MAX;

export const rehydrate = (raw: number): Result<Nsa, NsaError> =>
  inRange(raw) ? ok(raw as Nsa) : err('nsa-out-of-range');
