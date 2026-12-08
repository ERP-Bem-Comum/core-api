import { type Result, ok } from '#src/shared/primitives/result.ts';
import type {
  DashboardCostCenterRow,
  DashboardCostCentersReader,
  DashboardCostCentersWindows,
} from '../../../public-api/dashboard-cost-centers-projection.ts';

export const createInMemoryDashboardCostCentersReader = (
  seed: readonly DashboardCostCenterRow[] = [],
): DashboardCostCentersReader => {
  const rows: readonly DashboardCostCenterRow[] = [...seed];
  return {
    list: async (
      _windows: DashboardCostCentersWindows,
    ): Promise<Result<readonly DashboardCostCenterRow[], string>> => ok(rows),
    close: async (): Promise<void> => undefined,
  };
};
