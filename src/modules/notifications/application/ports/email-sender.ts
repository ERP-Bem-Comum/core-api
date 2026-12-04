import type { Result } from '../../../../shared/primitives/result.ts';
import type { EmailError, EmailMessage, EmailReceipt } from '../../domain/email/types.ts';

export type EmailSender = Readonly<{
  send: (message: EmailMessage) => Promise<Result<EmailReceipt, EmailError>>;
}>;
