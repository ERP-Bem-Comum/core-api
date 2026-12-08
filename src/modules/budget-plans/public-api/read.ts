import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  buildProgramsReadPort,
  type BuildProgramsReadPortError,
} from '../../programs/public-api/read.ts';
import {
  openBudgetPlansMysql,
  type BudgetPlansMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzlePlannedAmountsReader } from '../adapters/persistence/repos/planned-amounts-read.drizzle.ts';
import { createDrizzlePlanLabelsReader } from '../adapters/persistence/repos/plan-labels-read.drizzle.ts';
import { createDrizzleTaxonomyPathReader } from '../adapters/persistence/repos/taxonomy-path-read.drizzle.ts';
import { ProgramCatalogFromPrograms } from '../adapters/catalog/program-catalog.from-programs.ts';
import type { PlannedAmountsReadPort } from '../application/ports/planned-amounts-read.ts';
import type { PlanLabelsReadPort } from '../application/ports/plan-labels-read.ts';
import type { TaxonomyPathReadPort } from '../application/ports/taxonomy-path-read.ts';

export type {
  PlannedAmountsReadPort,
  PlannedAmountsFilter,
  PlannedAmountRow,
  BudgetPlansReadError,
} from '../application/ports/planned-amounts-read.ts';
export type { PlanLabelsReadPort } from '../application/ports/plan-labels-read.ts';
export type {
  TaxonomyPathReadPort,
  TaxonomyPathRow,
} from '../application/ports/taxonomy-path-read.ts';

export type BudgetPlansReadPort = PlannedAmountsReadPort &
  PlanLabelsReadPort &
  TaxonomyPathReadPort &
  Readonly<{
    close: () => Promise<void>;
  }>;

export type BuildBudgetPlansReadPortOptions = Readonly<{ connectionString: string }>;

export type BuildBudgetPlansReadPortError =
  | BudgetPlansMysqlDriverError
  | BuildProgramsReadPortError;

export const buildBudgetPlansReadPort = async (
  opts: BuildBudgetPlansReadPortOptions,
): Promise<Result<BudgetPlansReadPort, BuildBudgetPlansReadPortError>> => {
  const handleR = await openBudgetPlansMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;

  const programsPortR = await buildProgramsReadPort({ connectionString: opts.connectionString });
  if (!programsPortR.ok) {
    await handle.close();
    return err(programsPortR.error);
  }
  const programsPort = programsPortR.value;
  const programCatalog = ProgramCatalogFromPrograms(programsPort);

  const reader = createDrizzlePlannedAmountsReader(handle);
  const labelsReader = createDrizzlePlanLabelsReader(handle, programCatalog);
  const taxonomyReader = createDrizzleTaxonomyPathReader(handle);

  return ok({
    ...reader,
    ...labelsReader,
    ...taxonomyReader,
    close: async () => {
      await programsPort.close();
      await handle.close();
    },
  });
};
