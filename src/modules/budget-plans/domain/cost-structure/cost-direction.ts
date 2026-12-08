import { type Result, ok, err } from '../../../../shared/primitives/result.ts';

export type CostDirection = 'A PAGAR' | 'A RECEBER';
export type CostDirectionError = 'cost-direction-invalid';

const VALUES: readonly CostDirection[] = ['A PAGAR', 'A RECEBER'] as const;

export const values = (): readonly CostDirection[] => VALUES;

export const isCostDirection = (raw: string): raw is CostDirection =>
  (VALUES as readonly string[]).includes(raw);

export const parse = (raw: string): Result<CostDirection, CostDirectionError> =>
  isCostDirection(raw) ? ok(raw) : err('cost-direction-invalid');
