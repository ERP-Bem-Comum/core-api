import { type Result, ok, err } from '../../../../shared/primitives/result.ts';

export type LaunchType = 'IPCA' | 'CAED' | 'DESPESAS_PESSOAIS' | 'DESPESAS_LOGISTICAS';
export type LaunchTypeError = 'launch-type-invalid';

const VALUES: readonly LaunchType[] = [
  'IPCA',
  'CAED',
  'DESPESAS_PESSOAIS',
  'DESPESAS_LOGISTICAS',
] as const;

export const values = (): readonly LaunchType[] => VALUES;

export const isLaunchType = (raw: string): raw is LaunchType =>
  (VALUES as readonly string[]).includes(raw);

export const parse = (raw: string): Result<LaunchType, LaunchTypeError> =>
  isLaunchType(raw) ? ok(raw) : err('launch-type-invalid');
