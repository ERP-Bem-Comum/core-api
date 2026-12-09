import { and, eq, inArray } from 'drizzle-orm';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { recordEvent, recordFailure } from '../../../../../shared/observability/event-log.ts';
import { describeDriverError } from '../../../../../shared/persistence/driver-error.ts';
import type {
  RoleCreateError,
  RoleReadError,
  RoleRepository,
  RoleSaveError,
} from '../../../domain/authorization/role-repository.ts';
import type { Role } from '../../../domain/authorization/role.ts';
import type { RoleId } from '../../../domain/authorization/role-id.ts';
import { newUuid } from '../../../../../shared/utils/id.ts';
import type { Clock } from '../../../../../shared/ports/clock.ts';
import type { AuthMysqlHandle } from '../drivers/mysql-driver.ts';
import { roleFromRows, roleToInsert, type PermJoinRow } from '../mappers/role.mapper.ts';
import { isCollisionOn, matchedRowsOf } from './write-outcome.ts';

const ROLE_PRIMARY_KEY = 'auth_role.PRIMARY';
const LOG_SCOPE = 'role-repo';

const ROLE_NAME_INDEX = 'auth_role_name_idx';

const isPermissionNameDupEntry = (e: unknown): boolean =>
  isCollisionOn(e, 'auth_permission_name_idx');

const safe = async <T>(ctx: string, op: () => Promise<T>): Promise<Result<T, RoleReadError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    recordFailure(LOG_SCOPE, ctx, cause);
    return err('role-repo-unavailable');
  }
};

const buildRole = (
  roleRow: Parameters<typeof roleFromRows>[0],
  permRows: Parameters<typeof roleFromRows>[1],
): Result<Role, RoleReadError> => {
  const r = roleFromRows(roleRow, permRows);
  if (!r.ok) {
    recordEvent({
      level: 'error',
      scope: LOG_SCOPE,
      event: 'mapper-rejected-row',
      message: 'O mapeamento rejeitou a linha lida do banco',
      fields: { tag: r.error.tag },
    });
    return err('role-repo-unavailable');
  }
  return ok(r.value);
};

export const createDrizzleRoleStore = (
  handle: AuthMysqlHandle,
  clock: Clock,
): Readonly<{ repository: RoleRepository }> => {
  const { db, schema } = handle;

  const findPermissionId = async (name: string): Promise<string | undefined> => {
    const rows = await db
      .select({ id: schema.authPermission.id })
      .from(schema.authPermission)
      .where(eq(schema.authPermission.name, name));
    return rows[0]?.id;
  };

  const materializePermission = async (name: string, now: Date): Promise<string> => {
    const existing = await findPermissionId(name);
    if (existing !== undefined) return existing;

    try {
      await db.insert(schema.authPermission).values({ id: newUuid(), name, createdAt: now });
    } catch (cause) {
      if (!isPermissionNameDupEntry(cause)) throw cause;
    }

    const stored = await findPermissionId(name);
    if (stored === undefined) throw new Error(`permissão ${name} ausente após a materialização`);
    return stored;
  };

  const findById = async (id: RoleId): Promise<Result<Role | null, RoleReadError>> =>
    safe('findById', async () => {
      const roleRows = await db
        .select()
        .from(schema.authRole)
        .where(eq(schema.authRole.id, id as unknown as string));

      const roleRow = roleRows[0];
      if (roleRow === undefined) return null;

      const permRows = (await db
        .select({
          roleId: schema.authRolePermission.roleId,
          id: schema.authPermission.id,
          name: schema.authPermission.name,
          createdAt: schema.authPermission.createdAt,
        })
        .from(schema.authRolePermission)
        .innerJoin(
          schema.authPermission,
          eq(schema.authRolePermission.permissionId, schema.authPermission.id),
        )
        .where(eq(schema.authRolePermission.roleId, id as unknown as string))) as PermJoinRow[];

      const r = buildRole(roleRow, permRows);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value;
    });

  const list = async (): Promise<Result<readonly Role[], RoleReadError>> =>
    safe('list', async () => {
      const roleRows = await db.select().from(schema.authRole);

      if (roleRows.length === 0) return [];

      const roleIds = roleRows.map((r) => r.id);
      const permRows = (await db
        .select({
          roleId: schema.authRolePermission.roleId,
          id: schema.authPermission.id,
          name: schema.authPermission.name,
          createdAt: schema.authPermission.createdAt,
        })
        .from(schema.authRolePermission)
        .innerJoin(
          schema.authPermission,
          eq(schema.authRolePermission.permissionId, schema.authPermission.id),
        )
        .where(inArray(schema.authRolePermission.roleId, roleIds))) as PermJoinRow[];

      const permsByRole = Map.groupBy(permRows, (permRow) => permRow.roleId);

      const roles: Role[] = [];
      for (const roleRow of roleRows) {
        const perms = permsByRole.get(roleRow.id) ?? [];
        const r = buildRole(roleRow, perms);
        if (!r.ok) throw new Error(JSON.stringify(r.error));
        roles.push(r.value);
      }

      return roles;
    });

  const permissionIdsOf = async (role: Role, now: Date): Promise<readonly string[]> => {
    const permissionIds: string[] = [];
    for (const perm of role.permissions) {
      permissionIds.push(await materializePermission(perm as unknown as string, now));
    }
    return permissionIds;
  };

  const insertRolePermissions = async (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    roleId: string,
    permissionIds: readonly string[],
  ): Promise<void> => {
    if (permissionIds.length === 0) return;
    await tx
      .insert(schema.authRolePermission)
      .values(permissionIds.map((permissionId) => ({ roleId, permissionId })));
  };

  const create = async (role: Role): Promise<Result<void, RoleCreateError>> => {
    const now = clock.now();
    const row = roleToInsert(role, now);

    try {
      const permissionIds = await permissionIdsOf(role, now);
      await db.transaction(async (tx) => {
        await tx.insert(schema.authRole).values(row);
        await insertRolePermissions(tx, row.id, permissionIds);
      });
      return ok(undefined);
    } catch (cause) {
      if (isCollisionOn(cause, ROLE_PRIMARY_KEY) || isCollisionOn(cause, ROLE_NAME_INDEX)) {
        return err('role-already-exists');
      }
      recordFailure(LOG_SCOPE, 'create', describeDriverError(cause));
      return err('role-repo-unavailable');
    }
  };

  const save = async (role: Role): Promise<Result<void, RoleSaveError>> => {
    const now = clock.now();
    const row = roleToInsert(role, now);

    try {
      const wantedIds = new Set(await permissionIdsOf(role, now));
      return await db.transaction(async (tx) => {
        const updated = await tx
          .update(schema.authRole)
          .set({
            name: row.name,
            description: row.description,
            status: row.status,
            approvalLimitCents: row.approvalLimitCents,
            updatedAt: row.updatedAt,
          })
          .where(eq(schema.authRole.id, row.id));
        if (matchedRowsOf(updated) === 0) return err('role-not-found');

        const current = await tx
          .select({ permissionId: schema.authRolePermission.permissionId })
          .from(schema.authRolePermission)
          .where(eq(schema.authRolePermission.roleId, row.id));
        const currentIds = new Set(current.map((r) => r.permissionId));

        const revoked = [...currentIds].filter((id) => !wantedIds.has(id));
        if (revoked.length > 0) {
          await tx
            .delete(schema.authRolePermission)
            .where(
              and(
                eq(schema.authRolePermission.roleId, row.id),
                inArray(schema.authRolePermission.permissionId, revoked),
              ),
            );
        }

        await insertRolePermissions(
          tx,
          row.id,
          [...wantedIds].filter((id) => !currentIds.has(id)),
        );
        return ok(undefined);
      });
    } catch (cause) {
      if (isCollisionOn(cause, ROLE_NAME_INDEX)) return err('role-already-exists');
      recordFailure(LOG_SCOPE, 'save', describeDriverError(cause));
      return err('role-repo-unavailable');
    }
  };

  const isInUse = async (id: RoleId): Promise<Result<boolean, RoleReadError>> =>
    safe('isInUse', async () => {
      const rows = await db
        .select({ roleId: schema.authUserRole.roleId })
        .from(schema.authUserRole)
        .where(eq(schema.authUserRole.roleId, id as unknown as string))
        .limit(1);
      return rows.length > 0;
    });

  const repository: RoleRepository = { create, save, findById, list, isInUse };

  return { repository };
};
