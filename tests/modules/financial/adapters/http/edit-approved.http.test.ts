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

import { request } from '#tests/support/http-client.ts';
const WRITER = 'fiscal-document:write,fiscal-document:read,fiscal-document:cancel';
const APPROVER = `${WRITER},payable:approve`;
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

const nfseBody = () => ({
  type: 'NFS-e',
  documentNumber: `NFS-EDIT-${randomUUID()}`,
  supplierRef: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  paymentMethod: 'PIX',
  grossValueCents: '100000',
  sourceDiscountsCents: '0',
  discountsCents: '0',
  penaltyCents: '0',
  interestCents: '0',
  retentions: [{ type: 'ISS', baseCents: '100000', rateBps: 300, valueCents: '3000' }],
  registeredTaxes: [],
  dueDate: '2026-12-31',
  asDraft: false,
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

interface Doc {
  id: string;
  status: string;
  version: number;
  dueDate: string | null;
}

const createApproved = async (): Promise<Doc> => {
  const created = await request(handle.app).post('/api/v2/financial/documents', {
    token: WRITER,
    json: nfseBody(),
  });
  assert.equal(created.status, 201, created.text);
  const c = created.json() as Doc;
  const appr = await request(handle.app).post(`/api/v2/financial/documents/${c.id}/approve`, {
    token: APPROVER,
    json: { version: c.version },
  });
  assert.equal(appr.status, 200, appr.text);
  const a = appr.json() as Doc;
  assert.equal(a.status, 'Approved');
  return a;
};

describe('financial/http — editar Aprovado (#165)', () => {
  it('#165: PATCH dueDate em Approved → 200 e permanece Approved', async () => {
    const a = await createApproved();
    const res = await request(handle.app).patch(`/api/v2/financial/documents/${a.id}`, {
      token: WRITER,
      json: { version: a.version, dueDate: '2027-03-20' },
    });
    assert.equal(res.status, 200, res.text);
    assert.equal((res.json() as Doc).status, 'Approved');
  });

  it('#165: mudança de VALOR (grossValue) em Approved continua bloqueada → 409', async () => {
    const a = await createApproved();
    const res = await request(handle.app).patch(`/api/v2/financial/documents/${a.id}`, {
      token: WRITER,
      json: { version: a.version, grossValueCents: '200000' },
    });
    assert.equal(res.status, 409, res.text);
  });
});
