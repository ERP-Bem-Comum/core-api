import { ok, err } from '../../../../../shared/primitives/result.ts';
import type { RefreshTokenRepository } from '../../../domain/session/refresh-token-repository.ts';
import type { RefreshToken } from '../../../domain/session/refresh-token.ts';
import type { RefreshTokenId } from '../../../domain/session/refresh-token-id.ts';

export type InMemoryRefreshTokenStore = Readonly<{
  repository: RefreshTokenRepository;
  clear: () => void;
}>;

export const makeInMemoryRefreshTokenStore = (): InMemoryRefreshTokenStore => {
  const map = new Map<RefreshTokenId, RefreshToken>();

  const repository: RefreshTokenRepository = {
    create: async (token) => {
      if (map.has(token.id)) return err('refresh-token-already-exists');
      map.set(token.id, token);
      return ok(undefined);
    },
    save: async (token) => {
      if (!map.has(token.id)) return err('refresh-token-not-found');
      map.set(token.id, token);
      return ok(undefined);
    },
    findById: async (id) => ok(map.get(id) ?? null),
    findByTokenHash: async (tokenHash) =>
      ok(map.values().find((t) => t.tokenHash === tokenHash) ?? null),
    findRevocableByUserId: async (userId) =>
      ok([...map.values()].filter((t) => t.userId === userId && t.revokedAt === null)),
  };

  return {
    repository,
    clear: () => {
      map.clear();
    },
  };
};
