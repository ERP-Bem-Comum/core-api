import { ok, err } from '#src/shared/primitives/result.ts';
import type { SuppliersWithoutContractReader } from '#src/modules/financial/public-api/index.ts';
import type {
  SuppliersWithoutContractReadPort,
  SuppliersWithoutContractReadError,
} from '../../application/ports/suppliers-without-contract-read.ts';

export const SuppliersWithoutContractReadFromFinancial = (
  listAggregation: SuppliersWithoutContractReader['list'],
): SuppliersWithoutContractReadPort => ({
  list: async (filter) => {
    const listed = await listAggregation(filter);
    if (!listed.ok) {
      return err<SuppliersWithoutContractReadError>('suppliers-without-contract-read-unavailable');
    }
    return ok(listed.value);
  },
});
