import { type Result, ok, err } from '#src/shared/primitives/result.ts';

export type GenderIdentity =
  | 'PREFIRO_NAO_RESPONDER'
  | 'HOMEM_CIS'
  | 'HOMEM_TRANS'
  | 'MULHER_CIS'
  | 'MULHER_TRANS'
  | 'TRAVESTI'
  | 'NAO_BINARIO'
  | 'QUEER'
  | 'OUTRO';
export type GenderIdentityError = 'invalid-gender-identity';

const VALUES: ReadonlySet<string> = new Set<GenderIdentity>([
  'PREFIRO_NAO_RESPONDER',
  'HOMEM_CIS',
  'HOMEM_TRANS',
  'MULHER_CIS',
  'MULHER_TRANS',
  'TRAVESTI',
  'NAO_BINARIO',
  'QUEER',
  'OUTRO',
]);

export const parse = (raw: string): Result<GenderIdentity, GenderIdentityError> =>
  VALUES.has(raw) ? ok(raw as GenderIdentity) : err('invalid-gender-identity');
