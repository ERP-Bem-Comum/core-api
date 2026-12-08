import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { immutable } from '#src/shared/primitives/immutable.ts';
import type { CollaboratorId } from './collaborator-id.ts';
import type { CollaboratorInviteTokenId } from './invite-token-id.ts';

export type CollaboratorInviteToken = Readonly<{
  id: CollaboratorInviteTokenId;
  collaboratorId: CollaboratorId;
  tokenHash: string;
  issuedAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
}>;

export type CollaboratorInviteTokenState = 'pending' | 'expired' | 'used';

export type CollaboratorInviteTokenError =
  | 'invite-token-hash-empty'
  | 'invite-token-expiry-before-issue'
  | 'invite-token-expired'
  | 'invite-token-used';

export type IssueInput = Readonly<{
  id: CollaboratorInviteTokenId;
  collaboratorId: CollaboratorId;
  tokenHash: string;
  issuedAt: Date;
  expiresAt: Date;
}>;

export const issue = (
  input: IssueInput,
): Result<CollaboratorInviteToken, CollaboratorInviteTokenError> => {
  if (input.tokenHash.trim().length === 0) return err('invite-token-hash-empty');
  if (input.expiresAt.getTime() <= input.issuedAt.getTime())
    return err('invite-token-expiry-before-issue');
  return ok(immutable({ ...input, usedAt: null }));
};

export const state = (token: CollaboratorInviteToken, now: Date): CollaboratorInviteTokenState => {
  if (token.usedAt !== null) return 'used';
  if (now.getTime() >= token.expiresAt.getTime()) return 'expired';
  return 'pending';
};

/** Uso-único: só consome no estado `pending`, marcando `usedAt`. */
export const consume = (
  token: CollaboratorInviteToken,
  at: Date,
): Result<CollaboratorInviteToken, CollaboratorInviteTokenError> => {
  switch (state(token, at)) {
    case 'pending':
      return ok(immutable({ ...token, usedAt: at }));
    case 'expired':
      return err('invite-token-expired');
    case 'used':
      return err('invite-token-used');
  }
};
