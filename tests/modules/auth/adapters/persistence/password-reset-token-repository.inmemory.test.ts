import { makeInMemoryPasswordResetTokenStore } from '#src/modules/auth/adapters/persistence/repos/password-reset-token-repository.in-memory.ts';
import { runPasswordResetTokenRepositoryContract } from './password-reset-token-repository.contract.ts';

runPasswordResetTokenRepositoryContract('InMemory', {
  make: () => ({
    repository: makeInMemoryPasswordResetTokenStore().repository,
    seedUser: () => Promise.resolve(),
  }),
});
