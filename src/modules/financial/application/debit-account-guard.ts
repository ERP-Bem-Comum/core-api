import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import * as CedenteAccountId from '../domain/cedente/cedente-account-id.ts';
import { isActive } from '../domain/cedente/cedente-account.ts';
import type {
  CedenteAccountStore,
  CedenteAccountStoreError,
} from './ports/cedente-account-store.ts';

/** Por que a conta-débito indicada não pode pagar o documento. */
export type DebitAccountError =
  | 'cedente-account-not-found'
  | 'cedente-account-closed'
  | CedenteAccountStoreError;

/**
 * Confere que a conta-débito do lançamento existe e está ativa.
 *
 * @param store - cadastro de contas-cedente
 * @param rawRef - conta-débito indicada, ou `null` quando o lançamento não a informa
 * @returns `ok` sem conta ou com conta ativa; `cedente-account-not-found`, `cedente-account-closed`
 * ou a falha do cadastro
 * @see tests/modules/financial/application/debit-account-guard.test.ts
 */
export const ensureDebitAccountUsable = async (
  store: CedenteAccountStore,
  rawRef: string | null,
): Promise<Result<void, DebitAccountError>> => {
  if (rawRef === null) return ok(undefined);
  const id = CedenteAccountId.rehydrate(rawRef);
  if (!id.ok) return err('cedente-account-not-found');
  const found = await store.findById(id.value);
  if (!found.ok) return err(found.error);
  if (found.value === null) return err('cedente-account-not-found');
  return isActive(found.value) ? ok(undefined) : err('cedente-account-closed');
};
