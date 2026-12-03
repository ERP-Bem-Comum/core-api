import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import type { preHandlerAsyncHookHandler } from 'fastify';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import {
  financialHttpPlugin,
  buildFinancialHttpDeps,
} from '#src/modules/financial/public-api/http.ts';

const READER = 'fiscal-document:read';
const WRITER = 'fiscal-document:write,fiscal-document:read';
const PLAIN = 'none';
const TEST_USER_ID = '99999999-9999-4999-8999-999999999999';

const BATCH_URL = '/api/v2/financial/documents:batch';
const MISSING_UUID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const SUPPLIER_REF = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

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

interface AppHandle {
  app: Awaited<ReturnType<typeof buildApp>>;
  teardown: () => Promise<void>;
}
let handle: AppHandle;

const bearer = (perms: string) => ({ authorization: `Bearer ${perms}` });

const nfseBody = (overrides: Record<string, unknown> = {}) => ({
  type: 'NFS-e',
  documentNumber: 'NFS-BATCH-DOC-001',
  supplierRef: SUPPLIER_REF,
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
  ...overrides,
});

/** Cria 1 documento Open e devolve seu documentId (o `ref` do batch). */
const seedDocument = async (): Promise<string> => {
  const createRes = await handle.app.inject({
    method: 'POST',
    url: '/api/v2/financial/documents',
    headers: bearer(WRITER),
    payload: nfseBody(),
  });
  assert.equal(createRes.statusCode, 201, createRes.body);
  return (createRes.json() as { id: string }).id;
};

before(async () => {
  const deps = await buildFinancialHttpDeps({ driver: 'memory' });
  const config = readHttpConfig({ RATE_LIMIT_MAX: '10000' });
  const app = await buildApp({
    config,
    routes: [financialHttpPlugin(deps, { requireAuth, authorize })],
  });
  handle = {
    app,
    teardown: async () => {
      await app.close();
      await deps.shutdown();
    },
  };
});

after(async () => {
  await handle.teardown();
});

describe('financial/http — POST /documents:batch (#358)', () => {
  it('CA1: sem Authorization → 401', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: BATCH_URL,
      payload: { refs: [MISSING_UUID] },
    });
    assert.equal(res.statusCode, 401, res.body);
  });

  it('CA2: token sem fiscal-document:read → 403', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: BATCH_URL,
      headers: bearer(PLAIN),
      payload: { refs: [MISSING_UUID] },
    });
    assert.equal(res.statusCode, 403, res.body);
  });

  it('CA3: refs com UUID mal-formado → 400', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: BATCH_URL,
      headers: bearer(READER),
      payload: { refs: ['not-a-uuid'] },
    });
    assert.equal(res.statusCode, 400, res.body);
  });

  it('CA4: refs vazio → 400 (min 1)', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: BATCH_URL,
      headers: bearer(READER),
      payload: { refs: [] },
    });
    assert.equal(res.statusCode, 400, res.body);
  });

  it('CA5: refs > 200 → 400 (max 200)', async () => {
    const refs = Array.from(
      { length: 201 },
      (_v, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    const res = await handle.app.inject({
      method: 'POST',
      url: BATCH_URL,
      headers: bearer(READER),
      payload: { refs },
    });
    assert.equal(res.statusCode, 400, res.body);
  });

  it('CA6: refs=[existente, inexistente] → 200 com items + missing', async () => {
    const documentId = await seedDocument();
    const res = await handle.app.inject({
      method: 'POST',
      url: BATCH_URL,
      headers: bearer(READER),
      payload: { refs: [documentId, MISSING_UUID] },
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as {
      items: {
        ref: string;
        documentNumber: string | null;
        type: string | null;
        status: string;
        supplierRef: string | null;
        supplierName: string | null;
        supplierDocument: string | null;
        netValueCents: string | null;
        dueDate: string | null;
      }[];
      missing: string[];
    };

    assert.equal(body.items.length, 1, 'exatamente o documento existente');
    const item = body.items[0]!;
    assert.equal(item.ref, documentId);
    assert.equal(item.documentNumber, 'NFS-BATCH-DOC-001');
    assert.equal(item.type, 'NFS-e');
    assert.equal(item.status, 'Open');
    assert.equal(item.supplierRef, SUPPLIER_REF);
    assert.equal(item.dueDate, '2026-12-31');
    assert.ok(
      item.netValueCents === null || /^\d+$/.test(item.netValueCents),
      `netValueCents inesperado: ${String(item.netValueCents)}`,
    );
    assert.equal(item.supplierName, null);
    assert.equal(item.supplierDocument, null);

    assert.deepEqual(body.missing, [MISSING_UUID]);
  });

  it('CA7: POST /documentsXYZ (fora do custom method :batch) → 404', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: '/api/v2/financial/documentsXYZ',
      headers: bearer(READER),
      payload: { refs: [MISSING_UUID] },
    });
    assert.equal(res.statusCode, 404, res.body);
  });
});
