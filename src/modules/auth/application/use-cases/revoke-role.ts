import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as Permission from '../../domain/authorization/permission.ts';
import * as User from '../../domain/identity/user/user.ts';
import { authorize } from '../../domain/authorization/authorize.ts';
import { authorizeActor } from '../authorize-actor.ts';
import type { RbacMode } from '../../domain/authorization/rbac-mode.ts';
import type { UserId } from '../../domain/identity/user-id.ts';
import type { RoleId } from '../../domain/authorization/role-id.ts';
import type { ActiveUser } from '../../domain/identity/user/types.ts';
import type { RoleRevoked } from '../../domain/identity/user/events.ts';
import type {
  UserReader,
  UserRepository,
  UserRepositoryError,
} from '../../domain/identity/user/repository.ts';
import type {
  RoleRepository,
  RoleRepositoryError,
} from '../../domain/authorization/role-repository.ts';

export type RevokeRoleCommand = Readonly<{
  actorId: UserId;
  targetUserId: UserId;
  roleId: RoleId;
}>;

export type RevokeRoleError =
  | 'forbidden'
  | 'user-not-found'
  | 'user-disabled'
  | 'cannot-self-lockout'
  | UserRepositoryError
  | RoleRepositoryError;

export type RevokeRoleOutput = Readonly<{ user: ActiveUser; event: RoleRevoked | null }>;

type Deps = Readonly<{
  userReader: UserReader;
  userRepo: UserRepository;
  roleRepo: RoleRepository;
  clock: Clock;
  rbacMode: RbacMode;
}>;

export const revokeRole =
  (deps: Deps) =>
  async (cmd: RevokeRoleCommand): Promise<Result<RevokeRoleOutput, RevokeRoleError>> => {
    const actor = await deps.userReader.findById(cmd.actorId);
    if (!actor.ok) return actor;
    if (actor.value === null) return err('forbidden');
    const activeActor = User.parseActive(actor.value);
    if (!activeActor.ok) return err('forbidden');

    if (!authorizeActor(deps.rbacMode, activeActor.value, 'user:assign-role').ok) {
      return err('forbidden');
    }

    const target = await deps.userReader.findById(cmd.targetUserId);
    if (!target.ok) return target;
    if (target.value === null) return err('user-not-found');
    const activeTarget = User.parseActive(target.value);
    if (!activeTarget.ok) return err('user-disabled');

    if (cmd.actorId === cmd.targetUserId) {
      const required = Permission.parse('user:assign-role');
      if (!required.ok) return err('forbidden');
      const { user: afterRevoke } = User.revokeRole(
        activeTarget.value,
        cmd.roleId,
        deps.clock.now(),
      );
      if (!authorize(afterRevoke, required.value).ok) return err('cannot-self-lockout');
    }

    const { user, event } = User.revokeRole(activeTarget.value, cmd.roleId, deps.clock.now());
    if (event === null) return ok({ user, event });

    const saved = await deps.userRepo.save(user);
    if (!saved.ok) return saved;

    return ok({ user, event });
  };
