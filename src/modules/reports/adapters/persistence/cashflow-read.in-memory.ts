import { ok } from '#src/shared/primitives/result.ts';
import type {
  CashflowReadPort,
  CashflowRow,
  CashflowChartRow,
} from '../../application/ports/cashflow-read.ts';

export const InMemoryCashflowRead = (
  seed: readonly CashflowRow[] = [],
  chartSeed: readonly CashflowChartRow[] = [],
): CashflowReadPort => ({
  list: async () => ok(seed),
  listChart: async () => ok(chartSeed),
});
