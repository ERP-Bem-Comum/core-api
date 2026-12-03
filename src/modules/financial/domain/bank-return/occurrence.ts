import { immutable } from '../../../../shared/primitives/immutable.ts';

/** Duas posições por ocorrência (p. */
const OCCURRENCE_WIDTH = 2;

/** Dez posições no campo ⇒ no máximo cinco ocorrências. */
export const MAX_OCCURRENCES = 5;

/** O desfecho que o conjunto de ocorrências declara. */
export type ReturnOutcome = 'settled' | 'rejected' | 'cancelled' | 'unknown';

const SETTLED: ReadonlySet<string> = new Set(['00', '03']);
const NOT_SETTLED: ReadonlySet<string> = new Set(['01']);
const CANCELLED: ReadonlySet<string> = new Set(['02']);

/** Famílias de REJEIÇÃO, pela primeira letra — o escopo do que o banco recusou. */
const REJECTION_FAMILY = /^[ABCH][A-Z]$/;

/** Fatia o campo de 10 posições nas ocorrências que ele carrega. */
export const splitOccurrences = (raw: string): readonly string[] => {
  const out: string[] = [];
  for (let i = 0; i + OCCURRENCE_WIDTH <= raw.length; i += OCCURRENCE_WIDTH) {
    const code = raw.slice(i, i + OCCURRENCE_WIDTH).trim();
    if (code !== '') out.push(code.toUpperCase());
  }
  return immutable(out.slice(0, MAX_OCCURRENCES));
};

/** O desfecho de UM código. */
export const classifyOccurrence = (code: string): ReturnOutcome => {
  const normalized = code.trim().toUpperCase();
  if (SETTLED.has(normalized)) return 'settled';
  if (CANCELLED.has(normalized)) return 'cancelled';
  if (NOT_SETTLED.has(normalized) || REJECTION_FAMILY.test(normalized)) return 'rejected';
  return 'unknown';
};

/** O desfecho do CONJUNTO, por precedência — e a ordem foi escolhida pelo custo do erro. */
export const classifyOccurrences = (codes: readonly string[]): ReturnOutcome => {
  if (codes.length === 0) return 'unknown';

  const outcomes = codes.map(classifyOccurrence);
  if (outcomes.includes('unknown')) return 'unknown';
  if (outcomes.includes('rejected')) return 'rejected';
  if (outcomes.includes('cancelled')) return 'cancelled';
  return 'settled';
};
