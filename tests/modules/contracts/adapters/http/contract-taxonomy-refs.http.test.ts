import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { contractToListItem } from '#src/modules/contracts/adapters/http/contract-dto.ts';
import { buildApp } from '#src/shared/http/app.ts';
import {
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
} from '#src/modules/auth/public-api/http.ts';
import {
  contractsHttpPlugin,
  buildContractsHttpDeps,
} from '#src/modules/contracts/public-api/http.ts';
import { buildContract } from '../persistence/fixtures.ts';

const COST_CENTER_REF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CATEGORY_REF = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SUBCATEGORY_REF = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

describe('contractToListItem — inclui os 3 refs de taxonomia (CTR-TAXONOMY-REFS · CA6)', () => {
  it('serializa costCenterRef/categoryRef/subcategoryRef crus do agregado', () => {
    const contract = {
      ...buildContract(),
      costCenterRef: COST_CENTER_REF,
      categoryRef: CATEGORY_REF,
      subcategoryRef: SUBCATEGORY_REF,
    };
    const dto = contractToListItem(contract as unknown as Parameters<typeof contractToListItem>[0]);
    const d = dto as unknown as {
      costCenterRef?: string | null;
      categoryRef?: string | null;
      subcategoryRef?: string | null;
    };
    assert.equal(d.costCenterRef, COST_CENTER_REF);
    assert.equal(d.categoryRef, CATEGORY_REF);
    assert.equal(d.subcategoryRef, SUBCATEGORY_REF);
  });

  it('CA4: contrato sem os refs → DTO com os 3 campos null', () => {
    const dto = contractToListItem(buildContract());
    const d = dto as unknown as {
      costCenterRef?: string | null;
      categoryRef?: string | null;
      subcategoryRef?: string | null;
    };
    assert.equal(d.costCenterRef, null);
    assert.equal(d.categoryRef, null);
    assert.equal(d.subcategoryRef, null);
  });
});

const STRONG = 'Str0ng-Passphrase-2026!';
const WRITER_EMAIL = 'writer@example.com';
const SEEDED_ID = '11111111-1111-4111-8111-111111111111';

const CONTRACTOR_BODY = { type: 'supplier', id: '55555555-5555-4555-8555-555555555555' };

const makeApp = async () => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: {
      users: [
        {
          email: WRITER_EMAIL,
          password: STRONG,
          permissions: ['contract:write', 'contract:read'],
        },
      ],
    },
  });
  const contractsDeps = await buildContractsHttpDeps({
    driver: 'memory',
    seed: { contracts: [buildContract({ id: SEEDED_ID, sequentialNumber: '001/2026' })] },
  });
  const app = await buildApp({
    routes: [
      authHttpPlugin(authDeps),
      contractsHttpPlugin(contractsDeps, {
        requireAuth: makeRequireAuth(authDeps.verifyAccessToken),
        authorize: authDeps.authorize,
      }),
    ],
  });
  const teardown = async (): Promise<void> => {
    await app.close();
    await contractsDeps.shutdown();
    await authDeps.shutdown();
  };
  return { app, teardown };
};

type App = Awaited<ReturnType<typeof buildApp>>;

const login = async (app: App, email: string): Promise<string> => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v2/auth/login',
    payload: { email, password: STRONG },
  });
  return (res.json() as { accessToken: string }).accessToken;
};

const bearer = (t: string): Record<string, string> => ({ authorization: `Bearer ${t}` });

const activeBody = (overrides: Record<string, unknown> = {}) => ({
  mode: 'Active',
  title: 'Contrato taxonomia',
  objective: 'Objetivo',
  signedAt: '2026-01-15',
  originalValueCents: 10_000_000,
  periodStart: '2026-02-01',
  periodEnd: '2026-12-31',
  contractor: CONTRACTOR_BODY,
  costCenterRef: COST_CENTER_REF,
  categoryRef: CATEGORY_REF,
  subcategoryRef: SUBCATEGORY_REF,
  ...overrides,
});

const createContract = (app: App, token: string, body: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/v2/contracts', headers: bearer(token), payload: body });

const getContract = (app: App, token: string, id: string) =>
  app.inject({ method: 'GET', url: `/api/v2/contracts/${id}`, headers: bearer(token) });

const patchContract = (app: App, token: string, id: string, body: Record<string, unknown>) =>
  app.inject({
    method: 'PATCH',
    url: `/api/v2/contracts/${id}`,
    headers: bearer(token),
    payload: body,
  });

interface DetailRefs {
  status: string;
  costCenterRef: string | null;
  categoryRef: string | null;
  subcategoryRef: string | null;
  programId: string | null;
  budgetPlanId: string | null;
  categorizacao: string | null;
  centroDeCusto: string | null;
}

describe('CTR-TAXONOMY-REFS — borda HTTP: create aceita e ecoa os 3 refs', () => {
  it('CA2+CA6: POST /contracts com os 3 refs → 201 e GET ecoa os 3', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app, WRITER_EMAIL);
      const createRes = await createContract(app, token, activeBody());
      assert.equal(createRes.statusCode, 201, createRes.body);
      const id = (createRes.json() as { id: string }).id;

      const getRes = await getContract(app, token, id);
      assert.equal(getRes.statusCode, 200, getRes.body);
      const detail = getRes.json() as DetailRefs;
      assert.equal(detail.costCenterRef, COST_CENTER_REF);
      assert.equal(detail.categoryRef, CATEGORY_REF);
      assert.equal(detail.subcategoryRef, SUBCATEGORY_REF);
    } finally {
      await teardown();
    }
  });

  it('CA3: os 3 refs convivem com programId/budgetPlanId e texto livre (todos ecoados)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app, WRITER_EMAIL);
      const createRes = await createContract(
        app,
        token,
        activeBody({
          programId: '77777777-7777-4777-8777-777777777777',
          budgetPlanId: '88888888-8888-4888-8888-888888888888',
          categorizacao: 'Investimento',
          centroDeCusto: 'CC-100',
        }),
      );
      assert.equal(createRes.statusCode, 201, createRes.body);
      const id = (createRes.json() as { id: string }).id;

      const detail = (await getContract(app, token, id)).json() as DetailRefs;
      assert.equal(detail.costCenterRef, COST_CENTER_REF);
      assert.equal(detail.categoryRef, CATEGORY_REF);
      assert.equal(detail.subcategoryRef, SUBCATEGORY_REF);
      assert.equal(detail.programId, '77777777-7777-4777-8777-777777777777');
      assert.equal(detail.budgetPlanId, '88888888-8888-4888-8888-888888888888');
      assert.equal(detail.categorizacao, 'Investimento');
      assert.equal(detail.centroDeCusto, 'CC-100');
    } finally {
      await teardown();
    }
  });

  it('CA4: create sem os refs → nascem null (back-compat)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app, WRITER_EMAIL);
      const createRes = await createContract(
        app,
        token,
        activeBody({ costCenterRef: undefined, categoryRef: undefined, subcategoryRef: undefined }),
      );
      assert.equal(createRes.statusCode, 201, createRes.body);
      const id = (createRes.json() as { id: string }).id;

      const detail = (await getContract(app, token, id)).json() as DetailRefs;
      assert.equal(detail.costCenterRef, null);
      assert.equal(detail.categoryRef, null);
      assert.equal(detail.subcategoryRef, null);
    } finally {
      await teardown();
    }
  });

  it('CA5 (borda): subcategoryRef malformado no create → 400 (rejeitado no Zod, não chega ao domínio)', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app, WRITER_EMAIL);
      const res = await createContract(app, token, activeBody({ subcategoryRef: 'not-a-uuid' }));
      assert.equal(res.statusCode, 400, res.body);
    } finally {
      await teardown();
    }
  });

  it('CA5 (borda): costCenterRef malformado no create → 400', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app, WRITER_EMAIL);
      const res = await createContract(app, token, activeBody({ costCenterRef: 'xyz' }));
      assert.equal(res.statusCode, 400, res.body);
    } finally {
      await teardown();
    }
  });
});

describe('CTR-TAXONOMY-REFS — borda HTTP: update (PATCH) aceita e ecoa os 3 refs', () => {
  it('CA5+CA6: PATCH /contracts/:id com os 3 refs → 200 e ecoa os 3', async () => {
    const { app, teardown } = await makeApp();
    try {
      const token = await login(app, WRITER_EMAIL);
      const res = await patchContract(app, token, SEEDED_ID, {
        costCenterRef: COST_CENTER_REF,
        categoryRef: CATEGORY_REF,
        subcategoryRef: SUBCATEGORY_REF,
      });
      assert.equal(res.statusCode, 200, res.body);
      const detail = res.json() as DetailRefs;
      assert.equal(detail.costCenterRef, COST_CENTER_REF);
      assert.equal(detail.categoryRef, CATEGORY_REF);
      assert.equal(detail.subcategoryRef, SUBCATEGORY_REF);
    } finally {
      await teardown();
    }
  });
});
