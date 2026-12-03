import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as Email from '../../domain/identity/email.ts';
import * as Cpf from '../../domain/identity/cpf.ts';
import * as Telephone from '../../domain/identity/telephone.ts';
import * as UserId from '../../domain/identity/user-id.ts';
import * as ResetToken from '../../domain/session/password-reset-token.ts';
import * as ResetTokenId from '../../domain/session/password-reset-token-id.ts';
import * as User from '../../domain/identity/user/user.ts';
import { authorizeActor } from '../authorize-actor.ts';
import type { RbacMode } from '../../domain/authorization/rbac-mode.ts';
import type { ActiveUser } from '../../domain/identity/user/types.ts';
import type { UserCreated } from '../../domain/identity/user/events.ts';
import type { UserId as UserIdType } from '../../domain/identity/user-id.ts';
import type { PasswordHash } from '../../domain/credential/password-hash.ts';
import type { ProfilePhotoRef } from '../../domain/identity/profile-photo-ref.ts';
import type {
  UserRepository,
  UserReader,
  UserRepositoryError,
} from '../../domain/identity/user/repository.ts';
import type {
  RoleRepository,
  RoleRepositoryError,
} from '../../domain/authorization/role-repository.ts';
import type {
  PasswordResetTokenRepository,
  PasswordResetTokenRepositoryError,
} from '../../domain/session/password-reset-token-repository.ts';
import type { PasswordResetTokenMinter } from '../ports/password-reset-token-minter.ts';
import { userInvitedMessage } from '../email-events.ts';
import { resolveMassApproverRole } from './mass-approver-role.ts';

export type CreateUserByAdminCommand = Readonly<{
  /** Executor (admin autenticado); gravado no evento UserCreated para auditoria. */
  adminId: UserIdType;
  name: string;
  cpf: string;
  email: string;
  telephone: string;
  photo?: ProfilePhotoRef | null;
  /**
   * Concessao da capacidade "Aprovador em Massa" (AUTH-MASS-APPROVE-SETTABLE).
   * Ausente -> nao mexe na permissao (fluxo atual). true -> concede a role etl:mass-approver;
   * false -> nao concede. Setar a flag exige `user:assign-role` no ator (fail-closed).
   */
  massApprovalPermission?: boolean;
}>;

export type CreateUserByAdminError =
  | Email.EmailError
  | Cpf.CpfError
  | Telephone.TelephoneError
  | 'name-required'
  | 'email-already-registered'
  | 'forbidden'
  | 'mass-approver-role-invalid'
  | UserRepositoryError
  | RoleRepositoryError
  | PasswordResetTokenRepositoryError;

export type CreateUserByAdminOutput = Readonly<{ user: ActiveUser; event: UserCreated }>;

type Deps = Readonly<{
  userReader: UserReader;
  userRepo: UserRepository;
  roleRepo: RoleRepository;
  resetTokenRepo: PasswordResetTokenRepository;
  minter: PasswordResetTokenMinter;
  clock: Clock;
  /** Hash placeholder (composition root). Nunca autentica; nunca logado/exposto. */
  unusablePasswordHash: PasswordHash;
  /** TTL do token de ativacao (s). Convite e mais generoso que reset (ex.: 7 dias). */
  inviteTtlSeconds: number;
  /** Origem confiavel do link (config). NUNCA header Host (anti Host-Header-Injection). */
  activationBaseUrl: string;
  /** ADR-0052 — em bypass, conceder a alçada de aprovação não exige `user:assign-role`. */
  rbacMode: RbacMode;
}>;

const authorizeMassApproval = async (
  deps: Pick<Deps, 'userReader' | 'rbacMode'>,
  actorId: UserIdType,
): Promise<Result<true, 'forbidden'>> => {
  const actor = await deps.userReader.findById(actorId);
  if (!actor.ok || actor.value === null) return err('forbidden');
  const activeActor = User.parseActive(actor.value);
  if (!activeActor.ok) return err('forbidden');
  if (!authorizeActor(deps.rbacMode, activeActor.value, 'user:assign-role').ok) {
    return err('forbidden');
  }
  return ok(true);
};

export const createUserByAdmin =
  (deps: Deps) =>
  async (
    cmd: CreateUserByAdminCommand,
  ): Promise<Result<CreateUserByAdminOutput, CreateUserByAdminError>> => {
    if (cmd.name.trim().length === 0) return err('name-required');

    const email = Email.parse(cmd.email);
    if (!email.ok) return email;
    const cpf = Cpf.parse(cmd.cpf);
    if (!cpf.ok) return cpf;
    const telephone = Telephone.parse(cmd.telephone);
    if (!telephone.ok) return telephone;

    const existing = await deps.userReader.findByEmail(email.value);
    if (!existing.ok) return existing;
    if (existing.value !== null) return err('email-already-registered');

    if (cmd.massApprovalPermission !== undefined) {
      const authorized = await authorizeMassApproval(deps, cmd.adminId);
      if (!authorized.ok) return err(authorized.error);
    }

    const now = deps.clock.now();
    const newUserId = UserId.generate();

    const { user, event } = User.create(
      {
        id: newUserId,
        email: email.value,
        unusablePasswordHash: deps.unusablePasswordHash,
        name: cmd.name.trim(),
        cpf: cpf.value,
        telephone: telephone.value,
        photo: cmd.photo ?? null,
        createdByAdminId: cmd.adminId,
      },
      now,
    );

    let toSave: ActiveUser = user;
    if (cmd.massApprovalPermission === true) {
      const roleR = await resolveMassApproverRole({ roleRepo: deps.roleRepo });
      if (!roleR.ok) return err(roleR.error);
      toSave = User.assignRole(user, roleR.value, now).user;
    }

    const saved = await deps.userRepo.save(toSave);
    if (!saved.ok) return saved;

    const secret = deps.minter.mint();
    const issued = ResetToken.issue({
      id: ResetTokenId.generate(),
      userId: newUserId,
      tokenHash: secret.tokenHash,
      requestedAt: now,
      expiresAt: new Date(now.getTime() + deps.inviteTtlSeconds * 1000),
    });
    if (!issued.ok) return err('password-reset-token-repo-unavailable');

    const activationUrl = `${deps.activationBaseUrl}?token=${secret.token}`;

    const invitedEvent = userInvitedMessage({
      userId: String(newUserId),
      email: cmd.email,
      activationUrl,
      recipientName: cmd.name.trim(),
      occurredAt: now,
    });
    const savedToken = await deps.resetTokenRepo.saveWithEvents(issued.value, [invitedEvent]);
    if (!savedToken.ok) return savedToken;

    return ok({ user: toSave, event });
  };
