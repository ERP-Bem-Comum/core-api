import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import { ClockReal } from '../../../shared/adapters/clock-real.ts';
import {
  openAuthMysql,
  type AuthMysqlDriverError,
} from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleRoleStore } from '../adapters/persistence/repos/role-repository.drizzle.ts';
import * as Role from '../domain/authorization/role.ts';
import * as RoleId from '../domain/authorization/role-id.ts';
import * as PermissionCatalog from '../domain/authorization/permission-catalog.ts';
import type { RoleRepositoryError } from '../domain/authorization/role-repository.ts';

/** Papel que recebe o catálogo completo. */
export const ADMIN_ROLE_NAME = 'admin-sistema';

export type SyncPermissionCatalogOutcome = Readonly<{
  roleId: string;
  permissionsTotal: number;
  /** Distingue provisionamento inicial de reconciliação — o operador precisa ver isso no log. */
  roleCreated: boolean;
}>;

export type SyncPermissionCatalogError =
  | AuthMysqlDriverError
  | RoleRepositoryError
  | Role.RoleError;

export const syncPermissionCatalog = async (
  connectionString: string,
): Promise<Result<SyncPermissionCatalogOutcome, SyncPermissionCatalogError>> => {
  const handleR = await openAuthMysql({ connectionString, applyMigrations: false });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;

  try {
    const { repository } = createDrizzleRoleStore(handle, ClockReal());

    const rolesR = await repository.list();
    if (!rolesR.ok) return err(rolesR.error);
    const existing = rolesR.value.find((r) => r.name === ADMIN_ROLE_NAME);

    const roleR =
      existing === undefined
        ? Role.create({
            id: RoleId.generate(),
            name: ADMIN_ROLE_NAME,
            permissions: PermissionCatalog.all,
          })
        : Role.setPermissions(existing, PermissionCatalog.all);
    if (!roleR.ok) return err(roleR.error);
    const role = roleR.value;

    const saveR =
      existing === undefined ? await repository.create(role) : await repository.save(role);
    if (!saveR.ok) return err(saveR.error);

    return ok({
      roleId: role.id as unknown as string,
      permissionsTotal: role.permissions.length,
      roleCreated: existing === undefined,
    });
  } finally {
    await handle.close().catch(() => undefined);
  }
};
