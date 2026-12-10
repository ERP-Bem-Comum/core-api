import { newUuid } from '#src/shared/utils/id.ts';
import type { OutboxMessage } from './ports/outbox.ts';

/** Payload de PasswordResetRequested (reset de senha). */
type PasswordResetRequestedPayload = Readonly<{
  email: string;
  resetUrl: string;
  occurredAt: string;
}>;

/** Payload de UserInvited (convite de ativacao / primeiro acesso). */
type UserInvitedPayload = Readonly<{
  email: string;
  activationUrl: string;
  recipientName: string;
  occurredAt: string;
}>;

export const passwordResetRequestedMessage = (
  input: Readonly<{
    userId: string;
    email: string;
    resetUrl: string;
    occurredAt: Date;
  }>,
): OutboxMessage => {
  const payload: PasswordResetRequestedPayload = {
    email: input.email,
    resetUrl: input.resetUrl,
    occurredAt: input.occurredAt.toISOString(),
  };
  return {
    eventId: newUuid(),
    aggregateId: input.userId,
    aggregateType: 'User',
    eventType: 'PasswordResetRequested',
    occurredAt: input.occurredAt,
    payload: JSON.stringify(payload),
  };
};

export const userInvitedMessage = (
  input: Readonly<{
    userId: string;
    email: string;
    activationUrl: string;
    recipientName: string;
    occurredAt: Date;
  }>,
): OutboxMessage => {
  const payload: UserInvitedPayload = {
    email: input.email,
    activationUrl: input.activationUrl,
    recipientName: input.recipientName,
    occurredAt: input.occurredAt.toISOString(),
  };
  return {
    eventId: newUuid(),
    aggregateId: input.userId,
    aggregateType: 'User',
    eventType: 'UserInvited',
    occurredAt: input.occurredAt,
    payload: JSON.stringify(payload),
  };
};
