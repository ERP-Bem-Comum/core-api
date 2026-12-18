import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import {
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
} from '#src/modules/auth/public-api/http.ts';
import {
  suppliersHttpPlugin,
  buildPartnersHttpDeps,
} from '#src/modules/partners/public-api/http.ts';
import { SUPPLIER_PERMISSION } from '#src/modules/partners/public-api/permissions.ts';

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const WRITER_EMAIL = 'compras.editor@example.com';
const DIRECTOR_EMAIL = 'compras.diretor@example.com';
const NOPERM_EMAIL = 'sem.permissao@example.com';
const UUID_INEXISTENTE = '00000000-0000-4000-8000-000000000000';
const CNPJ_A = '11222333000181';
const CNPJ_B = '11444777000161';

const body = (over: Record<string, unknown> = {}) => ({
  name: 'Fornecedor X',
  email: 'contato@fornecedor.com.br',
  document: CNPJ_A,
  corporateName: 'Fornecedor X LTDA',
  fantasyName: 'FX',
  serviceCategory: 'INFORMATICA',
  bankAccount: { bank: '001', agency: '0001-2', accountNumber: '123456', checkDigit: '7' },
  pixKey: null,
  ...over,
});

const makeApp = async () => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: {
      users: [
        { email: WRITER_EMAIL, password: STRONG, permissions: [SUPPLIER_PERMISSION.write] },
        {
          email: DIRECTOR_EMAIL,
          password: STRONG,
          permissions: [SUPPLIER_PERMISSION.write, 'supplier:edit-sensitive'],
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
        plugin: suppliersHttpPlugin(partnersDeps, {
          requireAuth,
          authorize: authDeps.authorize,
          hasPermission: authDeps.hasPermission,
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

const create = async (
  app: Awaited<ReturnType<typeof buildApp>>,
  token: string,
  cnpj: string,
): Promise<string> => {
  const res = await request(app).post('/api/v1/suppliers', {
    token,
    json: body({ document: cnpj, email: `c${cnpj}@fornecedor.com.br` }),
  });
  return (res.headers['location'] ?? '').slice('/api/v1/suppliers/'.length);
};

const put = (
  app: Awaited<ReturnType<typeof buildApp>>,
  token: string,
  id: string,
  payload: Record<string, unknown>,
) => request(app).put(`/api/v1/suppliers/${id}`, { token, json: payload });

describe('SUPPLIERS-HTTP-EDIT — PUT /api/v1/suppliers/:id', () => {
  it('CA: sem Authorization -> 401', async () => {
    const { app, teardown } = await makeApp();
    assert.equal(
      (await request(app).put(`/api/v1/suppliers/${UUID_INEXISTENTE}`, { json: body() })).status,
      401,
    );
    await teardown();
  });

  it('CA: sem supplier:write -> 403', async () => {
    const { app, teardown } = await makeApp();
    const token = await registerAndLogin(app, NOPERM_EMAIL);
    assert.equal((await put(app, token, UUID_INEXISTENTE, body())).status, 403);
    await teardown();
  });

  it('CA: :id não-UUID -> 400; inexistente -> 404', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    assert.equal((await put(app, token, 'nao-uuid', body())).status, 400);
    assert.equal((await put(app, token, UUID_INEXISTENTE, body())).status, 404);
    await teardown();
  });

  it('CA: write, sem mudar documento (muda name + troca payment p/ pix) -> 200', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const id = await create(app, token, CNPJ_A);
    const res = await put(
      app,
      token,
      id,
      body({
        name: 'Fornecedor X Renomeado',
        bankAccount: null,
        pixKey: { keyType: 'email', key: 'pix@fornecedor.com.br' },
      }),
    );
    assert.equal(res.status, 200);
    await teardown();
  });

  it('CA: write, mudando documento -> 403 (sensitive-forbidden)', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const id = await create(app, token, CNPJ_A);
    assert.equal(await put(app, token, id, body({ document: CNPJ_B })).then((r) => r.status), 403);
    await teardown();
  });

  it('CA: director, mudando documento -> 200; documento novo já usado -> 409', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, DIRECTOR_EMAIL);
    const id = await create(app, token, CNPJ_A);
    assert.equal(await put(app, token, id, body({ document: CNPJ_B })).then((r) => r.status), 200);
    const other = await create(app, token, CNPJ_A);
    assert.equal(
      await put(app, token, other, body({ document: CNPJ_B })).then((r) => r.status),
      409,
    );
    await teardown();
  });

  it('CA: sem payment target -> 422; email inválido -> 422; documento curto -> 400', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app, WRITER_EMAIL);
    const id = await create(app, token, CNPJ_A);
    assert.equal(
      await put(app, token, id, body({ bankAccount: null, pixKey: null })).then((r) => r.status),
      422,
    );
    assert.equal(await put(app, token, id, body({ email: 'nope' })).then((r) => r.status), 422);
    assert.equal(await put(app, token, id, body({ document: '123' })).then((r) => r.status), 400);
    await teardown();
  });
});
