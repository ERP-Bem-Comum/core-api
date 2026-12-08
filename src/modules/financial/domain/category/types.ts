import type { CategoryId } from './category-id.ts';
import type { CategoryGroup } from './category-group.ts';
import type { CostCenterId } from '../cost-center/cost-center-id.ts';

export type Category = Readonly<{
  id: CategoryId;
  name: string;
  group: CategoryGroup;
  active: boolean;
  parentId: CategoryId | null;
  costCenterId: CostCenterId | null;
}>;

export type CreateInput = Readonly<{
  id: CategoryId;
  name: string;
  group: string;
  active?: boolean;
  parentId?: CategoryId | null;
  costCenterId?: CostCenterId | null;
}>;

export type CategoryError = 'category-name-empty' | 'category-group-invalid';
