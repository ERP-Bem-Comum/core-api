import type { ErrorCodeOf, UseCaseErrorOf } from '#src/shared/http/public-message.ts';
import type { AuthHttpDeps } from './composition.ts';
import type { ApproversHttpDeps } from './approvers-plugin.ts';
import type { MeHttpDeps } from './me-plugin.ts';
import type { RolesHttpDeps } from './roles-plugin.ts';
import type { UsersHttpDeps } from './users-plugin.ts';
import { TELEPHONE_ERROR_STATUS } from './telephone-error-status.ts';

/** Código de todo erro que um use case chamado pelas rotas do auth pode devolver. */
export type AuthErrorCode = ErrorCodeOf<
  | UseCaseErrorOf<AuthHttpDeps>
  | UseCaseErrorOf<ApproversHttpDeps>
  | UseCaseErrorOf<MeHttpDeps>
  | UseCaseErrorOf<RolesHttpDeps>
  | UseCaseErrorOf<UsersHttpDeps>
>;

/** Status HTTP de cada {@link AuthErrorCode}, que a rota espalha e sobrescreve onde o contexto muda. */
export const AUTH_ERROR_STATUS = {
  'invalid-page': 422,
  'invalid-page-size': 422,
  'name-required': 422,
  'email-empty': 422,
  'email-invalid-format': 422,
  'email-too-long': 422,
  'cpf-empty': 422,
  'cpf-invalid-length': 422,
  'cpf-invalid-checksum': 422,
  ...TELEPHONE_ERROR_STATUS,
  'password-too-short': 422,
  'password-too-long': 422,
  'password-too-common': 422,
  'mass-approver-role-invalid': 422,
  'cannot-deactivate-self': 422,
  'cannot-self-lockout': 422,
  'role-name-invalid': 422,
  'role-approval-limit-invalid': 422,
  'role-permission-not-in-catalog': 422,
  'photo-empty': 422,
  'photo-too-large': 422,
  'photo-type-unsupported': 422,
  'photo-ref-empty': 422,
  'photo-ref-invalid': 422,
  'photo-ref-too-long': 422,
  'user-id-invalid': 400,
  'role-id-invalid': 400,
  'reset-token-invalid': 400,
  'reset-token-expired': 400,
  'reset-token-used': 400,
  'password-reset-token-not-found': 400,
  'invalid-credentials': 401,
  'token-invalid': 401,
  'token-expired': 401,
  'refresh-token-not-found': 401,
  'refresh-token-revoked': 401,
  'refresh-token-rotated': 401,
  'refresh-token-expired': 401,
  forbidden: 403,
  'user-disabled': 403,
  'user-not-found': 404,
  'role-not-found': 404,
  'user-photo-not-found': 404,
  'photo-object-missing': 404,
  'email-already-registered': 409,
  'cpf-already-registered': 409,
  'user-already-exists': 409,
  'role-already-exists': 409,
  'role-name-duplicate': 409,
  'role-in-use': 409,
  'password-hash-failed': 500,
  'password-verify-failed': 500,
  'token-issue-failed': 500,
  'session-issue-failed': 500,
  'refresh-token-already-exists': 500,
  'password-reset-token-already-exists': 500,
  'reset-token-hash-empty': 500,
  'reset-token-expiry-before-request': 500,
  'user-repo-unavailable': 503,
  'user-query-unavailable': 503,
  'role-repo-unavailable': 503,
  'refresh-token-repo-unavailable': 503,
  'password-reset-token-repo-unavailable': 503,
  'lockout-store-failed': 503,
  'photo-storage-unavailable': 503,
} as const satisfies Readonly<Record<AuthErrorCode, number>>;

/** Sobrescrita do login e da redefinição de senha: código que revelaria se a conta existe responde 500, com o envelope `internal`. */
export const LOGIN_ENUMERATION_SAFE_STATUS = {
  'user-not-found': 500,
  'user-already-exists': 500,
  'email-already-registered': 500,
  'cpf-already-registered': 500,
} as const satisfies Readonly<Partial<Record<AuthErrorCode, number>>>;
