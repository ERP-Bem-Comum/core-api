import { and, eq, inArray } from 'drizzle-orm';

import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { recordEvent, recordFailure } from '../../../../../shared/observability/event-log.ts';
import { describeDriverError } from '../../../../../shared/persistence/driver-error.ts';
import type {
  UserCreateError,
  UserRepository,
  UserReader,
  UserRepositoryError,
  UserSaveError,
} from '../../../domain/identity/user/repository.ts';
import type { User } from '../../../domain/identity/user/types.ts';
import type { UserId } from '../../../domain/identity/user-id.ts';
import type { Email } from '../../../domain/identity/email.ts';
import type { Clock } from '../../../../../shared/ports/clock.ts';
import type { AuthMysqlHandle } from '../drivers/mysql-driver.ts';
import { AUTH_USER_UNIQUE_INDEX, type NewUserRoleRow } from '../schemas/mysql.ts';
import { isCollisionOn, matchedRowsOf } from './write-outcome.ts';
import {
  userFromRows,
  userToInsert,
  type RoleJoinRow,
  type PermJoinRow,
} from '../mappers/user.mapper.ts';

const USER_PRIMARY_KEY = 'auth_user.PRIMARY';
const LOG_SCOPE = 'user-repo';

const isEmailDupEntry = (e: unknown): boolean => isCollisionOn(e, AUTH_USER_UNIQUE_INDEX.email);

const isCpfDupEntry = (e: unknown): boolean => isCollisionOn(e, AUTH_USER_UNIQUE_INDEX.cpf);

const isIdDupEntry = (e: unknown): boolean => isCollisionOn(e, USER_PRIMARY_KEY);

const safe = async <T>(
  ctx: string,
  op: () => Promise<T>,
): Promise<Result<T, UserRepositoryError>> => {
  try {
    return ok(await op());
  } catch (cause) {
    recordFailure(LOG_SCOPE, ctx, cause);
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
    recordEvent({
      level: 'error',
      scope: LOG_SCOPE,
      event: 'mapper-rejected-row',
      message: 'O mapeamento rejeitou a linha lida do banco',
      fields: { tag: r.error.tag },
    });
    return err('user-repo-unavailable');
  }
  return ok(r.value);
};

export const createDrizzleUserStore = (
  handle: AuthMysqlHandle,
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

  const roleRowsOf = (user: User, now: Date): readonly NewUserRoleRow[] =>
    user.roles.map((role) => ({
      userId: user.id as unknown as string,
      roleId: role.id as unknown as string,
      assignedAt: now,
    }));

  const create = async (user: User): Promise<Result<void, UserCreateError>> => {
    const now = clock.now();
    const row = userToInsert(user, now);

    try {
      await db.transaction(async (tx) => {
        await tx.insert(schema.authUser).values(row);
        if (user.roles.length > 0) {
          await tx.insert(schema.authUserRole).values([...roleRowsOf(user, now)]);
        }
      });
      return ok(undefined);
    } catch (cause) {
      if (isEmailDupEntry(cause)) return err('email-already-registered');
      if (isCpfDupEntry(cause)) return err('cpf-already-registered');
      if (isIdDupEntry(cause)) return err('user-already-exists');
      recordFailure(LOG_SCOPE, 'create', describeDriverError(cause));
      return err('user-repo-unavailable');
    }
  };

  const save = async (user: User): Promise<Result<void, UserSaveError>> => {
    const now = clock.now();
    const row = userToInsert(user, now);
    const { id: _id, createdAt: _createdAt, ...updatable } = row;

    try {
      return await db.transaction(async (tx) => {
        const updated = await tx
          .update(schema.authUser)
          .set(updatable)
          .where(eq(schema.authUser.id, row.id));
        if (matchedRowsOf(updated) === 0) return err('user-not-found');

        const wanted = roleRowsOf(user, now);
        const wantedIds = new Set(wanted.map((r) => r.roleId));
        const current = await tx
          .select({ roleId: schema.authUserRole.roleId })
          .from(schema.authUserRole)
          .where(eq(schema.authUserRole.userId, row.id));
        const currentIds = new Set(current.map((r) => r.roleId));

        const revoked = [...currentIds].filter((roleId) => !wantedIds.has(roleId));
        if (revoked.length > 0) {
          await tx
            .delete(schema.authUserRole)
            .where(
              and(
                eq(schema.authUserRole.userId, row.id),
                inArray(schema.authUserRole.roleId, revoked),
              ),
            );
        }

        const assigned = wanted.filter((r) => !currentIds.has(r.roleId));
        if (assigned.length > 0) await tx.insert(schema.authUserRole).values(assigned);
        return ok(undefined);
      });
    } catch (cause) {
      if (isEmailDupEntry(cause)) {
        return err('email-already-registered');
      }
      if (isCpfDupEntry(cause)) {
        return err('cpf-already-registered');
      }
      recordFailure(LOG_SCOPE, 'save', describeDriverError(cause));
      return err('user-repo-unavailable');
    }
  };

  const repository: UserRepository = { create, save };
  const reader: UserReader = { findById, findByEmail };

  return { repository, reader };
};
