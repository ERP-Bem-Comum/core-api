import { ok } from '../../../../../shared/primitives/result.ts';
import type { AccountLockout } from '../../../domain/session/account-lockout.ts';
import type { LoginLockoutStore } from '../../../application/ports/login-lockout-store.ts';

export const makeInMemoryLoginLockoutStore = (): LoginLockoutStore => {
  const byUser = new Map<string, AccountLockout>();
  return {
    findByUserId: async (userId) => ok(byUser.get(userId) ?? null),
    save: async (lockout) => {
      byUser.set(lockout.userId, lockout);
      return ok(undefined);
    },
  };
};
