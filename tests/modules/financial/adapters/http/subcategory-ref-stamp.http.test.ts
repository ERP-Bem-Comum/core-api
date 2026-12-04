import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import type { preHandlerAsyncHookHandler } from 'fastify';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import {
  financialHttpPlugin,
  buildFinancialHttpDeps,
} from '#src/modules/financial/public-api/http.ts';

const WRITER = 'fiscal-document:write,fiscal-document:read,fiscal-document:cancel';
const TEST_USER_ID = '99999999-9999-4999-8999-999999999999';

const SUPPLIER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CATEGORY = 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1';
const BUDGET = 'b1b1b1b1-b1b1-4b1b-8b1b-b1b1b1b1b1b1';
const SUBCATEGORY = '5abca7e9-0000-4000-8000-000000000001';

const requireAuth: preHandlerAsyncHookHandler = async (req, reply) => {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) {
    return reply.code(401).send({ error: { code: 'unauthorized', message: 'sem token' } });
  }
  (req as unknown as { userId: string }).userId = TEST_USER_ID;
  return undefined;
};

const authorize =
  (permission: string): preHandlerAsyncHookHandler =>
  async (req, reply) => {
    const perms = (req.headers.authorization ?? '').replace('Bearer ', '').split(',');
    if (!perms.includes(permission)) {
      return reply.code(403).send({ error: { code: 'forbidden', message: 'sem permissão' } });
    }
    return undefined;
  };

const nfseBody = (overrides: Record<string, unknown> = {}) => ({
  type: 'NFS-e',
  documentNumber: 'NFS-SUBCAT-001',
  supplierRef: SUPPLIER,
  paymentMethod: 'PIX',
  grossValueCents: '100000',
  sourceDiscountsCents: '0',
  discountsCents: '0',
  penaltyCents: '0',
  interestCents: '0',
  retentions: [],
  registeredTaxes: [],
  dueDate: '2026-12-31',
  asDraft: false,
  categoryRef: CATEGORY,
  budgetPlanRef: BUDGET,
  subcategoryRef: SUBCATEGORY,
  ...overrides,
});

interface AppHandle {
  app: Awaited<ReturnType<typeof buildApp>>;
  teardown: () => Promise<void>;
}

let handle: AppHandle;

before(async () => {
  const financialDeps = await buildFinancialHttpDeps({ driver: 'memory' });
  const config = readHttpConfig({ RATE_LIMIT_MAX: '10000' });
  const app = await buildApp({
    config,
    routes: [financialHttpPlugin(financialDeps, { requireAuth, authorize })],
  });
  handle = {
    app,
    teardown: async () => {
      await app.close();
      await financialDeps.shutdown();
    },
  };
});

after(async () => {
  await handle.teardown();
});

const bearer = (perms: string) => ({ authorization: `Bearer ${perms}` });

const postDocument = (perms: string, body: Record<string, unknown>) =>
  handle.app.inject({
    method: 'POST',
    url: '/api/v2/financial/documents',
    headers: bearer(perms),
    payload: body,
  });

const getDocument = (perms: string, id: string) =>
  handle.app.inject({
    method: 'GET',
    url: `/api/v2/financial/documents/${id}`,
    headers: bearer(perms),
  });

interface DetailRefs {
  status: string;
  subcategoryRef: string | null;
  budgetPlanRef: string | null;
  categoryRef: string | null;
}

describe('FIN-DOC-SUBCATEGORY-STAMP — carimbo da subcategoria no documento (#502)', () => {
  it('CA2+CA6: create Open com subcategoryRef → GET ecoa subcategoryRef', async () => {
    const createRes = await postDocument(WRITER, nfseBody({ documentNumber: 'NFS-SUBCAT-OPEN' }));
    assert.equal(createRes.statusCode, 201, createRes.body);
    const docId = (createRes.json() as { id: string }).id;

    const getRes = await getDocument(WRITER, docId);
    assert.equal(getRes.statusCode, 200, getRes.body);
    const detail = getRes.json() as DetailRefs;
    assert.equal(detail.subcategoryRef, SUBCATEGORY);
  });

  it('CA3: subcategoryRef e budgetPlanRef convivem no mesmo documento (ambos ecoados)', async () => {
    const createRes = await postDocument(WRITER, nfseBody({ documentNumber: 'NFS-SUBCAT-COEX' }));
    assert.equal(createRes.statusCode, 201, createRes.body);
    const docId = (createRes.json() as { id: string }).id;

    const detail = (await getDocument(WRITER, docId)).json() as DetailRefs;
    assert.equal(detail.subcategoryRef, SUBCATEGORY);
    assert.equal(detail.budgetPlanRef, BUDGET);
    assert.equal(detail.categoryRef, CATEGORY);
  });

  it('CA2: create Draft com subcategoryRef → GET ecoa subcategoryRef', async () => {
    const createRes = await postDocument(
      WRITER,
      nfseBody({ asDraft: true, dueDate: undefined, documentNumber: 'NFS-SUBCAT-DRAFT' }),
    );
    assert.equal(createRes.statusCode, 201, createRes.body);
    const docId = (createRes.json() as { id: string }).id;

    const detail = (await getDocument(WRITER, docId)).json() as DetailRefs;
    assert.equal(detail.status, 'Draft');
    assert.equal(detail.subcategoryRef, SUBCATEGORY);
  });

  it('CA4: subcategoryRef opcional — documento sem ele nasce nulo (back-compat)', async () => {
    const createRes = await postDocument(
      WRITER,
      nfseBody({ documentNumber: 'NFS-SUBCAT-NONE', subcategoryRef: undefined }),
    );
    assert.equal(createRes.statusCode, 201, createRes.body);
    const docId = (createRes.json() as { id: string }).id;

    const detail = (await getDocument(WRITER, docId)).json() as DetailRefs;
    assert.equal(detail.subcategoryRef, null);
  });

  it('CA5 (borda): subcategoryRef malformado → 400 (rejeitado no Zod, não chega ao domínio)', async () => {
    const res = await postDocument(
      WRITER,
      nfseBody({ documentNumber: 'NFS-SUBCAT-BAD', subcategoryRef: 'not-a-uuid' }),
    );
    assert.equal(res.statusCode, 400, res.body);
  });
});
