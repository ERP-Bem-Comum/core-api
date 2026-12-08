import type { Result } from '#src/shared/primitives/result.ts';
import type { BankAccount, PixKey } from '#src/modules/partners/public-api/index.ts';

export type GeneralReportOrder = 'dueDate:asc' | 'dueDate:desc';

export type GeneralReportFilter = Readonly<{
  programRef?: string;
  budgetPlanRef?: string;
  dueFrom?: string;
  dueTo?: string;
  debitAccountRef?: string;
  costCenterRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
  supplierRef?: string;
  status?: string;
  search?: string;
  order?: GeneralReportOrder;
}>;

export type GeneralReportPagination = Readonly<{ page: number; limit: number }>;

export type GeneralReportRow = Readonly<{
  payableId: string;
  documentId: string;
  code: string | null;
  tipo: 'a-pagar';
  status: string;
  dueDate: string;
  payeeKind: 'supplier' | 'financier' | 'act' | 'collaborator';
  supplierRef: string | null;
  supplierName: string | null;
  financierName: string | null;
  collaboratorName: string | null;
  costCenterRef: string | null;
  costCenterName: string | null;
  categoryRef: string | null;
  categoryName: string | null;
  subcategoryRef: string | null;
  subcategoryName: string | null;
  valueCents: number;
  contractRef: string | null;
  pixKey: PixKey | null;
  bankAccount: BankAccount | null;
  contractNumber: string | null;
}>;

export type GeneralReportPage = Readonly<{
  items: readonly GeneralReportRow[];
  page: number;
  pageSize: number;
  total: number;
}>;

export type GeneralReportReadError = 'general-report-read-unavailable';

export type GeneralReportReadOptions = Readonly<{ includeBankData: boolean }>;

export type GeneralReportReadPort = Readonly<{
  list: (
    filter: GeneralReportFilter,
    pagination: GeneralReportPagination,
    options: GeneralReportReadOptions,
  ) => Promise<Result<GeneralReportPage, GeneralReportReadError>>;
}>;
