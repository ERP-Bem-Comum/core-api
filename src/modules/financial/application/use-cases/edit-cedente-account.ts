import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import { checkCedenteConvenio } from '../../domain/cedente/remittance-eligibility.ts';
import { isActive } from '../../domain/cedente/cedente-account.ts';
import type { AccountType, CedenteAccount } from '../../domain/cedente/types.ts';
import type { CedenteAccountIdError } from '../../domain/cedente/cedente-account-id.ts';
import { isSameCedenteAccount } from '../../domain/cedente/natural-key.ts';
import type {
  CedenteAccountSaveError,
  CedenteAccountStore,
} from '../ports/cedente-account-store.ts';
import type {
  CedenteAccountHistory,
  CedenteAccountHistoryError,
} from '../ports/cedente-account-history.ts';

export type EditCedenteAccountInput = Readonly<{
  id: string;
  bankCode?: string;
  agency?: string;
  agencyDigit?: string;
  accountNumber?: string;
  accountDigit?: string;
  type?: string;
  convenio?: string;
  typeLabel?: string;
  nickname?: string;
  bankName?: string;
  openingBalanceCents?: number;
  openingBalanceDate?: string;
}>;

export type EditCedenteAccountError =
  | 'cedente-account-not-found'
  | 'cedente-account-bank-data-locked'
  | 'cedente-convenio-already-set'
  | 'opening-balance-requires-date'
  | CedenteAccountIdError
  | CedenteAccountSaveError
  | CedenteAccountHistoryError;

type Deps = Readonly<{
  cedenteStore: CedenteAccountStore;
  accountHistory: CedenteAccountHistory;
}>;

export const editCedenteAccount =
  (deps: Deps) =>
  async (
    input: EditCedenteAccountInput,
  ): Promise<Result<CedenteAccount, EditCedenteAccountError>> => {
    const id = CedenteAccountId.rehydrate(input.id);
    if (!id.ok) return id;

    const found = await deps.cedenteStore.findById(id.value);
    if (!found.ok) return found;
    if (found.value === null) return err('cedente-account-not-found');

    const agencyDigitPatch =
      input.agencyDigit === undefined || input.agencyDigit.trim() === ''
        ? undefined
        : input.agencyDigit.trim();

    const wantsAgencyDigitSwap =
      agencyDigitPatch !== undefined &&
      found.value.agencyDigit !== undefined &&
      found.value.agencyDigit !== agencyDigitPatch;

    const wantsOpeningBalanceChange =
      input.openingBalanceCents !== undefined || input.openingBalanceDate !== undefined;

    const wantsBankDataChange =
      input.bankCode !== undefined ||
      input.agency !== undefined ||
      input.accountNumber !== undefined ||
      input.accountDigit !== undefined ||
      input.type !== undefined ||
      wantsAgencyDigitSwap ||
      wantsOpeningBalanceChange;

    if (wantsBankDataChange) {
      const hist = await deps.accountHistory.hasActivity(id.value);
      if (!hist.ok) return hist;
      if (hist.value) return err('cedente-account-bank-data-locked');
    }

    const wantsConvenioChange =
      input.convenio !== undefined && input.convenio.trim() !== found.value.convenio.trim();
    const currentConvenioIsUsable = checkCedenteConvenio(found.value).ok;
    if (wantsConvenioChange && currentConvenioIsUsable && isActive(found.value)) {
      return err('cedente-convenio-already-set');
    }

    const updated: CedenteAccount = {
      ...found.value,
      ...(input.bankCode !== undefined ? { bankCode: input.bankCode } : {}),
      ...(input.agency !== undefined ? { agency: input.agency } : {}),
      ...(agencyDigitPatch !== undefined ? { agencyDigit: agencyDigitPatch } : {}),
      ...(input.accountNumber !== undefined ? { accountNumber: input.accountNumber } : {}),
      ...(input.accountDigit !== undefined ? { accountDigit: input.accountDigit } : {}),
      ...(input.convenio !== undefined ? { convenio: input.convenio.trim() } : {}),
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
    };

    if (
      (updated.openingBalanceCents === undefined) !==
      (updated.openingBalanceDate === undefined)
    ) {
      return err('opening-balance-requires-date');
    }

    if (!isSameCedenteAccount(found.value, updated)) {
      const holder = await deps.cedenteStore.findByNaturalKey(updated);
      if (!holder.ok) return holder;
      if (holder.value !== null && holder.value.id !== updated.id) {
        return err('cedente-account-duplicate');
      }
    }

    const saved = await deps.cedenteStore.save(updated);
    if (!saved.ok) return saved;
    return ok(updated);
  };
