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

  const repository: UserRepository = {
    save: async (user) => {
      for (const existing of map.values()) {
        if (existing.id === user.id) continue;
        if (existing.email === user.email) return err('email-already-registered');
        if (user.cpf !== null && existing.cpf === user.cpf) {
          return err('cpf-already-registered');
        }
      }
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
