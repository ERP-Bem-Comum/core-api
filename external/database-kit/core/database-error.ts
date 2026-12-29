/** Falha de banco já traduzida: nenhuma variante carrega o valor que o usuário enviou. */
export type DatabaseError =
  | Readonly<{ tag: 'duplicate-key'; key: string }>
  | Readonly<{ tag: 'foreign-key'; constraint: string }>
  | Readonly<{ tag: 'check'; constraint: string }>
  | Readonly<{ tag: 'deadlock' }>
  | Readonly<{ tag: 'lock-timeout' }>
  | Readonly<{ tag: 'connection-lost' }>
  | Readonly<{ tag: 'unavailable'; code: string }>
  | Readonly<{ tag: 'commit-unknown' }>
  | Readonly<{ tag: 'invalid-query'; reason: string }>
  | Readonly<{ tag: 'invalid-row'; column: string; reason: string }>
  | Readonly<{ tag: 'unexpected'; code: string; detail: string }>;

const DATABASE_DOWN: ReadonlySet<DatabaseError['tag']> = new Set([
  'connection-lost',
  'commit-unknown',
  'unavailable',
]);

/** A falha é do banco ou da rede, e não do que foi pedido. */
export const isDatabaseDown = (error: DatabaseError): boolean => DATABASE_DOWN.has(error.tag);

/** A transação inteira acabou no servidor; voltar a um savepoint não adianta. */
export const endsTransaction = (error: DatabaseError): boolean =>
  error.tag === 'deadlock' || isDatabaseDown(error);

/** Texto para log, sem valores enviados pelo usuário. */
export const describe = (error: DatabaseError): string => {
  switch (error.tag) {
    case 'duplicate-key':
      return `chave repetida em ${error.key}`;
    case 'foreign-key':
      return `chave estrangeira violada: ${error.constraint}`;
    case 'check':
      return `regra violada: ${error.constraint}`;
    case 'deadlock':
      return 'deadlock';
    case 'lock-timeout':
      return 'tempo esgotado esperando trava';
    case 'connection-lost':
      return 'conexão perdida';
    case 'unavailable':
      return `banco indisponível: ${error.code}`;
    case 'commit-unknown':
      return 'conexão perdida durante o commit: não se sabe se gravou';
    case 'invalid-query':
      return `consulta inválida: ${error.reason}`;
    case 'invalid-row':
      return `linha inválida na coluna ${error.column}: ${error.reason}`;
    case 'unexpected':
      return `erro ${error.code}: ${error.detail}`;
  }
};
