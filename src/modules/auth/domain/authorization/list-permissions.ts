import type { UserCore } from '../identity/user/types.ts';
import type { Permission } from './permission.ts';

export const listPermissions = (user: UserCore): readonly Permission[] => [
  ...new Set(user.roles.flatMap((role) => role.permissions)),
];
