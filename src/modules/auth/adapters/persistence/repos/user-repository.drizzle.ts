import { eq, inArray } from 'drizzle-orm';
import process from 'node:process';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type {
  UserRepository,
  UserReader,
  UserRepositoryError,
} from '../../../domain/identity/user/repository.ts';
import type { User } from '../../../domain/identity/user/types.ts';
import type { UserId } from '../../../domain/identity/user-id.ts';
import type { Email } from '../../../domain/identity/email.ts';
import type { Clock } from '../../../../../shared/ports/clock.ts';
import type { AuthMysqlHandle } from '../drivers/mysql-driver.ts';
import { AUTH_USER_UNIQUE_INDEX } from '../schemas/mysql.ts';
import {
  userFromRows,
  userToInsert,
  type RoleJoinRow,
  type PermJoinRow,
} from '../mappers/user.mapper.ts';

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

const isEmailDupEntry = (e: unknown): boolean => {
  const info = getDupEntryInfo(e);
  if (info === null) return false;
  return info.sqlMessage.includes(AUTH_USER_UNIQUE_INDEX.email);
};

const isCpfDupEntry = (e: unknown): boolean => {
  const info = getDupEntryInfo(e);
  if (info === null) return false;
  return info.sqlMessage.includes(AUTH_USER_UNIQUE_INDEX.cpf);
};

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, UserRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    process.stderr.write(`[user-repo:${ctx}] ${String(cause)}\n`);
    return err('user-repo-unavailable');
  }
};

const buildUser = (
  userRow: Parameters<typeof userFromRows>[0],
  roleRows: Parameters<typeof userFromRows>[1],
  permRows: Parameters<typeof userFromRows>[2],
): Result<User, UserRepositoryError> => {
  const r = userFromRows(userRow, roleRows, permRows);
  if (!r.ok) {
    process.stderr.write(`[user-repo:mapper] ${r.error.tag}\n`);
    return err('user-repo-unavailable');
  }
  return ok(r.value);
};

export const createDrizzleUserStore = (
  handle: AuthMysqlHandle, // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types
  clock: Clock,
): Readonly<{ repository: UserRepository; reader: UserReader }> => {
  const { db, schema } = handle;

  const findById = async (id: UserId): Promise<Result<User | null, UserRepositoryError>> =>
    safe('findById', async () => {
      const userRows = await db
        .select()
        .from(schema.authUser)
        .where(eq(schema.authUser.id, id as unknown as string));
      const userRow = userRows[0];
      if (userRow === undefined) return null;

      const roleRows = (await db
        .select({
          userId: schema.authUserRole.userId,
          roleId: schema.authUserRole.roleId,
          assignedAt: schema.authUserRole.assignedAt,
          id: schema.authRole.id,
          name: schema.authRole.name,
          description: schema.authRole.description,
          createdAt: schema.authRole.createdAt,
          updatedAt: schema.authRole.updatedAt,
        })
        .from(schema.authUserRole)
        .innerJoin(schema.authRole, eq(schema.authUserRole.roleId, schema.authRole.id))
        .where(eq(schema.authUserRole.userId, id as unknown as string))) as RoleJoinRow[];

      if (roleRows.length === 0) {
        const r = buildUser(userRow, [], []);
        if (!r.ok) throw new Error(JSON.stringify(r.error));
        return r.value;
      }

      const roleIds = roleRows.map((r) => r.roleId);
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

      const r = buildUser(userRow, roleRows, permRows);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value;
    });

  const findByEmail = async (email: Email): Promise<Result<User | null, UserRepositoryError>> =>
    safe('findByEmail', async () => {
      const userRows = await db
        .select()
        .from(schema.authUser)
        .where(eq(schema.authUser.email, email as unknown as string));
      const userRow = userRows[0];
      if (userRow === undefined) return null;

      const roleRows = (await db
        .select({
          userId: schema.authUserRole.userId,
          roleId: schema.authUserRole.roleId,
          assignedAt: schema.authUserRole.assignedAt,
          id: schema.authRole.id,
          name: schema.authRole.name,
          description: schema.authRole.description,
          createdAt: schema.authRole.createdAt,
          updatedAt: schema.authRole.updatedAt,
        })
        .from(schema.authUserRole)
        .innerJoin(schema.authRole, eq(schema.authUserRole.roleId, schema.authRole.id))
        .where(eq(schema.authUserRole.userId, userRow.id))) as RoleJoinRow[];

      if (roleRows.length === 0) {
        const r = buildUser(userRow, [], []);
        if (!r.ok) throw new Error(JSON.stringify(r.error));
        return r.value;
      }

      const roleIds = roleRows.map((r) => r.roleId);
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

      const r = buildUser(userRow, roleRows, permRows);
      if (!r.ok) throw new Error(JSON.stringify(r.error));
      return r.value;
    });

  const save = async (user: User): Promise<Result<void, UserRepositoryError>> => {
    const now = clock.now();
    const row = userToInsert(user, now);

    try {
      await db.transaction(async (tx) => {
        const existing = await tx
          .select({ id: schema.authUser.id })
          .from(schema.authUser)
          .where(eq(schema.authUser.id, row.id))
          .for('update');

        if (existing.length > 0) {
          await tx.update(schema.authUser).set(row).where(eq(schema.authUser.id, row.id));
        } else {
          await tx.insert(schema.authUser).values(row);
        }

        await tx.delete(schema.authUserRole).where(eq(schema.authUserRole.userId, row.id));

        if (user.roles.length > 0) {
          await tx.insert(schema.authUserRole).values(
            user.roles.map((role) => ({
              userId: row.id,
              roleId: role.id as unknown as string,
              assignedAt: now,
            })),
          );
        }
      });

      return ok(undefined);
    } catch (cause) {
      if (isEmailDupEntry(cause)) {
        return err('email-already-registered');
      }
      if (isCpfDupEntry(cause)) {
        return err('cpf-already-registered');
      }
      process.stderr.write(`[user-repo:save] ${String(cause)}\n`);
      return err('user-repo-unavailable');
    }
  };

  const repository: UserRepository = { save };
  const reader: UserReader = { findById, findByEmail };

  return { repository, reader };
};
