import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import * as UserId from '#src/modules/auth/domain/identity/user-id.ts';
import type { UserReader } from '#src/modules/auth/domain/identity/user/repository.ts';

const MASS_APPROVE_PERMISSION = 'contract:mass-approve';

export type UserDetail = Readonly<{
  id: string;
  name: string | null;
  email: string;
  cpf: string | null;
  telephone: string | null;
  imageUrl: string | null;
  active: boolean;
  massApprovalPermission: boolean;
  collaboratorId: string | null;
}>;

export type GetUserError = 'user-id-invalid' | 'user-not-found';

type Deps = Readonly<{ userReader: UserReader }>;

export const getUser =
  (deps: Deps) =>
  async (rawId: string): Promise<Result<UserDetail, GetUserError>> => {
    const idR = UserId.rehydrate(rawId);
    if (!idR.ok) return err('user-id-invalid');

    const found = await deps.userReader.findById(idR.value);
    if (!found.ok || found.value === null) return err('user-not-found');
    const user = found.value;

    const massApprovalPermission = user.roles
      .flatMap((role) => role.permissions)
      .some((permission) => String(permission) === MASS_APPROVE_PERMISSION);

    return ok({
      id: String(user.id),
      name: user.name,
      email: String(user.email),
      cpf: user.cpf === null ? null : String(user.cpf),
      telephone: user.telephone === null ? null : String(user.telephone),
      imageUrl: user.photo === null ? null : String(user.photo),
      active: user.status === 'active',
      massApprovalPermission,
      collaboratorId: user.collaboratorId,
    });
  };
