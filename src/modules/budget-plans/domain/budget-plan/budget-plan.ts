import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { BudgetPlanId } from '../shared/budget-plan-id.ts';
import type { BudgetId } from '../shared/budget-id.ts';
import type { ProgramRef } from '../shared/refs.ts';
import type { BudgetPlan as BudgetPlanEntity, Budget, BudgetPartner } from './types.ts';
import type { BudgetPlanError } from './errors.ts';
import type { BudgetPlanEvent } from './events.ts';
import * as PlanVersion from './version.ts';
import { selectCurrentApprovedByFamily } from './current-approved.ts';

const YEAR_MIN = 2000;
const YEAR_MAX = 2100;

export type CreateBudgetPlanInput = Readonly<{
  id: BudgetPlanId;
  year: number;
  programRef: ProgramRef;
  now: Date;
  actor: UserRef;
}>;

export type AddBudgetInput = Readonly<{
  id: BudgetId;
  partner: BudgetPartner;
}>;

const samePartner = (a: BudgetPartner, b: BudgetPartner): boolean =>
  a.kind === b.kind && String(a.ref) === String(b.ref);

const create = (
  input: CreateBudgetPlanInput,
): Result<Readonly<{ plan: BudgetPlanEntity; event: BudgetPlanEvent }>, BudgetPlanError> => {
  if (!Number.isInteger(input.year) || input.year < YEAR_MIN || input.year > YEAR_MAX) {
    return err('budget-plan-invalid-year');
  }

  const plan: BudgetPlanEntity = {
    id: input.id,
    year: input.year,
    programRef: input.programRef,
    version: PlanVersion.initial(),
    status: 'RASCUNHO',
    budgets: [],
    parentId: null,
    scenarioName: null,
    createdAt: input.now,
    updatedAt: input.now,
    updatedByRef: input.actor,
  };
  return ok({
    plan,
    event: {
      type: 'BudgetPlanCreated',
      budgetPlanId: plan.id,
      year: plan.year,
      programRef: plan.programRef,
      occurredAt: input.now,
    },
  });
};

const addBudget = (
  plan: BudgetPlanEntity,
  input: AddBudgetInput,
  now: Date,
  actor: UserRef,
): Result<Readonly<{ plan: BudgetPlanEntity }>, BudgetPlanError> => {
  if (plan.budgets.some((b) => samePartner(b.partner, input.partner))) {
    return err('budget-plan-duplicate-partner');
  }
  const budget: Budget = { id: input.id, partner: input.partner };
  return ok({
    plan: { ...plan, budgets: [...plan.budgets, budget], updatedAt: now, updatedByRef: actor },
  });
};

const removeBudget = (
  plan: BudgetPlanEntity,
  budgetId: BudgetId,
  now: Date,
  actor: UserRef,
): Result<Readonly<{ plan: BudgetPlanEntity }>, BudgetPlanError> => {
  if (!plan.budgets.some((b) => String(b.id) === String(budgetId))) {
    return err('budget-not-found');
  }
  return ok({
    plan: {
      ...plan,
      budgets: plan.budgets.filter((b) => String(b.id) !== String(budgetId)),
      updatedAt: now,
      updatedByRef: actor,
    },
  });
};

const remove = (
  plan: BudgetPlanEntity,
  children: readonly BudgetPlanEntity[],
): Result<void, BudgetPlanError> => {
  if (plan.status === 'APROVADO') return err('budget-plan-already-approved');
  if (children.length > 0) return err('budget-plan-has-children');
  return ok(undefined);
};

const MAX_SCENERIES = 2;

const startCalibration = (
  parent: BudgetPlanEntity,
  children: readonly BudgetPlanEntity[],
  childId: BudgetPlanId,
  audit: Readonly<{ now: Date; actor: UserRef }>,
): Result<Readonly<{ plan: BudgetPlanEntity }>, BudgetPlanError> => {
  if (parent.status !== 'APROVADO') return err('budget-plan-not-approved');
  if (parent.scenarioName !== null) return err('budget-plan-is-scenario');
  if (children.some((c) => c.scenarioName === null && c.status === 'EM_CALIBRACAO')) {
    return err('budget-plan-calibration-open');
  }
  const nextMajor = Math.max(parent.version.major, ...children.map((c) => c.version.major)) + 1;
  return ok({
    plan: {
      ...parent,
      id: childId,
      status: 'EM_CALIBRACAO',
      version: { major: nextMajor, minor: 0 },
      budgets: [],
      parentId: parent.id,
      scenarioName: null,
      createdAt: audit.now,
      updatedAt: audit.now,
      updatedByRef: audit.actor,
    },
  });
};

const createScenery = (
  parent: BudgetPlanEntity,
  children: readonly BudgetPlanEntity[],
  spec: Readonly<{ id: BudgetPlanId; name: string }>,
  audit: Readonly<{ now: Date; actor: UserRef }>,
): Result<Readonly<{ plan: BudgetPlanEntity }>, BudgetPlanError> => {
  if (parent.status === 'APROVADO') return err('budget-plan-already-approved');
  if (parent.scenarioName !== null) return err('budget-plan-is-scenario');
  if (children.filter((c) => c.scenarioName !== null).length >= MAX_SCENERIES) {
    return err('budget-plan-scenery-limit');
  }
  const siblingMinors = children
    .filter((c) => c.version.major === parent.version.major)
    .map((c) => c.version.minor);
  const nextMinor = Math.max(parent.version.minor, ...siblingMinors) + 1;
  return ok({
    plan: {
      ...parent,
      id: spec.id,
      status: 'RASCUNHO',
      version: { major: parent.version.major, minor: nextMinor },
      budgets: [],
      parentId: parent.id,
      scenarioName: spec.name,
      createdAt: audit.now,
      updatedAt: audit.now,
      updatedByRef: audit.actor,
    },
  });
};

const approve = (
  plan: BudgetPlanEntity,
  now: Date,
  actor: UserRef,
): Result<Readonly<{ plan: BudgetPlanEntity }>, BudgetPlanError> => {
  if (plan.status === 'APROVADO') return err('budget-plan-already-approved');
  return ok({ plan: { ...plan, status: 'APROVADO', updatedAt: now, updatedByRef: actor } });
};

const checkImportYear = (year: number, importFromYear: number): Result<void, BudgetPlanError> =>
  year === importFromYear ? err('budget-plan-import-same-year') : ok(undefined);

const selectImportSource = (
  target: BudgetPlanEntity,
  sourceYear: number,
  candidates: readonly BudgetPlanEntity[],
): Result<BudgetPlanEntity, BudgetPlanError> => {
  const family = candidates.filter(
    (p) =>
      p.status === 'APROVADO' &&
      p.year === sourceYear &&
      String(p.programRef) === String(target.programRef),
  );
  const current = selectCurrentApprovedByFamily(family)[0];
  return current === undefined ? err('budget-plan-import-source-not-approved') : ok(current);
};

export const BudgetPlan = {
  create,
  addBudget,
  removeBudget,
  remove,
  startCalibration,
  createScenery,
  approve,
  checkImportYear,
  selectImportSource,
} as const;
