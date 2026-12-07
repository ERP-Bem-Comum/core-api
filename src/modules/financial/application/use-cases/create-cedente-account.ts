import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import { create } from '../../domain/cedente/cedente-account.ts';
import type {
  AccountType,
  CedenteAccount,
  CedenteAccountError,
} from '../../domain/cedente/types.ts';
import type {
  CedenteAccountStore,
  CedenteAccountStoreError,
} from '../ports/cedente-account-store.ts';

export type CreateCedenteAccountInput = Readonly<{
  bankCode: string;
  bankName?: string;
  type?: string;
  typeLabel?: string;
  agency: string;
  agencyDigit?: string;
  accountNumber: string;
  accountDigit: string;
  convenio?: string;
  document: string;
  nickname?: string;
  openingBalanceCents?: number;
  openingBalanceDate?: string;
}>;

export type CreateCedenteAccountError =
  | 'cedente-account-duplicate'
  | CedenteAccountError
  | CedenteAccountStoreError;

type Deps = Readonly<{ cedenteStore: CedenteAccountStore }>;

export const createCedenteAccount =
  (deps: Deps) =>
  async (
    input: CreateCedenteAccountInput,
  ): Promise<Result<CedenteAccount, CreateCedenteAccountError>> => {
    const existing = await deps.cedenteStore.findByNaturalKey({
      bankCode: input.bankCode,
      agency: input.agency,
      accountNumber: input.accountNumber,
      accountDigit: input.accountDigit,
    });
    if (!existing.ok) return existing;
    if (existing.value !== null) return err('cedente-account-duplicate');

    const created = create({
      id: CedenteAccountId.generate(),
      bankCode: input.bankCode,
      agency: input.agency,
      accountNumber: input.accountNumber,
      accountDigit: input.accountDigit,
      convenio: input.convenio ?? '',
      document: input.document,
      ...(input.agencyDigit !== undefined ? { agencyDigit: input.agencyDigit } : {}),
      ...(input.type !== undefined ? { type: input.type as AccountType } : {}),
      ...(input.typeLabel !== undefined ? { typeLabel: input.typeLabel } : {}),
      ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
      ...(input.bankName !== undefined ? { bankName: input.bankName } : {}),
      ...(input.openingBalanceCents !== undefined
        ? { openingBalanceCents: input.openingBalanceCents }
        : {}),
      ...(input.openingBalanceDate !== undefined
        ? { openingBalanceDate: input.openingBalanceDate }
        : {}),
    });
    if (!created.ok) return created;

    const stored = await deps.cedenteStore.create(created.value);
    if (!stored.ok) return stored;
    return ok(created.value);
  };
