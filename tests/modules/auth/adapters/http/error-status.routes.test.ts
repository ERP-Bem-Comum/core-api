import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { buildApp } from '#src/shared/http/app.ts';
import { err } from '#src/shared/primitives/result.ts';
import { authHttpPlugin, buildAuthHttpDeps } from '#src/modules/auth/public-api/http.ts';
import type { AuthErrorCode } from '#src/modules/auth/adapters/http/error-status.ts';

import { request } from '#tests/support/http-client.ts';
const loginRespondingWith = async (
  code: AuthErrorCode,
): Promise<Readonly<{ status: number; code: string }>> => {
  const authDeps = await buildAuthHttpDeps({ driver: 'memory' });
  const app = await buildApp({
    routes: [
      authHttpPlugin({
        ...authDeps,
        authenticateUser: () => Promise.resolve(err(code as never)),
      }),
    ],
  });
  const res = await request(app).post('/api/v2/auth/login', {
    json: { email: 'qualquer@example.com', password: 'Str0ng-Passphrase-2026!' },
  });
  const body = res.json() as { error: { code: string } };
  await app.close();
  await authDeps.shutdown();
  return { status: res.status, code: body.error.code };
};

describe('auth — status de erro pela tabela do módulo', () => {
  it('login: código que revelaria se a conta existe responde 500 com o envelope internal', async () => {
    const outcomes = await Promise.all(
      (
        [
          'user-not-found',
          'user-already-exists',
          'email-already-registered',
          'cpf-already-registered',
        ] as const
      ).map(loginRespondingWith),
    );
    assert.deepEqual(
      outcomes,
      outcomes.map(() => ({ status: 500, code: 'internal' })),
    );
  });

  it('login: falha de infraestrutura responde 503, não o 500 implícito de código fora do mapa', async () => {
    assert.deepEqual(
      await Promise.all(
        (['user-repo-unavailable', 'lockout-store-failed'] as const).map(loginRespondingWith),
      ),
      [
        { status: 503, code: 'internal' },
        { status: 503, code: 'internal' },
      ],
    );
  });

  it('login: credencial inválida e conta desativada mantêm 401 e 403', async () => {
    assert.deepEqual(
      await Promise.all(
        (['invalid-credentials', 'user-disabled'] as const).map(loginRespondingWith),
      ),
      [
        { status: 401, code: 'invalid-credentials' },
        { status: 403, code: 'user-disabled' },
      ],
    );
  });
});
