import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import { softDelete } from '../../domain/cedente/cedente-account.ts';
import type { CedenteAccount } from '../../domain/cedente/types.ts';
import type { CedenteAccountIdError } from '../../domain/cedente/cedente-account-id.ts';
import type {
  CedenteAccountSaveError,
  CedenteAccountStore,
} from '../ports/cedente-account-store.ts';

export type DeleteCedenteAccountInput = Readonly<{ id: string }>;

export type DeleteCedenteAccountError =
  | 'cedente-account-not-found'
  | 'cedente-account-not-closed-for-delete'
  | 'cedente-account-already-deleted'
  | CedenteAccountIdError
  | CedenteAccountSaveError;

type Deps = Readonly<{ cedenteStore: CedenteAccountStore }>;

export const deleteCedenteAccount =
  (deps: Deps) =>
  async (
    input: DeleteCedenteAccountInput,
  ): Promise<Result<CedenteAccount, DeleteCedenteAccountError>> => {
    const id = CedenteAccountId.rehydrate(input.id);
    if (!id.ok) return id;

    const found = await deps.cedenteStore.findById(id.value);
    if (!found.ok) return found;
    if (found.value === null) return err('cedente-account-not-found');

    const deleted = softDelete(found.value);
    if (!deleted.ok) return deleted;

    const saved = await deps.cedenteStore.save(deleted.value);
    if (!saved.ok) return saved;
    return ok(deleted.value);
  };
