import type { EmailSender } from '../../application/ports/email-sender.ts';
import type { EmailAddress } from '../../domain/email/address.ts';

export const withSandboxRedirect = (sender: EmailSender, sandboxTo: EmailAddress): EmailSender => ({
  send: async (message) =>
    sender.send({
      ...message,
      to: [sandboxTo],
      ...(message.cc !== undefined ? { cc: [sandboxTo] } : {}),
      ...(message.bcc !== undefined ? { bcc: [sandboxTo] } : {}),
    }),
});
