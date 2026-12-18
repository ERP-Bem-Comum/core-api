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
const PLAIN = 'none';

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

const nfseBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'NFS-e',
  documentNumber: `NFS-TL-${randomUUID()}`,
  supplierRef: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  paymentMethod: 'PIX',
  grossValueCents: '100000',
  retentions: [],
  registeredTaxes: [],
  dueDate: '2026-12-31',
  asDraft: false,
  ...overrides,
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

const post = (body: Record<string, unknown>) =>
  request(handle.app).post('/api/v2/financial/documents', { token: WRITER, json: body });
const timeline = (id: string, perms = WRITER) =>
  request(handle.app).get(`/api/v2/financial/documents/${id}/timeline`, { token: perms });

interface TimelineBody {
  entries: {
    eventType: string;
    target: { kind: string; id: string };
    occurredAt: string;
    actor: string | null;
    changes: { field: string; before: string | null; after: string | null }[];
  }[];
}

describe('FIN-LISTAGEM-TIMELINE — GET /documents/:id/timeline (Time Travel)', () => {
  it('CT-014: trilha reflete criação→ajuste→aprovação com changes, em ordem cronológica', async () => {
    const created = await post(nfseBody());
    assert.equal(created.status, 201, created.text);
    const id = (created.json() as { id: string }).id;

    const patch = await request(handle.app).patch(`/api/v2/financial/documents/${id}`, {
      token: WRITER,
      json: { version: 0, grossValueCents: '200000' },
    });
    assert.equal(patch.status, 200, patch.text);

    const approve = await request(handle.app).post(`/api/v2/financial/documents/${id}/approve`, {
      token: APPROVER,
      json: { version: 1 },
    });
    assert.equal(approve.status, 200, approve.text);

    const res = await timeline(id);
    assert.equal(res.status, 200, res.text);
    const body = res.json() as TimelineBody;
    assert.ok(body.entries.length >= 3, 'criação + ajuste + aprovação geram ao menos 3 marcos');

    const times = body.entries.map((e) => new Date(e.occurredAt).getTime());
    for (let i = 1; i < times.length; i++) {
      assert.ok(times[i]! >= times[i - 1]!, 'entradas em ordem cronológica');
    }

    const hasGrossChange = body.entries.some((e) =>
      e.changes.some(
        (c) => c.field === 'grossValue' && c.before === '100000' && c.after === '200000',
      ),
    );
    assert.ok(hasGrossChange, 'ajuste registra grossValue 100000 → 200000');

    const hasStatusChange = body.entries.some((e) =>
      e.changes.some((c) => c.field === 'status' && c.after === 'Approved'),
    );
    assert.ok(hasStatusChange, 'aprovação registra transição de status para Approved');
  });

  it('CT-015: timeline de documento inexistente → 404', async () => {
    const res = await timeline('ffffffff-ffff-4fff-8fff-ffffffffffff');
    assert.equal(res.status, 404);
  });

  it('CT-016: sem fiscal-document:read → 403', async () => {
    const created = await post(nfseBody());
    const id = (created.json() as { id: string }).id;
    const res = await timeline(id, PLAIN);
    assert.equal(res.status, 403);
  });
});
