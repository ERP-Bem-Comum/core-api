import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import {
  ACCOUNT_TYPES,
  type CedenteAccount,
  type CedenteAccountError,
  type CreateInput,
} from './types.ts';
import * as Nsa from './nsa.ts';

const isBlank = (value: string): boolean => value.trim().length === 0;

export const create = (input: CreateInput): Result<CedenteAccount, CedenteAccountError> => {
  if (isBlank(input.bankCode)) return err('bank-code-required');
  if (isBlank(input.agency)) return err('agency-required');
  if (isBlank(input.accountNumber)) return err('account-number-required');
  if (isBlank(input.document)) return err('document-required');

  const nextNsa = input.nextNsa ?? Nsa.MIN;
  if (!Nsa.rehydrate(nextNsa).ok) return err('invalid-nsa');

  if (input.type !== undefined && !ACCOUNT_TYPES.includes(input.type)) {
    return err('invalid-account-type');
  }

  if ((input.openingBalanceCents === undefined) !== (input.openingBalanceDate === undefined)) {
    return err('opening-balance-requires-date');
  }

  return ok(
    immutable<CedenteAccount>({
      id: input.id,
      bankCode: input.bankCode,
      agency: input.agency,
      accountNumber: input.accountNumber,
      accountDigit: input.accountDigit,
      convenio: input.convenio,
      document: input.document,
      status: input.status ?? 'Active',
      nextNsa,
      ...(input.agencyDigit !== undefined && input.agencyDigit.trim() !== ''
        ? { agencyDigit: input.agencyDigit.trim() }
        : {}),
      ...(input.type !== undefined ? { type: input.type } : {}),
      ...(input.typeLabel !== undefined ? { typeLabel: input.typeLabel } : {}),
      ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
      ...(input.bankName !== undefined ? { bankName: input.bankName } : {}),
      ...(input.openingBalanceCents !== undefined
        ? { openingBalanceCents: input.openingBalanceCents }
        : {}),
      ...(input.openingBalanceDate !== undefined
        ? { openingBalanceDate: input.openingBalanceDate }
        : {}),
    }),
  );
};

export const isActive = (account: CedenteAccount): boolean => account.status === 'Active';

export const isClosed = (account: CedenteAccount): boolean => account.status === 'Closed';

export const isDeleted = (account: CedenteAccount): boolean => account.status === 'Deleted';

export const close = (
  account: CedenteAccount,
): Result<CedenteAccount, 'cedente-account-already-closed'> =>
  account.status === 'Active'
    ? ok(immutable<CedenteAccount>({ ...account, status: 'Closed' }))
    : err('cedente-account-already-closed');

/** `Closed` → `Active`. */
export const reopen = (
  account: CedenteAccount,
): Result<CedenteAccount, 'cedente-account-not-closed'> =>
  account.status === 'Closed'
    ? ok(immutable<CedenteAccount>({ ...account, status: 'Active' }))
    : err('cedente-account-not-closed');

/** `Closed` → `Deleted`. */
export const softDelete = (
  account: CedenteAccount,
): Result<
  CedenteAccount,
  'cedente-account-not-closed-for-delete' | 'cedente-account-already-deleted'
> => {
  if (account.status === 'Deleted') return err('cedente-account-already-deleted');
  if (account.status !== 'Closed') return err('cedente-account-not-closed-for-delete');

  return ok(immutable<CedenteAccount>({ ...account, status: 'Deleted' }));
};

export type AllocateNsaError = 'cedente-account-not-active' | 'nsa-exhausted';

export type NsaAllocation = Readonly<{ nsa: Nsa.Nsa; account: CedenteAccount }>;

export const allocateNsa = (account: CedenteAccount): Result<NsaAllocation, AllocateNsaError> => {
  if (!isActive(account)) return err('cedente-account-not-active');

  const current = Nsa.rehydrate(account.nextNsa);
  if (!current.ok) return err('nsa-exhausted');

  return ok({
    nsa: current.value,
    account: immutable<CedenteAccount>({ ...account, nextNsa: account.nextNsa + 1 }),
  });
};
