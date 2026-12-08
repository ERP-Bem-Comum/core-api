import type { Result } from '../../../../shared/primitives/result.ts';
import type { CedenteAccount } from '../../domain/cedente/types.ts';
import type { CedenteAccountId } from '../../domain/cedente/cedente-account-id.ts';
import type { AllocateNsaError } from '../../domain/cedente/cedente-account.ts';
import type { Nsa } from '../../domain/cedente/nsa.ts';

export type CedenteAccountStoreError = 'cedente-account-store-unavailable';

/** Erros de `create`: os do store, mais a colisão com uma conta já gravada. */
export type CedenteAccountCreateError = CedenteAccountStoreError | 'cedente-account-duplicate';

/** Erros de `save`: os de `create`, mais a ausência da conta a atualizar. */
export type CedenteAccountSaveError = CedenteAccountCreateError | 'cedente-account-not-found';

export type CedenteAccountNaturalKey = Readonly<{
  bankCode: string;
  agency: string;
  accountNumber: string;
  accountDigit: string;
}>;

export type NsaAllocationError =
  | CedenteAccountStoreError
  | 'cedente-account-not-found'
  | AllocateNsaError;

export type CedenteAccountStore = Readonly<{
  findById: (
    id: CedenteAccountId,
  ) => Promise<Result<CedenteAccount | null, CedenteAccountStoreError>>;
  findByNaturalKey: (
    key: CedenteAccountNaturalKey,
  ) => Promise<Result<CedenteAccount | null, CedenteAccountStoreError>>;
  list: () => Promise<Result<readonly CedenteAccount[], CedenteAccountStoreError>>;
  /**
   * Insere uma conta nova, com o `nextNsa` do snapshot.
   *
   * @param account - o snapshot da conta que ainda não foi gravada.
   * @returns `ok` quando inseriu; `'cedente-account-duplicate'` quando o id já está gravado ou outra
   * conta viva já ocupa a chave natural, sem gravar nada; `'cedente-account-store-unavailable'`
   * quando o armazenamento falhou.
   * @see tests/modules/financial/adapters/persistence/cedente-account-store.in-memory.test.ts
   * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
   */
  create: (account: CedenteAccount) => Promise<Result<void, CedenteAccountCreateError>>;
  /**
   * Atualiza todos os campos de uma conta já gravada, exceto `nextNsa`, que só `allocateNsa` escreve.
   *
   * @param account - o snapshot a gravar.
   * @returns `ok` quando atualizou; `'cedente-account-not-found'` quando o id não está gravado;
   * `'cedente-account-duplicate'` quando outra conta viva já ocupa a chave natural, sem gravar nada;
   * `'cedente-account-store-unavailable'` quando o armazenamento falhou.
   * @see tests/modules/financial/adapters/persistence/cedente-account-store.in-memory.test.ts
   * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
   */
  save: (account: CedenteAccount) => Promise<Result<void, CedenteAccountSaveError>>;
  allocateNsa: (id: CedenteAccountId) => Promise<Result<Nsa, NsaAllocationError>>;
}>;
