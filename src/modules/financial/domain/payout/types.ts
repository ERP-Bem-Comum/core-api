import type { PaymentMethod } from '../document/types.ts';

export type VanRoute = 'pix' | 'transfer' | 'billet' | 'tax-guide';

export type PayoutField =
  | 'pix-key'
  | 'payee-bank-code'
  | 'payee-agency'
  | 'payee-account-number'
  | 'payee-account-digit'
  | 'payee-document'
  | 'payment-detail';

export type PayoutGapReason = 'missing' | 'unmappable' | 'malformed' | 'check-digit-mismatch';

export type PayoutGap = Readonly<{ field: PayoutField; reason: PayoutGapReason }>;

export type PayeePixKey = Readonly<{ keyType: string; key: string }>;

export type PayeePaymentTarget = Readonly<{
  bank: string | null;
  agency: string | null;
  accountNumber: string | null;
  checkDigit: string | null;
  pixKey: PayeePixKey | null;
  document: string | null;
}>;

export type PayoutCandidate = Readonly<{
  paymentMethod: PaymentMethod;
  paymentDetail: string | null;
  payee: PayeePaymentTarget | null;
}>;

export type PayoutReadiness =
  | Readonly<{ status: 'ready'; route: VanRoute }>
  | Readonly<{ status: 'incomplete'; route: VanRoute; gaps: readonly PayoutGap[] }>
  | Readonly<{ status: 'no-issuer'; route: VanRoute }>
  | Readonly<{ status: 'out-of-van'; paymentMethod: PaymentMethod }>;
