import { ok, err } from '#src/shared/primitives/result.ts';
import type { PlannedAmountsReadPort } from '#src/modules/budget-plans/public-api/read.ts';
import type { RealizedProvisionedReader } from '#src/modules/financial/public-api/index.ts';
import type { RealizedReadPort, RealizedFilter } from '../../application/ports/realized-read.ts';
import { stitchRealizedReport } from './realized-read.stitch.ts';

export const RealizedReadFromSources = (
  listPlanned: PlannedAmountsReadPort['listPlannedAmounts'],
  listFinancial: RealizedProvisionedReader['list'],
): RealizedReadPort => ({
  list: async (filter: RealizedFilter) => {
    const plannedR = await listPlanned({
      year: filter.year,
      ...(filter.programRef !== undefined ? { programRef: filter.programRef } : {}),
      ...(filter.budgetPlanId !== undefined ? { budgetPlanId: filter.budgetPlanId } : {}),
      ...(filter.partnerStateRef !== undefined ? { partnerStateRef: filter.partnerStateRef } : {}),
      ...(filter.partnerMunicipalityRef !== undefined
        ? { partnerMunicipalityRef: filter.partnerMunicipalityRef }
        : {}),
    });
    if (!plannedR.ok) return err('realized-read-unavailable');

    const financialR = await listFinancial({
      year: filter.year,
      ...(filter.budgetPlanId !== undefined ? { budgetPlanRef: filter.budgetPlanId } : {}),
    });
    if (!financialR.ok) return err('realized-read-unavailable');

    return ok(stitchRealizedReport(plannedR.value, financialR.value));
  },
});
