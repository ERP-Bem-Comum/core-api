import { type Result, ok } from '#src/shared/primitives/result.ts';
import type {
  SupplierWithoutContractRow,
  SuppliersWithoutContractReader,
} from '../../../public-api/suppliers-without-contract-projection.ts';

export const createInMemorySuppliersWithoutContractReader = (
  seed: readonly SupplierWithoutContractRow[] = [],
): SuppliersWithoutContractReader => {
  const rows: readonly SupplierWithoutContractRow[] = [...seed];
  const sortedByTotalDesc = (): SupplierWithoutContractRow[] =>
    [...rows].sort((a, b) =>
      b.totalCents !== a.totalCents
        ? b.totalCents - a.totalCents
        : a.supplierRef.localeCompare(b.supplierRef),
    );
  return {
    list: async () => ok(rows.map((r) => ({ ...r, budgetPlanRef: null }))),
    listTop: async (
      limit: number,
    ): Promise<Result<readonly SupplierWithoutContractRow[], string>> =>
      ok(sortedByTotalDesc().slice(0, Math.max(0, limit))),
    close: async (): Promise<void> => undefined,
  };
};
