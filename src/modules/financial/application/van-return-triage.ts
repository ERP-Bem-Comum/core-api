import type { VanReceptionProvenance, VanStatus } from './ports/van-status-reader.ts';

/** Erro interno em EN kebab-case, como manda a tabela de idioma do CLAUDE.md. */
export type ReturnQuarantineReason = 'missing-provenance' | 'hash-mismatch' | 'origin-not-logged';

/** Um objeto do prefixo de retorno, com o hash já calculado pelo adapter. */
export type ReturnObject = Readonly<{ key: string; sha256: string }>;

export type ProcessableReturn = Readonly<{
  key: string;
  provenance: VanReceptionProvenance;
}>;

export type QuarantinedReturn = Readonly<{
  key: string;
  reason: ReturnQuarantineReason;
  /** O hash que o ENVELOPE declarava — presente só em `hash-mismatch`. */
  expectedSha256?: string;
}>;

export type VanReturnTriage = Readonly<{
  /** Tem proveniência, integridade conferida e origem aceitável. */
  processable: readonly ProcessableReturn[];
  /** Nem processado, nem descartado em silêncio — com motivo nomeado (CA2). */
  quarantined: readonly QuarantinedReturn[];
  /** CA3 — envelope que reivindica um objeto que não está lá. */
  missingObjects: readonly string[];
  /**
   * Processados, porém com aviso: o agente NÃO conseguiu ler o log daquele ciclo, então não sabe
   * dizer se o arquivo estava lá.
   */
  unlogged: readonly string[];
}>;

/** A POLÍTICA que decide entre quarentena e processamento quando não há correlação. */
const unloggedCyclePolicy = (p: VanReceptionProvenance): 'process' | 'quarantine' | 'alert' => {
  if (p.correlated) return 'process';
  return p.cycleLogRead ? 'quarantine' : 'alert';
};

/** Índice das recepções POR CHAVE, nunca por nome. */
const byKey = (receptions: readonly VanStatus[]): ReadonlyMap<string, VanReceptionProvenance> => {
  const out = new Map<string, VanReceptionProvenance>();
  for (const status of receptions) {
    if (status.kind !== 'reception') continue;
    const p = status.reception;
    if (p !== undefined) out.set(p.key, p);
  }
  return out;
};

export const triageVanReturns = (
  objects: readonly ReturnObject[],
  receptions: readonly VanStatus[],
): VanReturnTriage => {
  const provenance = byKey(receptions);

  const processable: ProcessableReturn[] = [];
  const quarantined: QuarantinedReturn[] = [];
  const unlogged: string[] = [];
  const seen = new Set<string>();

  for (const object of objects) {
    seen.add(object.key);
    const p = provenance.get(object.key);

    if (p === undefined) {
      quarantined.push({ key: object.key, reason: 'missing-provenance' });
      continue;
    }

    if (p.sha256 !== object.sha256) {
      quarantined.push({ key: object.key, reason: 'hash-mismatch', expectedSha256: p.sha256 });
      continue;
    }

    const decision = unloggedCyclePolicy(p);
    if (decision === 'quarantine') {
      quarantined.push({ key: object.key, reason: 'origin-not-logged' });
      continue;
    }
    if (decision === 'alert') unlogged.push(object.key);
    processable.push({ key: object.key, provenance: p });
  }

  const missingObjects = [...provenance.keys()].filter((k) => !seen.has(k)).sort();

  return { processable, quarantined, missingObjects, unlogged };
};
