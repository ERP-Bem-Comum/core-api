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

const nfseBody = (): Record<string, unknown> => ({
  type: 'NFS-e',
  documentNumber: `VER-001-${randomUUID()}`,
  supplierRef: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  paymentMethod: 'PIX',
  grossValueCents: '100000',
  retentions: [],
  registeredTaxes: [],
  dueDate: '2026-12-31',
  asDraft: false,
});

const bearerWriter = { authorization: `Bearer ${WRITER}` };
const bearerApprover = { authorization: `Bearer ${APPROVER}` };

describe('FIN-LISTAGEM-TIMELINE — version round-trip (optimistic lock na borda HTTP)', () => {
  it('CVR-001: POST cria → resposta inclui version: 0', async () => {
    const res = await request(handle.app).post('/api/v2/financial/documents', {
      headers: bearerWriter,
      json: nfseBody(),
    });
    assert.equal(res.status, 201, res.text);
    const body = res.json() as { id: string; version: number };
    assert.ok(typeof body.id === 'string', 'id deve ser string');
    assert.equal(
      body.version,
      0,
      `version deve ser 0 na criação, recebeu: ${String(body.version)}`,
    );
  });

  it('CVR-002: GET /:id após criação → version: 0 coerente', async () => {
    const createRes = await request(handle.app).post('/api/v2/financial/documents', {
      headers: bearerWriter,
      json: nfseBody(),
    });
    assert.equal(createRes.status, 201, createRes.text);
    const docId = (createRes.json() as { id: string }).id;

    const getRes = await request(handle.app).get(`/api/v2/financial/documents/${docId}`, {
      headers: bearerWriter,
    });
    assert.equal(getRes.status, 200, getRes.text);
    const body = getRes.json() as { id: string; version: number };
    assert.equal(body.id, docId);
    assert.equal(
      body.version,
      0,
      `GET /:id deve retornar version: 0, recebeu: ${String(body.version)}`,
    );
  });

  it('CVR-003: PATCH com version lida da criação (0) → 200, resposta version: 1', async () => {
    const createRes = await request(handle.app).post('/api/v2/financial/documents', {
      headers: bearerWriter,
      json: nfseBody(),
    });
    assert.equal(createRes.status, 201, createRes.text);
    const created = createRes.json() as { id: string; version: number };
    assert.equal(created.version, 0);

    const patchRes = await request(handle.app).patch(`/api/v2/financial/documents/${created.id}`, {
      headers: bearerWriter,
      json: { version: created.version, grossValueCents: '150000' },
    });
    assert.equal(patchRes.status, 200, patchRes.text);
    const patched = patchRes.json() as { version: number };
    assert.equal(
      patched.version,
      1,
      `PATCH bem-sucedido deve retornar version: 1, recebeu: ${String(patched.version)}`,
    );
  });

  it('CVR-004: PATCH com version stale (0 enquanto atual é 1) → 409 document-version-conflict', async () => {
    const createRes = await request(handle.app).post('/api/v2/financial/documents', {
      headers: bearerWriter,
      json: nfseBody(),
    });
    assert.equal(createRes.status, 201, createRes.text);
    const docId = (createRes.json() as { id: string }).id;

    const first = await request(handle.app).patch(`/api/v2/financial/documents/${docId}`, {
      headers: bearerWriter,
      json: { version: 0, grossValueCents: '150000' },
    });
    assert.equal(first.status, 200, first.text);

    const stale = await request(handle.app).patch(`/api/v2/financial/documents/${docId}`, {
      headers: bearerWriter,
      json: { version: 0, grossValueCents: '200000' },
    });
    assert.equal(
      stale.status,
      409,
      `PATCH com versão stale deve retornar 409, recebeu: ${stale.status} ${stale.text}`,
    );
  });

  it('CVR-005: approve com version atual (1) → 200, resposta version: 2', async () => {
    const createRes = await request(handle.app).post('/api/v2/financial/documents', {
      headers: bearerApprover,
      json: nfseBody(),
    });
    assert.equal(createRes.status, 201, createRes.text);
    const docId = (createRes.json() as { id: string }).id;

    const patchRes = await request(handle.app).patch(`/api/v2/financial/documents/${docId}`, {
      headers: bearerApprover,
      json: { version: 0, grossValueCents: '150000' },
    });
    assert.equal(patchRes.status, 200, patchRes.text);
    const afterPatch = patchRes.json() as { version: number };
    assert.equal(afterPatch.version, 1);

    const approveRes = await request(handle.app).post(
      `/api/v2/financial/documents/${docId}/approve`,
      { headers: bearerApprover, json: { version: afterPatch.version } },
    );
    assert.equal(approveRes.status, 200, approveRes.text);
    const approved = approveRes.json() as { status: string; version: number };
    assert.equal(approved.status, 'Approved');
    assert.equal(
      approved.version,
      2,
      `approve deve retornar version: 2, recebeu: ${String(approved.version)}`,
    );
  });

  it('CVR-007: create→PATCH→approve→undo-approval (correto) → 200 com version: 3', async () => {
    const createRes = await request(handle.app).post('/api/v2/financial/documents', {
      headers: bearerApprover,
      json: nfseBody(),
    });
    assert.equal(createRes.status, 201, createRes.text);
    const docId = (createRes.json() as { id: string }).id;

    const patchRes = await request(handle.app).patch(`/api/v2/financial/documents/${docId}`, {
      headers: bearerApprover,
      json: { version: 0, grossValueCents: '150000' },
    });
    assert.equal(patchRes.status, 200, patchRes.text);
    assert.equal((patchRes.json() as { version: number }).version, 1);

    const approveRes = await request(handle.app).post(
      `/api/v2/financial/documents/${docId}/approve`,
      { headers: bearerApprover, json: { version: 1 } },
    );
    assert.equal(approveRes.status, 200, approveRes.text);
    assert.equal((approveRes.json() as { version: number }).version, 2);

    const undoRes = await request(handle.app).post(
      `/api/v2/financial/documents/${docId}/undo-approval`,
      { headers: bearerApprover, json: { version: 2 } },
    );
    assert.equal(undoRes.status, 200, undoRes.text);
    const undone = undoRes.json() as { version: number };
    assert.equal(
      undone.version,
      3,
      `undo-approval deve retornar version: 3, recebeu: ${String(undone.version)}`,
    );
  });

  it('CVR-008: undo-approval com version stale após ciclo completo → 409 document-version-conflict', async () => {
    const createRes = await request(handle.app).post('/api/v2/financial/documents', {
      headers: bearerApprover,
      json: nfseBody(),
    });
    assert.equal(createRes.status, 201, createRes.text);
    const docId = (createRes.json() as { id: string }).id;

    const patchRes = await request(handle.app).patch(`/api/v2/financial/documents/${docId}`, {
      headers: bearerApprover,
      json: { version: 0, grossValueCents: '150000' },
    });
    assert.equal(patchRes.status, 200, patchRes.text);

    const approveRes = await request(handle.app).post(
      `/api/v2/financial/documents/${docId}/approve`,
      { headers: bearerApprover, json: { version: 1 } },
    );
    assert.equal(approveRes.status, 200, approveRes.text);

    const undoRes = await request(handle.app).post(
      `/api/v2/financial/documents/${docId}/undo-approval`,
      { headers: bearerApprover, json: { version: 2 } },
    );
    assert.equal(undoRes.status, 200, undoRes.text);
    assert.equal((undoRes.json() as { version: number }).version, 3);

    const staleApprove = await request(handle.app).post(
      `/api/v2/financial/documents/${docId}/approve`,
      { headers: bearerApprover, json: { version: 2 } },
    );
    assert.equal(
      staleApprove.status,
      409,
      `approve com versão stale deve retornar 409, recebeu: ${staleApprove.status} ${staleApprove.text}`,
    );
    const errBody = staleApprove.json() as { error: { code: string } };
    assert.equal(
      errBody.error.code,
      'conflict',
      `código público do erro deve ser conflict, recebeu: ${errBody.error.code}`,
    );
  });

  it('CVR-006: GET /documents (lista) → cada item inclui version como número', async () => {
    const createRes = await request(handle.app).post('/api/v2/financial/documents', {
      headers: bearerWriter,
      json: nfseBody(),
    });
    assert.equal(createRes.status, 201, createRes.text);

    const listRes = await request(handle.app).get(
      '/api/v2/financial/documents?status=Open&page=1&pageSize=50',
      { headers: bearerWriter },
    );
    assert.equal(listRes.status, 200, listRes.text);
    const list = listRes.json() as { items: { version: number }[]; total: number };
    assert.ok(list.items.length >= 1, 'deve haver ao menos 1 item na lista');
    for (const item of list.items) {
      assert.equal(
        typeof item.version,
        'number',
        `item da listagem deve ter version: number, recebeu: ${String(item.version)}`,
      );
    }
  });
});
