import type { Result } from '../../../../shared/primitives/result.ts';
import type { RoleId } from './role-id.ts';
import type { Role } from './role.ts';

export type RoleCreateError = 'role-repo-unavailable' | 'role-already-exists';

export type RoleSaveError = 'role-repo-unavailable' | 'role-not-found' | 'role-already-exists';

export type RoleReadError = 'role-repo-unavailable';

export type RoleRepositoryError = RoleCreateError | RoleSaveError;

export type RoleRepository = Readonly<{
  /**
   * Insere um papel novo com suas permissões.
   *
   * @param role - o papel que ainda não foi gravado.
   * @returns `ok` quando inseriu; `'role-already-exists'` quando o id já está gravado ou outro papel já usa o nome, sem gravar nada; `'role-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/role-repository.inmemory.test.ts
   */
  create: (role: Role) => Promise<Result<void, RoleCreateError>>;
  /**
   * Atualiza um papel já gravado e substitui suas permissões.
   *
   * @param role - o snapshot a gravar.
   * @returns `ok` quando atualizou; `'role-not-found'` quando o id nunca foi gravado e `'role-already-exists'` quando outro papel já usa o nome, sem gravar nada nos dois casos; `'role-repo-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/auth/adapters/persistence/role-repository.inmemory.test.ts
   */
  save: (role: Role) => Promise<Result<void, RoleSaveError>>;
  findById: (id: RoleId) => Promise<Result<Role | null, RoleReadError>>;
  list: () => Promise<Result<readonly Role[], RoleReadError>>;
  /** True se o papel está atribuído a ao menos um usuário (junção auth_user_role). */
  isInUse: (id: RoleId) => Promise<Result<boolean, RoleReadError>>;
}>;
