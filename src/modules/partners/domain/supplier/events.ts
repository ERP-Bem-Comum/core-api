import type { SupplierId } from './supplier-id.ts';
import type { SupplierDocument } from './supplier-document.ts';

export type SupplierEvent = Readonly<
  | {
      type: 'SupplierRegistered';
      supplierId: SupplierId;
      document: SupplierDocument;
      occurredAt: Date;
    }
  | { type: 'SupplierDeactivated'; supplierId: SupplierId; occurredAt: Date }
  | { type: 'SupplierReactivated'; supplierId: SupplierId; occurredAt: Date }
  | { type: 'SupplierEdited'; supplierId: SupplierId; occurredAt: Date }
>;
