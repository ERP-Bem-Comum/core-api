import { ok, err } from '#src/shared/primitives/result.ts';
import type { RealizedByPlanReader as FinancialRealizedByPlanReader } from '#src/modules/financial/public-api/index.ts';
import type {
  RealizedByPlanReader,
  RealizedByPlanReadError,
} from '../../application/ports/realized-by-plan-reader.ts';

export const RealizedByPlanReadFromFinancial = (
  getByPlans: FinancialRealizedByPlanReader['getByPlans'],
): RealizedByPlanReader => ({
  getByPlans: async (refs) => {
    const read = await getByPlans(refs);
    if (!read.ok) return err<RealizedByPlanReadError>('realized-by-plan-read-unavailable');
    return ok(read.value);
  },
});
