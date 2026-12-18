import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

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

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const WRITER_EMAIL = 'plan.delete.writer@example.com';

const PROGRAM_ETI = '11111111-1111-4111-8111-111111111111';
const STATE_REF = 'CE';
const MISSING_PLAN = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

const makeApp = async () => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: {
      users: [
        {
          email: WRITER_EMAIL,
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
    json: { email: WRITER_EMAIL, password: STRONG },
  });
  return (res.json() as { accessToken: string }).accessToken;
};

const createPlan = async (app: App, token: string, year = 2026): Promise<string> => {
  const res = await request(app).post('/api/v2/budget-plans', {
    token,
    json: { year, programRef: PROGRAM_ETI },
  });
  assert.equal(res.status, 201, `criar plano falhou: ${res.text}`);
  return (res.json() as { id: string }).id;
};

const del = (app: App, token: string, id: string) =>
  request(app).delete(`/api/v2/budget-plans/${id}`, { token });

const approve = (app: App, token: string, id: string) =>
  request(app).post(`/api/v2/budget-plans/${id}/approve`, { token });

const createScenery = (app: App, token: string, id: string, name: string) =>
  request(app).post(`/api/v2/budget-plans/${id}/scenery`, { token, json: { name } });

describe('DELETE /budget-plans/:id — sucesso (#453, CA1)', () => {
  it('CA1: plano RASCUNHO sem filhos → 204 e some da leitura', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);

      const res = await del(app, token, planId);
      assert.equal(res.status, 204, res.text);

      const after = await request(app).get(`/api/v2/budget-plans/${planId}`, { token });
      assert.equal(after.status, 404, 'o plano não deve mais ser encontrado');
    } finally {
      await teardown();
    }
  });

  it('CA1/CA2: plano com orçamento → 204 (o orçamento vai junto)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const add = await request(app).post(`/api/v2/budget-plans/${planId}/budgets`, {
        token,
        json: { partnerKind: 'state', partnerRef: STATE_REF, valueInCents: 500000 },
      });
      assert.equal(add.status, 201, add.text);

      const res = await del(app, token, planId);
      assert.equal(res.status, 204, res.text);
    } finally {
      await teardown();
    }
  });
});

describe('DELETE /budget-plans/:id — bloqueios (#453, CA3/CA4)', () => {
  it('CA3: plano APROVADO → 409 e o plano CONTINUA lá', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      assert.equal((await approve(app, token, planId)).status, 200);

      const res = await del(app, token, planId);
      assert.equal(res.status, 409, res.text);

      const after = await request(app).get(`/api/v2/budget-plans/${planId}`, { token });
      assert.equal(after.status, 200, 'plano aprovado permanece intacto');
    } finally {
      await teardown();
    }
  });

  it('CA4: plano RASCUNHO com cenário filho → 409, e pai e filho permanecem', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const scenery = await createScenery(app, token, planId, 'Otimista');
      assert.equal(scenery.status, 201, scenery.text);
      const sceneryId = (scenery.json() as { id: string }).id;

      const res = await del(app, token, planId);
      assert.equal(res.status, 409, res.text);

      for (const id of [planId, sceneryId]) {
        const after = await request(app).get(`/api/v2/budget-plans/${id}`, { token });
        assert.equal(after.status, 200, `${id} deveria continuar existindo`);
      }
    } finally {
      await teardown();
    }
  });

  it('CA4: apagado o cenário, o pai passa a aceitar DELETE → 204', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const scenery = await createScenery(app, token, planId, 'Otimista');
      const sceneryId = (scenery.json() as { id: string }).id;

      assert.equal((await del(app, token, sceneryId)).status, 204, 'folha sai primeiro');
      assert.equal((await del(app, token, planId)).status, 204, 'sem filhos, o pai sai');
    } finally {
      await teardown();
    }
  });
});

describe('DELETE /budget-plans/:id — erros de entrada (#453, CA5/CA6)', () => {
  it('CA5: id inexistente → 404 budget-plan-not-found (não o 404 de rota ausente)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const res = await del(app, token, MISSING_PLAN);
      assert.equal(res.status, 404, res.text);
      const body = res.json() as { error?: { code?: string } };
      assert.equal(body.error?.code, 'budget-plan-not-found', res.text);
    } finally {
      await teardown();
    }
  });

  it('CA6: id malformado → 400', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const res = await del(app, token, 'nao-e-uuid');
      assert.equal(res.status, 400, res.text);
    } finally {
      await teardown();
    }
  });

  it('sem token → 401 (a rota é protegida como as demais de escrita)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const res = await request(app).delete(`/api/v2/budget-plans/${MISSING_PLAN}`);
      assert.equal(res.status, 401, res.text);
    } finally {
      await teardown();
    }
  });
});
