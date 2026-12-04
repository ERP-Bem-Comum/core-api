import type { Result } from '#src/shared/primitives/result.ts';
import type { ServiceCategory } from '#src/modules/partners/domain/supplier/service-category.ts';

export type SupplierBatchView = Readonly<{
  ref: string;
  name: string;
  taxId: string;
  serviceCategory: ServiceCategory;
}>;

export type SupplierBatchResult = Readonly<{
  items: readonly SupplierBatchView[];
  missing: readonly string[];
}>;

export type SuppliersBatchReadError = 'suppliers-batch-read-unavailable';

export type SuppliersBatchReadPort = Readonly<{
  getSuppliersView: (
    refs: readonly string[],
  ) => Promise<Result<SupplierBatchResult, SuppliersBatchReadError>>;
}>;
