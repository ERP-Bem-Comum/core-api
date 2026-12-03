import { ok, err } from '#src/shared/primitives/result.ts';
import type { EventDelivery } from '#src/shared/outbox/index.ts';
import { deliveryUnavailable } from '#src/shared/outbox/index.ts';
import type { EmailMessage } from '../../domain/email/types.ts';
import type { EmailSender } from '../../application/ports/email-sender.ts';

/**
 * EmailSenderDelivery — entrega cada e-mail desserializado via EmailSender.send.
 * `consumerId` identifica o consumer nos logs/correlação do worker.
 */
export const EmailSenderDelivery = (
  sender: EmailSender,
  consumerId: string,
): EventDelivery<EmailMessage> => ({
  consumerId,
  deliver: async (message: EmailMessage) => {
    const sent = await sender.send(message);
    if (sent.ok) return ok(undefined);
    return err(deliveryUnavailable(`email-send-failed:${sent.error.tag}:${sent.error.reason}`));
  },
});
