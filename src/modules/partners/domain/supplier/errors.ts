import type { PaymentTargetError } from '../shared/payment-target.ts';
import type { SupplierDocumentError } from './supplier-document.ts';

export type SupplierError =
  | 'supplier-name-required'
  | 'supplier-email-required'
  | 'supplier-email-invalid'
  | 'supplier-corporate-name-required'
  | 'supplier-fantasy-name-required'
  | 'supplier-corporate-name-not-allowed-for-pf'
  | 'supplier-fantasy-name-not-allowed-for-pf'
  | SupplierDocumentError
  | 'invalid-service-category'
  | 'invalid-service-rating'
  | 'supplier-payment-target-required'
  | PaymentTargetError
  | 'supplier-already-inactive'
  | 'supplier-already-active'
  | 'supplier-inactive-requires-deactivated-at';
