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

interface ErrorBody {
  error: { code: string; message: string; requestId: string };
}

describe('FIN-HTTP-ERROR-PUBLIC-CODE — mascaramento 4xx (#52)', () => {
  it('CA1: PATCH version stale → 409 code:"conflict" sem slug, message PT-BR', async () => {
    const id = await create();
    assert.equal((await patch(id, 0)).status, 200);
    const stale = await patch(id, 0);
    assert.equal(stale.status, 409, stale.text);
    const { error } = stale.json() as ErrorBody;
    assert.equal(error.code, 'conflict');
    assert.notEqual(error.code, 'document-version-conflict');
    assert.notEqual(error.message, 'document-version-conflict');
    assert.ok(error.message.length > 0);
  });

  it('CA2: approve sobre Approved → 409 conflict, slug invalid-state-transition oculto', async () => {
    const id = await create();
    assert.equal((await patch(id, 0)).status, 200);
    assert.equal((await approve(id, 1)).status, 200);
    const again = await approve(id, 2);
    assert.equal(again.status, 409, again.text);
    const { error } = again.json() as ErrorBody;
    assert.equal(error.code, 'conflict');
    assert.notEqual(error.message, 'invalid-state-transition');
  });

  it('CA3: GET documento inexistente → 404 not-found sem slug', async () => {
    const res = await request(handle.app).get(
      '/api/v2/financial/documents/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      { token: WRITER },
    );
    assert.equal(res.status, 404, res.text);
    const { error } = res.json() as ErrorBody;
    assert.equal(error.code, 'not-found');
    assert.notEqual(error.message, 'document-not-found');
  });

  it('CA4: POST sem dueDate (não-draft) → 422 unprocessable sem slug', async () => {
    const { dueDate: _omit, ...noDue } = nfseBody();
    const res = await request(handle.app).post('/api/v2/financial/documents', {
      token: WRITER,
      json: noDue,
    });
    assert.equal(res.status, 422, res.text);
    const { error } = res.json() as ErrorBody;
    assert.equal(error.code, 'unprocessable');
    assert.notEqual(error.message, 'document-incomplete');
  });
});
