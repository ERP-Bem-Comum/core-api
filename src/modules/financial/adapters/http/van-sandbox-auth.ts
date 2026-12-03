import process from 'node:process';
import { createHash, timingSafeEqual } from 'node:crypto';

const MIN_TOKEN_LENGTH = 32;

const BEARER_PATTERN = /^Bearer[ ]+(?<token>\S+)$/iu;

type Env = Readonly<Record<string, string | undefined>>;

export type VanSandboxAuth = Readonly<{ token: string }>;

const warn = (reason: string): void => {
  process.stderr.write(
    `[fin-van-sandbox] rota de exercicio NAO registrada: ${reason}. ` +
      `Defina VAN_SANDBOX_TOKEN com pelo menos ${String(MIN_TOKEN_LENGTH)} caracteres para habilita-la.\n`,
  );
};

/** `undefined` = a rota não deve existir neste processo. */
export const readVanSandboxAuth = (env: Env): VanSandboxAuth | undefined => {
  const token = env['VAN_SANDBOX_TOKEN'];

  if (token === undefined || token.length === 0) return undefined;

  if (token.length < MIN_TOKEN_LENGTH) {
    warn(`VAN_SANDBOX_TOKEN tem ${String(token.length)} caracteres`);
    return undefined;
  }

  return { token };
};

const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();

/** Extrai o token do header. */
export const extractBearerToken = (header: string | undefined): string | undefined =>
  header === undefined ? undefined : (BEARER_PATTERN.exec(header)?.groups?.['token'] ?? undefined);

/** Comparação em tempo constante. */
export const tokenMatches = (given: string, expected: string): boolean =>
  timingSafeEqual(digest(given), digest(expected));

export const isAuthorized = (header: string | undefined, expected: string): boolean => {
  const given = extractBearerToken(header);
  return given !== undefined && tokenMatches(given, expected);
};
