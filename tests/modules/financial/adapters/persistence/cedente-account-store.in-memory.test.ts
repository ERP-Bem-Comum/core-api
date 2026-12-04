import { createInMemoryCedenteAccountStore } from '#src/modules/financial/adapters/persistence/repos/cedente-account-store.in-memory.ts';
import { cedenteAccountStoreContract } from './cedente-account-store.contract.ts';

cedenteAccountStoreContract('in-memory', () => ({
  store: createInMemoryCedenteAccountStore(),
  reset: () => Promise.resolve(),
}));
