import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import { authorize } from '../domain/authorization/authorize.ts';
import { parse as parsePermission } from '../domain/authorization/permission.ts';
import type { ActiveUser } from '../domain/identity/user/types.ts';
import type { RbacMode } from '../domain/authorization/rbac-mode.ts';

export const authorizeActor = (
  rbacMode: RbacMode,
  actor: ActiveUser,
  permissionName: string,
): Result<void, 'forbidden'> => {
  if (rbacMode === 'bypass') return ok(undefined);
  const required = parsePermission(permissionName);
  if (!required.ok) return err('forbidden');
  return authorize(actor, required.value).ok ? ok(undefined) : err('forbidden');
};
