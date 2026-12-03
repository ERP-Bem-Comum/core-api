import { type Result, ok } from '../../../../shared/primitives/result.ts';
import type { Clock } from '../../../../shared/ports/clock.ts';
import * as Email from '../../domain/identity/email.ts';
import * as User from '../../domain/identity/user/user.ts';
import * as ResetToken from '../../domain/session/password-reset-token.ts';
import * as ResetTokenId from '../../domain/session/password-reset-token-id.ts';
import type { UserReader, UserRepositoryError } from '../../domain/identity/user/repository.ts';
import type {
  PasswordResetTokenRepository,
  PasswordResetTokenRepositoryError,
} from '../../domain/session/password-reset-token-repository.ts';
import type { PasswordResetTokenMinter } from '../ports/password-reset-token-minter.ts';
import { passwordResetRequestedMessage } from '../email-events.ts';

export type RequestPasswordResetCommand = Readonly<{ email: string }>;

export type RequestPasswordResetError = UserRepositoryError | PasswordResetTokenRepositoryError;

type Deps = Readonly<{
  userReader: UserReader;
  resetTokenRepo: PasswordResetTokenRepository;
  minter: PasswordResetTokenMinter;
  clock: Clock;
  resetTtlSeconds: number;
  /** Origem confiavel do link (config do servidor). NUNCA derivada do header Host da request. */
  resetBaseUrl: string;
}>;

export const requestPasswordReset =
  (deps: Deps) =>
  async (cmd: RequestPasswordResetCommand): Promise<Result<void, RequestPasswordResetError>> => {
    const email = Email.parse(cmd.email);
    if (!email.ok) return ok(undefined);

    const found = await deps.userReader.findByEmail(email.value);
    if (!found.ok) return found;
    if (found.value === null) return ok(undefined);

    const active = User.parseActive(found.value);
    if (!active.ok) return ok(undefined);
    const user = active.value;
    const now = deps.clock.now();

    const unused = await deps.resetTokenRepo.findUnusedByUserId(user.id);
    if (!unused.ok) return unused;
    for (const token of unused.value) {
      const consumed = ResetToken.consume(token, now);
      if (consumed.ok) {
        const saved = await deps.resetTokenRepo.save(consumed.value);
        if (!saved.ok) return saved;
      }
    }

    const secret = deps.minter.mint();
    const issued = ResetToken.issue({
      id: ResetTokenId.generate(),
      userId: user.id,
      tokenHash: secret.tokenHash,
      requestedAt: now,
      expiresAt: new Date(now.getTime() + deps.resetTtlSeconds * 1000),
    });
    if (!issued.ok) return ok(undefined);

    const resetUrl = `${deps.resetBaseUrl}?token=${secret.token}`;

    const event = passwordResetRequestedMessage({
      userId: String(user.id),
      email: cmd.email,
      resetUrl,
      occurredAt: now,
    });
    const saved = await deps.resetTokenRepo.saveWithEvents(issued.value, [event]);
    if (!saved.ok) return saved;

    return ok(undefined);
  };
