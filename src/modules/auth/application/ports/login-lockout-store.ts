import type { Result } from '../../../../shared/primitives/result.ts';
import type { UserId } from '../../domain/identity/user-id.ts';
import type { AccountLockout } from '../../domain/session/account-lockout.ts';

export type LoginLockoutStoreError = 'lockout-store-failed';

export type LoginLockoutStore = Readonly<{
  findByUserId: (userId: UserId) => Promise<Result<AccountLockout | null, LoginLockoutStoreError>>;
  /**
   * Aplica uma transição ao estado persistido do usuário, de forma atômica por usuário.
   *
   * @param userId - o usuário cujo bloqueio muda.
   * @param transition - a função que recebe o estado persistido e devolve o novo estado.
   * @returns o estado gravado, partindo do estado inicial quando o usuário ainda não tinha linha; `'lockout-store-failed'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/login-lockout-store.inmemory.test.ts
   */
  update: (
    userId: UserId,
    transition: (current: AccountLockout) => AccountLockout,
  ) => Promise<Result<AccountLockout, LoginLockoutStoreError>>;
}>;
