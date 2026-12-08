import type { Money } from '../../../../shared/kernel/money.ts';
import type { DocumentStatus, DocumentType, PaymentMethod } from './types.ts';

export type DocumentListSort = 'dueDate' | 'netValue' | 'supplierName';
export type DocumentListOrder = 'asc' | 'desc';

export type DocumentListFilter = Readonly<{
  status?: DocumentStatus;
  supplierRef?: string;
  type?: string;
  dueFrom?: Date;
  dueTo?: Date;
  issuedFrom?: Date;
  issuedTo?: Date;
  q?: string;
  supplierRefs?: readonly string[];
  types?: readonly string[];
  contractRef?: string;
  programRef?: string;
  valorMin?: number;
  valorMax?: number;
  sort?: DocumentListSort;
  order?: DocumentListOrder;
}>;

export type DocumentListItem = Readonly<{
  id: string;
  status: DocumentStatus;
  documentNumber: string | null;
  type: DocumentType | null;
  supplierRef: string | null;
  series: string | null;
  grossValue: Money | null;
  paymentMethod: PaymentMethod | null;
  contractRef: string | null;
  netValue: Money | null;
  dueDate: Date | null;
  issueDate: Date | null;
  version: number;
  supplierName: string | null;
  supplierDocument: string | null;
}>;

export type Page<T> = Readonly<{
  items: readonly T[];
  page: number;
  pageSize: number;
  total: number;
}>;
