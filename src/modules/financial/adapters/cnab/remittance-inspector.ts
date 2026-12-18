import { LINE_TERMINATOR } from './remittance-file.ts';
import { RECORD_LENGTH, at, detailSequence, recordType, segment } from './positional-read.ts';

export type RemittanceDefectCode =
  | 'empty-file'
  | 'line-length'
  | 'non-ascii-character'
  | 'lowercase-character'
  | 'unknown-record-type'
  | 'unknown-segment'
  | 'missing-file-header'
  | 'missing-file-trailer'
  | 'missing-batch-header'
  | 'missing-batch-trailer'
  | 'detail-outside-batch'
  | 'detail-sequence-gap'
  | 'segment-a-without-b'
  | 'segment-j-without-j52'
  | 'batch-record-count-mismatch'
  | 'file-record-count-mismatch'
  | 'file-batch-count-mismatch'
  | 'batch-total-mismatch';

export type RemittanceDefect = Readonly<{
  line: number;
  code: RemittanceDefectCode;
  detail: string;
}>;

const batchDeclaredCount = (line: string): number => Number(at(line, 18, 23));
const batchDeclaredTotal = (line: string): number => Number(at(line, 24, 41));
const fileDeclaredBatches = (line: string): number => Number(at(line, 18, 23));
const fileDeclaredRecords = (line: string): number => Number(at(line, 24, 29));

const BARCODE_RUN = /^\d{44}$/;
const isSegmentJ52 = (line: string): boolean =>
  segment(line) === 'J' &&
  at(line, 18, 19) === '52' &&
  !BARCODE_RUN.test(at(line, 18, 61)) &&
  !/^\d$/.test(at(line, 15, 15));

const paymentCentsOf = (line: string): number | null => {
  if (isSegmentJ52(line)) return 0;

  switch (segment(line)) {
    case 'A':
      return Number(at(line, 120, 134));
    case 'J':
      return Number(at(line, 153, 167));
    case 'B':
      return 0;
    default:
      return null;
  }
};

const NON_ASCII = /[^\x20-\x7E]/;
const LOWERCASE = /[a-z]/;

const PIX_KEY_INITIATIONS: ReadonlySet<string> = new Set(['01 ', '02 ', '03 ', '04 ']);
const PIX_KEY_FROM = 128;
const PIX_KEY_TO = 226;

const isSegmentBPixKey = (line: string): boolean =>
  recordType(line) === '3' && segment(line) === 'B' && PIX_KEY_INITIATIONS.has(at(line, 15, 17));

const withoutPixKey = (line: string): string =>
  isSegmentBPixKey(line)
    ? line.slice(0, PIX_KEY_FROM - 1) +
      ' '.repeat(PIX_KEY_TO - PIX_KEY_FROM + 1) +
      line.slice(PIX_KEY_TO)
    : line;

interface OpenBatch {
  headerLine: number;
  detailCount: number;
  sumCents: number;
  sequence: number;
}

export const inspectRemittanceFile = (content: string): readonly RemittanceDefect[] => {
  const defects: RemittanceDefect[] = [];
  const add = (line: number, code: RemittanceDefectCode, detail: string): void => {
    defects.push({ line, code, detail });
  };

  if (content.trim() === '') {
    add(0, 'empty-file', 'arquivo sem conteúdo');
    return defects;
  }

  const parts = content.split(LINE_TERMINATOR);
  const lines = parts.at(-1) === '' ? parts.slice(0, -1) : parts;

  lines.forEach((line, i) => {
    if (line.length !== RECORD_LENGTH) {
      add(
        i + 1,
        'line-length',
        `${String(line.length)} posições, esperado ${String(RECORD_LENGTH)}`,
      );
    }

    const nonAscii = line.search(NON_ASCII);
    if (nonAscii !== -1) {
      add(i + 1, 'non-ascii-character', `caractere não-ASCII na posição ${String(nonAscii + 1)}`);
    }

    const lower = withoutPixKey(line).search(LOWERCASE);
    if (lower !== -1) {
      add(i + 1, 'lowercase-character', `minúscula na posição ${String(lower + 1)}`);
    }
  });

  const first = lines[0] ?? '';
  const last = lines[lines.length - 1] ?? '';
  if (recordType(first) !== '0') add(1, 'missing-file-header', 'primeira linha não é tipo 0');
  if (recordType(last) !== '9') {
    add(lines.length, 'missing-file-trailer', 'última linha não é tipo 9');
  }

  let open: OpenBatch | null = null;
  let pendingSegmentA = -1;
  let pendingSegmentJ = -1;
  let batchCount = 0;

  const closePendingPairs = (): void => {
    if (pendingSegmentA !== -1) {
      add(pendingSegmentA + 1, 'segment-a-without-b', 'Segmento A sem o B correspondente');
      pendingSegmentA = -1;
    }
    if (pendingSegmentJ !== -1) {
      add(pendingSegmentJ + 1, 'segment-j-without-j52', 'Segmento J sem o J-52 correspondente');
      pendingSegmentJ = -1;
    }
  };

  for (const [i, line] of lines.entries()) {
    const type = recordType(line);

    switch (type) {
      case '1': {
        if (open !== null) {
          add(open.headerLine, 'missing-batch-trailer', 'lote aberto sem registro tipo 5');
          closePendingPairs();
        }
        batchCount += 1;
        open = { headerLine: i + 1, detailCount: 0, sumCents: 0, sequence: 0 };
        break;
      }

      case '3': {
        if (open === null) {
          add(i + 1, 'detail-outside-batch', 'registro de detalhe fora de um lote');
          break;
        }

        open.detailCount += 1;
        open.sequence += 1;
        if (detailSequence(line) !== open.sequence) {
          add(
            i + 1,
            'detail-sequence-gap',
            `sequencial ${String(detailSequence(line))}, esperado ${String(open.sequence)} neste lote`,
          );
        }

        const seg = segment(line);
        const cents = paymentCentsOf(line);
        if (cents === null) {
          add(i + 1, 'unknown-segment', `segmento '${seg}' não pertence ao layout emitido`);
          break;
        }
        open.sumCents += cents;

        if (isSegmentJ52(line)) {
          pendingSegmentJ = -1;
        } else if (seg === 'A') {
          if (pendingSegmentA !== -1) {
            add(pendingSegmentA + 1, 'segment-a-without-b', 'Segmento A seguido de outro A');
          }
          pendingSegmentA = i;
        } else if (seg === 'B') {
          pendingSegmentA = -1;
        } else if (seg === 'J') {
          if (pendingSegmentJ !== -1) {
            add(pendingSegmentJ + 1, 'segment-j-without-j52', 'Segmento J seguido de outro J');
          }
          pendingSegmentJ = i;
        }
        break;
      }

      case '5': {
        if (open === null) {
          add(i + 1, 'missing-batch-header', 'trailer de lote sem header correspondente');
          break;
        }
        closePendingPairs();

        const expected = open.detailCount + 2;
        if (batchDeclaredCount(line) !== expected) {
          add(
            i + 1,
            'batch-record-count-mismatch',
            `declara ${String(batchDeclaredCount(line))}, o lote tem ${String(expected)}`,
          );
        }
        if (batchDeclaredTotal(line) !== open.sumCents) {
          add(
            i + 1,
            'batch-total-mismatch',
            `declara ${String(batchDeclaredTotal(line))} centavos, o lote soma ${String(open.sumCents)}`,
          );
        }
        open = null;
        break;
      }

      case '0':
      case '9':
        break;

      default:
        add(i + 1, 'unknown-record-type', `tipo '${type}' não pertence ao layout`);
    }
  }

  if (open !== null) {
    add(open.headerLine, 'missing-batch-trailer', 'lote aberto sem registro tipo 5');
  }
  closePendingPairs();

  if (batchCount === 0) add(0, 'missing-batch-header', 'arquivo sem nenhum lote');

  if (recordType(last) === '9') {
    if (fileDeclaredRecords(last) !== lines.length) {
      add(
        lines.length,
        'file-record-count-mismatch',
        `declara ${String(fileDeclaredRecords(last))} registros, arquivo tem ${String(lines.length)} linhas`,
      );
    }
    if (fileDeclaredBatches(last) !== batchCount) {
      add(
        lines.length,
        'file-batch-count-mismatch',
        `declara ${String(fileDeclaredBatches(last))} lotes, arquivo tem ${String(batchCount)}`,
      );
    }
  }

  return defects;
};

export const isWellFormedRemittance = (content: string): boolean =>
  inspectRemittanceFile(content).length === 0;
