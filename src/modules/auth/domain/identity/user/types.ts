import type { UserId } from '../user-id.ts';
import type { Email } from '../email.ts';
import type { PasswordHash } from '../../credential/password-hash.ts';
import type { Role } from '../../authorization/role.ts';
import type { Cpf } from '../cpf.ts';
import type { Telephone } from '../../../../../shared/kernel/telephone.ts';
import type { ProfilePhotoRef } from '../profile-photo-ref.ts';

export type UserProfile = Readonly<{
  name: string | null;
  cpf: Cpf | null;
  telephone: Telephone | null;
  photo: ProfilePhotoRef | null;
  collaboratorId: string | null;
}>;

export type UserCore = Readonly<{
  id: UserId;
  email: Email;
  passwordHash: PasswordHash;
  roles: readonly Role[];
}> &
  UserProfile;

export type ActiveUser = UserCore & Readonly<{ status: 'active' }>;

export type DisabledUser = UserCore & Readonly<{ status: 'disabled'; disabledAt: Date }>;

export type User = ActiveUser | DisabledUser;
