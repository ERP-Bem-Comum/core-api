export const formatSequentialNumber = (seq: number, year: number): string =>
  `${String(seq).padStart(4, '0')}/${String(year)}`;

const PARSE_RE = /^(\d{3,4})\/(\d{4})$/;

/** Separa um número sequencial `NNN/AAAA` ou `NNNN/AAAA` em `{ seq, year }`. */
export const parseSequentialNumber = (
  n: string,
): Readonly<{ seq: number; year: number }> | null => {
  const m = PARSE_RE.exec(n);
  if (m === null) return null;
  return { seq: Number(m[1]), year: Number(m[2]) };
};

/**
 * Forma canônica de um número INFORMADO na criação: `NNN/AAAA` vira `0NNN/AAAA`, para que
 * `050/2026` e `0050/2026` sejam o mesmo número diante do `UNIQUE(sequential_number)`, que compara
 * a string inteira.
 */
export const normalizeSequentialNumber = (n: string): string => {
  const parsed = parseSequentialNumber(n);
  return parsed === null ? n : formatSequentialNumber(parsed.seq, parsed.year);
};

/** As grafias com que um mesmo número pode estar gravado. */
export const sequentialNumberSpellings = (seq: number, year: number): readonly string[] =>
  seq <= 999
    ? [formatSequentialNumber(seq, year), `${String(seq).padStart(3, '0')}/${String(year)}`]
    : [formatSequentialNumber(seq, year)];

/** Primeira sequência livre do ano a partir de `start`. */
export const firstFreeSequence = (
  start: number,
  year: number,
  occupied: readonly string[],
): number => {
  const taken = new Set<number>();
  for (const n of occupied) {
    const parsed = parseSequentialNumber(n);
    if (parsed?.year === year) taken.add(parsed.seq);
  }
  let seq = start;
  while (taken.has(seq)) seq += 1;
  return seq;
};

/**
 * Deriva o ano da numeração a partir da vigência inicial: criação =
 * vigência inicial.
 */
export const deriveNumberYear = (originalPeriodStart: Date): number =>
  originalPeriodStart.getUTCFullYear();

export type SequentialNumberResolution =
  | Readonly<{ kind: 'preserve'; sequentialNumber: string }>
  | Readonly<{ kind: 'reassign' }>;

/**
 * Política de resolução de número: preserva a sequência `legacySeq`
 * registrada, trocando só o ano → `legacySeq/targetYear`.
 */
export const resolveSequentialNumber = (
  legacySeq: number,
  targetYear: number,
  isTaken: (candidate: string) => boolean,
): SequentialNumberResolution => {
  const preferred = formatSequentialNumber(legacySeq, targetYear);
  if (isTaken(preferred)) return { kind: 'reassign' };
  return { kind: 'preserve', sequentialNumber: preferred };
};
