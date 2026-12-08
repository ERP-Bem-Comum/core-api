import { ok, err } from '#src/shared/primitives/result.ts';
import type { CashflowReader } from '#src/modules/financial/public-api/index.ts';
import type { CashflowReadPort, CashflowReadError } from '../../application/ports/cashflow-read.ts';

export const CashflowReadFromFinancial = (
  listAggregation: CashflowReader['list'],
  listChartAggregation: CashflowReader['listChart'],
): CashflowReadPort => ({
  list: async (filter) => {
    const listed = await listAggregation(filter);
    if (!listed.ok) return err<CashflowReadError>('cashflow-read-unavailable');
    return ok(listed.value);
  },
  listChart: async (filter) => {
    const listed = await listChartAggregation(filter);
    if (!listed.ok) return err<CashflowReadError>('cashflow-read-unavailable');
    return ok(listed.value);
  },
});
