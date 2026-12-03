import type { Result } from '../../../../shared/primitives/result.ts';
import type { UserId } from '../../domain/identity/user-id.ts';
import type { AccountLockout } from '../../domain/session/account-lockout.ts';

export type LoginLockoutStoreError = 'lockout-store-failed';

export type LoginLockoutStore = Readonly<{
  findByUserId: (userId: UserId) => Promise<Result<AccountLockout | null, LoginLockoutStoreError>>;
  save: (lockout: AccountLockout) => Promise<Result<void, LoginLockoutStoreError>>;
}>;
