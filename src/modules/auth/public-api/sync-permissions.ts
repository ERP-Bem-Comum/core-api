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

    const findAdminRole = async (): Promise<Result<Role.Role | undefined, RoleRepositoryError>> => {
      const rolesR = await repository.list();
      if (!rolesR.ok) return err(rolesR.error);
      return ok(rolesR.value.find((r) => r.name === ADMIN_ROLE_NAME));
    };

    const reconcile = async (
      existing: Role.Role,
    ): Promise<Result<SyncPermissionCatalogOutcome, SyncPermissionCatalogError>> => {
      const roleR = Role.setPermissions(existing, PermissionCatalog.all);
      if (!roleR.ok) return err(roleR.error);
      const saved = await repository.save(roleR.value);
      if (!saved.ok) return err(saved.error);
      return ok({
        roleId: roleR.value.id as unknown as string,
        permissionsTotal: roleR.value.permissions.length,
        roleCreated: false,
      });
    };

    const found = await findAdminRole();
    if (!found.ok) return err(found.error);
    if (found.value !== undefined) return await reconcile(found.value);

    const roleR = Role.create({
      id: RoleId.generate(),
      name: ADMIN_ROLE_NAME,
      permissions: PermissionCatalog.all,
    });
    if (!roleR.ok) return err(roleR.error);

    const created = await repository.create(roleR.value);
    if (created.ok) {
      return ok({
        roleId: roleR.value.id as unknown as string,
        permissionsTotal: roleR.value.permissions.length,
        roleCreated: true,
      });
    }
    if (created.error !== 'role-already-exists') return err(created.error);

    const raced = await findAdminRole();
    if (!raced.ok) return err(raced.error);
    return raced.value === undefined ? err(created.error) : await reconcile(raced.value);
  } finally {
    await handle.close().catch(() => undefined);
  }
};
