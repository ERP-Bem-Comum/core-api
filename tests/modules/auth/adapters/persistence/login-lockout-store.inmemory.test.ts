import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { makeInMemoryLoginLockoutStore } from '#src/modules/auth/adapters/persistence/repos/login-lockout-store.in-memory.ts';
import * as AccountLockout from '#src/modules/auth/domain/session/account-lockout.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import { runLoginLockoutStoreContract } from './login-lockout-store.contract.ts';

const NOW = new Date('2026-05-30T12:00:00.000Z');
const POLICY = { threshold: 5, stepsMinutes: [1, 5] } as const;

runLoginLockoutStoreContract('InMemory', {
  make: () => ({ store: makeInMemoryLoginLockoutStore(), seedUser: () => Promise.resolve() }),
});

describe('InMemory LoginLockoutStore — atomicidade', () => {
  it('tentativas simultâneas do mesmo usuário são todas contadas', async () => {
    const store = makeInMemoryLoginLockoutStore();
    const userId = UserId.generate();

    await Promise.all(
      Array.from({ length: 8 }, async () =>
        store.update(userId, (current) => AccountLockout.registerFailure(current, NOW, POLICY)),
      ),
    );

    const found = await store.findByUserId(userId);
    assert.ok(found.ok && found.value !== null);
    assert.equal(found.value.failedAttempts, 8);
  });
});
