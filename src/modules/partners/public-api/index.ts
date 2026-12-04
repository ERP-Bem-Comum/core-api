export type { SupplierRef, FinancierRef, CollaboratorRef, PartnerRefError } from './refs.ts';

export type { BankAccount, PixKey } from '../domain/shared/payment-target.ts';

export { buildPartnersReadPort } from './read.ts';
export type {
  PartnersReadPort,
  BuildPartnersReadPortOptions,
  BuildPartnersReadPortError,
  ContractorReadPort,
  ContractorReadError,
  SupplierView,
  FinancierView,
  CollaboratorView,
  ActView,
  ContractorView,
} from './read.ts';

export { listSuppliersForProjection } from './supplier-projection.ts';
export type { SupplierProjectionRecord } from './supplier-projection.ts';

export { openCollaboratorProjectionReader } from './collaborator-projection.ts';
export type {
  CollaboratorTeamProjection,
  CollaboratorProjectionReader,
} from './collaborator-projection.ts';

export { openCollaboratorDemographicsReader } from './collaborator-demographics-reader.ts';
export type { CollaboratorDemographicsReader } from './collaborator-demographics-reader.ts';
export { aggregateTeamDemographics } from './collaborator-demographics.ts';
export type {
  CategoryCount,
  CollaboratorDemographicsRecord,
  TeamDemographicsSummary,
} from './collaborator-demographics.ts';

export { applyContractCountEvent } from '../application/use-cases/apply-contract-count-event.ts';
export type {
  ContractCountMessage,
  ApplyContractCountEventError,
} from '../application/use-cases/apply-contract-count-event.ts';
export type {
  ContractCountStore,
  ContractCountStoreError,
} from '../application/ports/contract-count-store.ts';
