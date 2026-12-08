import { ok } from '../../../../../shared/primitives/result.ts';
import * as AccountLockout from '../../../domain/session/account-lockout.ts';
import type { LoginLockoutStore } from '../../../application/ports/login-lockout-store.ts';

export const makeInMemoryLoginLockoutStore = (): LoginLockoutStore => {
  const byUser = new Map<string, AccountLockout.AccountLockout>();
  return {
    findByUserId: async (userId) => ok(byUser.get(userId) ?? null),
    update: async (userId, transition) => {
      const next = transition(byUser.get(userId) ?? AccountLockout.initial(userId));
      byUser.set(userId, next);
      return ok(next);
    },
  };
};
