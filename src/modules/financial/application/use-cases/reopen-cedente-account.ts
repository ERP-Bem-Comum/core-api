import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import { reopen } from '../../domain/cedente/cedente-account.ts';
import type { CedenteAccount } from '../../domain/cedente/types.ts';
import type { CedenteAccountIdError } from '../../domain/cedente/cedente-account-id.ts';
import type {
  CedenteAccountSaveError,
  CedenteAccountStore,
} from '../ports/cedente-account-store.ts';

export type ReopenCedenteAccountInput = Readonly<{ id: string }>;

export type ReopenCedenteAccountError =
  | 'cedente-account-not-found'
  | 'cedente-account-not-closed'
  | CedenteAccountIdError
  | CedenteAccountSaveError;

type Deps = Readonly<{ cedenteStore: CedenteAccountStore }>;

export const reopenCedenteAccount =
  (deps: Deps) =>
  async (
    input: ReopenCedenteAccountInput,
  ): Promise<Result<CedenteAccount, ReopenCedenteAccountError>> => {
    const id = CedenteAccountId.rehydrate(input.id);
    if (!id.ok) return id;

    const found = await deps.cedenteStore.findById(id.value);
    if (!found.ok) return found;
    if (found.value === null) return err('cedente-account-not-found');

    const reopened = reopen(found.value);
    if (!reopened.ok) return reopened;

    const saved = await deps.cedenteStore.save(reopened.value);
    if (!saved.ok) return saved;
    return ok(reopened.value);
  };
