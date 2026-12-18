import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import {
  allowAllAuthorization,
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
  rbacAuthorization,
} from '#src/modules/auth/public-api/http.ts';
import {
  budgetPlansHttpPlugin,
  buildBudgetPlansHttpDeps,
} from '#src/modules/budget-plans/public-api/http.ts';
import { BUDGET_PLAN_PERMISSION } from '#src/modules/budget-plans/public-api/permissions.ts';

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const PROGRAM_ETI = '11111111-1111-4111-8111-111111111111';
const READER_EMAIL = 'rbac.reader@example.com';

const makeApp = async (mode: 'enforced' | 'bypass') => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    authorization: mode === 'bypass' ? allowAllAuthorization : rbacAuthorization,
    seed: {
      users: [
        { email: READER_EMAIL, password: STRONG, permissions: [BUDGET_PLAN_PERMISSION.read] },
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
    json: { email: READER_EMAIL, password: STRONG },
  });
  return (res.json() as { accessToken: string }).accessToken;
};

const createPlan = (app: App, token: string) =>
  request(app).post('/api/v2/budget-plans', {
    token,
    json: { year: 2026, programRef: PROGRAM_ETI },
  });

describe('RBAC bypass — comportamento na borda (ADR-0052)', () => {
  it('CA5: enforced (default) → usuário sem write toma 403 (não regride)', async () => {
    const { app, teardown } = await makeApp('enforced');
    try {
      const res = await createPlan(app, await login(app));
      assert.equal(res.status, 403, res.text);
    } finally {
      await teardown();
    }
  });

  it('CA4: bypass → o MESMO usuário sem write passa (201)', async () => {
    const { app, teardown } = await makeApp('bypass');
    try {
      const res = await createPlan(app, await login(app));
      assert.equal(res.status, 201, `bypass deveria liberar a escrita: ${res.text}`);
    } finally {
      await teardown();
    }
  });

  it('CA6: bypass NÃO afeta a autenticação — sem token → 401', async () => {
    const { app, teardown } = await makeApp('bypass');
    try {
      const res = await request(app).post('/api/v2/budget-plans', {
        json: { year: 2026, programRef: PROGRAM_ETI },
      });
      assert.equal(res.status, 401, 'logado continua obrigatório');
    } finally {
      await teardown();
    }
  });

  it('CA7: bypass libera também rotas de escrita subsequentes (mesmo token de leitor)', async () => {
    const { app, teardown } = await makeApp('bypass');
    try {
      const token = await login(app);
      const planRes = await createPlan(app, token);
      assert.equal(planRes.status, 201, planRes.text);
      const planId = (planRes.json() as { id: string }).id;

      const budget = await request(app).post(`/api/v2/budget-plans/${planId}/budgets`, {
        token,
        json: { partnerKind: 'state', partnerRef: 'CE' },
      });
      assert.equal(budget.status, 201, budget.text);
    } finally {
      await teardown();
    }
  });
});
