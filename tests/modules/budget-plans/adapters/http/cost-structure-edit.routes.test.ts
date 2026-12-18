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
const WRITER_EMAIL = 'cost.edit.writer@example.com';
const PROGRAM_ETI_REF = '11111111-1111-4111-8111-111111111111';
const APROVADO_PLAN_ID = '77777777-7777-4777-8777-777777777777';
const UUID_ORFAO = '66666666-6666-4666-8666-666666666666';

interface Tree {
  costCenters: {
    id: string;
    name: string;
    active: boolean;
    categories: {
      id: string;
      name: string;
      active: boolean;
      subcategories: { id: string; name: string; active: boolean }[];
    }[];
  }[];
}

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
        {
          ref: PROGRAM_ETI_REF,
          name: 'Ensino em Tempo Integral',
          abbreviation: 'ETI',
          active: true,
        },
      ],
      plans: [
        { id: APROVADO_PLAN_ID, year: 2025, programRef: PROGRAM_ETI_REF, status: 'APROVADO' },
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

const createPlan = async (app: App, token: string): Promise<string> => {
  const res = await request(app).post('/api/v2/budget-plans', {
    token,
    json: { year: 2026, programRef: PROGRAM_ETI_REF },
  });
  assert.equal(res.status, 201, res.text);
  return (res.json() as { id: string }).id;
};

const seedTree = async (app: App, token: string, planId: string) => {
  const h = { authorization: `Bearer ${token}` };
  const cc = await request(app).post(`/api/v2/budget-plans/${planId}/cost-structure/cost-centers`, {
    headers: h,
    json: { name: 'Operacional', direction: 'A PAGAR' },
  });
  assert.equal(cc.status, 201, cc.text);
  const ccId = (cc.json() as Tree).costCenters[0]!.id;

  const cat = await request(app).post(`/api/v2/budget-plans/${planId}/cost-structure/categories`, {
    headers: h,
    json: { costCenterId: ccId, name: 'Pessoal' },
  });
  assert.equal(cat.status, 201, cat.text);
  const catId = (cat.json() as Tree).costCenters[0]!.categories[0]!.id;

  const sub = await request(app).post(
    `/api/v2/budget-plans/${planId}/cost-structure/subcategories`,
    { headers: h, json: { categoryId: catId, name: 'Salários', launchType: 'DESPESAS_PESSOAIS' } },
  );
  assert.equal(sub.status, 201, sub.text);
  const subId = (sub.json() as Tree).costCenters[0]!.categories[0]!.subcategories[0]!.id;

  return { ccId, catId, subId };
};

const patch = (
  app: App,
  token: string,
  planId: string,
  level: string,
  nodeId: string,
  payload: Readonly<{ name?: string; active?: boolean }>,
) =>
  request(app).patch(`/api/v2/budget-plans/${planId}/cost-structure/${level}/${nodeId}`, {
    token,
    json: payload,
  });

const getTree = async (app: App, token: string, planId: string): Promise<Tree> => {
  const res = await request(app).get(`/api/v2/budget-plans/${planId}/cost-structure`, { token });
  assert.equal(res.status, 200, res.text);
  return res.json() as Tree;
};

describe('PATCH cost-structure — renomear (#454 gap 3, CA1)', () => {
  it('CA1: renomeia nos 3 níveis e persiste', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const { ccId, catId, subId } = await seedTree(app, token, planId);

      assert.equal(
        (await patch(app, token, planId, 'cost-centers', ccId, { name: 'Admin' })).status,
        200,
      );
      assert.equal(
        (await patch(app, token, planId, 'categories', catId, { name: 'Folha' })).status,
        200,
      );
      assert.equal(
        (await patch(app, token, planId, 'subcategories', subId, { name: 'Base' })).status,
        200,
      );

      const tree = await getTree(app, token, planId);
      const cc = tree.costCenters[0]!;
      assert.equal(cc.name, 'Admin');
      assert.equal(cc.categories[0]!.name, 'Folha');
      assert.equal(cc.categories[0]!.subcategories[0]!.name, 'Base');
    } finally {
      await teardown();
    }
  });

  it('CA7: name vazio → 400', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const { ccId } = await seedTree(app, token, planId);
      const res = await patch(app, token, planId, 'cost-centers', ccId, { name: '   ' });
      assert.equal(res.status, 400, res.text);
    } finally {
      await teardown();
    }
  });
});

describe('PATCH cost-structure — desativar (#454 gap 3, CA2/CA3/CA4)', () => {
  it('CA2: desativa a subcategoria — ela volta no GET, inativa (soft, não some)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const { subId } = await seedTree(app, token, planId);

      assert.equal(
        (await patch(app, token, planId, 'subcategories', subId, { active: false })).status,
        200,
      );

      const tree = await getTree(app, token, planId);
      const subs = tree.costCenters[0]!.categories[0]!.subcategories;
      assert.equal(subs.length, 1, 'soft: continua na árvore');
      assert.equal(subs[0]!.active, false);
    } finally {
      await teardown();
    }
  });

  it('CA3: Centro inativo → o GET devolve filhos inativos (estado efetivo)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const { ccId } = await seedTree(app, token, planId);

      assert.equal(
        (await patch(app, token, planId, 'cost-centers', ccId, { active: false })).status,
        200,
      );

      const cc = (await getTree(app, token, planId)).costCenters[0]!;
      assert.equal(cc.active, false);
      assert.equal(cc.categories[0]!.active, false, 'herança: o front esconde o ramo inteiro');
      assert.equal(cc.categories[0]!.subcategories[0]!.active, false);
    } finally {
      await teardown();
    }
  });

  it('CA4: reativar o Centro não revive quem foi desativado à mão', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const { ccId, subId } = await seedTree(app, token, planId);

      await patch(app, token, planId, 'subcategories', subId, { active: false });
      await patch(app, token, planId, 'cost-centers', ccId, { active: false });
      await patch(app, token, planId, 'cost-centers', ccId, { active: true });

      const cc = (await getTree(app, token, planId)).costCenters[0]!;
      assert.equal(cc.active, true);
      assert.equal(cc.categories[0]!.active, true, 'a categoria volta — nunca foi desativada');
      assert.equal(
        cc.categories[0]!.subcategories[0]!.active,
        false,
        'a subcategoria continua inativa: foi desativada por si',
      );
    } finally {
      await teardown();
    }
  });

  it('name e active na mesma chamada', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const { catId } = await seedTree(app, token, planId);

      const res = await patch(app, token, planId, 'categories', catId, {
        name: 'Folha',
        active: false,
      });
      assert.equal(res.status, 200, res.text);

      const cat = (await getTree(app, token, planId)).costCenters[0]!.categories[0]!;
      assert.equal(cat.name, 'Folha');
      assert.equal(cat.active, false);
    } finally {
      await teardown();
    }
  });
});

describe('PATCH cost-structure — erros (#454 gap 3, CA5/CA6/CA7)', () => {
  it('CA5: plano APROVADO → 409 e nada muda', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const res = await patch(app, token, APROVADO_PLAN_ID, 'cost-centers', UUID_ORFAO, {
        name: 'X',
      });
      assert.equal(res.status, 409, res.text);
    } finally {
      await teardown();
    }
  });

  it('CA6: nó inexistente → 404 cost-node-not-found (não o 404 de rota ausente)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      await seedTree(app, token, planId);
      const res = await patch(app, token, planId, 'cost-centers', UUID_ORFAO, { name: 'X' });
      assert.equal(res.status, 404, res.text);
      const body = res.json() as { error?: { code?: string } };
      assert.equal(body.error?.code, 'cost-node-not-found', res.text);
    } finally {
      await teardown();
    }
  });

  it('CA6: nó de OUTRO plano → 404 (nunca editar árvore alheia)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planA = await createPlan(app, token);
      const { ccId } = await seedTree(app, token, planA);

      const resB = await request(app).post('/api/v2/budget-plans', {
        token,
        json: { year: 2027, programRef: PROGRAM_ETI_REF },
      });
      const planB = (resB.json() as { id: string }).id;

      const res = await patch(app, token, planB, 'cost-centers', ccId, { name: 'Invadido' });
      assert.equal(res.status, 404, res.text);
      const body = res.json() as { error?: { code?: string } };
      assert.equal(body.error?.code, 'cost-node-not-found', res.text);

      const treeA = await getTree(app, token, planA);
      assert.equal(treeA.costCenters[0]!.name, 'Operacional', 'a árvore do A não foi tocada');
    } finally {
      await teardown();
    }
  });

  it('CA7: body vazio → 400', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app);
      const planId = await createPlan(app, token);
      const { ccId } = await seedTree(app, token, planId);
      const res = await patch(app, token, planId, 'cost-centers', ccId, {});
      assert.equal(res.status, 400, res.text);
    } finally {
      await teardown();
    }
  });

  it('sem token → 401', async () => {
    const { app, teardown } = await makeApp();
    try {
      const res = await request(app).patch(
        `/api/v2/budget-plans/${UUID_ORFAO}/cost-structure/cost-centers/${UUID_ORFAO}`,
        { json: { name: 'X' } },
      );
      assert.equal(res.status, 401, res.text);
    } finally {
      await teardown();
    }
  });
});
