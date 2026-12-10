import type { Result } from '#src/shared/primitives/result.ts';

export type AuthUserReadError = 'auth-user-read-unavailable';

export type AuthUserNameView = Readonly<{ id: string; name: string | null }>;

/**
 * Projeção MÍNIMA da autoridade de aprovação, consumida cross-módulo
 * pelo financial.
 */
export type ApproverAuthorityView = Readonly<{
  userId: string;
  canApprove: boolean;
  limitCents: number | null;
}>;

export type AuthUserReadPort = Readonly<{
  getUserName: (id: string) => Promise<Result<AuthUserNameView | null, AuthUserReadError>>;
}>;

/** Port SEGREGADO (ISP) para a autoridade de aprovação. */
export type ApproverAuthorityReadPort = Readonly<{
  getApproverAuthority: (
    userId: string,
  ) => Promise<Result<ApproverAuthorityView | null, AuthUserReadError>>;
  listApproversWithAuthority: () => Promise<
    Result<readonly ApproverAuthorityView[], AuthUserReadError>
  >;
}>;
