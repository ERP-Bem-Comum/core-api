import type { Result } from '#src/shared/primitives/result.ts';
import type { SupplierId } from '#src/modules/partners/domain/supplier/supplier-id.ts';
import type { Supplier } from '#src/modules/partners/domain/supplier/types.ts';

export type SupplierReadRecord = Readonly<{
  supplier: Supplier;
  createdAt: Date;
  updatedAt: Date;
}>;

export type SupplierReaderError = 'supplier-read-unavailable';

export type SupplierReader = Readonly<{
  getById: (id: SupplierId) => Promise<Result<SupplierReadRecord | null, SupplierReaderError>>;
  list: () => Promise<Result<readonly SupplierReadRecord[], SupplierReaderError>>;
}>;
