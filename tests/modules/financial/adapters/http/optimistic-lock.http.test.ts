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

const requireAuth: preHandlerAsyncHookHandler = async (req, reply) => {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) {
    return reply.code(401).send({ error: { code: 'unauthorized', message: 'sem token' } });
  }
  (req as unknown as { userId: string }).userId = '99999999-9999-4999-8999-999999999999';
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

const nfseBody = (): Record<string, unknown> => ({
  type: 'NFS-e',
  documentNumber: `NFS-OL-${randomUUID()}`,
  supplierRef: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  paymentMethod: 'PIX',
  grossValueCents: '100000',
  retentions: [],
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

const create = async (): Promise<string> => {
  const res = await request(handle.app).post('/api/v2/financial/documents', {
    token: WRITER,
    json: nfseBody(),
  });
  assert.equal(res.status, 201, res.text);
  return (res.json() as { id: string }).id;
};
const patch = (id: string, version: number) =>
  request(handle.app).patch(`/api/v2/financial/documents/${id}`, {
    token: WRITER,
    json: { version, grossValueCents: '200000' },
  });
const approve = (id: string, version: number) =>
  request(handle.app).post(`/api/v2/financial/documents/${id}/approve`, {
    token: APPROVER,
    json: { version },
  });
const undo = (id: string, version: number) =>
  request(handle.app).post(`/api/v2/financial/documents/${id}/undo-approval`, {
    token: APPROVER,
    json: { version },
  });

describe('FIN-LISTAGEM-TIMELINE — optimistic lock (FR-009)', () => {
  it('CT-018: ajustar com versão desatualizada → 409', async () => {
    const id = await create();
    const first = await patch(id, 0);
    assert.equal(first.status, 200, first.text);
    const stale = await patch(id, 0);
    assert.equal(stale.status, 409, stale.text);
  });

  it('CT-019: aprovar com a versão correta → 200', async () => {
    const id = await create();
    const adjusted = await patch(id, 0);
    assert.equal(adjusted.status, 200, adjusted.text);
    const ok = await approve(id, 1);
    assert.equal(ok.status, 200, ok.text);
  });

  it('CT-020: desfazer aprovação com versão desatualizada → 409', async () => {
    const id = await create();
    await patch(id, 0);
    const approved = await approve(id, 1);
    assert.equal(approved.status, 200, approved.text);
    const stale = await undo(id, 0);
    assert.equal(stale.status, 409, stale.text);
  });

  it('CT-021: aprovar com versão desatualizada (doc ainda Open) → 409', async () => {
    const id = await create();
    await patch(id, 0);
    const stale = await approve(id, 0);
    assert.equal(stale.status, 409, stale.text);
  });
});
