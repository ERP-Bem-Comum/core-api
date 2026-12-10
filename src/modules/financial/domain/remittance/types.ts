import type { CedenteAccountId } from '../cedente/cedente-account-id.ts';
import type { RemittanceId } from './remittance-id.ts';

export type RemittanceStatus = 'Queued' | 'Transmitted' | 'Failed' | 'Discarded';

export type RemittancePayable = Readonly<{
  payableId: string;
  documentId: string;
  yourNumber: string;
}>;

export type Remittance = Readonly<{
  id: RemittanceId;
  cedenteAccountId: CedenteAccountId;
  nsa: number;
  fileName: string;
  contentHash: string;
  payables: readonly RemittancePayable[];
  status: RemittanceStatus;
  generatedAt: string;
  settledAt?: string;
  detail?: string;
}>;

export type CreateRemittanceInput = Readonly<{
  id: RemittanceId;
  cedenteAccountId: CedenteAccountId;
  nsa: number;
  fileName: string;
  contentHash: string;
  payables: readonly RemittancePayable[];
  generatedAt: string;
}>;

export type RemittanceError =
  | 'remittance-without-payables'
  | 'remittance-duplicated-payable'
  | 'remittance-payable-without-reference'
  | 'remittance-duplicated-reference'
  | 'remittance-file-name-required'
  | 'remittance-content-hash-required'
  | 'remittance-already-transmitted'
  | 'remittance-not-settleable'
  | 'remittance-discard-requires-reason'
  | 'remittance-discard-requires-failure';
