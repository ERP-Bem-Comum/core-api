import { ok, err, type Result } from '#src/shared/index.ts';

import type { PayablePixKeyType } from '../../domain/payout/pix-key.ts';

export type PixInitiationError = 'remittance-pix-key-type-unsupported';

const INITIATION_BY_PAYABLE_KEY_TYPE: Record<PayablePixKeyType, string> = {
  phone: '01',
  email: '02',
  cpf: '03',
  cnpj: '03',
  'random-key': '04',
};

const INITIATION_BY_KEY_TYPE: ReadonlyMap<string, string> = new Map(
  Object.entries(INITIATION_BY_PAYABLE_KEY_TYPE),
);

export const pixInitiationFor = (keyType: string): Result<string, PixInitiationError> => {
  const initiation = INITIATION_BY_KEY_TYPE.get(keyType);

  return initiation === undefined ? err('remittance-pix-key-type-unsupported') : ok(initiation);
};
