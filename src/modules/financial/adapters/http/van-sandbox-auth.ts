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

/**
 * `undefined` = a rota não deve existir neste processo.
 *
 * Token curto NÃO derruba o boot, e a assimetria com o `PROGRAMS_LOGO_S3_*` é deliberada: aquele
 * guarda dado do usuário que se perderia em silêncio, este é acessório de exercício. Um typo na env
 * derrubando a API inteira em produção seria um estrago maior que o problema que evita. Mas também
 * não degrada calado — o aviso nomeia o motivo, que é o que faltava no #516.
 */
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

/** Extrai o token do header. `undefined` quando o header falta ou não é `Bearer`. */
export const extractBearerToken = (header: string | undefined): string | undefined =>
  header === undefined ? undefined : (BEARER_PATTERN.exec(header)?.groups?.['token'] ?? undefined);

/** Comparação em tempo constante. `===` vazaria o token byte a byte pelo tempo de resposta. */
export const tokenMatches = (given: string, expected: string): boolean =>
  timingSafeEqual(digest(given), digest(expected));

export const isAuthorized = (header: string | undefined, expected: string): boolean => {
  const given = extractBearerToken(header);
  return given !== undefined && tokenMatches(given, expected);
};
