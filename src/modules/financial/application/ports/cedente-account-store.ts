import type { Result } from '../../../../shared/primitives/result.ts';
import type { CedenteAccount } from '../../domain/cedente/types.ts';
import type { CedenteAccountId } from '../../domain/cedente/cedente-account-id.ts';
import type { AllocateNsaError } from '../../domain/cedente/cedente-account.ts';
import type { Nsa } from '../../domain/cedente/nsa.ts';

export type CedenteAccountStoreError = 'cedente-account-store-unavailable';

/** Erros de `save`: os do store, mais a colisão de chave natural com outra conta viva. */
export type CedenteAccountSaveError = CedenteAccountStoreError | 'cedente-account-duplicate';

// Chave natural da conta-cedente (FR-016): banco + agência + conta + dígito.
export type CedenteAccountNaturalKey = Readonly<{
  bankCode: string;
  agency: string;
  accountNumber: string;
  accountDigit: string;
}>;

// Erros da alocação de NSA: os do store, mais os do agregado, mais a ausência da conta. A união é
// explícita para o chamador poder distinguir "banco fora do ar" de "conta encerrada" — que exigem
// reações opostas (retentar vs. avisar o operador).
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
   * Insere a conta quando o id é novo; quando o id já existe, atualiza todos os campos exceto
   * `nextNsa`, que só `allocateNsa` escreve.
   *
   * @param account - o snapshot a gravar.
   * @returns `ok` quando gravou; `'cedente-account-duplicate'` quando outra conta viva já ocupa a
   * chave natural, sem gravar nada; `'cedente-account-store-unavailable'` quando o armazenamento
   * falhou.
   * @see tests/modules/financial/adapters/persistence/cedente-account-store.in-memory.test.ts
   * @see tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts
   */
  save: (account: CedenteAccount) => Promise<Result<void, CedenteAccountSaveError>>;
  // Consome o próximo NSA da conta e persiste o avanço ATOMICAMENTE. Ler o número numa chamada e
  // gravar o incremento noutra abre janela para duas remessas concorrentes receberem o MESMO NSA —
  // e o banco trata NSA repetido como retransmissão, não como remessa nova. Por isso a operação é
  // do port, e não composição de `findById` + `save` no use case.
  allocateNsa: (id: CedenteAccountId) => Promise<Result<Nsa, NsaAllocationError>>;
}>;
