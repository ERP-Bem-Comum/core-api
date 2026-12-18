import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import {
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
} from '#src/modules/auth/public-api/http.ts';
import { actHttpPlugin, buildPartnersHttpDeps } from '#src/modules/partners/public-api/http.ts';
import { ACT_PERMISSION } from '#src/modules/partners/public-api/permissions.ts';

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const READER_EMAIL = 'act.reader@example.com';
const WRITER_EMAIL = 'act.writer@example.com';
const NOPERM_EMAIL = 'sem.permissao@example.com';
const UUID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';

const VALID_BODY = {
  actNumber: 'ACT-2026-001',
  name: 'Acordo de Cooperação Técnica X',
  email: 'contato@instituicao.org',
  cnpj: '11222333000181',
  corporateName: 'Instituição Parceira LTDA',
  fantasyName: 'IP',
  occupationArea: 'PARC',
  legalRepresentative: 'João Diretor',
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  hasFinancialTransfer: false,
  bankAccount: null,
  pixKey: null,
};

const makeApp = async () => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: {
      users: [
        { email: READER_EMAIL, password: STRONG, permissions: [ACT_PERMISSION.read] },
        {
          email: WRITER_EMAIL,
          password: STRONG,
          permissions: [ACT_PERMISSION.read, ACT_PERMISSION.write],
        },
      ],
    },
  });
  const partnersDeps = await buildPartnersHttpDeps({ driver: 'memory' });
  const requireAuth = makeRequireAuth(authDeps.verifyAccessToken);
  const app = await buildApp({
    routes: [
      authHttpPlugin(authDeps),
      {
        plugin: actHttpPlugin(partnersDeps, {
          requireAuth,
          authorize: authDeps.authorize,
        }),
        prefix: '/api/v1',
      },
    ],
  });
  const teardown = async (): Promise<void> => {
    await app.close();
    await partnersDeps.shutdown();
    await authDeps.shutdown();
  };
  return { app, teardown };
};

const login = async (app: Awaited<ReturnType<typeof buildApp>>, email: string): Promise<string> => {
  const res = await request(app).post('/api/v2/auth/login', { json: { email, password: STRONG } });
  return (res.json() as { accessToken: string }).accessToken;
};

const registerAndLogin = async (
  app: Awaited<ReturnType<typeof buildApp>>,
  email: string,
): Promise<string> => {
  await request(app).post('/api/v2/auth/register', { json: { email, password: STRONG } });
  return login(app, email);
};

/** POST /api/v1/acts e retorna o UUID criado via Location header. */
const createOne = async (
  app: Awaited<ReturnType<typeof buildApp>>,
  token: string,
  body = VALID_BODY,
): Promise<string> => {
  const res = await request(app).post('/api/v1/acts', { token, json: body });
  if (res.status !== 201) throw new Error(`createOne falhou: ${res.status} ${res.text}`);
  return res.headers['location']!.slice('/api/v1/acts/'.length);
};

describe('ACTS-HTTP — POST /api/v1/acts', () => {
  it('sem Authorization -> 401', async () => {
    const { app, teardown } = await makeApp();
    const res = await request(app).post('/api/v1/acts', { json: VALID_BODY });
    assert.equal(res.status, 401);
    await teardown();
  });

  it('autenticado sem act:write -> 403', async () => {
    const { app, teardown } = await makeApp();
    const token = await registerAndLogin(app, NOPERM_EMAIL);
    const res = await request(app).post('/api/v1/acts', { token, json: VALID_BODY });
    assert.equal(res.status, 403);
    await teardown();
  });

  it('body válido -> 201 + Location /api/v1/acts/{uuid}', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).post('/api/v1/acts', { token, json: VALID_BODY });
    assert.equal(res.status, 201);
    const location = res.headers['location'];
    assert.ok(typeof location === 'string' && location.startsWith('/api/v1/acts/'));
    await teardown();
  });

  it('actNumber duplicado -> 409', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const hdr = { authorization: `Bearer ${token}` };
    await request(app).post('/api/v1/acts', { headers: hdr, json: VALID_BODY });
    const dup = await request(app).post('/api/v1/acts', {
      headers: hdr,
      json: { ...VALID_BODY, corporateName: 'Outra Instituição LTDA' },
    });
    assert.equal(dup.status, 409);
    await teardown();
  });

  it('body fora do shape (cnpj com tamanho != 14) -> 400 (Zod)', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).post('/api/v1/acts', {
      token,
      json: { ...VALID_BODY, cnpj: '123' },
    });
    assert.equal(res.status, 400);
    await teardown();
  });

  it('CNPJ com DV inválido -> 422 (domínio)', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).post('/api/v1/acts', {
      token,
      json: { ...VALID_BODY, cnpj: '11111111111111' },
    });
    assert.equal(res.status, 422);
    await teardown();
  });

  it('repasse=true sem payment target -> 422 (domínio)', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).post('/api/v1/acts', {
      token,
      json: { ...VALID_BODY, hasFinancialTransfer: true, bankAccount: null, pixKey: null },
    });
    assert.equal(res.status, 422);
    await teardown();
  });

  it('vigência invertida (endDate < startDate) -> 422 (domínio)', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).post('/api/v1/acts', {
      token,
      json: { ...VALID_BODY, startDate: '2026-12-31', endDate: '2026-01-01' },
    });
    assert.equal(res.status, 422);
    await teardown();
  });
});

describe('ACTS-HTTP — GET /api/v1/acts', () => {
  it('sem Authorization -> 401', async () => {
    const { app, teardown } = await makeApp();
    const res = await request(app).get('/api/v1/acts');
    assert.equal(res.status, 401);
    await teardown();
  });

  it('sem act:read -> 403', async () => {
    const { app, teardown } = await makeApp();
    const token = await registerAndLogin(app, NOPERM_EMAIL);
    const res = await request(app).get('/api/v1/acts', { token });
    assert.equal(res.status, 403);
    await teardown();
  });

  it('lista vazia -> 200 com items=[] e meta', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, READER_EMAIL);
    const res = await request(app).get('/api/v1/acts', { token });
    assert.equal(res.status, 200);
    const body = res.json() as { items: unknown[]; meta: { totalItems: number } };
    assert.equal(Array.isArray(body.items), true);
    assert.equal(body.meta.totalItems, 0);
    await teardown();
  });

  it('após cadastro, lista retorna o act', async () => {
    const { app, teardown } = await makeApp();
    const wToken = await login(app, WRITER_EMAIL);
    await createOne(app, wToken);
    const rToken = await login(app, READER_EMAIL);
    const res = await request(app).get('/api/v1/acts', { token: rToken });
    assert.equal(res.status, 200);
    const body = res.json() as { items: object[]; meta: { totalItems: number } };
    assert.equal(body.meta.totalItems, 1);
    assert.equal('legacyId' in body.items[0]!, false);
    await teardown();
  });
});

describe('ACTS-HTTP — GET /api/v1/acts/:id', () => {
  it(':id não-UUID -> 400', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, READER_EMAIL);
    const res = await request(app).get('/api/v1/acts/nao-uuid', { token });
    assert.equal(res.status, 400);
    await teardown();
  });

  it('id inexistente -> 404', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, READER_EMAIL);
    const res = await request(app).get(`/api/v1/acts/${UUID_INEXISTENTE}`, { token });
    assert.equal(res.status, 404);
    await teardown();
  });

  it('id existente -> 200 com shape correto', async () => {
    const { app, teardown } = await makeApp();
    const wToken = await login(app, WRITER_EMAIL);
    const id = await createOne(app, wToken);
    const rToken = await login(app, READER_EMAIL);
    const res = await request(app).get(`/api/v1/acts/${id}`, { token: rToken });
    assert.equal(res.status, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body['id'], id);
    assert.equal('legacyId' in body, false);
    assert.equal(body['active'], true);
    assert.equal(typeof body['name'], 'string');
    assert.equal(body['actNumber'], 'ACT-2026-001');
    assert.equal(body['cnpj'], '11222333000181');
    assert.equal(body['startDate'], '2026-01-01');
    assert.equal(body['endDate'], '2026-12-31');
    assert.equal(body['hasFinancialTransfer'], false);
    await teardown();
  });
});

describe('ACTS-HTTP — PUT /api/v1/acts/:id', () => {
  it('sem act:write -> 403', async () => {
    const { app, teardown } = await makeApp();
    const wToken = await login(app, WRITER_EMAIL);
    const id = await createOne(app, wToken);
    const token = await registerAndLogin(app, NOPERM_EMAIL);
    const res = await request(app).put(`/api/v1/acts/${id}`, { token, json: VALID_BODY });
    assert.equal(res.status, 403);
    await teardown();
  });

  it('id inexistente -> 404', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).put(`/api/v1/acts/${UUID_INEXISTENTE}`, {
      token,
      json: VALID_BODY,
    });
    assert.equal(res.status, 404);
    await teardown();
  });

  it('edição válida -> 200', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const id = await createOne(app, token);
    const res = await request(app).put(`/api/v1/acts/${id}`, {
      token,
      json: { ...VALID_BODY, name: 'Maria Souza' },
    });
    assert.equal(res.status, 200);
    await teardown();
  });
});

describe('ACTS-HTTP — POST /api/v1/acts/:id/deactivate', () => {
  it('sem Authorization -> 401', async () => {
    const { app, teardown } = await makeApp();
    const res = await request(app).post(`/api/v1/acts/${UUID_INEXISTENTE}/deactivate`);
    assert.equal(res.status, 401);
    await teardown();
  });

  it('sem act:write -> 403', async () => {
    const { app, teardown } = await makeApp();
    const token = await registerAndLogin(app, NOPERM_EMAIL);
    const res = await request(app).post(`/api/v1/acts/${UUID_INEXISTENTE}/deactivate`, { token });
    assert.equal(res.status, 403);
    await teardown();
  });

  it(':id não-UUID -> 400', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).post('/api/v1/acts/nao-uuid/deactivate', { token });
    assert.equal(res.status, 400);
    await teardown();
  });

  it('id inexistente -> 404', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).post(`/api/v1/acts/${UUID_INEXISTENTE}/deactivate`, { token });
    assert.equal(res.status, 404);
    await teardown();
  });

  it('ativo -> 200; segunda vez -> 409 (already-inactive)', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const id = await createOne(app, token);
    const hdr = { authorization: `Bearer ${token}` };
    assert.equal(
      (await request(app).post(`/api/v1/acts/${id}/deactivate`, { headers: hdr })).status,
      200,
    );
    assert.equal(
      (await request(app).post(`/api/v1/acts/${id}/deactivate`, { headers: hdr })).status,
      409,
    );
    await teardown();
  });
});

describe('ACTS-HTTP — POST /api/v1/acts/:id/reactivate', () => {
  it('inativo -> 200; ativo -> 409 (already-active)', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const id = await createOne(app, token);
    const hdr = { authorization: `Bearer ${token}` };
    await request(app).post(`/api/v1/acts/${id}/deactivate`, { headers: hdr });
    assert.equal(
      (await request(app).post(`/api/v1/acts/${id}/reactivate`, { headers: hdr })).status,
      200,
    );
    assert.equal(
      (await request(app).post(`/api/v1/acts/${id}/reactivate`, { headers: hdr })).status,
      409,
    );
    await teardown();
  });

  it('id inexistente -> 404', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const res = await request(app).post(`/api/v1/acts/${UUID_INEXISTENTE}/reactivate`, { token });
    assert.equal(res.status, 404);
    await teardown();
  });
});
