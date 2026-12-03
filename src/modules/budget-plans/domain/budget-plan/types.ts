import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { BudgetPlanId } from '../shared/budget-plan-id.ts';
import type { BudgetId } from '../shared/budget-id.ts';
import type { ProgramRef, PartnerStateRef, PartnerMunicipalityRef } from '../shared/refs.ts';
import type { BudgetPlanStatus } from './status.ts';
import type { PlanVersion } from './version.ts';

export type BudgetPartner = Readonly<
  { kind: 'state'; ref: PartnerStateRef } | { kind: 'municipality'; ref: PartnerMunicipalityRef }
>;

export type Budget = Readonly<{
  id: BudgetId;
  partner: BudgetPartner;
}>;

export type BudgetPlan = Readonly<{
  id: BudgetPlanId;
  year: number;
  programRef: ProgramRef;
  version: PlanVersion;
  status: BudgetPlanStatus;
  budgets: readonly Budget[];
  parentId: BudgetPlanId | null;
  scenarioName: string | null;
  createdAt: Date;
  updatedAt: Date;
  updatedByRef: UserRef | null;
}>;
