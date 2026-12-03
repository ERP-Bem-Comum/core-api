import { Resend } from 'resend';

import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { EmailSender } from '../../application/ports/email-sender.ts';
import type { EmailError, EmailMessage, EmailReceipt } from '../../domain/email/types.ts';
import type { ResendConfig } from './resend-config.ts';

/** mapResendError - traduz o ErrorResponse estruturado do Resend em EmailError tagged. */
export const mapResendError = (error: Readonly<{ message: string; name: string }>): EmailError => {
  const { message, name } = error;
  const isValidation =
    name === 'validation_error' ||
    name === 'invalid_parameter' ||
    name === 'missing_required_field';
  const mentionsRecipient = /\b(to|recipient)\b/i.test(message);
  const mentionsFrom = /\bfrom\b/i.test(message);
  if (isValidation && mentionsRecipient && !mentionsFrom) {
    return { tag: 'invalid-recipient', reason: message };
  }
  return { tag: 'smtp-rejected', reason: message };
};

export const createResendEmailSender = (config: ResendConfig): EmailSender => {
  const client = new Resend(config.apiKey);

  return {
    send: async (message: EmailMessage): Promise<Result<EmailReceipt, EmailError>> => {
      try {
        const result = await client.emails.send({
          from: message.from,
          to: [...message.to],
          subject: message.subject,
          text: message.textBody,
          ...(message.htmlBody !== undefined ? { html: message.htmlBody } : {}),
          ...(message.cc !== undefined ? { cc: [...message.cc] } : {}),
          ...(message.bcc !== undefined ? { bcc: [...message.bcc] } : {}),
        });
        if (result.error !== null) {
          return err(mapResendError(result.error));
        }
        return ok({
          messageId: result.data.id,
          acceptedAt: new Date().toISOString(),
        });
      } catch (caught) {
        return err({
          tag: 'transport-failed',
          reason: caught instanceof Error ? caught.message : 'unknown non-Error throw',
        });
      }
    },
  };
};
