import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import process from 'node:process';
import type { preHandlerAsyncHookHandler } from 'fastify';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import {
  financialHttpPlugin,
  buildFinancialHttpDeps,
} from '#src/modules/financial/public-api/http.ts';
import { createInMemoryRemittancePaymentReader } from '#src/modules/financial/adapters/persistence/repos/remittance-payment-reader.in-memory.ts';
import { createInMemoryRemittanceRepository } from '#src/modules/financial/adapters/persistence/repos/remittance-repository.in-memory.ts';

const GENERATOR = 'remittance:generate';
const READER_ONLY = 'remittance:read';
const TEST_USER_ID = '99999999-9999-4999-8999-999999999999';

const URL = '/api/v2/financial/remittances';
const DOC_A = '11111111-1111-4111-8111-111111111111';
const DOC_B = '22222222-2222-4222-8222-222222222222';
const DOC_GUIA = '33333333-3333-4333-8333-333333333333';
const DOC_LIVRE = '55555555-5555-4555-8555-555555555555';
const DOC_NAO_APROVADO = '66666666-6666-4666-8666-666666666666';
const ACCOUNT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const PAYMENT_DATE = new Date(Date.UTC(2026, 8, 10));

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

const bearer = (perms: string) => ({ authorization: `Bearer ${perms}` });

const payments = createInMemoryRemittancePaymentReader([
  {
    payableId: DOC_A,
    documentId: DOC_A,
    route: 'transfer',
    payee: {
      name: 'FORNECEDOR UM',
      documentType: '2',
      document: '12345678000199',
      bankCode: '341',
      agency: '04321',
      agencyDigit: '0',
      accountNumber: '000000112234',
      accountDigit: '4',
    },
    valueCents: 150_00,
    paymentDate: PAYMENT_DATE,
  },
  {
    payableId: DOC_B,
    documentId: DOC_B,
    route: 'billet',
    barcode: '23791234500000150000123456789012345678901234',
    beneficiaryName: 'FORNECEDOR DOIS',
    beneficiaryDocumentType: '2',
    beneficiaryDocument: '98765432000122',
    dueDate: PAYMENT_DATE,
    valueCents: 90_00,
    paymentDate: PAYMENT_DATE,
  },
  {
    payableId: DOC_GUIA,
    documentId: DOC_GUIA,
    route: 'tax-guide',
    valueCents: 40_00,
    paymentDate: PAYMENT_DATE,
  },
  {
    payableId: DOC_LIVRE,
    documentId: DOC_LIVRE,
    route: 'billet',
    barcode: '23791234500000200000123456789012345678901234',
    beneficiaryName: 'FORNECEDOR TRES',
    beneficiaryDocumentType: '2',
    beneficiaryDocument: '98765432000133',
    dueDate: PAYMENT_DATE,
    valueCents: 20_00,
    paymentDate: PAYMENT_DATE,
  },
  {
    payableId: DOC_NAO_APROVADO,
    documentId: DOC_NAO_APROVADO,
    route: 'billet',
    barcode: '23791234500000250000123456789012345678901234',
    beneficiaryName: 'FORNECEDOR QUATRO',
    beneficiaryDocumentType: '2',
    beneficiaryDocument: '98765432000144',
    dueDate: PAYMENT_DATE,
    valueCents: 25_00,
    paymentDate: PAYMENT_DATE,
  },
]);

interface AppHandle {
  app: Awaited<ReturnType<typeof buildApp>>;
  teardown: () => Promise<void>;
}
let handle: AppHandle;
let cedenteAccountId = ACCOUNT_ID;

/**
 * `authorizeHook` parametrizável para o bloco da guarda (#634): ele precisa de um app cujo
 * `authorize` SIMULE o bypass — no-op salvo `{ strict: true }` —, e o fake do topo cobra a permissão
 * sempre. Default preserva o comportamento de todos os outros casos deste arquivo.
 */
const buildHandle = async (
  authorizeHook: (permissionName: string) => preHandlerAsyncHookHandler = authorize,
): Promise<AppHandle> => {
  const deps = await buildFinancialHttpDeps({
    driver: 'memory',
    remittancePaymentReader: payments,
    remittanceRepo: createInMemoryRemittanceRepository({
      payableStatuses: Object.fromEntries(
        [DOC_A, DOC_B, DOC_GUIA, DOC_LIVRE].map((id) => [id, 'Approved' as const]),
      ),
    }),
  });
  const config = readHttpConfig({ RATE_LIMIT_MAX: '10000' });
  const app = await buildApp({
    config,
    routes: [financialHttpPlugin(deps, { requireAuth, authorize: authorizeHook })],
  });
  return {
    app,
    teardown: async () => {
      await app.close();
      await deps.shutdown();
    },
  };
};

/** Cria a conta-cedente que a remessa debita, pela própria borda. */
const seedCedenteAccount = async (): Promise<string> => {
  const res = await handle.app.inject({
    method: 'POST',
    url: '/api/v2/financial/cedente-accounts',
    headers: bearer('bank-account:write'),
    payload: {
      bankCode: '237',
      bankName: 'Bradesco',
      type: 'corrente',
      agency: '1234',
      accountNumber: '567890',
      accountDigit: '1',
      document: '12345678000190',
      nickname: 'Conta principal',
      convenio: '000000',
    },
  });
  assert.equal(res.statusCode, 201, res.body);
  return (res.json() as { id: string }).id;
};

before(async () => {
  handle = await buildHandle();
  cedenteAccountId = await seedCedenteAccount();
});

after(async () => {
  await handle.teardown();
});

const generate = async (payableIds: readonly string[], perms = GENERATOR) =>
  handle.app.inject({
    method: 'POST',
    url: URL,
    headers: bearer(perms),
    payload: { cedenteAccountId, payableIds },
  });

describe('financial/http — POST /remittances (#720) · RBAC', () => {
  it('sem Authorization → 401', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: URL,
      payload: { cedenteAccountId, payableIds: [DOC_A] },
    });
    assert.equal(res.statusCode, 401, res.body);
  });

  it('CA3: token com apenas remittance:read → 403', async () => {
    const res = await generate([DOC_A], READER_ONLY);
    assert.equal(res.statusCode, 403, res.body);
  });
});

describe('financial/http — POST /remittances (#720) · geração', () => {
  it('CA2: gera o arquivo e devolve remessa, NSA e nome', async () => {
    const res = await generate([DOC_A]);
    assert.equal(res.statusCode, 201, res.body);

    const body = res.json() as {
      files: {
        remittanceId: string;
        fileName: string;
        objectKey: string;
        nsa: number;
        totalCents: string;
        lineCount: number;
      }[];
    };
    assert.equal(body.files.length, 1);

    const [file] = body.files;
    assert.ok(file);
    assert.ok(file.remittanceId.length > 0);
    assert.ok(file.fileName.length > 0);
    assert.ok(file.objectKey.startsWith('saida/'), file.objectKey);
    assert.equal(file.nsa, 1);
    assert.equal(file.totalCents, '15000');
  });

  it('o NSA avança a cada remessa, e não se repete', async () => {
    const res = await generate([DOC_B]);
    assert.equal(res.statusCode, 201, res.body);
    assert.equal((res.json() as { files: { nsa: number }[] }).files[0]?.nsa, 2);
  });

  it('recusa com 409 documento já incluído em remessa viva', async () => {
    const res = await generate([DOC_A]);
    assert.equal(res.statusCode, 409, res.body);
  });

  it('CA5: título de rota sem emissor recusa com mensagem própria', async () => {
    const res = await generate([DOC_GUIA]);
    assert.equal(res.statusCode, 422, res.body);

    const body = res.json() as { error: { message: string } };
    assert.match(body.error.message, /forma de pagamento ainda não é emitida/i);
  });

  it('#736: recusa com 409 documento não aprovado', async () => {
    payments.setNotApproved([DOC_NAO_APROVADO]);
    try {
      const res = await generate([DOC_NAO_APROVADO]);
      assert.equal(res.statusCode, 409, res.body);

      const body = res.json() as { error: { message: string } };
      assert.match(body.error.message, /não aprovado/i);
    } finally {
      payments.setNotApproved([]);
    }
  });
});

describe('financial/http — POST /remittances (#720) · borda', () => {
  it('recusa seleção vazia com 400', async () => {
    const res = await generate([]);
    assert.equal(res.statusCode, 400, res.body);
  });

  it('recusa conta-cedente que não é uuid com 400', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: URL,
      headers: bearer(GENERATOR),
      payload: { cedenteAccountId: 'nao-e-uuid', payableIds: [DOC_A] },
    });
    assert.equal(res.statusCode, 400, res.body);
  });

  it('recusa corpo que tenta informar a forma de lançamento', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: URL,
      headers: bearer(GENERATOR),
      payload: { cedenteAccountId, payableIds: [DOC_A], launchForm: '41' },
    });
    assert.equal(res.statusCode, 400, res.body);
  });
});

describe('financial/http — POST /remittances · conta-cedente sem convênio (#722)', () => {
  let accountId = '';

  before(async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: '/api/v2/financial/cedente-accounts',
      headers: bearer('bank-account:write'),
      payload: {
        bankCode: '237',
        bankName: 'Bradesco',
        type: 'corrente',
        agency: '4321',
        accountNumber: '098765',
        accountDigit: '2',
        document: '12345678000190',
        nickname: 'Conta sem convenio',
      },
    });
    assert.equal(res.statusCode, 201, res.body);
    accountId = (res.json() as { id: string }).id;
  });

  it('recusa com erro que o operador consegue agir, não com falha interna', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: URL,
      headers: bearer(GENERATOR),
      payload: { cedenteAccountId: accountId, payableIds: [DOC_LIVRE] },
    });

    assert.equal(res.statusCode, 422, res.body);
    const body = res.json() as { error: { code: string; message: string } };
    assert.equal(body.error.code, 'unprocessable');
    assert.match(body.error.message, /convênio/i);
    assert.match(body.error.message, /cadastro da conta/i);
  });

  it('depois de preencher o convênio, a conta gera — e o NSA começa em 1', async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const frustrada = await handle.app.inject({
        method: 'POST',
        url: URL,
        headers: bearer(GENERATOR),
        payload: { cedenteAccountId: accountId, payableIds: [DOC_LIVRE] },
      });
      assert.equal(frustrada.statusCode, 422, frustrada.body);
    }

    const fix = await handle.app.inject({
      method: 'PATCH',
      url: `/api/v2/financial/cedente-accounts/${accountId}`,
      headers: bearer('bank-account:write'),
      payload: { convenio: '999999' },
    });
    assert.equal(fix.statusCode, 200, fix.body);

    const res = await handle.app.inject({
      method: 'POST',
      url: URL,
      headers: bearer(GENERATOR),
      payload: { cedenteAccountId: accountId, payableIds: [DOC_LIVRE] },
    });
    assert.equal(res.statusCode, 201, res.body);
    const body = res.json() as { files: readonly { nsa: number }[] };
    assert.equal(body.files.length, 1);
    assert.equal(body.files[0]?.nsa, 1);
  });

  it('o convênio preenche uma vez: trocar é recusado com 409', async () => {
    const res = await handle.app.inject({
      method: 'PATCH',
      url: `/api/v2/financial/cedente-accounts/${accountId}`,
      headers: bearer('bank-account:write'),
      payload: { convenio: '9999999' },
    });

    assert.equal(res.statusCode, 409, res.body);
    const body = res.json() as { error: { message: string } };
    assert.match(body.error.message, /não pode ser trocado/i);
  });
});

describe('financial/http — POST /remittances (#720) · guarda do bypass (#634)', () => {
  const originalMode = process.env['AUTH_RBAC_MODE'];

  before(() => {
    process.env['AUTH_RBAC_MODE'] = 'bypass';
  });

  after(() => {
    if (originalMode === undefined) delete process.env['AUTH_RBAC_MODE'];
    else process.env['AUTH_RBAC_MODE'] = originalMode;
  });

  const bypassAuthorize = (): preHandlerAsyncHookHandler => (): Promise<undefined> =>
    Promise.resolve(undefined);

  let bypassHandle: AppHandle;
  let bypassAccountId: string;

  before(async () => {
    bypassHandle = await buildHandle(bypassAuthorize);
    const seeded = await bypassHandle.app.inject({
      method: 'POST',
      url: '/api/v2/financial/cedente-accounts',
      headers: bearer('sem-permissao-alguma'),
      payload: {
        bankCode: '237',
        bankName: 'Bradesco',
        type: 'corrente',
        agency: '1234',
        accountNumber: '567890',
        accountDigit: '1',
        document: '12345678000190',
        nickname: 'Conta bypass',
        convenio: '000000',
      },
    });
    assert.equal(seeded.statusCode, 201, seeded.body);
    bypassAccountId = (seeded.json() as { id: string }).id;
  });

  after(async () => {
    await bypassHandle.teardown();
  });

  it('sob bypass, QUALQUER autenticado gera remessa — inclusive sem a permissão', async () => {
    const res = await bypassHandle.app.inject({
      method: 'POST',
      url: URL,
      headers: bearer('nenhuma-permissao'),
      payload: { cedenteAccountId: bypassAccountId, payableIds: [DOC_B] },
    });

    assert.ok(
      res.statusCode === 201 || res.statusCode === 409,
      `esperado 201 ou 409, veio ${String(res.statusCode)}: ${res.body}`,
    );
    assert.notEqual(res.statusCode, 403, 'sob bypass a permissão NÃO é cobrada — por decisão');
  });

  it('a autenticação SOBREVIVE ao bypass — sem token continua 401', async () => {
    const res = await bypassHandle.app.inject({
      method: 'POST',
      url: URL,
      payload: { cedenteAccountId: bypassAccountId, payableIds: [DOC_B] },
    });

    assert.equal(res.statusCode, 401, res.body);
  });

  it('o DESCARTE responde sob bypass — a assimetria com a geração é deliberada', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: `${URL}/11111111-1111-4111-8111-111111111111/discard`,
      headers: bearer(GENERATOR),
      payload: { reason: 'remessa presa; devolvendo os titulos' },
    });

    assert.notEqual(
      res.statusCode,
      503,
      `a rota de descarte NÃO pode recusar sob bypass: ${res.body}`,
    );
    assert.equal(res.statusCode, 404, res.body);

    const body = res.json() as { error: { code: string; requestId?: string } };
    assert.equal(body.error.code, 'not-found');
    assert.ok(
      typeof body.error.requestId === 'string' && body.error.requestId.length > 0,
      'requestId presente também no 404 — o contrato do envelope vale nos dois lados',
    );
  });

  it('o pré-voo continua respondendo sob bypass', async () => {
    const res = await handle.app.inject({
      method: 'POST',
      url: '/api/v2/financial/remittances:preview',
      headers: bearer(READER_ONLY),
      payload: { cedenteAccountId, payableIds: [DOC_A] },
    });
    assert.equal(res.statusCode, 200, res.body);
  });
});
