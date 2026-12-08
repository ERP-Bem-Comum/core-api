const DUP_ENTRY_ERRNO = 1062;

const DUP_KEY_RE = / for key '([^']+)'$/;

const PRIMARY_KEY_NAME = 'PRIMARY';

/**
 * Nome do índice violado, como o servidor o informou, quando o erro do mysql2 é `errno` 1062.
 *
 * @param cause - o erro capturado na borda, com ou sem o invólucro do Drizzle.
 * @returns o nome do índice, ou `null` quando a falha não é uma entrada duplicada.
 * @see tests/modules/contracts/adapters/persistence/repos/sequential-number-dup-classifier.test.ts
 */
export const duplicateKeyOf = (cause: unknown): string | null => {
  const candidates: unknown[] = [cause];
  if (cause instanceof Error && cause.cause !== undefined) candidates.push(cause.cause);
  for (const candidate of candidates) {
    if (typeof candidate !== 'object' || candidate === null) continue;
    const obj = candidate as Record<string, unknown>;
    const sqlMessage = obj['sqlMessage'];
    if (obj['errno'] !== DUP_ENTRY_ERRNO || typeof sqlMessage !== 'string') continue;
    const key = DUP_KEY_RE.exec(sqlMessage)?.[1];
    if (key !== undefined) return key;
  }
  return null;
};

/**
 * Verdadeiro quando a violação é da chave primária da tabela informada.
 *
 * @param cause - o erro capturado na borda.
 * @param table - o nome da tabela dona da chave primária.
 * @returns se o `INSERT` colidiu com uma linha de mesmo id nessa tabela.
 * @see tests/modules/contracts/adapters/persistence/repos/sequential-number-dup-classifier.test.ts
 */
export const isPrimaryKeyDup = (cause: unknown, table: string): boolean => {
  return duplicateKeyOf(cause) === `${table}.${PRIMARY_KEY_NAME}`;
};

/**
 * Linhas que o `WHERE` de um `UPDATE` casou, alteradas ou não.
 *
 * @param result - o que o driver devolveu para o `UPDATE`.
 * @returns o `affectedRows` do cabeçalho do resultado.
 * @see tests/modules/contracts/adapters/persistence/drizzle-mysql.test.ts
 */
export const matchedRowsOf = (result: unknown): number =>
  (result as [{ affectedRows: number }])[0].affectedRows;
