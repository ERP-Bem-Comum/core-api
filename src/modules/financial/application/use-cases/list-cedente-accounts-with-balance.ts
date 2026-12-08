import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import type { CedenteAccount } from '../../domain/cedente/types.ts';
import { isActive } from '../../domain/cedente/cedente-account.ts';
import { buildStatementView } from '../../domain/statement/statement-view.ts';
import type {
  CedenteAccountStore,
  CedenteAccountStoreError,
} from '../ports/cedente-account-store.ts';
import type {
  BankStatementRepository,
  BankStatementRepositoryError,
} from '../ports/bank-statement-repository.ts';

export type CedenteAccountWithBalance = Readonly<{
  account: CedenteAccount;
  currentBalanceCents: number;
}>;

export type ListCedenteAccountsWithBalanceError =
  | CedenteAccountStoreError
  | BankStatementRepositoryError;

type Deps = Readonly<{
  cedenteStore: Pick<CedenteAccountStore, 'list'>;
  statements: Pick<BankStatementRepository, 'listTransactionsByPeriod'>;
  clock: Clock;
}>;

export type ListCedenteAccountsWithBalanceOptions = Readonly<{ onlyActive?: boolean }>;

const HISTORY_START = new Date(0);

export const listCedenteAccountsWithBalance =
  (deps: Deps) =>
  async (
    options: ListCedenteAccountsWithBalanceOptions = {},
  ): Promise<Result<readonly CedenteAccountWithBalance[], ListCedenteAccountsWithBalanceError>> => {
    const accounts = await deps.cedenteStore.list();
    if (!accounts.ok) return err(accounts.error);

    const selected = options.onlyActive === true ? accounts.value.filter(isActive) : accounts.value;

    const now = deps.clock.now();
    const out: CedenteAccountWithBalance[] = [];
    for (const account of selected) {
      const opening = account.openingBalanceCents ?? 0;
      const txs = await deps.statements.listTransactionsByPeriod(
        String(account.id),
        HISTORY_START,
        now,
      );
      if (!txs.ok) return err(txs.error);
      const view = buildStatementView(opening, txs.value, 'all');
      out.push({ account, currentBalanceCents: view.closingBalanceCents });
    }
    return ok(out);
  };
