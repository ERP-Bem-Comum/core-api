import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { immutable } from '../../../../shared/primitives/immutable.ts';
import { classifyOccurrences, splitOccurrences } from '../../domain/bank-return/occurrence.ts';
import type {
  ParsedReturnFile,
  ReturnFileError,
  ReturnPayment,
  VanReturnReader,
} from '../../application/ports/van-return-reader.ts';
import {
  RECORD_LENGTH,
  at,
  batchNumber,
  recordType,
  segment,
  toRecords,
} from './positional-read.ts';

const SEU_NUMERO = [74, 93] as const;
const NOSSO_NUMERO = [135, 154] as const;
const DATA_REAL = [155, 162] as const;
const VALOR_REAL = [163, 177] as const;
const OCORRENCIAS = [231, 240] as const;

const RECORD_FILE_HEADER = '0';
const RECORD_BATCH_HEADER = '1';
const RECORD_DETAIL = '3';
const RECORD_BATCH_TRAILER = '5';
const RECORD_FILE_TRAILER = '9';

const SEGMENT_A = 'A';

export type { ParsedReturnFile, ReturnFileError, ReturnPayment };

/** `DDMMAAAA` → `AAAA-MM-DD`. Zerada ou não-numérica vira `null` — data inventada é pior que ausente. */
const readDate = (raw: string): string | null => {
  const digits = raw.trim();
  if (digits.length !== 8 || !/^\d{8}$/.test(digits) || digits === '00000000') return null;
  return `${digits.slice(4, 8)}-${digits.slice(2, 4)}-${digits.slice(0, 2)}`;
};

/**
 * Campo `Num` com 2 decimais → centavos.
 *
 * O valor JÁ ESTÁ em centavos quando lido como inteiro: as duas últimas posições são os decimais, e
 * o layout não traz separador. Dividir por 100 aqui reintroduziria ponto flutuante num valor
 * monetário, que é o que o `Money` do kernel existe para impedir.
 */
const readCents = (raw: string): number => {
  const digits = raw.trim();
  return /^\d+$/.test(digits) ? Number(digits) : 0;
};

const readPayment = (line: string, lineNumber: number): ReturnPayment => {
  const occurrences = splitOccurrences(at(line, ...OCORRENCIAS));

  return immutable({
    line: lineNumber,
    batch: batchNumber(line),
    yourNumber: at(line, ...SEU_NUMERO).trim(),
    bankNumber: at(line, ...NOSSO_NUMERO).trim(),
    settledAt: readDate(at(line, ...DATA_REAL)),
    settledValueCents: readCents(at(line, ...VALOR_REAL)),
    occurrences,
    outcome: classifyOccurrences(occurrences),
  });
};

/**
 * Lê um arquivo de retorno inteiro.
 *
 * Tolerante por desenho — ver o cabeçalho. O `Result` de erro cobre só o que torna a leitura sem
 * sentido: arquivo vazio, ou sem um único registro legível.
 */
export const parseReturnFile = (content: string): Result<ParsedReturnFile, ReturnFileError> => {
  if (content.trim() === '') return err('return-file-empty');

  const records = toRecords(content);
  if (records.length === 0) return err('return-file-empty');

  const payments: ReturnPayment[] = [];
  const unreadable: number[] = [];
  const batchOccurrences = new Map<string, readonly string[]>();
  let fileOccurrences: readonly string[] = [];
  let skipped = 0;
  let legible = 0;

  for (const [index, line] of records.entries()) {
    const lineNumber = index + 1;

    if (line.length < RECORD_LENGTH) {
      unreadable.push(lineNumber);
      continue;
    }

    legible += 1;
    const type = recordType(line);

    if (type === RECORD_FILE_HEADER || type === RECORD_FILE_TRAILER) {
      const codes = splitOccurrences(at(line, ...OCORRENCIAS));
      if (codes.length > 0) fileOccurrences = immutable([...fileOccurrences, ...codes]);
      continue;
    }

    if (type === RECORD_BATCH_HEADER || type === RECORD_BATCH_TRAILER) {
      const codes = splitOccurrences(at(line, ...OCORRENCIAS));
      if (codes.length > 0) {
        const batch = batchNumber(line);
        batchOccurrences.set(batch, immutable([...(batchOccurrences.get(batch) ?? []), ...codes]));
      }
      continue;
    }

    if (type === RECORD_DETAIL && segment(line) === SEGMENT_A) {
      payments.push(readPayment(line, lineNumber));
      continue;
    }

    skipped += 1;
  }

  if (legible === 0) return err('return-file-no-records');

  return ok(
    immutable({
      payments: immutable(payments),
      fileOccurrences,
      batchOccurrences,
      unreadable: immutable(unreadable),
      skipped,
    }),
  );
};

export const createReturnFileReader = (): VanReturnReader => ({ parse: parseReturnFile });
