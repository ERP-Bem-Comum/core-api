import type { Result } from '../../../../shared/primitives/result.ts';
import type { RemittancePaymentInput } from './cnab-remittance-translator.ts';

export type RemittancePaymentData = Readonly<{ payableId: string; documentId: string }> &
  RemittancePaymentInput;

export type RemittancePaymentReaderError =
  | 'remittance-payment-reader-unavailable'
  | 'remittance-payment-incomplete'
  | 'document-not-approved';

export type RemittancePaymentReader = Readonly<{
  loadPayments: (
    payableIds: readonly string[],
  ) => Promise<Result<readonly RemittancePaymentData[], RemittancePaymentReaderError>>;
}>;
