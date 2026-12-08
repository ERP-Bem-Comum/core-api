import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { CedenteAccount } from '../../../domain/cedente/types.ts';
import type { CedenteAccountId } from '../../../domain/cedente/cedente-account-id.ts';
import type {
  CedenteAccountCreateError,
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

export const createInMemoryCedenteAccountStore = (
  options: Readonly<{ sequences?: Readonly<Record<string, number>> }> = {},
): CedenteAccountStore => {
  const accounts = new Map<string, CedenteAccount>();
  const sequences = new Map<string, NsaSequence.ConvenioNsaSequence>(
    Object.entries(options.sequences ?? {}).map(([convenio, nextNsa]) => [
      convenio,
      { convenio, nextNsa },
    ]),
  );

  const naturalKeyTakenByOther = (account: CedenteAccount): boolean => {
    if (account.status === 'Deleted') return false;
    const wanted = canonicalNaturalKey(account);
    for (const other of accounts.values()) {
      if (
        other.id !== account.id &&
        other.status !== 'Deleted' &&
        canonicalNaturalKey(other) === wanted
      ) {
        return true;
      }
    }
    return false;
  };

  return {
    findById: async (
      id: CedenteAccountId,
    ): Promise<Result<CedenteAccount | null, CedenteAccountStoreError>> =>
      Promise.resolve(ok(accounts.get(id) ?? null)),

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

    list: async (): Promise<Result<readonly CedenteAccount[], CedenteAccountStoreError>> =>
      Promise.resolve(ok([...accounts.values()].filter((a) => a.status !== 'Deleted'))),

    create: async (account: CedenteAccount): Promise<Result<void, CedenteAccountCreateError>> => {
      if (accounts.has(account.id) || naturalKeyTakenByOther(account)) {
        return Promise.resolve(err('cedente-account-duplicate'));
      }
      accounts.set(account.id, account);
      return Promise.resolve(ok(undefined));
    },

    save: async (account: CedenteAccount): Promise<Result<void, CedenteAccountSaveError>> => {
      const existing = accounts.get(account.id);
      if (existing === undefined) return Promise.resolve(err('cedente-account-not-found'));
      if (naturalKeyTakenByOther(account)) {
        return Promise.resolve(err('cedente-account-duplicate'));
      }
      accounts.set(account.id, { ...account, nextNsa: existing.nextNsa });
      return Promise.resolve(ok(undefined));
    },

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
