import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  openAuthMysql,
  type AuthMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleUserReadStore } from '../adapters/persistence/repos/user-read.drizzle.ts';
import type {
  AuthUserReadPort,
  ApproverAuthorityReadPort,
} from '../application/ports/user-read.ts';

export type {
  AuthUserReadPort,
  ApproverAuthorityReadPort,
  AuthUserReadError,
  AuthUserNameView,
  ApproverAuthorityView,
} from '../application/ports/user-read.ts';

export type AuthReadPort = AuthUserReadPort &
  ApproverAuthorityReadPort &
  Readonly<{
    close: () => Promise<void>;
  }>;

export type BuildAuthUserReadPortOptions = Readonly<{ connectionString: string }>;

export type BuildAuthUserReadPortError = AuthMysqlDriverError;

export const buildAuthUserReadPort = async (
  opts: BuildAuthUserReadPortOptions,
): Promise<Result<AuthReadPort, BuildAuthUserReadPortError>> => {
  const handleR = await openAuthMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;

  const store = createDrizzleUserReadStore(handle);

  return ok({
    ...store,
    close: async () => handle.close(),
  });
};
