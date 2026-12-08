import type { Result } from '#src/shared/primitives/result.ts';
import type { SupplierView } from '#src/modules/financial/domain/supplier-view/types.ts';

/** SupplierViewStore — driven port do read-model de fornecedor. */
export type SupplierViewStore = Readonly<{
  upsert: (view: SupplierView) => Promise<Result<void, SupplierViewStoreError>>;
  get: (supplierRef: string) => Promise<Result<SupplierView | null, SupplierViewStoreError>>;
}>;

export type SupplierViewStoreError = 'supplier-view-store-unavailable';
