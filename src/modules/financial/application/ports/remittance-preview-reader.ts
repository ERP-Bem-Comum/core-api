import type { Result } from '../../../../shared/primitives/result.ts';
import type { DocumentStatus, PaymentMethod } from '../../domain/document/types.ts';
import type { PayeePaymentTarget } from '../../domain/payout/types.ts';

export type RemittancePreviewRow = Readonly<{
  payableId: string;
  documentId: string;
  status: DocumentStatus;
  paymentMethod: PaymentMethod | null;
  paymentDetail: string | null;
  valueCents: number;
  payee: PayeePaymentTarget | null;
}>;

export type RemittancePreviewReaderError = 'remittance-preview-reader-unavailable';

export type RemittancePreviewReader = Readonly<{
  loadPreviewRows: (
    payableIds: readonly string[],
  ) => Promise<Result<readonly RemittancePreviewRow[], RemittancePreviewReaderError>>;
}>;
