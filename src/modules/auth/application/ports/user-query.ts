import type { Result } from '#src/shared/primitives/result.ts';

export type UserStatusFilter = 'active' | 'disabled' | 'all';

export type UserListItem = Readonly<{
  id: string;
  name: string | null;
  email: string;
  status: 'active' | 'disabled';
}>;

export type PageMeta = Readonly<{
  currentPage: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}>;

export type PagedUsers = Readonly<{
  items: readonly UserListItem[];
  meta: PageMeta;
}>;

export type ListUsersQuery = Readonly<{
  page: number;
  pageSize: number;
  search?: string;
  status: UserStatusFilter;
}>;

export type UserQueryError = 'user-query-unavailable';

export type UserQuery = Readonly<{
  list: (query: ListUsersQuery) => Promise<Result<PagedUsers, UserQueryError>>;
  listByPermission: (
    permission: string,
  ) => Promise<Result<readonly UserListItem[], UserQueryError>>;
}>;
