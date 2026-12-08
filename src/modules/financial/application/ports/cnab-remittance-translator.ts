import type { Result } from '../../../../shared/primitives/result.ts';

export type RemittancePayeeIdentity = Readonly<{
  name: string;
  documentType: '1' | '2';
  document: string;
}>;

export type RemittancePayeeData = RemittancePayeeIdentity &
  Readonly<{
    bankCode: string;
    agency: string;
    agencyDigit: string;
    accountNumber: string;
    accountDigit: string;
  }>;

export type RemittanceCedenteData = Readonly<{
  bankCode: string;
  documentType: '1' | '2';
  document: string;
  convenio: string;
  agency: string;
  agencyDigit: string;
  accountNumber: string;
  accountDigit: string;
  accountAgencyDigit: string;
  companyName: string;
  bankName: string;
}>;

export type RemittanceTransferPayment = Readonly<{
  route: 'transfer';
  payee: RemittancePayeeData;
  valueCents: number;
  paymentDate: Date;
}>;

export type RemittanceBilletPayment = Readonly<{
  route: 'billet';
  barcode: string;
  beneficiaryName: string;
  beneficiaryDocumentType: '1' | '2';
  beneficiaryDocument: string;
  dueDate: Date;
  valueCents: number;
  paymentDate: Date;
  titleValueCents?: number;
  discountCents?: number;
  surchargeCents?: number;
}>;

export type RemittancePixPayment = Readonly<{
  route: 'pix';
  payee: RemittancePayeeIdentity;
  pixKey: string;
  pixKeyType: string;
  valueCents: number;
  paymentDate: Date;
}>;

export type RemittanceUnsupportedPayment = Readonly<{
  route: 'tax-guide';
  valueCents: number;
  paymentDate: Date;
}>;

export type RemittancePaymentInput =
  | RemittanceTransferPayment
  | RemittanceBilletPayment
  | RemittancePixPayment
  | RemittanceUnsupportedPayment;

export type TranslateRemittanceInput = Readonly<{
  cedente: RemittanceCedenteData;
  nsa: number;
  generatedAt: Date;
  payments: readonly RemittancePaymentInput[];
}>;

export type TranslatedRemittance = Readonly<{
  fileName: string;
  content: string;
  totalCents: number;
  lineCount: number;
  batchCount: number;
  yourNumbers: readonly string[];
}>;

export type CnabTranslateError =
  | 'cnab-file-name-failed'
  | 'cnab-translation-failed'
  | 'cnab-malformed-file'
  | 'cnab-convenio-missing'
  | 'cnab-convenio-overflow'
  | 'cnab-launch-form-unsupported'
  | 'cnab-billet-party-unidentified'
  | 'cnab-pix-key-unrepresentable'
  | 'cnab-pix-key-type-unsupported'
  | 'cnab-pix-requires-exclusive-file'
  | 'cnab-inscription-alphanumeric-unsupported';

export type PlanRemittanceFilesInput = Readonly<{
  cedenteBankCode: string;
  payments: readonly RemittancePaymentInput[];
}>;

export type RemittanceFilePlan = Readonly<{
  paymentIndices: readonly number[];
}>;

export type CnabRemittanceTranslator = Readonly<{
  planFiles: (
    input: PlanRemittanceFilesInput,
  ) => Result<readonly RemittanceFilePlan[], CnabTranslateError>;

  translate: (input: TranslateRemittanceInput) => Result<TranslatedRemittance, CnabTranslateError>;
}>;
