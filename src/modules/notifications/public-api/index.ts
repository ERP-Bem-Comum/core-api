export type { EmailAddress, EmailAddressError } from '../domain/email/address.ts';
export { parse as parseEmailAddress } from '../domain/email/address.ts';

export type { EmailSubject, EmailSubjectError } from '../domain/email/subject.ts';
export { parse as parseEmailSubject } from '../domain/email/subject.ts';

export type { EmailMessage, EmailReceipt, EmailError } from '../domain/email/types.ts';

export type { EmailSender } from '../application/ports/email-sender.ts';

export type { SmtpConfig, SmtpConfigError } from '../adapters/email/nodemailer-config.ts';
export { parseSmtpConfig } from '../adapters/email/nodemailer-config.ts';

export { createNodemailerEmailSender } from '../adapters/email/nodemailer.ts';

export type { ResendConfig, ResendConfigError } from '../adapters/email/resend-config.ts';
export { parseResendConfig } from '../adapters/email/resend-config.ts';

export { createResendEmailSender } from '../adapters/email/resend.ts';

export type {
  EmailConfig,
  EmailConfigError,
  EmailProvider,
  EmailFromKind,
} from '../adapters/email/email-config.ts';
export {
  describeEmailConfigError,
  parseEmailConfig,
  resolveFrom,
} from '../adapters/email/email-config.ts';

export { withSandboxRedirect } from '../adapters/email/sandbox-redirect.ts';

export { buildEmailSender } from '../adapters/email/build-email-sender.ts';

export { createEmailEventDelivery } from '../adapters/event-delivery/email-event-delivery.ts';
