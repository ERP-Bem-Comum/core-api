import type { CedenteAccountId } from '#src/modules/financial/domain/cedente/cedente-account-id.ts';
import type { ReconciliationId } from '#src/modules/financial/domain/reconciliation/reconciliation-id.ts';
import type { Movement } from '#src/modules/financial/domain/statement/types.ts';
import type { ExpectedCounterpartId } from './expected-counterpart-id.ts';

export type ExpectedCounterpartStatus = 'Pending' | 'Matched' | 'Discarded';
export type ExpectedCounterpartType = 'Transfer' | 'Investment' | 'Redemption';

export type ExpectedCounterpart = Readonly<{
  id: ExpectedCounterpartId;
  destinationAccountRef: CedenteAccountId;
  originAccountRef: CedenteAccountId;
  originReconciliationRef: ReconciliationId;
  originTransactionRef: string;
  type: ExpectedCounterpartType;
  productLabel: string | null;
  movement: Movement;
  valueCents: bigint;
  expectedDate: Date;
  status: ExpectedCounterpartStatus;
  matchedTransactionRef: string | null;
}>;

export type ExpectedCounterpartError =
  | 'counterpart-value-invalid'
  | 'counterpart-same-account'
  | 'counterpart-not-pending'
  | 'counterpart-not-matched'
  | 'counterpart-already-matched';
