import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as Role from '../../domain/authorization/role.ts';
import * as RoleId from '../../domain/authorization/role-id.ts';
import * as Permission from '../../domain/authorization/permission.ts';
import type {
  RoleRepository,
  RoleRepositoryError,
} from '../../domain/authorization/role-repository.ts';
import { CONTRACT_PERMISSION } from '../../../contracts/public-api/permissions.ts';

export const MASS_APPROVER_ROLE_NAME = 'etl:mass-approver';

export type ResolveMassApproverRoleError = RoleRepositoryError | 'mass-approver-role-invalid';

export type ResolveMassApproverRoleDeps = Readonly<{ roleRepo: RoleRepository }>;

export const resolveMassApproverRole = async (
  deps: ResolveMassApproverRoleDeps,
): Promise<Result<Role.Role, ResolveMassApproverRoleError>> => {
  const listed = await deps.roleRepo.list();
  if (!listed.ok) return err(listed.error);

  const existing = listed.value.find((r) => r.name === MASS_APPROVER_ROLE_NAME);
  if (existing !== undefined) return ok(existing);

  const permR = Permission.parse(CONTRACT_PERMISSION.massApprove);
  if (!permR.ok) return err('mass-approver-role-invalid');

  const roleR = Role.create({
    id: RoleId.generate(),
    name: MASS_APPROVER_ROLE_NAME,
    permissions: [permR.value],
  });
  if (!roleR.ok) return err('mass-approver-role-invalid');

  const created = await deps.roleRepo.create(roleR.value);
  if (created.ok) return ok(roleR.value);
  if (created.error !== 'role-already-exists') return err(created.error);

  const relisted = await deps.roleRepo.list();
  if (!relisted.ok) return err(relisted.error);
  const raced = relisted.value.find((r) => r.name === MASS_APPROVER_ROLE_NAME);
  return raced === undefined ? err(created.error) : ok(raced);
};
