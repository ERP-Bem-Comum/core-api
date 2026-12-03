import type { Result } from '../../../../../shared/primitives/result.ts';
import type { UserId } from '../user-id.ts';
import type { Email } from '../email.ts';
import type { User } from './types.ts';

export type UserRepositoryError =
  | 'user-repo-unavailable'
  | 'email-already-registered'
  | 'cpf-already-registered';

export type UserRepository = Readonly<{
  save: (user: User) => Promise<Result<void, UserRepositoryError>>;
}>;

export type UserReader = Readonly<{
  findById: (id: UserId) => Promise<Result<User | null, UserRepositoryError>>;
  findByEmail: (email: Email) => Promise<Result<User | null, UserRepositoryError>>;
}>;
