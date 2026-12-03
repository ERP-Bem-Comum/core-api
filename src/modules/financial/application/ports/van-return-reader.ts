import type { Result } from '../../../../shared/primitives/result.ts';
import type { ReturnOutcome } from '../../domain/bank-return/occurrence.ts';

/** Um pagamento como o retorno o descreve. */
export type ReturnPayment = Readonly<{
  /** 1-indexed, como o operador conta linha ao abrir o arquivo. */
  line: number;
  /** Lote a que pertence — o mesmo `0001`/`0002` que o emissor escreveu. */
  batch: string;
  /** G064. */
  yourNumber: string;
  /** G043 — a referência que o BANCO atribuiu. */
  bankNumber: string;
  /** P003 como `AAAA-MM-DD`. */
  settledAt: string | null;
  /** P004 em centavos. */
  settledValueCents: number;
  /** G059, na ordem em que o banco listou. */
  occurrences: readonly string[];
  /** O desfecho que as ocorrências declaram — ver `domain/bank-return/occurrence.ts`. */
  outcome: ReturnOutcome;
}>;

export type ParsedReturnFile = Readonly<{
  payments: readonly ReturnPayment[];
  /** Ocorrências de escopo ARQUIVO (header/trailer de arquivo) — `HI` e companhia. */
  fileOccurrences: readonly string[];
  /** Ocorrências de escopo LOTE, por número de lote — `HA` e companhia. */
  batchOccurrences: ReadonlyMap<string, readonly string[]>;
  /** Linhas que não são registro legível de 240 posições. */
  unreadable: readonly number[];
  /** Registros válidos de segmento que esta fatia não interpreta (B, C, J, O, Z, 5…). */
  skipped: number;
}>;

export type ReturnFileError = 'return-file-empty' | 'return-file-no-records';

export type VanReturnReader = Readonly<{
  parse: (content: string) => Result<ParsedReturnFile, ReturnFileError>;
}>;
