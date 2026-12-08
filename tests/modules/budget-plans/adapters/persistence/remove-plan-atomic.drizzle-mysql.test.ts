import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import { isNotNull, eq } from 'drizzle-orm';

import { isOk } from '#src/shared/index.ts';
import * as Money from '#src/shared/kernel/money.ts';
import * as UserRef from '#src/shared/kernel/user-ref.ts';
import * as BudgetId from '#src/modules/budget-plans/domain/shared/budget-id.ts';
import * as ExerciseMonth from '#src/modules/budget-plans/domain/shared/exercise-month.ts';
import * as SubcategoryId from '#src/modules/budget-plans/domain/cost-structure/subcategory-id.ts';
import * as BudgetResultId from '#src/modules/budget-plans/domain/budget-result/budget-result-id.ts';
import * as BudgetPlanId from '#src/modules/budget-plans/domain/shared/budget-plan-id.ts';
import { ProgramRef, PartnerStateRef } from '#src/modules/budget-plans/domain/shared/refs.ts';
import { BudgetPlan } from '#src/modules/budget-plans/domain/budget-plan/budget-plan.ts';
import * as BudgetResult from '#src/modules/budget-plans/domain/budget-result/budget-result.ts';
import { openBudgetPlansMysql } from '#src/modules/budget-plans/adapters/persistence/drivers/mysql-driver.ts';
import type { BudgetPlansMysqlHandle } from '#src/modules/budget-plans/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleBudgetPlanRepository } from '#src/modules/budget-plans/adapters/persistence/repos/budget-plan-repository.drizzle.ts';
import { createDrizzleBudgetResultRepository } from '#src/modules/budget-plans/adapters/persistence/repos/budget-result-repository.drizzle.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const VALID_CONN = process.env['BUDGET_PLANS_DATABASE_URL'] ?? mysqlTestConnectionString();

const integrationEnabled = (): boolean => process.env['MYSQL_INTEGRATION'] === '1';

const NOW = new Date('2026-07-15T12:00:00.000Z');
const ACTOR = (() => {
  const r = UserRef.rehydrate('00000000-0000-4000-8000-000000000001');
  if (!r.ok) throw new Error('setup: actor');
  return r.value;
})();
const FIXTURE_MONTH = (() => {
  const m = ExerciseMonth.parse(1);
  if (!m.ok) throw new Error('fixture inválida: mês');
  return m.value;
})();

describe('remove plan atomic — shape', () => {
  it('createDrizzleBudgetPlanRepository é função', () => {
    assert.equal(typeof createDrizzleBudgetPlanRepository, 'function');
  });
});

if (integrationEnabled()) {
  let handle: BudgetPlansMysqlHandle | null = null;

  before(async () => {
    const r = await openBudgetPlansMysql({ connectionString: VALID_CONN, applyMigrations: true });
    if (!r.ok) throw new Error(`fixture: openBudgetPlansMysql falhou — ${r.error}`);
    handle = r.value;
  });

  after(async () => {
    if (handle !== null) {
      await handle.close();
      handle = null;
    }
  });

  const truncate = async (h: BudgetPlansMysqlHandle): Promise<void> => {
    await h.db.delete(h.schema.bgpOutbox);
    await h.db.delete(h.schema.budgetResults);
    await h.db.delete(h.schema.budgets);
    await h.db.delete(h.schema.subcategories);
    await h.db.delete(h.schema.categories);
    await h.db.delete(h.schema.costCenters);
    await h.db.delete(h.schema.budgetPlans).where(isNotNull(h.schema.budgetPlans.parentId));
    await h.db.delete(h.schema.budgetPlans);
  };

  const seed = async (h: BudgetPlansMysqlHandle, year = 2026) => {
    const planRepo = createDrizzleBudgetPlanRepository(h);
    const resultRepo = createDrizzleBudgetResultRepository(h);

    const planId = BudgetPlanId.generate();
    const programRef = ProgramRef.rehydrate('33333333-3333-4333-8333-333333333333');
    assert.ok(isOk(programRef));
    const created = BudgetPlan.create({
      id: planId,
      year,
      programRef: programRef.value,
      now: NOW,
      actor: ACTOR,
    });
    assert.ok(isOk(created));

    const stateRef = PartnerStateRef.rehydrate('CE');
    assert.ok(isOk(stateRef));
    const money = Money.fromCents(500000);
    assert.ok(isOk(money));
    const budgetId = BudgetId.generate();
    const withBudget = BudgetPlan.addBudget(
      created.value.plan,
      { id: budgetId, partner: { kind: 'state', ref: stateRef.value } },
      NOW,
      ACTOR,
    );
    assert.ok(isOk(withBudget));
    assert.ok(isOk(await planRepo.create(withBudget.value.plan, [])));

    const resultR = BudgetResult.create({
      id: BudgetResultId.generate(),
      budgetId,
      subcategoryId: SubcategoryId.generate(),
      month: FIXTURE_MONTH,
      input: { kind: 'IPCA', baseValueInCents: 100000, ipca: 4.5 },
      subcategoryLaunchType: 'IPCA',
    });
    assert.ok(isOk(resultR));
    assert.ok(isOk(await resultRepo.save(resultR.value)));

    return { planRepo, resultRepo, planId, budgetId, plan: withBudget.value.plan };
  };

  const countResults = async (h: BudgetPlansMysqlHandle, budgetId: string): Promise<number> => {
    const rows = await h.db
      .select({ id: h.schema.budgetResults.id })
      .from(h.schema.budgetResults)
      .where(eq(h.schema.budgetResults.budgetId, budgetId));
    return rows.length;
  };

  const countBudgets = async (h: BudgetPlansMysqlHandle, planId: string): Promise<number> => {
    const rows = await h.db
      .select({ id: h.schema.budgets.id })
      .from(h.schema.budgets)
      .where(eq(h.schema.budgets.budgetPlanId, planId));
    return rows.length;
  };

  describe('#453 remove plan atômico (Drizzle + MySQL)', () => {
    it('CA1/CA2: plano some — e leva orçamentos E resultados junto', async () => {
      assert.ok(handle !== null);
      await truncate(handle);
      const { planRepo, planId, budgetId, plan } = await seed(handle);

      assert.equal(
        await countResults(handle, String(budgetId)),
        1,
        'pré-condição: resultado existe',
      );

      const r = await planRepo.remove(plan.id);
      assert.ok(isOk(r), `esperado ok — ${JSON.stringify(r)}`);

      const found = await planRepo.findById(planId);
      assert.ok(isOk(found));
      assert.equal(found.value, null, 'plano apagado');

      assert.equal(await countBudgets(handle, String(planId)), 0, 'orçamentos apagados (cascade)');

      assert.equal(
        await countResults(handle, String(budgetId)),
        0,
        'resultados apagados — bgp_budget_results não tem FK, some só se o repo apagar',
      );
    });

    it('CA2 rollback: o DELETE do plano falha → os results apagados VOLTAM (nada parcial)', async () => {
      assert.ok(handle !== null);
      await truncate(handle);
      const { planRepo, planId, budgetId, plan } = await seed(handle);

      const childId = BudgetPlanId.generate();
      const programRef = ProgramRef.rehydrate('33333333-3333-4333-8333-333333333333');
      assert.ok(isOk(programRef));
      const child = BudgetPlan.createScenery(
        plan,
        [],
        { id: childId, name: 'Cenário' },
        {
          now: NOW,
          actor: ACTOR,
        },
      );
      assert.ok(isOk(child));
      assert.ok(isOk(await planRepo.create(child.value.plan, [])));

      assert.equal(await countResults(handle, String(budgetId)), 1, 'pré-condição: result existe');

      const r = await planRepo.remove(planId);
      assert.ok(!r.ok, 'o banco tem que recusar');
      assert.equal(r.error, 'budget-plan-has-children');

      assert.equal(
        await countResults(handle, String(budgetId)),
        1,
        'rollback devolveu os results — sem tx, o plano continuaria e os lançamentos teriam sumido',
      );
      const found = await planRepo.findById(planId);
      assert.ok(isOk(found));
      assert.ok(found.value !== null, 'o plano continua de pé');
    });

    it('CA2: apagar um plano NÃO apaga dado de outro plano', async () => {
      assert.ok(handle !== null);
      await truncate(handle);
      const vitima = await seed(handle, 2026);
      const sobrevivente = await seed(handle, 2027);

      assert.ok(isOk(await vitima.planRepo.remove(vitima.plan.id)));

      const found = await sobrevivente.planRepo.findById(sobrevivente.planId);
      assert.ok(isOk(found));
      assert.ok(found.value !== null, 'o outro plano continua de pé');
      assert.equal(await countBudgets(handle, String(sobrevivente.planId)), 1);
      assert.equal(
        await countResults(handle, String(sobrevivente.budgetId)),
        1,
        'o delete dos results é escopado ao plano removido, não global',
      );
    });
  });
}
