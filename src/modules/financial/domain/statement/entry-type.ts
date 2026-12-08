import { type Result, ok, err } from '../../../../shared/primitives/result.ts';

export type EntryType =
  | 'PIX'
  | 'TED'
  | 'DOC'
  | 'Fee'
  | 'Boleto'
  | 'DARF'
  | 'Investment'
  | 'Redemption'
  | 'Transfer'
  | 'Other';

export type EntryTypeError = 'invalid-entry-type';

export const VALUES: readonly EntryType[] = [
  'PIX',
  'TED',
  'DOC',
  'Fee',
  'Boleto',
  'DARF',
  'Investment',
  'Redemption',
  'Transfer',
  'Other',
];

const VALUE_SET: ReadonlySet<string> = new Set<string>(VALUES);

const SYNONYMS: Readonly<Record<string, EntryType>> = {
  PIX: 'PIX',
  TED: 'TED',
  DOC: 'DOC',
  FEE: 'Fee',
  SRVCHG: 'Fee',
  TARIFA: 'Fee',
  BOLETO: 'Boleto',
  DARF: 'DARF',
  XFER: 'Transfer',
  TRANSFER: 'Transfer',
  TRANSFERENCIA: 'Transfer',
  INVEST: 'Investment',
  INVESTMENT: 'Investment',
  APLICACAO: 'Investment',
  RESGATE: 'Redemption',
  REDEMPTION: 'Redemption',
};

export const normalize = (raw: string): EntryType => {
  const key = raw.trim().toUpperCase();
  if (key.length === 0) return 'Other';
  return SYNONYMS[key] ?? 'Other';
};

export const rehydrate = (raw: string): Result<EntryType, EntryTypeError> =>
  VALUE_SET.has(raw) ? ok(raw as EntryType) : err('invalid-entry-type');
