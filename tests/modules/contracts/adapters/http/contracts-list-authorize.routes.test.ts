import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import {
  authHttpPlugin,
  buildAuthHttpDeps,
  makeRequireAuth,
} from '#src/modules/auth/public-api/http.ts';
import {
  contractsHttpPlugin,
  buildContractsHttpDeps,
} from '#src/modules/contracts/public-api/http.ts';

import { buildContract } from '../persistence/fixtures.ts';
import type { Contract } from '#src/modules/contracts/domain/contract/types.ts';

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const READER_EMAIL = 'reader.list@example.com';
const PLAIN_EMAIL = 'plain.list@example.com';

const LIST_URL = '/api/v2/contracts';

const makeApp = async (seedContracts: readonly Contract[]) => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: { users: [{ email: READER_EMAIL, password: STRONG, permissions: ['contract:read'] }] },
  });
  const contractsDeps = await buildContractsHttpDeps({
    driver: 'memory',
    seed: { contracts: seedContracts },
  });
  const app = await buildApp({
    routes: [
      authHttpPlugin(authDeps),
      contractsHttpPlugin(contractsDeps, {
        requireAuth: makeRequireAuth(authDeps.verifyAccessToken),
        authorize: authDeps.authorize,
      }),
    ],
  });
  const teardown = async (): Promise<void> => {
    await app.close();
    await contractsDeps.shutdown();
    await authDeps.shutdown();
  };
  return { app, teardown };
};

type App = Awaited<ReturnType<typeof buildApp>>;

const loginSeeded = async (app: App, email: string): Promise<string> => {
  const res = await request(app).post('/api/v2/auth/login', { json: { email, password: STRONG } });
  assert.equal(res.status, 200, `login ${email}: ${res.status} ${res.text}`);
  return (res.json() as { accessToken: string }).accessToken;
};

const registerAndLogin = async (app: App, email: string): Promise<string> => {
  await request(app).post('/api/v2/auth/register', { json: { email, password: STRONG } });
  return loginSeeded(app, email);
};

const ONE_CONTRACT = [buildContract({ id: '11111111-1111-4111-8111-111111111111' })] as const;

describe('#202 — RBAC da listagem GET /contracts com authorize REAL', () => {
  describe('US1 — usuário sem contract:read é barrado', () => {
    it('CA1: sem Authorization -> 401', async () => {
      const { app, teardown } = await makeApp(ONE_CONTRACT);
      const res = await request(app).get(LIST_URL);
      assert.equal(res.status, 401, res.text);
      await teardown();
    });

    it('CA2: autenticado SEM contract:read -> 403 (hoje 200 = vazamento)', async () => {
      const { app, teardown } = await makeApp(ONE_CONTRACT);
      const token = await registerAndLogin(app, PLAIN_EMAIL);
      const res = await request(app).get(LIST_URL, { token });
      assert.equal(res.status, 403, `esperado 403 sem contract:read, veio ${res.status}`);
      await teardown();
    });
  });

  describe('US2 — usuário com contract:read continua listando', () => {
    it('CA3: com contract:read -> 200 (com e sem filtro)', async () => {
      const { app, teardown } = await makeApp(ONE_CONTRACT);
      const token = await loginSeeded(app, READER_EMAIL);
      const semFiltro = await request(app).get(LIST_URL, { token });
      assert.equal(semFiltro.status, 200, semFiltro.text);
      const comFiltro = await request(app).get(`${LIST_URL}?status=Pending`, { token });
      assert.equal(comFiltro.status, 200, comFiltro.text);
      await teardown();
    });
  });
});
