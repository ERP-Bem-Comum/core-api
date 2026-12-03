import { ok, err } from '#src/shared/primitives/result.ts';
import type { PayablesAnalysisReader } from '#src/modules/financial/public-api/index.ts';
import type { AnalysisReadPort, AnalysisReadError } from '../../application/ports/analysis-read.ts';

export const AnalysisReadFromFinancial = (
  listAggregation: PayablesAnalysisReader['list'],
): AnalysisReadPort => ({
  list: async (filter) => {
    const listed = await listAggregation(filter);
    if (!listed.ok) return err<AnalysisReadError>('analysis-read-unavailable');
    return ok(listed.value);
  },
});
