import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import { openMysql, type MysqlDriverError } from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleContractCategorizationReadStore } from '../adapters/persistence/repos/contract-categorization-read.drizzle.ts';
import { createDrizzleContractCountReadStore } from '../adapters/persistence/repos/contract-count-read.drizzle.ts';
import { createDrizzleContractNumberReadStore } from '../adapters/persistence/repos/contract-number-read.drizzle.ts';
import type { ContractCategorizationReadPort } from '../application/ports/contract-categorization-read.ts';
import type { ContractCountReadPort } from '../application/ports/contract-count-read.ts';
import type { ContractNumberReadPort } from '../application/ports/contract-number-read.ts';

export type {
  ContractCategorizationReadPort,
  ContractCategorizationReadError,
  ContractCategorizationView,
} from '../application/ports/contract-categorization-read.ts';

export { createInMemoryContractCategorizationReadStore } from '../adapters/persistence/repos/contract-categorization-read.in-memory.ts';

export type {
  ContractCountReadPort,
  ContractCountReadError,
  ContractCountByContractor,
} from '../application/ports/contract-count-read.ts';

export { makeInMemoryContractCountRead } from '../adapters/persistence/repos/contract-count-read.in-memory.ts';

export { makeInMemoryContractNumberRead } from '../adapters/persistence/repos/contract-number-read.in-memory.ts';

export type {
  ContractNumberReadPort,
  ContractNumberReadError,
} from '../application/ports/contract-number-read.ts';

export type ContractsReadPort = ContractCategorizationReadPort &
  Readonly<{ close: () => Promise<void> }>;

export type BuildContractsReadPortOptions = Readonly<{ connectionString: string }>;
export type BuildContractsReadPortError = MysqlDriverError;

export const buildContractsReadPort = async (
  opts: BuildContractsReadPortOptions,
): Promise<Result<ContractsReadPort, BuildContractsReadPortError>> => {
  const handleR = await openMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;

  const store = createDrizzleContractCategorizationReadStore(handle);

  return ok({
    ...store,
    close: async () => handle.close(),
  });
};

export type ContractsContractCountReadPort = ContractCountReadPort &
  Readonly<{ close: () => Promise<void> }>;

export type BuildContractsContractCountReadPortOptions = Readonly<{ connectionString: string }>;
export type BuildContractsContractCountReadPortError = MysqlDriverError;

export const buildContractsContractCountReadPort = async (
  opts: BuildContractsContractCountReadPortOptions,
): Promise<Result<ContractsContractCountReadPort, BuildContractsContractCountReadPortError>> => {
  const handleR = await openMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;

  const store = createDrizzleContractCountReadStore(handle);

  return ok({
    ...store,
    close: async () => handle.close(),
  });
};

export type ContractsContractNumberReadPort = ContractNumberReadPort &
  Readonly<{ close: () => Promise<void> }>;

export type BuildContractsContractNumberReadPortOptions = Readonly<{ connectionString: string }>;
export type BuildContractsContractNumberReadPortError = MysqlDriverError;

export const buildContractsContractNumberReadPort = async (
  opts: BuildContractsContractNumberReadPortOptions,
): Promise<Result<ContractsContractNumberReadPort, BuildContractsContractNumberReadPortError>> => {
  const handleR = await openMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;

  const store = createDrizzleContractNumberReadStore(handle);

  return ok({
    ...store,
    close: async () => handle.close(),
  });
};
