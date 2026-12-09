import { and, asc, eq, like, sql, type SQL } from 'drizzle-orm';

import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { recordEvent, recordFailure } from '#src/shared/observability/event-log.ts';
import type {
  UserQuery,
  ListUsersQuery,
  PagedUsers,
  UserListItem,
  UserQueryError,
} from '#src/modules/auth/application/ports/user-query.ts';
import type { AuthMysqlHandle } from '../drivers/mysql-driver.ts';

type UserRow = Readonly<{
  id: string;
  name: string | null;
  email: string;
  status: string;
}>;

type MapResult =
  | { ok: true; item: UserListItem }
  | { ok: false; invalidStatus: string; userId: string };

const LOG_SCOPE = 'user-query';

const recordInvalidStatus = (
  operation: string,
  rejected: Readonly<{ invalidStatus: string; userId: string }>,
): void => {
  recordEvent({
    level: 'error',
    scope: LOG_SCOPE,
    event: 'mapper-rejected-row',
    message: 'O mapeamento rejeitou um usuário com status inválido',
    fields: { operation, invalidStatus: rejected.invalidStatus, userId: rejected.userId },
  });
};

const mapRowToItem = (row: UserRow): MapResult => {
  const status = row.status;
  if (status !== 'active' && status !== 'disabled') {
    return { ok: false, invalidStatus: status, userId: row.id };
  }
  return { ok: true, item: { id: row.id, name: row.name, email: row.email, status } };
};

const buildWhere = (
  query: ListUsersQuery,
  authUser: AuthMysqlHandle['schema']['authUser'],
): SQL | undefined => {
  const clauses: SQL[] = [];

  if (query.status !== 'all') {
    clauses.push(eq(authUser.status, query.status));
  }

  if (query.search !== undefined && query.search.length > 0) {
    const escaped = query.search.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    clauses.push(like(authUser.name, `%${escaped}%`));
  }

  if (clauses.length === 0) return undefined;
  return clauses.length === 1 ? clauses[0] : and(...clauses);
};

export const createDrizzleUserQuery = (handle: AuthMysqlHandle): UserQuery => {
  const { db, schema } = handle;

  const list = async (query: ListUsersQuery): Promise<Result<PagedUsers, UserQueryError>> => {
    try {
      const { page, pageSize } = query;
      const where = buildWhere(query, schema.authUser);

      const countRows = await db
        .select({ total: sql<number>`count(*)` })
        .from(schema.authUser)
        .where(where);
      const totalItems = countRows[0]?.total ?? 0;

      const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
      const offset = (page - 1) * pageSize;

      const rows = await db
        .select({
          id: schema.authUser.id,
          name: schema.authUser.name,
          email: schema.authUser.email,
          status: schema.authUser.status,
        })
        .from(schema.authUser)
        .where(where)
        .orderBy(asc(schema.authUser.name))
        .limit(pageSize)
        .offset(offset);

      const items: UserListItem[] = [];
      for (const row of rows) {
        const mapped = mapRowToItem(row);
        if (!mapped.ok) {
          recordInvalidStatus('list', mapped);
          return err('user-query-unavailable');
        }
        items.push(mapped.item);
      }

      return ok({ items, meta: { currentPage: page, pageSize, totalItems, totalPages } });
    } catch (cause) {
      recordFailure(LOG_SCOPE, 'list', cause);
      return err('user-query-unavailable');
    }
  };

  const listByPermission = async (
    permission: string,
  ): Promise<Result<readonly UserListItem[], UserQueryError>> => {
    try {
      const wanted = permission.trim().toLowerCase();
      const rows = await db
        .selectDistinct({
          id: schema.authUser.id,
          name: schema.authUser.name,
          email: schema.authUser.email,
          status: schema.authUser.status,
        })
        .from(schema.authUser)
        .innerJoin(schema.authUserRole, eq(schema.authUserRole.userId, schema.authUser.id))
        .innerJoin(
          schema.authRolePermission,
          eq(schema.authRolePermission.roleId, schema.authUserRole.roleId),
        )
        .innerJoin(
          schema.authPermission,
          eq(schema.authPermission.id, schema.authRolePermission.permissionId),
        )
        .where(and(eq(schema.authPermission.name, wanted), eq(schema.authUser.status, 'active')))
        .orderBy(asc(schema.authUser.name))
        .limit(500);

      const items: UserListItem[] = [];
      for (const row of rows) {
        const mapped = mapRowToItem(row);
        if (!mapped.ok) {
          recordInvalidStatus('listByPermission', mapped);
          return err('user-query-unavailable');
        }
        items.push(mapped.item);
      }
      return ok(items);
    } catch (cause) {
      recordFailure(LOG_SCOPE, 'listByPermission', cause);
      return err('user-query-unavailable');
    }
  };

  return { list, listByPermission };
};
