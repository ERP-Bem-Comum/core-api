import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ok, err } from '#src/shared/primitives/result.ts';
import { isOk } from '#src/shared/index.ts';
import * as UserRef from '#src/shared/kernel/user-ref.ts';
import * as BudgetId from '#src/modules/budget-plans/domain/shared/budget-id.ts';
import {
  PartnerStateRef,
  PartnerMunicipalityRef,
} from '#src/modules/budget-plans/domain/shared/refs.ts';
import { BudgetPlan } from '#src/modules/budget-plans/domain/budget-plan/budget-plan.ts';
import { getBudgetPlanInsights } from '#src/modules/budget-plans/application/use-cases/get-budget-plan-insights.ts';
import {
  makeDeps,
  createPlanOrFail,
  NOW,
  PROGRAM_ETI_REF,
  ACTOR_REF,
  STATE_CE_REF,
  MUN_FORTALEZA_REF,
} from './_support.ts';

const ACTOR = (() => {
  const r = UserRef.rehydrate(ACTOR_REF);
  assert.ok(isOk(r));
  return r.value;
})();

const fakeRealizedReader = (byRef: Readonly<Record<string, number>>) => ({
  getByPlans: (_refs: readonly string[]) =>
    Promise.resolve(ok(new Map<string, number>(Object.entries(byRef)))),
});

describe('getBudgetPlanInsights — Realizado + networksCount (#416)', () => {
  it('CA1/CA3/CA4: realizedInCents em current e previousYears; networksCount = budgets; Planejado inalterado', async () => {
    const deps = makeDeps();

    const current = await createPlanOrFail(deps, { year: 2026, programRef: PROGRAM_ETI_REF });
    const stateRef = PartnerStateRef.rehydrate(STATE_CE_REF);
    assert.ok(isOk(stateRef));
    const munRef = PartnerMunicipalityRef.rehydrate(MUN_FORTALEZA_REF);
    assert.ok(isOk(munRef));
    const b1 = BudgetPlan.addBudget(
      current,
      {
        id: BudgetId.generate(),
        partner: { kind: 'state', ref: stateRef.value },
      },
      NOW,
      ACTOR,
    );
    assert.ok(isOk(b1));
    const b2 = BudgetPlan.addBudget(
      b1.value.plan,
      {
        id: BudgetId.generate(),
        partner: { kind: 'municipality', ref: munRef.value },
      },
      NOW,
      ACTOR,
    );
    assert.ok(isOk(b2));
    assert.ok(isOk(await deps.planRepo.save(b2.value.plan, [])));

    const prev2025 = await createPlanOrFail(deps, { year: 2025, programRef: PROGRAM_ETI_REF });
    const prev2024 = await createPlanOrFail(deps, { year: 2024, programRef: PROGRAM_ETI_REF });

    const realizedReader = fakeRealizedReader({
      [String(current.id)]: 60_000,
      [String(prev2025.id)]: 40_000,
    });

    const r = await getBudgetPlanInsights({
      planRepo: deps.planRepo,
      budgetResultRepo: deps.budgetResultRepo,
      realizedReader,
    })(String(current.id));
    assert.ok(isOk(r), JSON.stringify(r));

    assert.equal(r.value.networksCount, 2);

    assert.equal(r.value.current.year, 2026);
    assert.equal(r.value.current.totalInCents, 0);
    assert.equal(r.value.current.realizedInCents, 60_000);

    assert.equal(r.value.previousYears.length, 2);
    const y2025 = r.value.previousYears.find((y) => y.year === 2025);
    const y2024 = r.value.previousYears.find((y) => y.year === 2024);
    assert.ok(y2025 && y2024);
    assert.equal(y2025.realizedInCents, 40_000);
    assert.equal(y2024.realizedInCents, 0, 'ref sem conciliação → 0');
    assert.equal(prev2024.year, 2024);
  });

  it('CA1: plano sem conciliados → realizedInCents 0; sem Redes → networksCount 0', async () => {
    const deps = makeDeps();
    const plan = await createPlanOrFail(deps, { year: 2026, programRef: PROGRAM_ETI_REF });

    const realizedReader = fakeRealizedReader({});

    const r = await getBudgetPlanInsights({
      planRepo: deps.planRepo,
      budgetResultRepo: deps.budgetResultRepo,
      realizedReader,
    })(String(plan.id));
    assert.ok(isOk(r), JSON.stringify(r));
    assert.equal(r.value.networksCount, 0, 'plano sem Redes → 0');
    assert.equal(r.value.current.realizedInCents, 0);
  });

  it('fail-closed: reader do financial indisponível → propaga erro (não serve Realizado parcial)', async () => {
    const deps = makeDeps();
    const plan = await createPlanOrFail(deps, { year: 2026, programRef: PROGRAM_ETI_REF });

    const realizedReader = {
      getByPlans: (_refs: readonly string[]) =>
        Promise.resolve(err('realized-by-plan-read-unavailable' as const)),
    };

    const r = await getBudgetPlanInsights({
      planRepo: deps.planRepo,
      budgetResultRepo: deps.budgetResultRepo,
      realizedReader,
    })(String(plan.id));
    assert.equal(isOk(r), false, 'não pode devolver ok com Realizado zerado');
    if (isOk(r)) return;
    assert.equal(r.error, 'realized-by-plan-read-unavailable');
  });
});
