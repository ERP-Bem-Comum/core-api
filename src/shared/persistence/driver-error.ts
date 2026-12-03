/** Campos que o mysql2 anexa ao erro. */
export type DriverErrorInfo = Readonly<{
  errno: number;
  code?: string;
  sqlState?: string;
  sqlMessage?: string;
}>;

/** `ER_LOCK_DEADLOCK` — transação escolhida como vítima e revertida pelo InnoDB. */
export const MYSQL_ERRNO_DEADLOCK = 1213;

/** `ER_LOCK_WAIT_TIMEOUT` — esperou `innodb_lock_wait_timeout` por um lock alheio. */
export const MYSQL_ERRNO_LOCK_WAIT_TIMEOUT = 1205;

/** `ER_DUP_ENTRY` — violação de UNIQUE ou PK. */
export const MYSQL_ERRNO_DUP_ENTRY = 1062;

const MAX_CAUSE_DEPTH = 16;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const readString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** Percorre a cadeia de `cause` e devolve os campos do driver do primeiro elo que os carregue. */
export const readDriverError = (cause: unknown): DriverErrorInfo | null => {
  const seen = new WeakSet<object>();
  let current: unknown = cause;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (!isRecord(current)) return null;
    if (seen.has(current)) return null;
    seen.add(current);

    const errno = current['errno'];
    if (typeof errno === 'number') {
      const code = readString(current['code']);
      const sqlState = readString(current['sqlState']);
      const sqlMessage = readString(current['sqlMessage']);
      return {
        errno,
        ...(code !== undefined ? { code } : {}),
        ...(sqlState !== undefined ? { sqlState } : {}),
        ...(sqlMessage !== undefined ? { sqlMessage } : {}),
      };
    }

    current = current['cause'];
  }

  return null;
};

/** Verdadeiro só para `ER_LOCK_DEADLOCK` (1213) — a única falha aqui que repetir resolve. */
export const isDeadlock = (cause: unknown): boolean =>
  readDriverError(cause)?.errno === MYSQL_ERRNO_DEADLOCK;

/** Verdadeiro só para `ER_LOCK_WAIT_TIMEOUT` (1205) — repetir NÃO resolve. */
export const isLockWaitTimeout = (cause: unknown): boolean =>
  readDriverError(cause)?.errno === MYSQL_ERRNO_LOCK_WAIT_TIMEOUT;

/**
 * Verdadeiro só para `ER_DUP_ENTRY` (1062) — conflito de chave, a distinguir de indisponibilidade.
 */
export const isDuplicateEntry = (cause: unknown): boolean =>
  readDriverError(cause)?.errno === MYSQL_ERRNO_DUP_ENTRY;

/** Linha de log que SOMA o diagnóstico do driver à mensagem original, em vez de substituí-la. */
export const describeDriverError = (cause: unknown): string => {
  const base = String(cause);
  const info = readDriverError(cause);
  if (info === null) return base;

  const parts = [`errno=${String(info.errno)}`];
  if (info.code !== undefined) parts.push(`code=${info.code}`);
  if (info.sqlState !== undefined) parts.push(`sqlState=${info.sqlState}`);

  return `${base} [${parts.join(' ')}]`;
};
