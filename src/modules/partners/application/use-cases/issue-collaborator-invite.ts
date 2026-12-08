import type { Result } from '#src/shared/index.ts';
import type { Clock } from '#src/shared/ports/clock.ts';
import * as InviteToken from '#src/modules/partners/domain/collaborator/invite-token.ts';
import * as InviteTokenId from '#src/modules/partners/domain/collaborator/invite-token-id.ts';
import type { CollaboratorId } from '#src/modules/partners/domain/collaborator/collaborator-id.ts';
import type {
  CollaboratorInviteTokenRepository,
  CollaboratorInviteTokenRepositoryError,
} from '#src/modules/partners/domain/collaborator/invite-token-repository.ts';
import type { CollaboratorInviteTokenMinter } from '../ports/collaborator-invite-token-minter.ts';
import { collaboratorInvitedMessage } from '../email-events.ts';

const DAY_MS = 86_400_000;

export type IssueCollaboratorInviteCommand = Readonly<{
  collaboratorId: CollaboratorId;
  email: string;
  recipientName: string;
}>;

export type IssueCollaboratorInviteError =
  | InviteToken.CollaboratorInviteTokenError
  | CollaboratorInviteTokenRepositoryError;

type Deps = Readonly<{
  inviteRepo: CollaboratorInviteTokenRepository;
  minter: CollaboratorInviteTokenMinter;
  clock: Clock;
  autocadastroBaseUrl: string;
  inviteTtlDays: number;
}>;

export const issueCollaboratorInvite =
  (deps: Deps) =>
  async (
    cmd: IssueCollaboratorInviteCommand,
  ): Promise<Result<void, IssueCollaboratorInviteError>> => {
    const secret = deps.minter.mint();
    const now = deps.clock.now();
    const expiresAt = new Date(now.getTime() + deps.inviteTtlDays * DAY_MS);

    const token = InviteToken.issue({
      id: InviteTokenId.generate(),
      collaboratorId: cmd.collaboratorId,
      tokenHash: secret.tokenHash,
      issuedAt: now,
      expiresAt,
    });
    if (!token.ok) return token;

    const url = new URL(deps.autocadastroBaseUrl);
    url.searchParams.set('token', secret.token);

    const event = collaboratorInvitedMessage({
      collaboratorId: String(cmd.collaboratorId),
      email: cmd.email,
      autocadastroUrl: url.toString(),
      recipientName: cmd.recipientName,
      occurredAt: now,
    });

    return deps.inviteRepo.saveWithEvents(token.value, [event]);
  };
