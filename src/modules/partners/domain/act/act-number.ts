import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type { Brand } from '#src/shared/primitives/brand.ts';

export type ActNumber = Brand<string, 'ActNumber'>;
export type ActNumberError = 'act-number-required';

export const parse = (raw: string): Result<ActNumber, ActNumberError> => {
  const trimmed = raw.trim();
  return trimmed.length === 0 ? err('act-number-required') : ok(trimmed as ActNumber);
};
