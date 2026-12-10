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

const READER = 'remittance:read';
const TEST_USER_ID = '99999999-9999-4999-8999-999999999999';
const REMITTANCE_ID = '11111111-1111-4111-8111-111111111111';
const MALFORMED_ID = 'nao-e-uuid';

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

type AppHandle = Readonly<{
  app: Awaited<ReturnType<typeof buildApp>>;
  teardown: () => Promise<void>;
}>;

const buildWithNodeEnv = async (nodeEnv: string | undefined): Promise<AppHandle> => {
  const original = process.env['NODE_ENV'];
  if (nodeEnv === undefined) delete process.env['NODE_ENV'];
  else process.env['NODE_ENV'] = nodeEnv;

  try {
    const base = await buildFinancialHttpDeps({ driver: 'memory' });
    const app = await buildApp({
      config: readHttpConfig({ RATE_LIMIT_MAX: '10000' }),
      routes: [financialHttpPlugin(base, { requireAuth, authorize })],
    });
    return {
      app,
      teardown: async () => {
        await app.close();
        await base.shutdown();
      },
    };
  } finally {
    if (original === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = original;
  }
};

let homolog: AppHandle;
let producao: AppHandle;

before(async () => {
  homolog = await buildWithNodeEnv('homologation');
  producao = await buildWithNodeEnv('production');
});

after(async () => {
  await homolog.teardown();
  await producao.teardown();
});

describe('financial/http — download da remessa existe FORA de produção', () => {
  it('id malformado responde 400: a rota está registrada e o use case rodou', async () => {
    const res = await homolog.app.inject({
      method: 'GET',
      url: `/api/v2/financial/remittances/${MALFORMED_ID}/file`,
      headers: { authorization: `Bearer ${READER}` },
    });

    assert.equal(res.statusCode, 400);
  });

  it('remessa inexistente responde 404 com o código de domínio', async () => {
    const res = await homolog.app.inject({
      method: 'GET',
      url: `/api/v2/financial/remittances/${REMITTANCE_ID}/file`,
      headers: { authorization: `Bearer ${READER}` },
    });

    assert.equal(res.statusCode, 404);
    assert.match(res.body, /Remessa não encontrada/);
  });

  it('sem a permissão de leitura de remessa responde 403', async () => {
    const res = await homolog.app.inject({
      method: 'GET',
      url: `/api/v2/financial/remittances/${REMITTANCE_ID}/file`,
      headers: { authorization: 'Bearer document:read' },
    });

    assert.equal(res.statusCode, 403);
  });

  it('sem token responde 401', async () => {
    const res = await homolog.app.inject({
      method: 'GET',
      url: `/api/v2/financial/remittances/${REMITTANCE_ID}/file`,
    });

    assert.equal(res.statusCode, 401);
  });
});

describe('financial/http — a rota de download EXISTE em produção (#822)', () => {
  it('em produção o id malformado dá 400, como em homologação — a rota responde', async () => {
    const res = await producao.app.inject({
      method: 'GET',
      url: `/api/v2/financial/remittances/${MALFORMED_ID}/file`,
      headers: { authorization: `Bearer ${READER}` },
    });

    assert.equal(res.statusCode, 400, 'a rota tem de existir em produção (#822)');
  });

  it('em produção a rota continua exigindo a permissão — 403 sem ela', async () => {
    const res = await producao.app.inject({
      method: 'GET',
      url: `/api/v2/financial/remittances/${REMITTANCE_ID}/file`,
      headers: { authorization: 'Bearer document:read' },
    });

    assert.equal(res.statusCode, 403);
  });

  it('em produção a rota continua exigindo token — 401 sem ele', async () => {
    const res = await producao.app.inject({
      method: 'GET',
      url: `/api/v2/financial/remittances/${REMITTANCE_ID}/file`,
    });

    assert.equal(res.statusCode, 401);
  });

  it('a rota IRMÃ de detalhe também responde em produção', async () => {
    const res = await producao.app.inject({
      method: 'GET',
      url: `/api/v2/financial/remittances/${REMITTANCE_ID}`,
      headers: { authorization: `Bearer ${READER}` },
    });

    assert.equal(res.statusCode, 404);
    assert.match(
      res.body,
      /Remessa não encontrada/,
      '404 VAZIO aqui significaria app mal montado, não remessa inexistente',
    );
  });
});
