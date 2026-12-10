import { ok, err } from '../../../../../shared/primitives/result.ts';
import type { UserRepository, UserReader } from '../../../domain/identity/user/repository.ts';
import type { User } from '../../../domain/identity/user/types.ts';
import type { UserId } from '../../../domain/identity/user-id.ts';

export type InMemoryUserStore = Readonly<{
  repository: UserRepository;
  reader: UserReader;
  clear: () => void;
  /** Snapshot da coleção — para wiring do UserQuery in-memory sem expor o Map. */
  snapshot: () => readonly User[];
}>;

export const makeInMemoryUserStore = (): InMemoryUserStore => {
  const map = new Map<UserId, User>();

  const keyTakenByOther = (
    user: User,
  ): 'email-already-registered' | 'cpf-already-registered' | null => {
    for (const existing of map.values()) {
      if (existing.id === user.id) continue;
      if (existing.email === user.email) return 'email-already-registered';
      if (user.cpf !== null && existing.cpf === user.cpf) return 'cpf-already-registered';
    }
    return null;
  };

  const repository: UserRepository = {
    create: async (user) => {
      if (map.has(user.id)) return err('user-already-exists');
      const taken = keyTakenByOther(user);
      if (taken !== null) return err(taken);
      map.set(user.id, user);
      return ok(undefined);
    },
    save: async (user) => {
      if (!map.has(user.id)) return err('user-not-found');
      const taken = keyTakenByOther(user);
      if (taken !== null) return err(taken);
      map.set(user.id, user);
      return ok(undefined);
    },
  };

  const reader: UserReader = {
    findById: async (id) => ok(map.get(id) ?? null),
    findByEmail: async (email) => ok(map.values().find((u) => u.email === email) ?? null),
  };

  return {
    repository,
    reader,
    clear: () => {
      map.clear();
    },
    snapshot: () => [...map.values()],
  };
};
