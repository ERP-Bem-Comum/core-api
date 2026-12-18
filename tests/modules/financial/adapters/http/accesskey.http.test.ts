import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import type { preHandlerAsyncHookHandler } from 'fastify';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import {
  financialHttpPlugin,
  buildFinancialHttpDeps,
} from '#src/modules/financial/public-api/http.ts';

import { request } from '#tests/support/http-client.ts';
const TOKEN = 'fiscal-document:write,fiscal-document:read';
const TEST_USER_ID = '99999999-9999-4999-8999-999999999999';
const SUP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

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

const danfeBody = (over: Record<string, unknown> = {}) => ({
  type: 'DANFE',
  documentNumber: 'DANFE-115',
  supplierRef: SUP,
  paymentMethod: 'PIX',
  grossValueCents: '500000',
  sourceDiscountsCents: '0',
  discountsCents: '0',
  penaltyCents: '0',
  interestCents: '0',
  retentions: [],
  registeredTaxes: [],
  dueDate: '2026-12-31',
  asDraft: false,
  ...over,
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

describe('financial/http — chave de acesso DANFE (#115)', () => {
  it('CA: DANFE sem accessKey → 422', async () => {
    const res = await request(handle.app).post('/api/v2/financial/documents', {
      token: TOKEN,
      json: danfeBody(),
    });
    assert.equal(res.status, 422, res.text);
  });

  it('CA: accessKey com formato inválido (≠ 44 dígitos) → 422', async () => {
    const res = await request(handle.app).post('/api/v2/financial/documents', {
      token: TOKEN,
      json: danfeBody({ accessKey: '123' }),
    });
    assert.equal(res.status, 422, res.text);
  });

  it('CA: DANFE com accessKey de 44 dígitos → 201 e GET /:id expõe', async () => {
    const key = '1'.repeat(44);
    const created = await request(handle.app).post('/api/v2/financial/documents', {
      token: TOKEN,
      json: danfeBody({ accessKey: key }),
    });
    assert.equal(created.status, 201, created.text);
    const id = (created.json() as { id: string }).id;

    const detail = await request(handle.app).get(`/api/v2/financial/documents/${id}`, {
      token: TOKEN,
    });
    assert.equal(detail.status, 200, detail.text);
    assert.equal((detail.json() as { accessKey: string | null }).accessKey, key);
  });
});
