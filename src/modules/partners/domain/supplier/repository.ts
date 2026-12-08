import type { Result } from '#src/shared/primitives/result.ts';
import type { SupplierId } from './supplier-id.ts';
import type { Supplier } from './types.ts';
import type { SupplierDocument } from './supplier-document.ts';
import type { SupplierEvent } from './events.ts';

export type SupplierRepositoryError = 'supplier-repo-unavailable' | 'supplier-document-duplicate';

export type SupplierRepository = Readonly<{
  findById: (id: SupplierId) => Promise<Result<Supplier | null, SupplierRepositoryError>>;
  findByDocument: (
    document: SupplierDocument,
  ) => Promise<Result<Supplier | null, SupplierRepositoryError>>;
  list: () => Promise<Result<readonly Supplier[], SupplierRepositoryError>>;
  save: (
    supplier: Supplier,
    events: readonly SupplierEvent[],
  ) => Promise<Result<void, SupplierRepositoryError>>;
}>;
