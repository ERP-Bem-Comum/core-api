import { makeInMemoryRefreshTokenStore } from '#src/modules/auth/adapters/persistence/repos/refresh-token-repository.in-memory.ts';
import { runRefreshTokenRepositoryContract } from './refresh-token-repository.contract.ts';

runRefreshTokenRepositoryContract('InMemory', {
  make: () => {
    const store = makeInMemoryRefreshTokenStore();
    return {
      repository: store.repository,
      seedUser: async () => {
        await Promise.resolve();
      },
    };
  },
});
