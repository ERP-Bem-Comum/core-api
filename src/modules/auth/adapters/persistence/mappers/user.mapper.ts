import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import { recordEvent } from '../../../../../shared/observability/event-log.ts';
import * as UserId from '../../../domain/identity/user-id.ts';
import * as Email from '../../../domain/identity/email.ts';
import * as PasswordHash from '../../../domain/credential/password-hash.ts';
import * as RoleId from '../../../domain/authorization/role-id.ts';
import * as Permission from '../../../domain/authorization/permission.ts';
import * as Role from '../../../domain/authorization/role.ts';
import * as Cpf from '../../../domain/identity/cpf.ts';
import * as Telephone from '../../../../../shared/kernel/telephone.ts';
import * as ProfilePhotoRef from '../../../domain/identity/profile-photo-ref.ts';
import type { User, ActiveUser, DisabledUser } from '../../../domain/identity/user/types.ts';
import type { UserRow, NewUserRow, UserRoleRow, RoleRow, PermissionRow } from '../schemas/mysql.ts';

export type UserMapperInvalidUserId = Readonly<{
  tag: 'UserMapperInvalidUserId';
  attemptedValue: string;
}>;

export type UserMapperInvalidEmail = Readonly<{
  tag: 'UserMapperInvalidEmail';
  attemptedValue: string;
}>;

export type UserMapperInvalidPasswordHash = Readonly<{
  tag: 'UserMapperInvalidPasswordHash';
  reason: string;
}>;

export type UserMapperInvalidStatus = Readonly<{
  tag: 'UserMapperInvalidStatus';
  attemptedValue: string;
}>;

export type UserMapperInvalidRole = Readonly<{
  tag: 'UserMapperInvalidRole';
  roleId: string;
  reason: string;
}>;

export type UserMapperInvalidPermission = Readonly<{
  tag: 'UserMapperInvalidPermission';
  name: string;
  reason: string;
}>;

export type UserMapperMissingDisabledAt = Readonly<{
  tag: 'UserMapperMissingDisabledAt';
  userId: string;
}>;

export type UserMapperError =
  | UserMapperInvalidUserId
  | UserMapperInvalidEmail
  | UserMapperInvalidPasswordHash
  | UserMapperInvalidStatus
  | UserMapperInvalidRole
  | UserMapperInvalidPermission
  | UserMapperMissingDisabledAt;

const invalidUserId = (attemptedValue: string): UserMapperInvalidUserId => ({
  tag: 'UserMapperInvalidUserId',
  attemptedValue,
});

const invalidEmail = (attemptedValue: string): UserMapperInvalidEmail => ({
  tag: 'UserMapperInvalidEmail',
  attemptedValue,
});

const invalidPasswordHash = (reason: string): UserMapperInvalidPasswordHash => ({
  tag: 'UserMapperInvalidPasswordHash',
  reason,
});

const invalidStatus = (attemptedValue: string): UserMapperInvalidStatus => ({
  tag: 'UserMapperInvalidStatus',
  attemptedValue,
});

const invalidRole = (roleId: string, reason: string): UserMapperInvalidRole => ({
  tag: 'UserMapperInvalidRole',
  roleId,
  reason,
});

const invalidPermission = (name: string, reason: string): UserMapperInvalidPermission => ({
  tag: 'UserMapperInvalidPermission',
  name,
  reason,
});

const missingDisabledAt = (userId: string): UserMapperMissingDisabledAt => ({
  tag: 'UserMapperMissingDisabledAt',
  userId,
});

const rehydrateProfile = <T>(
  raw: string | null,
  parse: (s: string) => { ok: true; value: T } | { ok: false; error: string },
  field: string,
): { value: T | null; warning: string | null } => {
  if (raw === null) return { value: null, warning: null };
  const r = parse(raw);
  return r.ok
    ? { value: r.value, warning: null }
    : { value: null, warning: `${field}: ${r.error}` };
};

export type RoleJoinRow = UserRoleRow & RoleRow;

export type PermJoinRow = Readonly<{ roleId: string }> & PermissionRow;

export const userFromRows = (
  userRow: Readonly<UserRow>,
  roleRows: readonly Readonly<RoleJoinRow>[],
  permRows: readonly Readonly<PermJoinRow>[],
): Result<User, UserMapperError> => {
  const idR = UserId.rehydrate(userRow.id);
  if (!idR.ok) return err(invalidUserId(userRow.id));

  const emailR = Email.parse(userRow.email);
  if (!emailR.ok) return err(invalidEmail(userRow.email));

  const rawHash = userRow.passwordHash ?? '';
  const hashR = PasswordHash.fromString(rawHash);
  if (!hashR.ok) return err(invalidPasswordHash('password-hash-empty'));

  const permsByRole = new Map<string, string[]>();
  for (const perm of permRows) {
    permsByRole.getOrInsert(perm.roleId, []).push(perm.name);
  }

  const roles: Role.Role[] = [];
  for (const roleRow of roleRows) {
    const roleIdR = RoleId.rehydrate(roleRow.roleId);
    if (!roleIdR.ok) return err(invalidRole(roleRow.roleId, 'role-id-invalid'));

    const rawPerms = permsByRole.get(roleRow.roleId) ?? [];
    const permissions: Permission.Permission[] = [];
    for (const name of rawPerms) {
      const permR = Permission.parse(name);
      if (!permR.ok) return err(invalidPermission(name, permR.error));
      permissions.push(permR.value);
    }

    const roleR = Role.create({ id: roleIdR.value, name: roleRow.name, permissions });
    if (!roleR.ok) return err(invalidRole(roleRow.roleId, roleR.error));
    roles.push(roleR.value);
  }

  const cpfR = rehydrateProfile(userRow.cpf, Cpf.parse, 'cpf');
  const telR = rehydrateProfile(userRow.telephone, Telephone.rehydrate, 'telephone');
  const photoR = rehydrateProfile(userRow.imageUrl, ProfilePhotoRef.parse, 'imageUrl');
  const profileWarnings = [cpfR.warning, telR.warning, photoR.warning].filter(
    (w): w is string => w !== null,
  );
  if (profileWarnings.length > 0) {
    recordEvent({
      level: 'warn',
      scope: 'user-repo',
      event: 'invalid-profile-degraded',
      message: 'Perfil inválido do usuário degradado para vazio',
      fields: { userId: userRow.id, warnings: profileWarnings.join('; ') },
    });
  }
  const profile = {
    name: userRow.name,
    cpf: cpfR.value,
    telephone: telR.value,
    photo: photoR.value,
    collaboratorId: userRow.collaboratorId,
  };

  const status = userRow.status;
  if (status === 'active') {
    const user: ActiveUser = {
      id: idR.value,
      email: emailR.value,
      passwordHash: hashR.value,
      roles,
      ...profile,
      status: 'active' as const,
    };
    return ok(user);
  }

  if (status === 'disabled') {
    if (userRow.disabledAt === null) return err(missingDisabledAt(userRow.id));
    const user: DisabledUser = {
      id: idR.value,
      email: emailR.value,
      passwordHash: hashR.value,
      roles,
      ...profile,
      status: 'disabled' as const,
      disabledAt: userRow.disabledAt,
    };
    return ok(user);
  }

  return err(invalidStatus(status));
};

export const userToInsert = (user: User, now: Date): NewUserRow => {
  const profileRow = {
    name: user.name,
    cpf: user.cpf as unknown as string | null,
    telephone: user.telephone as unknown as string | null,
    imageUrl: user.photo as unknown as string | null,
    collaboratorId: user.collaboratorId,
  };

  if (user.status === 'active') {
    return {
      id: user.id as unknown as string,
      email: user.email as unknown as string,
      passwordHash: user.passwordHash as unknown as string,
      status: 'active',
      disabledAt: null,
      createdAt: now,
      updatedAt: now,
      ...profileRow,
    };
  }

  return {
    id: user.id as unknown as string,
    email: user.email as unknown as string,
    passwordHash: user.passwordHash as unknown as string,
    status: 'disabled',
    disabledAt: user.disabledAt,
    createdAt: now,
    updatedAt: now,
    ...profileRow,
  };
};
