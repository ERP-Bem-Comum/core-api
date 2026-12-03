import { err } from '../../../../shared/primitives/result.ts';
import type { EmailSender } from '../../application/ports/email-sender.ts';
import type { EmailMessage } from '../../domain/email/types.ts';

export type RateLimitPolicy = Readonly<{
  windowMs: number;
  maxPerWindow: number;
  maxKeys?: number;
}>;

const DEFAULT_MAX_KEYS = 100_000;

const keyOf = (address: string): string => address.trim().toLowerCase();

const recipientsOf = (message: EmailMessage): readonly string[] => {
  const all = [...message.to, ...(message.cc ?? []), ...(message.bcc ?? [])].map((a) => keyOf(a));
  return [...new Set(all)];
};

export const withRateLimit = (
  sender: EmailSender,
  policy: RateLimitPolicy,
  now: () => number,
): EmailSender => {
  const maxKeys = policy.maxKeys ?? DEFAULT_MAX_KEYS;
  const hits = new Map<string, number[]>();

  const fresh = (times: readonly number[], t: number): number[] =>
    times.filter((ts) => t - ts < policy.windowMs);

  const sweepExpired = (t: number): void => {
    for (const [k, v] of hits) if (fresh(v, t).length === 0) hits.delete(k);
  };

  return {
    send: async (message) => {
      const t = now();
      const recipients = recipientsOf(message);

      for (const r of recipients) {
        if (fresh(hits.get(r) ?? [], t).length >= policy.maxPerWindow) {
          return err({ tag: 'rate-limited', reason: 'recipient over per-window limit' });
        }
      }

      for (const r of recipients) {
        if (!hits.has(r) && hits.size >= maxKeys) {
          sweepExpired(t);
          while (hits.size >= maxKeys) {
            const oldest = hits.keys().next().value;
            if (oldest === undefined) break;
            hits.delete(oldest);
          }
        }
        const kept = fresh(hits.get(r) ?? [], t);
        kept.push(t);
        hits.set(r, kept);
      }
      return sender.send(message);
    },
  };
};

/** Estado da config de rate-limit a partir do ambiente (SEMPRE ligado; `invalid` faz o boot falhar). */
export type RateLimitConfig =
  | Readonly<{ kind: 'on'; policy: RateLimitPolicy }>
  | Readonly<{ kind: 'invalid'; reason: string }>;

const DEFAULT_MAX_PER_WINDOW = 10;
const DEFAULT_WINDOW_MS = 3_600_000;

export const rateLimitConfigFromEnv = (
  env: Readonly<Record<string, string | undefined>>,
): RateLimitConfig => {
  const maxRaw = env['EMAIL_RATE_LIMIT_MAX'];
  const maxPerWindow =
    maxRaw !== undefined && maxRaw.trim().length > 0 ? Number(maxRaw) : DEFAULT_MAX_PER_WINDOW;
  if (!Number.isInteger(maxPerWindow) || maxPerWindow <= 0) {
    return { kind: 'invalid', reason: `EMAIL_RATE_LIMIT_MAX invalido: ${String(maxRaw)}` };
  }
  const windowRaw = env['EMAIL_RATE_LIMIT_WINDOW_MS'];
  const windowMs =
    windowRaw !== undefined && windowRaw.trim().length > 0 ? Number(windowRaw) : DEFAULT_WINDOW_MS;
  if (!Number.isInteger(windowMs) || windowMs <= 0) {
    return { kind: 'invalid', reason: `EMAIL_RATE_LIMIT_WINDOW_MS invalido: ${String(windowRaw)}` };
  }
  return { kind: 'on', policy: { windowMs, maxPerWindow } };
};
