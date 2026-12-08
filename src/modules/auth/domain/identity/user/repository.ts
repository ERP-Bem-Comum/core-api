import type { Result } from '../../../../../shared/primitives/result.ts';
import type { UserId } from '../user-id.ts';
import type { Email } from '../email.ts';
import type { User } from './types.ts';

export type UserCreateError =
  | 'user-repo-unavailable'
  | 'email-already-registered'
  | 'cpf-already-registered'
  | 'user-already-exists';

export type UserSaveError =
  | 'user-repo-unavailable'
  | 'email-already-registered'
  | 'cpf-already-registered'
  | 'user-not-found';

export type UserRepositoryError = UserCreateError | UserSaveError;

export type UserRepository = Readonly<{
  /**
   * Insere um usuário novo com seus papéis.
   *
   * @param user - o usuário que ainda não foi gravado.
   * @returns `ok` quando inseriu; `'user-already-exists'` quando o id já está gravado, `'email-already-registered'` ou `'cpf-already-registered'` quando outro usuário ocupa a chave, sem alterar o existente; `'user-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/user-repository.inmemory.test.ts
   */
  create: (user: User) => Promise<Result<void, UserCreateError>>;
  /**
   * Atualiza um usuário já gravado e substitui seus papéis.
   *
   * @param user - o snapshot a gravar.
   * @returns `ok` quando atualizou; `'user-not-found'` quando o id nunca foi gravado, sem gravar nada; `'email-already-registered'` ou `'cpf-already-registered'` quando outro usuário ocupa a chave; `'user-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/user-repository.inmemory.test.ts
   */
  save: (user: User) => Promise<Result<void, UserSaveError>>;
}>;

export type UserReader = Readonly<{
  findById: (id: UserId) => Promise<Result<User | null, UserRepositoryError>>;
  findByEmail: (email: Email) => Promise<Result<User | null, UserRepositoryError>>;
}>;
