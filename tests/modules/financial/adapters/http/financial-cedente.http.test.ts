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
const WRITER = 'bank-account:write,bank-account:read';
const READER = 'bank-account:read';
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

interface AppHandle {
  app: Awaited<ReturnType<typeof buildApp>>;
  teardown: () => Promise<void>;
}

let handle: AppHandle;

before(async () => {
  const base = await buildFinancialHttpDeps({ driver: 'memory' });
  const config = readHttpConfig({ RATE_LIMIT_MAX: '10000' });
  const app = await buildApp({
    config,
    routes: [financialHttpPlugin(base, { requireAuth, authorize })],
  });
  handle = {
    app,
    teardown: async () => {
      await app.close();
      await base.shutdown();
    },
  };
});

after(async () => {
  await handle.teardown();
});

const body = (over: Record<string, unknown> = {}) => ({
  bankCode: '237',
  bankName: 'Bradesco',
  type: 'corrente',
  agency: '1234',
  accountNumber: '567890',
  accountDigit: '1',
  document: '12345678000190',
  nickname: 'Conta principal',
  ...over,
});

describe('financial/http — cedente-accounts (019) — W0 RED', () => {
  it('CA-US1: POST /cedente-accounts → 201', async () => {
    const res = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body(),
    });
    assert.equal(res.status, 201, res.text);
  });

  it('CA-US1: GET /cedente-accounts → 200 (lista)', async () => {
    const res = await request(handle.app).get('/api/v2/financial/cedente-accounts', {
      token: READER,
    });
    assert.equal(res.status, 200, res.text);
  });

  it('#89c F1: GET lista expõe currentBalanceCents (= abertura quando sem extratos)', async () => {
    const created = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({
        accountNumber: '778899',
        nickname: 'Conta com saldo',
        openingBalanceCents: '50000',
        openingBalanceDate: '2026-01-01',
      }),
    });
    assert.equal(created.status, 201, created.text);
    const id = (created.json() as { id: string }).id;

    const res = await request(handle.app).get('/api/v2/financial/cedente-accounts', {
      token: READER,
    });
    assert.equal(res.status, 200, res.text);
    const items = res.json() as readonly { id: string; currentBalanceCents: string | null }[];
    const item = items.find((a) => a.id === id);
    assert.ok(item, 'conta criada deve aparecer na lista');
    assert.equal(item.currentBalanceCents, '50000');
  });

  it('#856: o DV da agência entra no POST e volta na leitura', async () => {
    const created = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({ accountNumber: '445566', agencyDigit: '5', nickname: 'Conta com DV' }),
    });
    assert.equal(created.status, 201, created.text);
    assert.equal((created.json() as { agencyDigit: string | null }).agencyDigit, '5');

    const id = (created.json() as { id: string }).id;
    const read = await request(handle.app).get(`/api/v2/financial/cedente-accounts/${id}`, {
      token: READER,
    });
    assert.equal(read.status, 200, read.text);
    assert.equal((read.json() as { agencyDigit: string | null }).agencyDigit, '5');
  });

  it('#856: conta sem DV é criada, e a leitura devolve null', async () => {
    const created = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({ accountNumber: '556677', nickname: 'Conta sem DV' }),
    });
    assert.equal(created.status, 201, created.text);
    assert.equal((created.json() as { agencyDigit: string | null }).agencyDigit, null);
  });

  it('#856: o PATCH preenche o DV de uma conta que nasceu sem ele', async () => {
    const created = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({ accountNumber: '667788', nickname: 'Conta a completar' }),
    });
    assert.equal(created.status, 201, created.text);
    const id = (created.json() as { id: string }).id;

    const patched = await request(handle.app).patch(`/api/v2/financial/cedente-accounts/${id}`, {
      token: WRITER,
      json: { agencyDigit: '7' },
    });
    assert.equal(patched.status, 200, patched.text);
    assert.equal((patched.json() as { agencyDigit: string | null }).agencyDigit, '7');
  });

  it('#995 B8.2: o PATCH aceita convênio VAZIO — 400 aqui significa o `min(1)` de volta', async () => {
    const created = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({ accountNumber: '991122', nickname: 'Conta a desativar' }),
    });
    assert.equal(created.status, 201, created.text);
    const id = (created.json() as { id: string }).id;

    const patched = await request(handle.app).patch(`/api/v2/financial/cedente-accounts/${id}`, {
      token: WRITER,
      json: { convenio: '' },
    });

    assert.notEqual(
      patched.status,
      400,
      'o schema recusou a string vazia — o `min(1)` voltou ao `editCedenteAccountBodySchema`',
    );
  });

  const createAccount = async (over: Record<string, unknown>) => {
    const res = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body(over),
    });
    assert.equal(res.status, 201, res.text);
    return (res.json() as { id: string }).id;
  };

  const transition = async (id: string, path: 'close' | 'reopen') =>
    request(handle.app).post(`/api/v2/financial/cedente-accounts/${id}/${path}`, { token: WRITER });

  const remove = async (id: string) =>
    request(handle.app).delete(`/api/v2/financial/cedente-accounts/${id}`, { token: WRITER });

  it('#995 B1: encerrar e REABRIR devolve a conta ao ativo', async () => {
    const id = await createAccount({ accountNumber: '770011', nickname: 'Conta a reabrir' });
    assert.equal((await transition(id, 'close')).status, 200);

    const reopened = await transition(id, 'reopen');
    assert.equal(reopened.status, 200, reopened.text);
    assert.equal((reopened.json() as { status: string }).status, 'Active');
  });

  it('#995 B2: reabrir conta ATIVA → 409', async () => {
    const id = await createAccount({ accountNumber: '770022', nickname: 'Conta ativa' });

    const res = await transition(id, 'reopen');
    assert.equal(res.status, 409, res.text);
  });

  it('#995 B3: excluir conta ATIVA → 409 (encerre antes)', async () => {
    const id = await createAccount({ accountNumber: '770033', nickname: 'Conta ativa' });

    const res = await remove(id);
    assert.equal(res.status, 409, res.text);
  });

  it('#995 B4/B5: a conta excluída sai da lista, LIBERA a chave, e segue legível por id', async () => {
    const naturalKey = { accountNumber: '770044', nickname: 'Conta a excluir' };
    const id = await createAccount(naturalKey);
    assert.equal((await transition(id, 'close')).status, 200);

    const deleted = await remove(id);
    assert.equal(deleted.status, 200, deleted.text);
    assert.equal((deleted.json() as { status: string }).status, 'Deleted');

    const list = await request(handle.app).get('/api/v2/financial/cedente-accounts', {
      token: READER,
    });
    assert.equal(list.status, 200);
    const ids = (list.json() as readonly { id: string }[]).map((a) => a.id);
    assert.ok(!ids.includes(id), 'a conta excluída continua aparecendo na listagem');

    const recreated = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body(naturalKey),
    });
    assert.equal(
      recreated.status,
      201,
      `a chave natural continua presa pela conta excluída: ${recreated.text}`,
    );

    const read = await request(handle.app).get(`/api/v2/financial/cedente-accounts/${id}`, {
      token: READER,
    });
    assert.equal(read.status, 200, 'a conta excluída deixou de ser legível por id');
    assert.equal((read.json() as { status: string }).status, 'Deleted');
  });

  it('#995 B7: conta ENCERRADA continua ocupando a chave — o caminho é reabrir ou excluir', async () => {
    const naturalKey = { accountNumber: '770055', nickname: 'Conta encerrada' };
    const id = await createAccount(naturalKey);
    assert.equal((await transition(id, 'close')).status, 200);

    const recreated = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body(naturalKey),
    });
    assert.equal(recreated.status, 409, recreated.text);
  });

  it('#995 CA2: a mesma conta escrita de outro jeito é RECUSADA como duplicata', async () => {
    const legacy = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({
        bankCode: '7',
        agency: '1234-1',
        accountNumber: '0088123',
        accountDigit: '3',
        nickname: 'Conta migrada',
      }),
    });
    assert.equal(legacy.status, 201, legacy.text);

    const typed = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({
        bankCode: '007',
        agency: '1234',
        accountNumber: '88123',
        accountDigit: '3',
        nickname: 'Conta nova',
      }),
    });

    assert.equal(
      typed.status,
      409,
      `a duplicata entrou de novo — a chave natural voltou a comparar string crua: ${typed.text}`,
    );
  });

  it('#995 CA2: conta de OUTRA agência não é lida como duplicata', async () => {
    const first = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({ agency: '5001', accountNumber: '660011', nickname: 'Agência A' }),
    });
    assert.equal(first.status, 201, first.text);

    const second = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: WRITER,
      json: body({ agency: '5002', accountNumber: '660011', nickname: 'Agência B' }),
    });
    assert.equal(second.status, 201, second.text);
  });

  it('CA-US2: POST /cedente-accounts/:id/close → rota existe (≠ 404)', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const res = await request(handle.app).post(`/api/v2/financial/cedente-accounts/${id}/close`, {
      token: WRITER,
    });
    assert.notEqual(res.status, 404, `rota close deve existir (status=${res.status})`);
  });

  it('CA-US1: POST sem permissão write → 403', async () => {
    const res = await request(handle.app).post('/api/v2/financial/cedente-accounts', {
      token: READER,
      json: body(),
    });
    assert.equal(res.status, 403, res.text);
  });
});
