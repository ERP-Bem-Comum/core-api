import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { authenticateUser } from '#src/modules/auth/application/use-cases/authenticate-user.ts';
import { registerUser } from '#src/modules/auth/application/use-cases/register-user.ts';
import { makeInMemoryUserStore } from '#src/modules/auth/adapters/persistence/repos/user-repository.in-memory.ts';
import { makeInMemoryRefreshTokenStore } from '#src/modules/auth/adapters/persistence/repos/refresh-token-repository.in-memory.ts';
import { makeFakePasswordHasher } from '#src/modules/auth/adapters/crypto/password-hasher.fake.ts';
import { makeFakeTokenIssuer } from '#src/modules/auth/adapters/crypto/token-issuer.fake.ts';
import { makeFakeRefreshTokenMinter } from '#src/modules/auth/adapters/crypto/refresh-token-minter.fake.ts';
import { ClockFixed } from '#src/shared/adapters/clock-fixed.ts';
import * as AccountLockout from '#src/modules/auth/domain/session/account-lockout.ts';
import { DUMMY_PASSWORD_HASH } from '../../_support/dummy-password-hash.ts';
import { makeInMemoryLoginLockoutStore, TEST_LOCKOUT_POLICY } from '../../_support/lockout.ts';

const AT = new Date('2026-05-27T12:00:00.000Z');
const EMAIL = 'user@example.com';
const PASSWORD = 'super-secret-123';
const WRONG_PASSWORD = 'senha-errada-000';
const ATTEMPTS = 8;

const makeCtx = () => {
  const store = makeInMemoryUserStore();
  const lockoutStore = makeInMemoryLoginLockoutStore();
  const passwordHasher = makeFakePasswordHasher();
  const register = registerUser({
    userReader: store.reader,
    userRepo: store.repository,
    passwordHasher,
    clock: ClockFixed(AT),
  });
  const authenticate = authenticateUser({
    userReader: store.reader,
    passwordHasher,
    tokenIssuer: makeFakeTokenIssuer(),
    refreshTokenMinter: makeFakeRefreshTokenMinter(),
    refreshTokenRepo: makeInMemoryRefreshTokenStore().repository,
    clock: ClockFixed(AT),
    refreshTtlSeconds: 2_592_000,
    dummyPasswordHash: DUMMY_PASSWORD_HASH,
    lockoutStore,
    lockoutPolicy: TEST_LOCKOUT_POLICY,
  });
  return { register, authenticate, lockoutStore };
};

describe('authenticateUser — tentativas simultâneas', () => {
  it('senhas erradas simultâneas do mesmo usuário são todas contadas', async () => {
    const { register, authenticate, lockoutStore } = makeCtx();
    const reg = await register({ email: EMAIL, password: PASSWORD });
    assert.ok(reg.ok);

    const results = await Promise.all(
      Array.from({ length: ATTEMPTS }, async () =>
        authenticate({ email: EMAIL, password: WRONG_PASSWORD }),
      ),
    );

    for (const r of results) {
      assert.equal(r.ok, false);
      if (!r.ok) assert.equal(r.error, 'invalid-credentials');
    }
    const stored = await lockoutStore.findByUserId(reg.value.user.id);
    assert.ok(stored.ok);
    assert.equal(stored.value?.failedAttempts, ATTEMPTS);
  });

  it('senhas erradas simultâneas armam o bloqueio previsto pela política', async () => {
    const { register, authenticate, lockoutStore } = makeCtx();
    const reg = await register({ email: EMAIL, password: PASSWORD });
    assert.ok(reg.ok);

    await Promise.all(
      Array.from({ length: ATTEMPTS }, async () =>
        authenticate({ email: EMAIL, password: WRONG_PASSWORD }),
      ),
    );

    const stored = await lockoutStore.findByUserId(reg.value.user.id);
    assert.ok(stored.ok && stored.value !== null);
    assert.equal(AccountLockout.isLocked(stored.value, AT), true);

    const blocked = await authenticate({ email: EMAIL, password: PASSWORD });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.error, 'invalid-credentials');
  });
});
