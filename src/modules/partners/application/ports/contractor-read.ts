import type { Result } from '#src/shared/primitives/result.ts';
import type {
  SupplierView,
  FinancierView,
  CollaboratorView,
  ActView,
} from '#src/modules/partners/public-api/contractor-view.mapper.ts';

export type ContractorReadError = 'contractor-read-unavailable';

export type ContractorReadPort = Readonly<{
  getSupplierView: (id: string) => Promise<Result<SupplierView | null, ContractorReadError>>;
  getFinancierView: (id: string) => Promise<Result<FinancierView | null, ContractorReadError>>;
  getCollaboratorView: (
    id: string,
  ) => Promise<Result<CollaboratorView | null, ContractorReadError>>;
  getActView: (id: string) => Promise<Result<ActView | null, ContractorReadError>>;
  findSupplierIdByDocument?: (
    document: string,
  ) => Promise<Result<string | null, ContractorReadError>>;
}>;
