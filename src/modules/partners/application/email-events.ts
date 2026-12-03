import { newUuid } from '#src/shared/utils/id.ts';
import type { OutboxMessage } from './ports/email-outbox.ts';

/** Payload de CollaboratorInvited (convite de autocadastro de colaborador). */
type CollaboratorInvitedPayload = Readonly<{
  email: string;
  autocadastroUrl: string;
  recipientName: string;
  occurredAt: string;
}>;

export const collaboratorInvitedMessage = (
  input: Readonly<{
    collaboratorId: string;
    email: string;
    autocadastroUrl: string;
    recipientName: string;
    occurredAt: Date;
  }>,
): OutboxMessage => {
  const payload: CollaboratorInvitedPayload = {
    email: input.email,
    autocadastroUrl: input.autocadastroUrl,
    recipientName: input.recipientName,
    occurredAt: input.occurredAt.toISOString(),
  };
  return {
    eventId: newUuid(),
    aggregateId: input.collaboratorId,
    aggregateType: 'Collaborator',
    eventType: 'CollaboratorInvited',
    occurredAt: input.occurredAt,
    payload: JSON.stringify(payload),
  };
};
