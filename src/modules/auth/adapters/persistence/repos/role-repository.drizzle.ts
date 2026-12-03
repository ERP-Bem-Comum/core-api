import { eq, inArray } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type {
  RoleRepository,
  RoleRepositoryError,
} from '../../../domain/authorization/role-repository.ts';
import type { Role } from '../../../domain/authorization/role.ts';
import type { RoleId } from '../../../domain/authorization/role-id.ts';
import { newUuid } from '../../../../../shared/utils/id.ts';
import type { Clock } from '../../../../../shared/ports/clock.ts';
import type { AuthMysqlHandle } from '../drivers/mysql-driver.ts';
import { roleFromRows, roleToInsert, type PermJoinRow } from '../mappers/role.mapper.ts';

const getDupEntryInfo = (e: unknown): { errno: number; sqlMessage: string } | null => {
  const candidates: unknown[] = [e];
  if (e instanceof Error && e.cause !== undefined) candidates.push(e.cause);
  for (const c of candidates) {
    if (typeof c === 'object' && c !== null) {
      const obj = c as Record<string, unknown>;
      if (typeof obj['errno'] === 'number' && obj['errno'] === 1062) {
        return {
          errno: 1062,
          sqlMessage: typeof obj['sqlMessage'] === 'string' ? obj['sqlMessage'] : '',
        };
      }
    }
  }
  return null;
};

const isPermissionNameDupEntry = (e: unknown): boolean => {
  const info = getDupEntryInfo(e);
  if (info === null) return false;
  return info.sqlMessage.includes('auth_permission_name_idx');
};

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, RoleRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[role-repo:${ctx}] ${String(cause)}\n`);
    return err('role-repo-unavailable');
  }
};

const buildRole = (
  roleRow: Parameters<typeof roleFromRows>[0],
  permRows: Parameters<typeof roleFromRows>[1],
): Result<Role, RoleRepositoryError> => {
  const r = roleFromRows(roleRow, permRows);
  if (!r.ok) {
    process.stderr.write(`[role-repo:mapper] ${r.error.tag}\n`);
    return err('role-repo-unavailable');
  }
  return ok(r.value);
};

export const createDrizzleRoleStore = (
  handle: AuthMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  clock: Clock,
): Readonly<{ repository: RoleRepository }> => {
  const { db, schema } = handle;

  const resolvePermissionId = async (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0], // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
    name: string,
    now: Date,
  ): Promise<string> => {
    const existing = await tx
      .select({ id: schema.authPermission.id })
      .from(schema.authPermission)
      .where(eq(schema.authPermission.name, name));

    if (existing[0] !== undefined) {
      return existing[0].id;
    }

    const newId = newUuid();
    try {
      await tx.insert(schema.authPermission).values({
        id: newId,
        name,
        createdAt: now,
      });
      return newId;
    } catch (insertErr) {
      if (isPermissionNameDupEntry(insertErr)) {
        const raced = await tx
          .select({ id: schema.authPermission.id })
          .from(schema.authPermission)
          .where(eq(schema.authPermission.name, name));

        const racedRow = raced[0];
        if (racedRow !== undefined) return racedRow.id;
      }
      throw insertErr;
    }
  };

  const findById = async (id: RoleId): Promise<Result<Role | null, RoleRepositoryError>> =>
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

  const list = async (): Promise<Result<readonly Role[], RoleRepositoryError>> =>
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

  const save = async (role: Role): Promise<Result<void, RoleRepositoryError>> => {
    const now = clock.now();
    const row = roleToInsert(role, now);

    try {
      await db.transaction(async (tx) => {
        const existing = await tx
          .select({ id: schema.authRole.id })
          .from(schema.authRole)
          .where(eq(schema.authRole.id, row.id))
          .for('update');

        if (existing.length > 0) {
          await tx
            .update(schema.authRole)
            .set({
              name: row.name,
              description: row.description,
              status: row.status,
              approvalLimitCents: row.approvalLimitCents,
              updatedAt: row.updatedAt,
            })
            .where(eq(schema.authRole.id, row.id));
        } else {
          await tx.insert(schema.authRole).values(row);
        }

        const permissionIds: string[] = [];
        for (const perm of role.permissions) {
          const permId = await resolvePermissionId(tx, perm as unknown as string, now);
          permissionIds.push(permId);
        }

        await tx
          .delete(schema.authRolePermission)
          .where(eq(schema.authRolePermission.roleId, row.id));

        if (permissionIds.length > 0) {
          await tx.insert(schema.authRolePermission).values(
            permissionIds.map((permissionId) => ({
              roleId: row.id,
              permissionId,
            })),
          );
        }
      });

      return ok(undefined);
    } catch (cause) {
      process.stderr.write(`[role-repo:save] ${String(cause)}\n`);
      return err('role-repo-unavailable');
    }
  };

  const isInUse = async (id: RoleId): Promise<Result<boolean, RoleRepositoryError>> =>
    safe('isInUse', async () => {
      const rows = await db
        .select({ roleId: schema.authUserRole.roleId })
        .from(schema.authUserRole)
        .where(eq(schema.authUserRole.roleId, id as unknown as string))
        .limit(1);
      return rows.length > 0;
    });

  const repository: RoleRepository = { save, findById, list, isInUse };

  return { repository };
};
