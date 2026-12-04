import { exhaustiveStringUnion } from '../../../../shared/primitives/exhaustive.ts';
import type { DocumentType, PaymentMethod } from './types.ts';
import type { RetentionType } from '../shared/retention.ts';

const ALLOWED_RETENTIONS: Readonly<Partial<Record<DocumentType, readonly RetentionType[]>>> = {
  'NFS-e': ['ISS', 'IRRF', 'INSS', 'CSRF'],
  RPA: ['ISS', 'IRRF', 'INSS', 'CSRF'],
};

export const allowedRetentionsFor = (type: DocumentType): readonly RetentionType[] =>
  ALLOWED_RETENTIONS[type] ?? [];

const SUGGESTED_PAYMENT: Readonly<Partial<Record<DocumentType, PaymentMethod>>> = {
  Boleto: 'Boleto',
  Imposto: 'GuiaRecolhimento',
};

export type DocumentTypeMetadata = Readonly<{
  type: DocumentType;
  allowedRetentions: readonly RetentionType[];
  accessKeyRequired: boolean;
  suggestedPaymentMethod: PaymentMethod | null;
}>;

export const metadataFor = (type: DocumentType): DocumentTypeMetadata => ({
  type,
  allowedRetentions: allowedRetentionsFor(type),
  accessKeyRequired: type === 'DANFE',
  suggestedPaymentMethod: SUGGESTED_PAYMENT[type] ?? null,
});

const ALL_TYPES = exhaustiveStringUnion<DocumentType>()([
  'NFS-e',
  'DANFE',
  'RPA',
  'Fatura',
  'Boleto',
  'Recibo',
  'Imposto',
]);

export const allMetadata = (): readonly DocumentTypeMetadata[] => ALL_TYPES.map(metadataFor);
