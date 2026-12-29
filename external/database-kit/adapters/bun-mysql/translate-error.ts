import type { DatabaseError } from '../../core/database-error.ts';

const readable = (
  cause: unknown,
): Readonly<{ errno: number | null; code: string | null; message: string }> => {
  const fields: Readonly<Record<string, unknown>> =
    typeof cause === 'object' && cause !== null
      ? { ...cause, message: 'message' in cause ? cause.message : '' }
      : { message: String(cause) };
  const { errno, code, message } = fields;
  return {
    errno: typeof errno === 'number' ? errno : null,
    code: typeof code === 'string' ? code : null,
    message: String(message),
  };
};

/** Sem vaga (1040, 1203, 1226) ou servidor desligando (1053). */
const UNAVAILABLE: ReadonlySet<unknown> = new Set([
  1040,
  1053,
  1203,
  1226,
  'ERR_MYSQL_CONNECTION_REFUSED',
  'ERR_MYSQL_CONNECTION_FAILED',
  'ERR_MYSQL_CONNECTION_TIMEOUT',
]);

const match = (text: string, pattern: RegExp): string => pattern.exec(text)?.[1] ?? 'unknown';

/** Traduz o erro do Bun para o vocabulário do kit, trocando todo valor entre aspas por `***`. */
export const translateError = (cause: unknown): DatabaseError => {
  const { errno, code, message } = readable(cause);
  switch (errno ?? 0) {
    case 1062:
      return { tag: 'duplicate-key', key: match(message, /for key '([^']+)'$/) };
    case 1451:
    case 1452:
      return { tag: 'foreign-key', constraint: match(message, /CONSTRAINT `([^`]+)`/) };
    case 3819:
      return { tag: 'check', constraint: match(message, /constraint '([^']+)'/) };
    case 1213:
      return { tag: 'deadlock' };
    case 1205:
      return { tag: 'lock-timeout' };
    default:
      if (code === 'ERR_MYSQL_CONNECTION_CLOSED') return { tag: 'connection-lost' };
      if (UNAVAILABLE.has(errno) || UNAVAILABLE.has(code))
        return { tag: 'unavailable', code: String(errno ?? code ?? 'unknown') };
      return {
        tag: 'unexpected',
        code: String(errno ?? code ?? 'unknown'),
        detail: message.replace(/'(?:[^'\\]|\\.|'')*'/g, "'***'"),
      };
  }
};
