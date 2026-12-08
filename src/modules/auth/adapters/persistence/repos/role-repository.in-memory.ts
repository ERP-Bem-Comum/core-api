import { ok, err } from '../../../../../shared/primitives/result.ts';
import type { RoleRepository } from '../../../domain/authorization/role-repository.ts';
import type { Role } from '../../../domain/authorization/role.ts';
import type { RoleId } from '../../../domain/authorization/role-id.ts';

export type InMemoryRoleStore = Readonly<{
  repository: RoleRepository;
  clear: () => void;
  /** Marca um papel como atribuido (simula a juncao auth_user_role para testes de isInUse). */
  markInUse: (id: RoleId) => void;
  /** Limpa as marcacoes de uso. */
  clearUsage: () => void;
}>;

export const makeInMemoryRoleStore = (): InMemoryRoleStore => {
  const map = new Map<RoleId, Role>();
  const inUse = new Set<RoleId>();

  const nameTakenByOther = (role: Role): boolean =>
    [...map.values()].some((other) => other.id !== role.id && other.name === role.name);

  const repository: RoleRepository = {
    create: async (role) => {
      if (map.has(role.id) || nameTakenByOther(role)) return err('role-already-exists');
      map.set(role.id, role);
      return ok(undefined);
    },
    save: async (role) => {
      if (!map.has(role.id)) return err('role-not-found');
      if (nameTakenByOther(role)) return err('role-already-exists');
      map.set(role.id, role);
      return ok(undefined);
    },
    findById: async (id) => ok(map.get(id) ?? null),
    list: async () => ok([...map.values()]),
    isInUse: async (id) => ok(inUse.has(id)),
  };

  return {
    repository,
    clear: () => {
      map.clear();
      inUse.clear();
    },
    markInUse: (id) => {
      inUse.add(id);
    },
    clearUsage: () => {
      inUse.clear();
    },
  };
};
