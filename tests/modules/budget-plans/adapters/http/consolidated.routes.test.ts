import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { BOM } from '#src/shared/utils/csv.ts';
import { buildApp } from '#src/shared/http/app.ts';
import {
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
} from '#src/modules/auth/public-api/http.ts';
import {
  budgetPlansHttpPlugin,
  buildBudgetPlansHttpDeps,
} from '#src/modules/budget-plans/public-api/http.ts';
import { BUDGET_PLAN_PERMISSION } from '#src/modules/budget-plans/public-api/permissions.ts';
import { BUDGET_PLAN_CSV_HEADER } from '#src/modules/budget-plans/adapters/http/budget-plan-csv.ts';

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const WRITER = 'consolidated.writer@example.com';
const PROGRAM_ETI = '11111111-1111-4111-8111-111111111111';
const STATE_CE = 'CE';

const makeApp = async () => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: {
      users: [
        {
          email: WRITER,
          password: STRONG,
          permissions: [BUDGET_PLAN_PERMISSION.read, BUDGET_PLAN_PERMISSION.write],
        },
      ],
    },
  });
  const bpDeps = await buildBudgetPlansHttpDeps({
    driver: 'memory',
    seed: {
      programs: [
        { ref: PROGRAM_ETI, name: 'Ensino em Tempo Integral', abbreviation: 'ETI', active: true },
      ],
      partnerStates: [{ ref: STATE_CE, name: 'Ceará', uf: 'CE' }],
    },
  });
  const requireAuth = makeRequireAuth(authDeps.verifyAccessToken);
  const app = await buildApp({
    routes: [
      authHttpPlugin(authDeps),
      budgetPlansHttpPlugin(bpDeps, { requireAuth, authorize: authDeps.authorize }),
    ],
  });
  const teardown = async (): Promise<void> => {
    await app.close();
    await bpDeps.shutdown();
    await authDeps.shutdown();
  };
  return { app, teardown };
};

type App = Awaited<ReturnType<typeof buildApp>>;

const login = async (app: App): Promise<string> => {
  const res = await request(app).post('/api/v2/auth/login', {
    json: { email: WRITER, password: STRONG },
  });
  return (res.json() as { accessToken: string }).accessToken;
};

const seedPlan = async (
  app: App,
  token: string,
  opts: Readonly<{ year: number; approve: boolean; valueInCents: number }>,
): Promise<string> => {
  const created = await request(app).post('/api/v2/budget-plans', {
    token,
    json: { year: opts.year, programRef: PROGRAM_ETI },
  });
  assert.equal(created.status, 201, created.text);
  const id = (created.json() as { id: string }).id;

  const budget = await request(app).post(`/api/v2/budget-plans/${id}/budgets`, {
    token,
    json: { partnerKind: 'state', partnerRef: STATE_CE, valueInCents: opts.valueInCents },
  });
  assert.equal(budget.status, 201, budget.text);

  const cc = await request(app).post(`/api/v2/budget-plans/${id}/cost-structure/cost-centers`, {
    token,
    json: { name: 'Operacional', direction: 'A PAGAR' },
  });
  assert.equal(cc.status, 201, cc.text);
  const costCenterId = (cc.json() as { costCenters: { id: string }[] }).costCenters[0]!.id;

  const cat = await request(app).post(`/api/v2/budget-plans/${id}/cost-structure/categories`, {
    token,
    json: { costCenterId, name: 'Pessoal' },
  });
  assert.equal(cat.status, 201, cat.text);
  const categoryId = (cat.json() as { costCenters: { categories: { id: string }[] }[] })
    .costCenters[0]!.categories[0]!.id;

  const sub = await request(app).post(`/api/v2/budget-plans/${id}/cost-structure/subcategories`, {
    token,
    json: { categoryId, name: 'Salários', launchType: 'DESPESAS_PESSOAIS' },
  });
  assert.equal(sub.status, 201, sub.text);

  if (opts.approve) {
    const approved = await request(app).post(`/api/v2/budget-plans/${id}/approve`, {
      token,
    });
    assert.equal(approved.status, 200, approved.text);
  }
  return id;
};

describe('GET /budget-plans/consolidated-result (CA1)', () => {
  it('agrega planos aprovados do ano em centavos + resumo por plano', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      await seedPlan(app, token, { year: 2026, approve: true, valueInCents: 100_000 });

      const res = await request(app).get('/api/v2/budget-plans/consolidated-result?year=2026', {
        token,
      });
      assert.equal(res.status, 200, res.text);
      const body = res.json() as {
        year: number;
        totalCents: number;
        plans: { programAbbreviation: string; version: number; totalCents: number }[];
      };
      assert.equal(body.year, 2026);
      assert.equal(body.totalCents, 0);
      assert.equal(body.plans.length, 1);
      assert.equal(body.plans[0]?.programAbbreviation, 'ETI');
      assert.equal(body.plans[0]?.version, 1);
      assert.equal(body.plans[0]?.totalCents, 0);
    } finally {
      await teardown();
    }
  });

  it('sem year → 400 (Zod)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const res = await request(app).get('/api/v2/budget-plans/consolidated-result', {
        token,
      });
      assert.equal(res.status, 400, res.text);
    } finally {
      await teardown();
    }
  });

  it('sem token → 401', async () => {
    const { app, teardown } = await makeApp();
    try {
      const res = await request(app).get('/api/v2/budget-plans/consolidated-result?year=2026');
      assert.equal(res.status, 401, res.text);
    } finally {
      await teardown();
    }
  });
});

describe('GET /budget-plans/consolidated-result/csv (CA2)', () => {
  it('CSV inline: BOM, header de 20 colunas, ; e linha de dado', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await seedPlan(app, token, {
        year: 2026,
        approve: true,
        valueInCents: 100_000,
      });

      const res = await request(app).get('/api/v2/budget-plans/consolidated-result/csv?year=2026', {
        token,
      });
      assert.equal(res.status, 200, res.text);
      assert.match(res.headers['content-type'] ?? '', /text\/csv/);
      assert.ok(res.text.startsWith(BOM), 'CSV deve iniciar com BOM');
      const lines = res.text.slice(BOM.length).split('\r\n').filter(Boolean);
      assert.equal(lines[0], BUDGET_PLAN_CSV_HEADER.join(';'));
      assert.equal(lines.length, 2);
      assert.ok(lines[1]?.startsWith(`${planId};`));
    } finally {
      await teardown();
    }
  });
});

describe('GET /budget-plans/:id/generate-csv (CA3)', () => {
  it('plano aprovado → 200 text/csv com header + linhas do plano', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await seedPlan(app, token, {
        year: 2026,
        approve: true,
        valueInCents: 100_000,
      });

      const res = await request(app).get(`/api/v2/budget-plans/${planId}/generate-csv`, {
        token,
      });
      assert.equal(res.status, 200, res.text);
      assert.match(res.headers['content-type'] ?? '', /text\/csv/);
      const lines = res.text.slice(BOM.length).split('\r\n').filter(Boolean);
      assert.equal(lines[0], BUDGET_PLAN_CSV_HEADER.join(';'));
      assert.equal(lines.length, 2);
    } finally {
      await teardown();
    }
  });

  it('plano não aprovado → 409 (plan-not-approved-for-consolidation)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await seedPlan(app, token, {
        year: 2026,
        approve: false,
        valueInCents: 100_000,
      });

      const res = await request(app).get(`/api/v2/budget-plans/${planId}/generate-csv`, {
        token,
      });
      assert.equal(res.status, 409, res.text);
    } finally {
      await teardown();
    }
  });

  it('plano inexistente → 404', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const res = await request(app).get(
        '/api/v2/budget-plans/00000000-0000-4000-8000-000000000000/generate-csv',
        { token },
      );
      assert.equal(res.status, 404, res.text);
    } finally {
      await teardown();
    }
  });
});
