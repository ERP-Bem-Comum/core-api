import type { CostCenterId } from './cost-center-id.ts';

export type CostCenter = Readonly<{
  id: CostCenterId;
  code: string;
  name: string;
  active: boolean;
}>;

export type CreateInput = Readonly<{
  id: CostCenterId;
  code: string;
  name: string;
  active?: boolean;
}>;

export type CostCenterError = 'cost-center-code-empty' | 'cost-center-name-empty';
