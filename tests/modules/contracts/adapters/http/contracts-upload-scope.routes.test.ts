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

import { request } from '#tests/support/http-client.ts';
const STRONG = 'Str0ng-Passphrase-2026!';
const WRITER_EMAIL = 'writer@example.com';
const ACTIVE_ID = '11111111-1111-4111-8111-111111111111';

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n');

const makeApp = async () => {
  const authDeps = await buildAuthHttpDeps({
    driver: 'memory',
    seed: { users: [{ email: WRITER_EMAIL, password: STRONG, permissions: ['contract:write'] }] },
  });
  const contractsDeps = await buildContractsHttpDeps({
    driver: 'memory',
    seed: { contracts: [buildContract({ id: ACTIVE_ID, sequentialNumber: '001/2026' })] },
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

const login = async (app: App): Promise<string> => {
  const res = await request(app).post('/api/v2/auth/login', {
    json: { email: WRITER_EMAIL, password: STRONG },
  });
  return (res.json() as { accessToken: string }).accessToken;
};

const uploadUrl = (id: string): string =>
  `/api/v2/contracts/${id}/documents?categoria=signed_contract&fileName=contrato.pdf` +
  `&mimeType=application%2Fpdf&signedElectronically=true`;

describe('CTR-HTTP-UPLOAD-SCOPE — CA1 (regressão): upload octet-stream continua 201', () => {
  it('POST /contracts/:id/documents com PDF pequeno + auth -> 201', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app);
    const res = await request(app).post(uploadUrl(ACTIVE_ID), {
      token,
      headers: { 'content-type': 'application/octet-stream' },
      body: PDF_BYTES,
    });
    assert.equal(res.status, 201);
    await teardown();
  });
});

describe('CTR-HTTP-UPLOAD-SCOPE — CA2 (o fix): parser octet-stream NÃO deve vazar p/ rota não-upload', () => {
  it('DELETE /contracts/:id (sem schema.body) + octet-stream ~2 MiB SEM token -> 413/415, NUNCA 401', async () => {
    const { app, teardown } = await makeApp();
    const oversized = Buffer.alloc(2 * 1024 * 1024, 0x41);
    const res = await request(app).delete(`/api/v2/contracts/${ACTIVE_ID}`, {
      headers: { 'content-type': 'application/octet-stream' },
      body: oversized,
    });
    assert.ok(
      res.status === 413 || res.status === 415,
      `esperado 413 ou 415 (rejeitado ANTES do preHandler); recebido ${res.status} — ` +
        'evidencia de que o parser de 20 MiB vazou p/ rota não-upload (alocação pré-auth, CWE-770)',
    );
    await teardown();
  });
});

describe('CTR-HTTP-UPLOAD-SCOPE — CA3 (limite, já GREEN): corpo > 20 MiB em rota de upload -> 413', () => {
  it('POST /contracts/:id/documents com corpo > 20 MiB (MAX_UPLOAD_BYTES) -> 413', async () => {
    const { app, teardown } = await makeApp();
    const token = await login(app);
    const oversized = Buffer.alloc(21 * 1024 * 1024, 0x42);
    const res = await request(app).post(uploadUrl(ACTIVE_ID), {
      token,
      headers: { 'content-type': 'application/octet-stream' },
      body: oversized,
    });
    assert.equal(res.status, 413);
    await teardown();
  });
});
