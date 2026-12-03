import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomInt, randomUUID } from 'node:crypto';
import type { preHandlerAsyncHookHandler } from 'fastify';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import { err, ok } from '#src/shared/primitives/result.ts';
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

const freshAccessKey = (): string =>
  Array.from({ length: 44 }, () => String(randomInt(10))).join('');

const mask = (key: string): string => key.match(/.{1,4}/g)?.join(' ') ?? key;

const danfeBody = (supplierRef: string, accessKey: string, over: Record<string, unknown> = {}) => ({
  type: 'DANFE',
  documentNumber: '1245',
  series: '1',
  supplierRef,
  accessKey,
  paymentMethod: 'TED',
  grossValueCents: '842000',
  dueDate: '2026-12-30',
  ...over,
});

const nfseBody = (supplierRef: string, over: Record<string, unknown> = {}) => ({
  type: 'NFS-e',
  documentNumber: '14',
  series: '70000',
  supplierRef,
  paymentMethod: 'PIX',
  grossValueCents: '150000',
  dueDate: '2026-12-30',
  ...over,
});

interface ErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    duplicateReason?: string;
    existingDocumentId?: string;
  };
}

let app: Awaited<ReturnType<typeof buildApp>>;
let shutdown: () => Promise<void>;

before(async () => {
  const deps = await buildFinancialHttpDeps({ driver: 'memory' });
  app = await buildApp({
    config: readHttpConfig({ RATE_LIMIT_MAX: '10000' }),
    routes: [financialHttpPlugin(deps, { requireAuth, authorize })],
  });
  shutdown = deps.shutdown;
});

after(async () => {
  await app.close();
  await shutdown();
});

const post = (payload: Record<string, unknown>) =>
  app.inject({
    method: 'POST',
    url: '/api/v2/financial/documents',
    headers: { authorization: `Bearer ${WRITER}` },
    payload,
  });

const totalDocuments = async (): Promise<number> => {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v2/financial/documents?pageSize=100',
    headers: { authorization: `Bearer ${WRITER}` },
  });
  return (res.json() as { total: number }).total;
};

const duplicateCheck = (query: Record<string, string>, token = READER) =>
  app.inject({
    method: 'GET',
    url: `/api/v2/financial/documents/duplicate-check?${new URLSearchParams(query).toString()}`,
    headers: { authorization: `Bearer ${token}` },
  });

describe('financial/http — documento duplicado', () => {
  it('DANFE com chave já lançada → 409 com mensagem e o id do documento existente', async () => {
    const supplier = randomUUID();
    const key = freshAccessKey();
    const first = await post(danfeBody(supplier, key));
    assert.equal(first.statusCode, 201, first.body);
    const existingId = (first.json() as { id: string }).id;
    const totalBefore = await totalDocuments();

    const second = await post(danfeBody(supplier, key));

    assert.equal(second.statusCode, 409, second.body);
    const body = second.json() as ErrorBody;
    assert.equal(body.error.code, 'conflict');
    assert.equal(body.error.message, 'Já existe um documento lançado com esta chave de acesso.');
    assert.equal(body.error.duplicateReason, 'access-key');
    assert.equal(body.error.existingDocumentId, existingId);
    assert.equal(await totalDocuments(), totalBefore);
  });

  it('conflito de versão não traz duplicateReason nem existingDocumentId', async () => {
    const first = await post(nfseBody(randomUUID()));
    const id = (first.json() as { id: string }).id;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/v2/financial/documents/${id}`,
      headers: { authorization: `Bearer ${WRITER}` },
      payload: { version: 99, description: 'defasado' },
    });

    assert.equal(res.statusCode, 409, res.body);
    const body = res.json() as ErrorBody;
    assert.equal(body.error.code, 'conflict');
    assert.equal(body.error.duplicateReason, undefined);
    assert.equal(body.error.existingDocumentId, undefined);
  });

  it('rascunho de DANFE sem chave com o quarteto de DANFE já lançada → 409 pelo número', async () => {
    const supplier = randomUUID();
    const first = await post(danfeBody(supplier, freshAccessKey()));
    assert.equal(first.statusCode, 201, first.body);

    const draft = await post({ ...danfeBody(supplier, ''), asDraft: true });

    assert.equal(draft.statusCode, 409, draft.body);
    const body = draft.json() as ErrorBody;
    assert.equal(body.error.duplicateReason, 'number');
    assert.equal(body.error.existingDocumentId, (first.json() as { id: string }).id);
  });

  it('finalizar rascunho com os campos de documento já lançado → 409 com o id dele', async () => {
    const supplier = randomUUID();
    const first = await post(nfseBody(supplier));
    assert.equal(first.statusCode, 201, first.body);
    const draft = await post({ type: 'NFS-e', documentNumber: '14', asDraft: true });
    assert.equal(draft.statusCode, 201, draft.body);
    const draftId = (draft.json() as { id: string }).id;

    const res = await app.inject({
      method: 'POST',
      url: `/api/v2/financial/documents/${draftId}/submit`,
      headers: { authorization: `Bearer ${WRITER}` },
      payload: nfseBody(supplier),
    });

    assert.equal(res.statusCode, 409, res.body);
    const body = res.json() as ErrorBody;
    assert.equal(body.error.duplicateReason, 'number');
    assert.equal(body.error.existingDocumentId, (first.json() as { id: string }).id);
  });

  it('chave com espaços é reconhecida como a chave já lançada', async () => {
    const supplier = randomUUID();
    const key = freshAccessKey();
    const first = await post(danfeBody(supplier, key));
    assert.equal(first.statusCode, 201, first.body);

    const second = await post(danfeBody(supplier, mask(key)));

    assert.equal(second.statusCode, 409, second.body);
  });

  it('NFS-e com mesmo fornecedor, tipo, número e série → 409, mesmo mudando a forma de pagamento', async () => {
    const supplier = randomUUID();
    const first = await post(nfseBody(supplier));
    assert.equal(first.statusCode, 201, first.body);

    const second = await post(nfseBody(supplier, { paymentMethod: 'TED' }));

    assert.equal(second.statusCode, 409, second.body);
    const body = second.json() as ErrorBody;
    assert.equal(
      body.error.message,
      'Já existe um documento lançado com este fornecedor, tipo, número e série.',
    );
    assert.equal(body.error.duplicateReason, 'number');
    assert.equal(body.error.existingDocumentId, (first.json() as { id: string }).id);
  });

  it('NFS-e com série diferente → 201', async () => {
    const supplier = randomUUID();
    assert.equal((await post(nfseBody(supplier))).statusCode, 201);

    const second = await post(nfseBody(supplier, { series: '70001' }));

    assert.equal(second.statusCode, 201, second.body);
  });

  it('rascunho com a chave de documento já lançado → 409', async () => {
    const supplier = randomUUID();
    const key = freshAccessKey();
    assert.equal((await post(danfeBody(supplier, key))).statusCode, 201);

    const draft = await post({ ...danfeBody(supplier, key), asDraft: true });

    assert.equal(draft.statusCode, 409, draft.body);
  });
});

describe('financial/http — ingestão de documento duplicado', () => {
  it('409 com duplicateReason e o id do documento já lançado, lido do próprio arquivo', async () => {
    const deps = await buildFinancialHttpDeps({ driver: 'memory' });
    const supplier = randomUUID();
    const ingestApp = await buildApp({
      config: readHttpConfig({ RATE_LIMIT_MAX: '10000' }),
      routes: [
        financialHttpPlugin(
          {
            ...deps,
            ingestDocument: () => Promise.resolve(err('document-duplicate-number')),
            parseDocument: () =>
              Promise.resolve(
                ok({
                  resolvedVia: 'native-text',
                  supplierRef: supplier,
                  supplier: null,
                  result: { resolvedVia: 'native-text', type: 'NFS-e', documentNumber: '14' },
                }),
              ),
          },
          { requireAuth, authorize },
        ),
      ],
    });
    try {
      const first = await ingestApp.inject({
        method: 'POST',
        url: '/api/v2/financial/documents',
        headers: { authorization: `Bearer ${WRITER}` },
        payload: nfseBody(supplier, { series: undefined }),
      });
      assert.equal(first.statusCode, 201, first.body);

      const res = await ingestApp.inject({
        method: 'POST',
        url: '/api/v2/financial/documents/ingest?mimeType=application/pdf&fileName=nota.pdf',
        headers: { authorization: `Bearer ${WRITER}`, 'content-type': 'application/octet-stream' },
        payload: Buffer.from('%PDF-1.4\n%%EOF\n'),
      });

      assert.equal(res.statusCode, 409, res.body);
      const body = res.json() as ErrorBody;
      assert.equal(body.error.duplicateReason, 'number');
      assert.equal(body.error.existingDocumentId, (first.json() as { id: string }).id);
    } finally {
      await ingestApp.close();
      await deps.shutdown();
    }
  });
});

describe('financial/http — GET /documents/duplicate-check', () => {
  it('aponta o documento já lançado com a chave informada, mesmo mascarada', async () => {
    const supplier = randomUUID();
    const key = freshAccessKey();
    const first = await post(danfeBody(supplier, key));
    const existingId = (first.json() as { id: string }).id;

    const res = await duplicateCheck({ type: 'DANFE', accessKey: mask(key) });

    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      duplicate: true,
      reason: 'access-key',
      existingDocumentId: existingId,
      message: 'Já existe um documento lançado com esta chave de acesso.',
    });
  });

  it('o documento em edição não é duplicata de si mesmo', async () => {
    const supplier = randomUUID();
    const key = freshAccessKey();
    const first = await post(danfeBody(supplier, key));
    const existingId = (first.json() as { id: string }).id;

    const res = await duplicateCheck({ type: 'DANFE', accessKey: key, documentId: existingId });

    assert.equal(res.statusCode, 200, res.body);
    assert.equal((res.json() as { duplicate: boolean }).duplicate, false);
  });

  it('sem documento igual → duplicate false', async () => {
    const res = await duplicateCheck({
      type: 'NFS-e',
      supplierRef: randomUUID(),
      documentNumber: '1',
    });

    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), {
      duplicate: false,
      reason: null,
      existingDocumentId: null,
      message: null,
    });
  });

  it('sem permissão de leitura → 403', async () => {
    const res = await duplicateCheck({ type: 'DANFE', accessKey: freshAccessKey() }, 'outra');

    assert.equal(res.statusCode, 403, res.body);
  });

  it('tipo inválido → 400', async () => {
    const res = await duplicateCheck({ type: 'XPTO' });

    assert.equal(res.statusCode, 400, res.body);
  });
});
