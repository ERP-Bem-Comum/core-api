import { escapeCsvCell, BOM, LINE_TERMINATOR } from '#src/shared/utils/csv.ts';
import type {
  NiboExportRow,
  NiboTransactionType,
  NiboExporter,
} from '#src/modules/financial/application/ports/nibo-exporter.ts';

const SEP = ';';

const NIBO_HEADERS: readonly string[] = [
  'Tipo de transação',
  'Nome do contato',
  'Descrição',
  'Categoria',
  'Valor',
  'Vencimento',
  'Previsto para',
  'Competência',
  'Centro de custo',
  'Favorito',
  'Tipo de contato',
  'Referência',
  'Conta',
  'Data pag/rec/transferência',
  'Anotação',
];

export type { NiboExportRow, NiboTransactionType };

/** dd/MM/aaaa (UTC) — formato aceito pelo Nibo na importação CSV; `null` → célula vazia. */
const fmtDate = (d: Date | null): string => {
  if (d === null) return '';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${String(d.getUTCFullYear())}`;
};

/** Centavos → "-2000,00" (decimal vírgula, sinal preservado). */
const fmtValue = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',');

const toNiboLine = (r: NiboExportRow): string => {
  const t = (s: string): string => escapeCsvCell(s, SEP);
  return [
    t(r.transactionType),
    t(r.contactName),
    t(r.description),
    t(r.category),
    fmtValue(r.valueCents),
    fmtDate(r.dueDate),
    fmtDate(r.forecastDate),
    fmtDate(r.competencia),
    t(r.costCenter),
    t(r.favorite),
    t(r.contactType),
    t(r.reference),
    t(r.account),
    fmtDate(r.paymentDate),
    t(r.annotation),
  ].join(SEP);
};

export const toNiboCsv = (rows: readonly NiboExportRow[]): string => {
  const lines = [NIBO_HEADERS.join(SEP), ...rows.map(toNiboLine)];
  return BOM + lines.join(LINE_TERMINATOR) + LINE_TERMINATOR;
};

export const niboExporter: NiboExporter = { export: toNiboCsv };
