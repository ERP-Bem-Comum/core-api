import type { UserRef } from '#src/shared/kernel/user-ref.ts';
import type { Cpf } from '#src/shared/kernel/cpf.ts';
import type { CollaboratorId } from '#src/modules/partners/domain/collaborator/collaborator-id.ts';

export type UserProfile = Readonly<{
  userRef: UserRef;
  name: string;
  cpf: Cpf;
  telephone: string;
  avatarUrl: string | null;
  collaboratorRef: CollaboratorId | null;
}>;

export type CreateUserProfileInput = Readonly<{
  userRef: UserRef;
  name: string;
  cpf: string;
  telephone: string;
  avatarUrl: string | null;
  createdAt: Date;
}>;

export type UpdateContactInput = Readonly<{
  name: string;
  telephone: string;
  avatarUrl: string | null;
}>;

export type RehydrateUserProfileInput = Readonly<{
  userRef: UserRef;
  name: string;
  cpf: Cpf;
  telephone: string;
  avatarUrl: string | null;
  collaboratorRef: CollaboratorId | null;
}>;
