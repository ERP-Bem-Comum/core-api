import { ok, err } from '../../../../shared/primitives/result.ts';
import type { Result } from '../../../../shared/primitives/result.ts';
import * as Money from '../../../../shared/kernel/money.ts';
import * as Cnpj from '../../../../shared/kernel/cnpj.ts';
import * as Competencia from '../../domain/document/competencia.ts';
import * as Retention from '../../domain/shared/retention.ts';
import type { DocumentType } from '../../domain/document/types.ts';
import type { DocumentReaderResult, SupplierIdentity } from '../../domain/document-reader/types.ts';
import type { DocumentReaderError } from '../../domain/document-reader/errors.ts';
import type {
  DocumentReaderPort,
  DocumentReaderInput,
} from '../../application/ports/document-reader.ts';
import {
  detectStructure,
  inflateGuarded,
  extractStreams,
  isFlate,
  MAX_BYTES,
  MAX_TOTAL_INFLATE,
} from './pdf-lowlevel.ts';

const MAX_OPERAND = 4096;
const MAX_PENDING_OPERANDS = 2048;

/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */

const latin1 = (b: Uint8Array): string => Buffer.from(b).toString('latin1');

const decodeLiteral = (inner: string): string =>
  inner
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\([()\\])/g, '$1');

const decodeHex = (hex: string, toUnicode: ReadonlyMap<number, string>): string => {
  let out = '';
  for (let i = 0; i + 4 <= hex.length; i += 4) {
    out += toUnicode.get(Number.parseInt(hex.slice(i, i + 4), 16)) ?? '';
  }
  return out;
};

const parseToUnicode = (cmap: string): ReadonlyMap<number, string> => {
  const map = new Map<number, string>();
  const blocks = /beginbfchar([^]*?)endbfchar/g;
  for (let block = blocks.exec(cmap); block !== null; block = blocks.exec(cmap)) {
    const pair = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    const body = block[1] ?? '';
    for (let p = pair.exec(body); p !== null; p = pair.exec(body)) {
      if (p[1] === undefined || p[2] === undefined) continue;
      const cp = Number.parseInt(p[2], 16);
      if (cp > 0x10ffff) continue;
      map.set(Number.parseInt(p[1], 16), String.fromCodePoint(cp));
    }
  }
  return map;
};

const mergeToUnicode = (cmaps: readonly string[]): ReadonlyMap<number, string> => {
  const merged = new Map<number, string>();
  const ambiguous = new Set<number>();
  for (const cmap of cmaps)
    for (const [code, ch] of parseToUnicode(cmap)) {
      const prev = merged.get(code);
      if (prev === undefined) merged.set(code, ch);
      else if (prev !== ch) ambiguous.add(code);
    }
  for (const code of ambiguous) merged.delete(code);
  return merged;
};

interface Operand {
  readonly kind: 'lit' | 'hex';
  readonly value: string;
}
const extractText = (content: string, toUnicode: ReadonlyMap<number, string> | null): string => {
  const lines: string[] = [];
  let line = '';
  const pending: Operand[] = [];
  const n = content.length;

  const decode = (op: Operand): string =>
    op.kind === 'lit'
      ? decodeLiteral(op.value)
      : toUnicode !== null
        ? decodeHex(op.value, toUnicode)
        : '';
  const show = (): void => {
    for (const op of pending) line += decode(op);
    pending.length = 0;
  };
  const flushLine = (): void => {
    pending.length = 0;
    if (line !== '') {
      lines.push(line);
      line = '';
    }
  };

  let i = 0;
  let lastNum = 0;
  while (i < n) {
    const ch = content[i];
    if (ch === '(') {
      let j = i + 1;
      let depth = 1;
      let buf = '';
      while (j < n && depth > 0 && buf.length < MAX_OPERAND) {
        const c = content[j];
        if (c === undefined) break;
        if (c === '\\') {
          buf += content.slice(j, j + 2);
          j += 2;
          continue;
        }
        if (c === '(') depth += 1;
        else if (c === ')') {
          depth -= 1;
          if (depth === 0) {
            j += 1;
            break;
          }
        }
        buf += c;
        j += 1;
      }
      if (pending.length < MAX_PENDING_OPERANDS) pending.push({ kind: 'lit', value: buf });
      i = j;
    } else if (ch === '<' && content[i + 1] !== '<') {
      let j = i + 1;
      let buf = '';
      for (
        let c = content[j];
        j < n && c !== undefined && c !== '>' && buf.length < MAX_OPERAND;
        c = content[j]
      ) {
        buf += c;
        j += 1;
      }
      if (pending.length < MAX_PENDING_OPERANDS) pending.push({ kind: 'hex', value: buf });
      i = j + 1;
    } else if (ch === 'T' && (content[i + 1] === 'j' || content[i + 1] === 'J')) {
      show();
      i += 2;
    } else if (ch === 'T' && (content[i + 1] === 'd' || content[i + 1] === 'D')) {
      if (Math.abs(lastNum) < 0.01) {
        if (line !== '') line += ' ';
      } else {
        flushLine();
      }
      i += 2;
    } else if (ch === 'T' && (content[i + 1] === '*' || content[i + 1] === 'm')) {
      flushLine();
      i += 2;
    } else if ((ch === 'B' || ch === 'E') && content[i + 1] === 'T') {
      flushLine();
      i += 2;
    } else if (
      ch === '-' ||
      ch === '+' ||
      ch === '.' ||
      (ch !== undefined && ch >= '0' && ch <= '9')
    ) {
      let j = i;
      let buf = '';
      while (j < n) {
        const c = content[j];
        if (c === undefined || !(c === '-' || c === '+' || c === '.' || (c >= '0' && c <= '9')))
          break;
        buf += c;
        j += 1;
      }
      const v = Number.parseFloat(buf);
      if (!Number.isNaN(v)) lastNum = v;
      i = j > i ? j : i + 1;
    } else {
      i += 1;
    }
  }
  flushLine();
  return lines.join('\n');
};

const parseBrCents = (raw: string): number | undefined => {
  const m = /^(\d+)(?:,(\d{1,2}))?$/.exec(raw.trim().replace(/\./g, ''));
  if (m?.[1] === undefined) return undefined;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
};

const group1 = (text: string, re: RegExp): string | undefined => re.exec(text)?.[1];

const normalizeTaxId = (raw: string | undefined): string | undefined => {
  if (raw === undefined) return undefined;
  const cnpj = raw
    .replace(/[.\-/\s]/g, '')
    .toUpperCase()
    .slice(0, 14);
  if (Cnpj.isValidCnpj(cnpj)) return cnpj;
  const digits = (/^[\d.\-/\s]*/.exec(raw)?.[0] ?? '').replace(/\D/g, '');
  if (digits.length >= 14) return digits.slice(0, 14);
  if (digits.length >= 11) return digits.slice(0, 11);
  return undefined;
};

const TAX_ID_AT_START = /^([0-9A-Za-z][0-9A-Za-z.\-/\s]{9,24})/;

const firstTaxId = (text: string): string | undefined => {
  const label = /CNPJ\s*\/\s*CPF\s*\/\s*NIF\s*/gi;
  for (let m = label.exec(text); m !== null; m = label.exec(text)) {
    const id = normalizeTaxId(group1(text.slice(m.index + m[0].length), TAX_ID_AT_START));
    if (id !== undefined) return id;
  }
  return undefined;
};

const detectType = (text: string): DocumentType | undefined => {
  if (/NFS-e|NOTA FISCAL DE SERVI/i.test(text)) return 'NFS-e';
  if (/RECIBO DE PAGAMENTO A AUT|\bRPA\b/i.test(text)) return 'RPA';
  if (/BOLETO/i.test(text)) return 'Boleto';
  if (/DANFE|DANFCOM|DOCUMENTO AUXILIAR DA NOTA FISCAL|NOTA FISCAL ELETR|\bNFC?-?e\b/i.test(text))
    return 'DANFE';
  return undefined;
};

const parseCompetence = (text: string): Competencia.Competencia | undefined => {
  const m = /Compet[eê]ncia:\s*(\d{2})\/(\d{4})/i.exec(text);
  if (m?.[1] === undefined || m[2] === undefined) return undefined;
  const c = Competencia.fromString(`${m[2]}-${m[1]}`);
  return c.ok ? c.value : undefined;
};

const parseRetentions = (text: string, baseCents: number): readonly Retention.Retention[] => {
  const out: Retention.Retention[] = [];
  const re = /(ISS|INSS|IRRF)\s*\((\d+,\d+)%\)[^:\n]*:\s*R\$\s*([\d.,]+)/gi;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const type = m[1]?.toUpperCase();
    const rateBps = m[2] !== undefined ? parseBrCents(m[2]) : undefined;
    const valueCents = m[3] !== undefined ? parseBrCents(m[3]) : undefined;
    if (type === undefined || rateBps === undefined || valueCents === undefined) continue;
    const r = Retention.create({ type, baseCents, rateBps, valueCents });
    if (r.ok) out.push(r.value);
  }
  return out;
};

export const structureText = (
  text: string,
  resolvedVia: DocumentReaderResult['resolvedVia'],
): Result<DocumentReaderResult, DocumentReaderError> => {
  const normalized = text.replace(/\s+/g, ' ').replace(/-\s+/g, '-');
  const type = detectType(normalized);
  if (type === undefined) return err('malformed-document');

  const documentNumber = group1(text, /N[uú]mero[^:\n]*:\s*(\S+)/i);
  const emitStart = text.search(/EMITENTE\s+DA\s+NFS-?e|EMITENTE\s+DA\s+NOTA|EMITENTE\b/i);
  const emitTail = emitStart === -1 ? text : text.slice(emitStart);
  const tomadorAt = emitTail.search(/TOMADOR\s+D[OA]\s+SERVI[ÇC]O|TOMADOR\b/i);
  const emitBlock = tomadorAt === -1 ? emitTail : emitTail.slice(0, tomadorAt);

  const legalName =
    group1(text, /Prestador:\s*([^:\n]+)/i)?.trim() ??
    group1(emitBlock, /Nome\s*\/\s*Nome Empresarial\s+(.+?)\s+E-?mail/i)
      ?.replace(/^[\d.\-/]+\s+/, '')
      .trim();
  const taxId =
    normalizeTaxId(group1(text, /CNPJ:\s*([0-9A-Za-z.\-/\s]{11,25})/i)) ??
    normalizeTaxId(group1(text, /CPF:\s*([\d.\-/\s]{11,20})/i)) ??
    firstTaxId(emitBlock);
  const supplier: SupplierIdentity | undefined =
    taxId !== undefined ? { legalName: legalName ?? '', taxId } : undefined;
  const competence = parseCompetence(text);

  const grossRaw =
    group1(text, /Valor Total[^:\n]*:\s*R\$\s*([\d.,]+)/i) ??
    group1(text, /Valor Bruto:\s*R\$\s*([\d.,]+)/i) ??
    group1(text, /Valor do Documento:\s*R\$\s*([\d.,]+)/i) ??
    group1(text, /VALOR TOTAL DO SERVI[ÇC]O\s*=\s*R\$\s*([\d.,]+)/i) ??
    group1(text, /Valor a Pagar\s*R\$\s*([\d.,]+)/i);
  const grossCents = grossRaw !== undefined ? parseBrCents(grossRaw) : undefined;
  let grossValue: Money.Money | undefined = undefined;
  if (grossCents !== undefined) {
    const m = Money.fromCents(grossCents);
    if (!m.ok) return err('malformed-document');
    grossValue = m.value;
  }

  const retentions = grossCents !== undefined ? parseRetentions(text, grossCents) : [];

  const descRaw = group1(
    text,
    /Descri[çc][ãa]o\s+do\s+Servi[çc]o\s+(.+?)\s+TRIBUTA[ÇC][ÃA]O\s+MUNICIPAL/is,
  );
  const description =
    descRaw !== undefined ? descRaw.replace(/\s+/g, ' ').trim().slice(0, 500) : undefined;

  return ok({
    resolvedVia,
    type,
    ...(documentNumber !== undefined ? { documentNumber } : {}),
    ...(competence !== undefined ? { competence } : {}),
    ...(supplier !== undefined ? { supplier } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(grossValue !== undefined ? { grossValue } : {}),
    ...(retentions.length > 0 ? { retentions } : {}),
  });
};

const readNative = (bytes: Uint8Array): Result<DocumentReaderResult, DocumentReaderError> => {
  if (bytes.length > MAX_BYTES) return err('source-too-large');
  const structural = detectStructure(bytes);
  if (!structural.ok) return err(structural.error);

  const inflated: string[] = [];
  let totalInflated = 0;
  for (const s of extractStreams(bytes).filter(isFlate)) {
    const r = inflateGuarded(s.data);
    if (!r.ok) return err(r.error);
    totalInflated += r.value.length;
    if (totalInflated > MAX_TOTAL_INFLATE) return err('decompression-limit-exceeded');
    inflated.push(latin1(r.value));
  }

  const cmapStreams = inflated.filter((t) => t.includes('beginbfchar'));
  const toUnicode = cmapStreams.length > 0 ? mergeToUnicode(cmapStreams) : null;
  const text = inflated
    .filter((t) => !t.includes('beginbfchar'))
    .map((c) => extractText(c, toUnicode))
    .join('\n')
    .trim();

  if (text === '') return err('scanned-unsupported');
  return structureText(text, 'native-text');
};

export const createNativePdfDocumentReader = (): DocumentReaderPort => ({
  read: async (input: DocumentReaderInput) => {
    if (input.bytes.length === 0) return err('empty-input');
    return readNative(input.bytes);
  },
});
