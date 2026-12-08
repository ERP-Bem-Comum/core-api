import type { EmailAddress } from './address.ts';
import type { EmailSubject } from './subject.ts';

export type EmailMessage = Readonly<{
  from: EmailAddress;
  to: readonly EmailAddress[];
  cc?: readonly EmailAddress[];
  bcc?: readonly EmailAddress[];
  subject: EmailSubject;
  textBody: string;
  htmlBody?: string;
}>;

export type EmailReceipt = Readonly<{
  messageId: string;
  acceptedAt: string;
}>;

export type EmailError =
  | Readonly<{ tag: 'invalid-recipient'; reason: string }>
  | Readonly<{ tag: 'smtp-rejected'; reason: string }>
  | Readonly<{ tag: 'transport-failed'; reason: string }>
  | Readonly<{ tag: 'rate-limited'; reason: string }>;
