import type { Result } from '../../../../shared/primitives/result.ts';
import type { CostCenter } from '../../domain/cost-center/cost-center.ts';

export type CostCenterReadError = 'cost-center-read-unavailable';

export type CostCenterReadPort = Readonly<{
  list: () => Promise<Result<readonly CostCenter[], CostCenterReadError>>;
}>;
