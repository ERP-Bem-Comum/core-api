import type { DocumentStatus, DocumentType } from '../document/types.ts';
import type { Page } from '../document/query.ts';
import type { PayableKind } from './types.ts';
import type { RetentionType } from '../shared/retention.ts';

export type { Page };

export type PayableListFilter = Readonly<{
  status?: DocumentStatus;
  documentType?: string;
  supplierRef?: string;
  dueFrom?: Date;
  dueTo?: Date;
  issuedFrom?: Date;
  issuedTo?: Date;
}>;

export type PayableListItem = Readonly<{
  payableId: string;
  documentId: string;
  documentNumber: string | null;
  series: string | null;
  documentType: DocumentType | null;
  kind: PayableKind;
  retentionType: RetentionType | null;
  valueCents: number;
  dueDate: Date;
  status: DocumentStatus;
  supplierRef: string | null;
  contractRef: string | null;
  issueDate: Date | null;
  paymentMethod: string | null;
  version: number;
  grossValueCents: number | null;
  netValueCents: number | null;
  paidAt: Date | null;
}>;
