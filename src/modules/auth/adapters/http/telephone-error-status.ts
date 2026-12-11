import type { TelephoneError } from '#src/shared/kernel/telephone.ts';

/** Status HTTP de cada erro do `Telephone`: todo telefone recusado responde 422 com o próprio código. */
export const TELEPHONE_ERROR_STATUS = {
  'telephone-invalid-character': 422,
  'telephone-empty': 422,
  'telephone-unsupported-country-code': 422,
  'telephone-invalid-length': 422,
  'telephone-unknown-area-code': 422,
  'telephone-invalid-mobile': 422,
  'telephone-invalid-landline': 422,
} as const satisfies Record<TelephoneError, 422>;
