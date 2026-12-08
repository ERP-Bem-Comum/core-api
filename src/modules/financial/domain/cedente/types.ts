import type { CedenteAccountId } from './cedente-account-id.ts';

export type CedenteAccountStatus = 'Active' | 'Closed' | 'Deleted';

export type AccountType = 'corrente' | 'poupanca' | 'investimento' | 'cartao' | 'outro';

export const ACCOUNT_TYPES: readonly AccountType[] = [
  'corrente',
  'poupanca',
  'investimento',
  'cartao',
  'outro',
];

export type CedenteAccount = Readonly<{
  id: CedenteAccountId;
  bankCode: string;
  agency: string;
  agencyDigit?: string;
  accountNumber: string;
  accountDigit: string;
  convenio: string;
  document: string;
  status: CedenteAccountStatus;
  nextNsa: number;
  type?: AccountType;
  typeLabel?: string;
  nickname?: string;
  bankName?: string;
  openingBalanceCents?: number;
  openingBalanceDate?: string;
}>;

export type CreateInput = Readonly<{
  id: CedenteAccountId;
  bankCode: string;
  agency: string;
  agencyDigit?: string;
  accountNumber: string;
  accountDigit: string;
  convenio: string;
  document: string;
  status?: CedenteAccountStatus;
  nextNsa?: number;
  type?: AccountType;
  typeLabel?: string;
  nickname?: string;
  bankName?: string;
  openingBalanceCents?: number;
  openingBalanceDate?: string;
}>;

export type CedenteAccountError =
  | 'bank-code-required'
  | 'agency-required'
  | 'account-number-required'
  | 'document-required'
  | 'invalid-nsa'
  | 'invalid-account-type'
  | 'opening-balance-requires-date'
  | 'cedente-account-already-closed'
  | 'cedente-account-not-closed'
  | 'cedente-account-not-closed-for-delete'
  | 'cedente-account-already-deleted';
