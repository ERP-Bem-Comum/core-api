import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  openPartnersMysql,
  type PartnersMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleContractorReadStore } from '../adapters/persistence/repos/contractor-read.drizzle.ts';
import { createDrizzleGeographyReadStore } from '../adapters/persistence/repos/geography-read.drizzle.ts';
import type { ContractorReadPort } from '../application/ports/contractor-read.ts';
import type { PartnerGeographyReadPort } from '../application/ports/geography-read.ts';

export type {
  ContractorReadPort,
  ContractorReadError,
} from '../application/ports/contractor-read.ts';
export type {
  SupplierView,
  FinancierView,
  CollaboratorView,
  ActView,
  ContractorView,
} from './contractor-view.mapper.ts';
export type {
  PartnerGeographyReadPort,
  PartnerGeographyReadError,
  PartnerStateView,
  PartnerMunicipalityView,
} from '../application/ports/geography-read.ts';

export type PartnersReadPort = ContractorReadPort &
  PartnerGeographyReadPort &
  Readonly<{
    close: () => Promise<void>;
  }>;

export type BuildPartnersReadPortOptions = Readonly<{ connectionString: string }>;

export type BuildPartnersReadPortError = PartnersMysqlDriverError;

export const buildPartnersReadPort = async (
  opts: BuildPartnersReadPortOptions,
): Promise<Result<PartnersReadPort, BuildPartnersReadPortError>> => {
  const handleR = await openPartnersMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;

  const contractorStore = createDrizzleContractorReadStore(handle);
  const geographyStore = createDrizzleGeographyReadStore(handle);

  return ok({
    ...contractorStore,
    ...geographyStore,
    close: async () => handle.close(),
  });
};
