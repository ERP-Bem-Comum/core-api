import type { TelephoneError } from '#src/shared/kernel/telephone.ts';

/** Um telefone recusado por guarda do `Telephone`, indexado pelo código que o `parse` devolve. */
export const INVALID_TELEPHONE_BY_ERROR = {
  'telephone-invalid-character': '85abc99999888',
  'telephone-empty': '( )',
  'telephone-unsupported-country-code': '+44 20 7946 0958',
  'telephone-invalid-length': '123456',
  'telephone-unknown-area-code': '1099713350',
  'telephone-invalid-mobile': '15697133502',
  'telephone-invalid-landline': '1593334444',
} as const satisfies Record<TelephoneError, string>;

/** Os pares `[telefone, código]` de {@link INVALID_TELEPHONE_BY_ERROR}, para iterar em teste. */
export const INVALID_TELEPHONES = (
  Object.keys(INVALID_TELEPHONE_BY_ERROR) as readonly TelephoneError[]
).map((code) => [INVALID_TELEPHONE_BY_ERROR[code], code] as const);
