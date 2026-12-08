import type { Result } from '#src/shared/primitives/result.ts';

export type SupplierWithoutContract = Readonly<{
  supplierRef: string;
  name: string | null;
  totalCents: number;
  payableCount: number;
  budgetPlanRef: string | null;
}>;

export type SuppliersWithoutContractFilter = Readonly<{
  programRef?: string;
  budgetPlanRef?: string;
  costCenterRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
  dueFrom?: string;
  dueTo?: string;
}>;

export type SuppliersWithoutContractReadError = 'suppliers-without-contract-read-unavailable';

export type SuppliersWithoutContractReadPort = Readonly<{
  list: (
    filter: SuppliersWithoutContractFilter,
  ) => Promise<Result<readonly SupplierWithoutContract[], SuppliersWithoutContractReadError>>;
}>;
