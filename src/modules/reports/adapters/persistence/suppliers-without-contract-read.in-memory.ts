import { ok } from '#src/shared/primitives/result.ts';
import type {
  SuppliersWithoutContractReadPort,
  SupplierWithoutContract,
} from '../../application/ports/suppliers-without-contract-read.ts';

export const InMemorySuppliersWithoutContractRead = (
  seed: readonly SupplierWithoutContract[] = [],
): SuppliersWithoutContractReadPort => ({
  list: async (_filter) => ok(seed),
});
