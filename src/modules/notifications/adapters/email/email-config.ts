import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { echoEnvValue } from '../../../../shared/runtime/env-echo.ts';
import {
  parse as parseEmailAddress,
  type EmailAddress,
  type EmailAddressError,
} from '../../domain/email/address.ts';
import { parseSmtpConfig, type SmtpConfig, type SmtpConfigError } from './nodemailer-config.ts';
import { parseResendConfig, type ResendConfig, type ResendConfigError } from './resend-config.ts';

export type EmailProvider = 'smtp' | 'resend' | 'memory';

export type EmailFromKind = 'reset' | 'invite' | 'notification';

type FromMap = Readonly<{
  global?: EmailAddress;
  reset?: EmailAddress;
  invite?: EmailAddress;
  notification?: EmailAddress;
}>;

export type EmailConfig = (
  | Readonly<{ provider: 'memory' }>
  | Readonly<{ provider: 'smtp'; smtp: SmtpConfig }>
  | Readonly<{ provider: 'resend'; resend: ResendConfig }>
) &
  Readonly<{
    from: FromMap;
    sandboxTo?: EmailAddress;
  }>;

export type EmailConfigError =
  | Readonly<{ tag: 'invalid-provider'; raw: string }>
  | Readonly<{
      tag: 'invalid-provider-config';
      provider: EmailProvider;
      reason: SmtpConfigError | ResendConfigError;
    }>
  | Readonly<{ tag: 'invalid-from'; field: string; reason: EmailAddressError }>
  | Readonly<{ tag: 'from-domain-not-allowed'; field: string; domain: string }>
  | Readonly<{ tag: 'invalid-rate-limit'; reason: string }>;

/**
 * Mensagem de boot que NOMEIA a variável culpada.
 *
 */
export const describeEmailConfigError = (error: EmailConfigError): string => {
  switch (error.tag) {
    case 'invalid-provider':
      return `EMAIL_PROVIDER invalido "${echoEnvValue(error.raw)}" — aceitos: smtp, resend, memory`;
    case 'invalid-provider-config': {
      const r = error.reason;
      const detail =
        r.tag === 'missing-env'
          ? `${r.field} ausente ou VAZIA (string vazia conta como ausente)`
          : r.tag === 'invalid-port'
            ? `SMTP_PORT invalida "${echoEnvValue(r.raw)}"`
            : `SMTP_MAX_CONNS invalida "${echoEnvValue(r.raw)}"`;
      return `provider "${error.provider}" selecionado e sua config nao resolve: ${detail}`;
    }
    case 'invalid-from':
      return `${error.field} nao e endereco valido (${error.reason})`;
    case 'from-domain-not-allowed':
      return `${error.field} usa dominio "${echoEnvValue(error.domain)}", fora de EMAIL_FROM_ALLOWED_DOMAINS`;
    case 'invalid-rate-limit':
      return `rate limit de e-mail mal configurado: ${error.reason}`;
    default: {
      const _exhaustive: never = error;
      return _exhaustive;
    }
  }
};

const PROVIDERS: readonly EmailProvider[] = ['smtp', 'resend', 'memory'];

const isProvider = (raw: string): raw is EmailProvider =>
  (PROVIDERS as readonly string[]).includes(raw);

const present = (v: string | undefined): v is string => v !== undefined && v.length > 0;

const resolveProviderName = (
  env: Readonly<NodeJS.ProcessEnv>,
): Result<EmailProvider, EmailConfigError> => {
  const raw = env['EMAIL_PROVIDER'];
  if (raw === undefined || raw === '') {
    return ok(parseSmtpConfig(env).ok ? 'smtp' : 'memory');
  }
  if (!isProvider(raw)) return err({ tag: 'invalid-provider', raw });
  return ok(raw);
};

const DISPLAY_NAME_RE = /^[^<>]*<([^<>]+)>$/;
const extractAddress = (raw: string): string => {
  const inner = DISPLAY_NAME_RE.exec(raw.trim())?.[1];
  return inner !== undefined ? inner.trim() : raw;
};

const domainOf = (address: string): string =>
  address.slice(address.lastIndexOf('@') + 1).toLowerCase();

const parseAllowedDomains = (raw: string | undefined): readonly string[] => {
  if (raw === undefined) return [];
  return raw
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter((d) => d.length > 0);
};

const parseFromField = (
  field: string,
  raw: string | undefined,
  allowedDomains: readonly string[],
): Result<EmailAddress | undefined, EmailConfigError> => {
  if (!present(raw)) return ok(undefined);
  const address = extractAddress(raw);
  const parsed = parseEmailAddress(address);
  if (!parsed.ok) return err({ tag: 'invalid-from', field, reason: parsed.error });
  const domain = domainOf(address);
  if (allowedDomains.length > 0 && !allowedDomains.includes(domain)) {
    return err({ tag: 'from-domain-not-allowed', field, domain });
  }
  return ok(address === raw ? parsed.value : (raw as EmailAddress));
};

export const parseEmailConfig = (
  env: Readonly<NodeJS.ProcessEnv>,
): Result<EmailConfig, EmailConfigError> => {
  const providerName = resolveProviderName(env);
  if (!providerName.ok) return providerName;

  const allowedDomains = parseAllowedDomains(env['EMAIL_FROM_ALLOWED_DOMAINS']);

  const globalFrom = parseFromField('EMAIL_FROM', env['EMAIL_FROM'], allowedDomains);
  if (!globalFrom.ok) return globalFrom;

  const resetFrom = parseFromField(
    'EMAIL_FROM_RESET',
    env['EMAIL_FROM_RESET'] ?? env['AUTH_RESET_FROM'],
    allowedDomains,
  );
  if (!resetFrom.ok) return resetFrom;

  const inviteFrom = parseFromField(
    'EMAIL_FROM_INVITE',
    env['EMAIL_FROM_INVITE'] ?? env['AUTH_INVITE_FROM'],
    allowedDomains,
  );
  if (!inviteFrom.ok) return inviteFrom;

  const notificationFrom = parseFromField(
    'EMAIL_FROM_NOTIFICATION',
    env['EMAIL_FROM_NOTIFICATION'],
    allowedDomains,
  );
  if (!notificationFrom.ok) return notificationFrom;

  const sandboxTo = parseFromField('EMAIL_SANDBOX_TO', env['EMAIL_SANDBOX_TO'], []);
  if (!sandboxTo.ok) return sandboxTo;

  const from: FromMap = {
    ...(globalFrom.value !== undefined ? { global: globalFrom.value } : {}),
    ...(resetFrom.value !== undefined ? { reset: resetFrom.value } : {}),
    ...(inviteFrom.value !== undefined ? { invite: inviteFrom.value } : {}),
    ...(notificationFrom.value !== undefined ? { notification: notificationFrom.value } : {}),
  };

  const base = {
    from,
    ...(sandboxTo.value !== undefined ? { sandboxTo: sandboxTo.value } : {}),
  };

  switch (providerName.value) {
    case 'memory':
      return ok({ provider: 'memory', ...base });
    case 'smtp': {
      const smtp = parseSmtpConfig(env);
      if (!smtp.ok) {
        return err({ tag: 'invalid-provider-config', provider: 'smtp', reason: smtp.error });
      }
      return ok({ provider: 'smtp', smtp: smtp.value, ...base });
    }
    case 'resend': {
      const resend = parseResendConfig(env);
      if (!resend.ok) {
        return err({ tag: 'invalid-provider-config', provider: 'resend', reason: resend.error });
      }
      return ok({ provider: 'resend', resend: resend.value, ...base });
    }
    default: {
      const _exhaustive: never = providerName.value;
      return _exhaustive;
    }
  }
};

export const resolveFrom = (kind: EmailFromKind, config: EmailConfig): EmailAddress | undefined =>
  config.from[kind] ?? config.from.global;
