import type { Result } from '#src/shared/primitives/result.ts';
import type { UserRef } from '#src/shared/kernel/user-ref.ts';
import type { Cpf } from '#src/shared/kernel/cpf.ts';
import type { UserProfile } from './types.ts';

export type UserProfileRepositoryError =
  | 'user-profile-repo-unavailable'
  | 'user-profile-cpf-duplicate';

export type UserProfileRepository = Readonly<{
  findByUserRef: (
    userRef: UserRef,
  ) => Promise<Result<UserProfile | null, UserProfileRepositoryError>>;
  findByCpf: (cpf: Cpf) => Promise<Result<UserProfile | null, UserProfileRepositoryError>>;
  save: (profile: UserProfile) => Promise<Result<void, UserProfileRepositoryError>>;
}>;
