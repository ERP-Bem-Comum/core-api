import { describe, it, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

import type { LoginLockoutStore } from '#src/modules/auth/application/ports/login-lockout-store.ts';
import * as AccountLockout from '#src/modules/auth/domain/session/account-lockout.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';

interface LockoutSetup {
  store: LoginLockoutStore;
  seedUser: (userId: UserId.UserId) => Promise<void>;
}

export interface LockoutFactory {
  make: () => LockoutSetup | Promise<LockoutSetup>;
}

const NOW = new Date('2026-05-30T12:00:00.000Z');
const POLICY = { threshold: 3, stepsMinutes: [1, 5] } as const;

const fail = (current: AccountLockout.AccountLockout): AccountLockout.AccountLockout =>
  AccountLockout.registerFailure(current, NOW, POLICY);

export const runLoginLockoutStoreContract = (label: string, factory: LockoutFactory): void => {
  describe(`LoginLockoutStore contract — ${label}`, () => {
    let store: LoginLockoutStore;
    let seedUser: (userId: UserId.UserId) => Promise<void>;

    beforeEach(async () => {
      const built = await factory.make();
      store = built.store;
      seedUser = built.seedUser;
    });

    it('findByUserId sem linha devolve ok(null)', async () => {
      const found = await store.findByUserId(UserId.generate());
      assert.ok(found.ok);
      assert.equal(found.value, null);
    });

    it('update sem estado prévio parte do estado inicial e devolve o estado gravado', async () => {
      const userId = UserId.generate();
      await seedUser(userId);

      const updated = await store.update(userId, fail);

      assert.ok(updated.ok);
      assert.equal(updated.value.failedAttempts, 1);
      const found = await store.findByUserId(userId);
      assert.ok(found.ok && found.value !== null);
      assert.equal(found.value.failedAttempts, 1);
    });

    it('update recebe o estado persistido e as falhas acumulam até armar o bloqueio', async () => {
      const userId = UserId.generate();
      await seedUser(userId);

      for (let i = 0; i < POLICY.threshold; i += 1) {
        const step = await store.update(userId, fail);
        assert.ok(step.ok);
      }

      const found = await store.findByUserId(userId);
      assert.ok(found.ok && found.value !== null);
      assert.equal(found.value.failedAttempts, POLICY.threshold);
      assert.equal(AccountLockout.isLocked(found.value, NOW), true);
    });

    it('update com reset zera o contador e libera o bloqueio', async () => {
      const userId = UserId.generate();
      await seedUser(userId);
      for (let i = 0; i < POLICY.threshold; i += 1) await store.update(userId, fail);

      const reset = await store.update(userId, AccountLockout.reset);

      assert.ok(reset.ok);
      assert.equal(reset.value.failedAttempts, 0);
      const found = await store.findByUserId(userId);
      assert.ok(found.ok && found.value !== null);
      assert.equal(found.value.lockedUntil, null);
    });

    it('update de um usuário não altera o estado de outro', async () => {
      const a = UserId.generate();
      const b = UserId.generate();
      await seedUser(a);
      await seedUser(b);

      await store.update(a, fail);

      const foundB = await store.findByUserId(b);
      assert.ok(foundB.ok);
      assert.equal(foundB.value, null);
    });
  });
};
