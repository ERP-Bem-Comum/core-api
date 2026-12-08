import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import * as InviteTokenId from '#src/modules/partners/domain/collaborator/invite-token-id.ts';
import * as CollaboratorId from '#src/modules/partners/domain/collaborator/collaborator-id.ts';
import type { CollaboratorInviteToken } from '#src/modules/partners/domain/collaborator/invite-token.ts';
import type { InviteTokenRow, NewInviteTokenRow } from '../schemas/mysql.ts';

export type InviteTokenMapperError =
  | Readonly<{ tag: 'InviteTokenMapperInvalidId'; attemptedValue: string }>
  | Readonly<{ tag: 'InviteTokenMapperInvalidCollaboratorId'; attemptedValue: string }>;

export const inviteTokenFromRow = (
  row: Readonly<InviteTokenRow>,
): Result<CollaboratorInviteToken, InviteTokenMapperError> => {
  const idR = InviteTokenId.rehydrate(row.id);
  if (!idR.ok) return err({ tag: 'InviteTokenMapperInvalidId', attemptedValue: row.id });

  const collabR = CollaboratorId.rehydrate(row.collaboratorId);
  if (!collabR.ok)
    return err({
      tag: 'InviteTokenMapperInvalidCollaboratorId',
      attemptedValue: row.collaboratorId,
    });

  return ok({
    id: idR.value,
    collaboratorId: collabR.value,
    tokenHash: row.tokenHash,
    issuedAt: row.issuedAt,
    expiresAt: row.expiresAt,
    usedAt: row.usedAt,
  });
};

export const inviteTokenToInsert = (token: CollaboratorInviteToken): NewInviteTokenRow => ({
  id: token.id as unknown as string,
  collaboratorId: token.collaboratorId as unknown as string,
  tokenHash: token.tokenHash,
  issuedAt: token.issuedAt,
  expiresAt: token.expiresAt,
  usedAt: token.usedAt,
});
