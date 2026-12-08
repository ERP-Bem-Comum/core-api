import type { Result } from '../../../../shared/primitives/result.ts';
import type { CedenteAccountId } from '../../domain/cedente/cedente-account-id.ts';

export type CedenteAccountHistoryError = 'cedente-account-history-unavailable';

export type CedenteAccountHistory = Readonly<{
  hasActivity: (id: CedenteAccountId) => Promise<Result<boolean, CedenteAccountHistoryError>>;
}>;
