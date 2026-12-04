import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { CedenteAccount } from '../../../domain/cedente/types.ts';
import type { CedenteAccountId } from '../../../domain/cedente/cedente-account-id.ts';
import type {
  CedenteAccountNaturalKey,
  CedenteAccountSaveError,
  CedenteAccountStore,
  CedenteAccountStoreError,
  NsaAllocationError,
} from '../../../application/ports/cedente-account-store.ts';
import { isActive } from '../../../domain/cedente/cedente-account.ts';
import * as NsaSequence from '../../../domain/cedente/nsa-sequence.ts';
import { canonicalNaturalKey } from '../../../domain/cedente/natural-key.ts';
import type { Nsa } from '../../../domain/cedente/nsa.ts';

// Adapter in-memory do CedenteAccountStore (testes / boot sem DB).
//
// `sequences` semeia o contador de um convênio — o equivalente ao que o backfill da migration faz em
// `fin_convenio_nsa`. Existe porque, com o dono da sequência fora da conta (#943), criar a conta
// deixou de ser caminho para posicionar o contador: um caso que precise partir de um número alto
// (faixa esgotada, por exemplo) não tem outro jeito de chegar lá senão emitir de um em um.
export const createInMemoryCedenteAccountStore = (
  options: Readonly<{ sequences?: Readonly<Record<string, number>> }> = {},
): CedenteAccountStore => {
  const accounts = new Map<string, CedenteAccount>();
  // A sequência de NSA por CONVÊNIO (#943) — espelha `fin_convenio_nsa`, e não a coluna da conta.
  const sequences = new Map<string, NsaSequence.ConvenioNsaSequence>(
    Object.entries(options.sequences ?? {}).map(([convenio, nextNsa]) => [
      convenio,
      { convenio, nextNsa },
    ]),
  );

  return {
    findById: async (
      id: CedenteAccountId,
    ): Promise<Result<CedenteAccount | null, CedenteAccountStoreError>> =>
      Promise.resolve(ok(accounts.get(id) ?? null)),

    // #995 B4 — a conta EXCLUÍDA não ocupa mais a chave natural. Espelha o predicado do adapter
    // Drizzle; sem ele, o fake aprovaria um recadastro que o MySQL recusaria (ou o contrário).
    // ⚠️ Comparação CANÔNICA, pela régua do domínio (#995, bloco A) — a MESMA que o adapter Drizzle
    // usa. Comparar campo a campo aqui faria o fake aprovar um cadastro que o MySQL recusaria, ou o
    // contrário: `'7'` e `'007'` são a mesma conta bancária e strings diferentes.
    findByNaturalKey: async (
      key: CedenteAccountNaturalKey,
    ): Promise<Result<CedenteAccount | null, CedenteAccountStoreError>> => {
      const wanted = canonicalNaturalKey(key);
      for (const account of accounts.values()) {
        if (account.status !== 'Deleted' && canonicalNaturalKey(account) === wanted) {
          return Promise.resolve(ok(account));
        }
      }
      return Promise.resolve(ok(null));
    },

    // A excluída sai da listagem (grid e filtro "Encerradas") e continua resolvendo por `findById` —
    // sair da lista não é sair do sistema (#995, B4/B5).
    list: async (): Promise<Result<readonly CedenteAccount[], CedenteAccountStoreError>> =>
      Promise.resolve(ok([...accounts.values()].filter((a) => a.status !== 'Deleted'))),

    // `nextNsa` fica fora do path de update, como no adapter Drizzle: o único escritor do contador é
    // `allocateNsa`. A colisão de chave natural com OUTRA conta viva é recusada pela régua do domínio.
    save: async (account: CedenteAccount): Promise<Result<void, CedenteAccountSaveError>> => {
      if (account.status !== 'Deleted') {
        const wanted = canonicalNaturalKey(account);
        for (const other of accounts.values()) {
          if (
            other.id !== account.id &&
            other.status !== 'Deleted' &&
            canonicalNaturalKey(other) === wanted
          ) {
            return Promise.resolve(err('cedente-account-duplicate'));
          }
        }
      }
      const existing = accounts.get(account.id);
      const toPersist =
        existing === undefined ? account : { ...account, nextNsa: existing.nextNsa };
      accounts.set(account.id, toPersist);
      return Promise.resolve(ok(undefined));
    },

    // Atômico por construção: o event loop não interrompe este corpo, que não tem `await` entre a
    // leitura e a escrita. É o comportamento OBSERVÁVEL do adapter real — mas a garantia dele vem
    // do lock de linha do InnoDB, e só o teste contra MySQL a prova. Um fake verde aqui não diz
    // nada sobre concorrência real.
    //
    // ⚠️ O CONTADOR É DO CONVÊNIO (#943), e o fake tem de espelhar isso ou os testes ficam verdes
    // descrevendo o defeito. Enquanto ele guardava o número na conta, duas contas irmãs alocavam
    // `1` cada uma aqui dentro — exatamente o que quebrou em produção, e nada nesta suíte apontava.
    // A guarda de conta ativa vem ANTES de consumir o número, como no adapter real: conta encerrada
    // não queima NSA do convênio.
    allocateNsa: async (id: CedenteAccountId): Promise<Result<Nsa, NsaAllocationError>> => {
      const account = accounts.get(id);
      if (account === undefined) return Promise.resolve(err('cedente-account-not-found'));
      if (!isActive(account)) return Promise.resolve(err('cedente-account-not-active'));

      const convenio = account.convenio.trim();
      if (convenio === '') return Promise.resolve(err('cedente-account-not-found'));

      const allocation = NsaSequence.allocate(
        sequences.get(convenio) ?? NsaSequence.start(convenio),
      );
      if (!allocation.ok) return Promise.resolve(err('nsa-exhausted'));

      sequences.set(convenio, allocation.value.sequence);
      return Promise.resolve(ok(allocation.value.nsa));
    },
  };
};
