import type { DocumentStatus } from '../document/types.ts';

export type PayableViewStatus = 'Open' | 'Approved' | 'Transmitted' | 'Paid' | 'Cancelled';

const DOCUMENT_STATUSES: readonly DocumentStatus[] = [
  'Draft',
  'Open',
  'Approved',
  'Transmitted',
  'Refused',
  'Paid',
  'PartiallyReconciled',
  'Reconciled',
];

export const isDocumentStatus = (v: string): v is DocumentStatus =>
  (DOCUMENT_STATUSES as readonly string[]).includes(v);

export const documentStatusToViewStatus = (s: DocumentStatus): PayableViewStatus => {
  switch (s) {
    case 'Draft':
    case 'Open':
      return 'Open';
    case 'Approved':
      return 'Approved';
    case 'Transmitted':
      return 'Transmitted';
    case 'Refused':
      return 'Cancelled';
    case 'Paid':
    case 'PartiallyReconciled':
    case 'Reconciled':
      return 'Paid';
  }
};

export type PayableView = Readonly<{
  payableId: string;
  documentId: string;
  kind: 'Parent' | 'Child';
  retentionType: string | null;
  supplierRef: string | null;
  contractRef: string | null;
  categoryRef: string | null;
  budgetPlanRef: string | null;
  subcategoryRef: string | null;
  costCenterRef: string | null;
  programRef: string | null;
  valueCents: number;
  dueDate: string;
  status: PayableViewStatus;
  debitAccountRef: string | null;
  paidAt: string | null;
}>;
