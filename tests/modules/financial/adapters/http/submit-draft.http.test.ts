import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import type { preHandlerAsyncHookHandler } from 'fastify';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import {
  financialHttpPlugin,
  buildFinancialHttpDeps,
} from '#src/modules/financial/public-api/http.ts';

const WRITER = 'fiscal-document:write,fiscal-document:read';
const READER = 'fiscal-document:read';
const TEST_USER_ID = '99999999-9999-4999-8999-999999999999';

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

const draftBody = () => ({
  type: 'NFS-e',
  documentNumber: `NFS-SUBMIT-${randomUUID()}`,
  supplierRef: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  paymentMethod: 'PIX',
  grossValueCents: '100000',
  sourceDiscountsCents: '0',
  discountsCents: '0',
  penaltyCents: '0',
  interestCents: '0',
  retentions: [],
  registeredTaxes: [],
  dueDate: '2026-12-31',
  asDraft: true,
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

const createDraft = async (): Promise<string> => {
  const res = await handle.app.inject({
    method: 'POST',
    url: '/api/v2/financial/documents',
    headers: { authorization: `Bearer ${WRITER}` },
    payload: draftBody(),
  });
  assert.equal(res.statusCode, 201, res.body);
  return (res.json() as { id: string }).id;
};

const sendWithoutVersion = async (method: 'POST' | 'PUT', id: string, path: string) =>
  handle.app.inject({
    method,
    url: `/api/v2/financial/documents/${id}/${path}`,
    headers: { authorization: `Bearer ${WRITER}` },
    payload: { description: 'sem versão' },
  });

const readDocument = async (id: string) => {
  const res = await handle.app.inject({
    method: 'GET',
    url: `/api/v2/financial/documents/${id}`,
    headers: { authorization: `Bearer ${WRITER}` },
  });
  return res.json() as { status: string; version: number; description: unknown };
};

describe('financial/http — submitDraft (#91) — W0 RED', () => {
  it('POST /documents/:id/submit → 200 e o documento vira Open', async () => {
    const id = await createDraft();
    const res = await handle.app.inject({
      method: 'POST',
      url: `/api/v2/financial/documents/${id}/submit`,
      headers: { authorization: `Bearer ${WRITER}` },
      payload: { version: 0 },
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal((res.json() as { status: string }).status, 'Open');
  });

  for (const { method, path } of [
    { method: 'POST', path: 'submit' },
    { method: 'PUT', path: 'draft' },
  ] as const) {
    it(`${method} /documents/:id/${path} sem a versão aberta → 400, e o rascunho não muda`, async () => {
      const id = await createDraft();

      const res = await sendWithoutVersion(method, id, path);

      assert.equal(res.statusCode, 400, res.body);
      const body = await readDocument(id);
      assert.equal(body.status, 'Draft');
      assert.equal(body.version, 0);
      assert.equal(body.description, null);
    });
  }

  it('PUT draft sem permissão write → 403', async () => {
    const id = await createDraft();
    const res = await handle.app.inject({
      method: 'PUT',
      url: `/api/v2/financial/documents/${id}/draft`,
      headers: { authorization: `Bearer ${READER}` },
      payload: { version: 0 },
    });
    assert.equal(res.statusCode, 403, res.body);
  });

  it('POST submit sem permissão write → 403', async () => {
    const id = await createDraft();
    const res = await handle.app.inject({
      method: 'POST',
      url: `/api/v2/financial/documents/${id}/submit`,
      headers: { authorization: `Bearer ${READER}` },
      payload: { version: 0 },
    });
    assert.equal(res.statusCode, 403, res.body);
  });
});
