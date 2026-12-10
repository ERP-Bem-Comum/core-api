import { ok, err } from '../../../../shared/primitives/result.ts';
import type { Result } from '../../../../shared/primitives/result.ts';
import * as Money from '../../../../shared/kernel/money.ts';
import * as Competencia from '../../domain/document/competencia.ts';
import * as Retention from '../../domain/shared/retention.ts';
import type { DocumentType } from '../../domain/document/types.ts';
import type { DocumentReaderResult, SupplierIdentity } from '../../domain/document-reader/types.ts';
import type { DocumentReaderError } from '../../domain/document-reader/errors.ts';
import type {
  DocumentReaderPort,
  DocumentReaderInput,
} from '../../application/ports/document-reader.ts';
import type { XmlDocumentOpener, XmlElement } from './xml-document.ts';

export const MAX_BYTES = 8 * 1024 * 1024;

export type XmlDocumentReaderDeps = Readonly<{
  xmlDocuments: XmlDocumentOpener;
}>;

const decimalToCents = (raw: string | undefined): number | undefined => {
  if (raw === undefined) return undefined;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if (m?.[1] === undefined) return undefined;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
};

const toDate = (iso: string | undefined): Date | undefined => {
  if (iso === undefined) return undefined;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

const toMoney = (
  cents: number | undefined,
): Result<Money.Money | undefined, 'malformed-document'> => {
  if (cents === undefined) return ok(undefined);
  const m = Money.fromCents(cents);
  return m.ok ? ok(m.value) : err('malformed-document');
};

const buildSupplier = (emit: XmlElement | undefined): SupplierIdentity | undefined => {
  if (emit === undefined) return undefined;
  const legalName = emit.text('xNome');
  const taxId = emit.text('CNPJ') ?? emit.text('CPF');
  if (legalName === undefined || taxId === undefined) return undefined;
  return { legalName, taxId };
};

const buildCompetence = (dCompet: string | undefined): Competencia.Competencia | undefined => {
  if (dCompet === undefined) return undefined;
  const c = Competencia.fromString(dCompet.slice(0, 7));
  return c.ok ? c.value : undefined;
};

const sniffEncoding = (bytes: Uint8Array): string => {
  const head = new TextDecoder('iso-8859-1').decode(bytes.subarray(0, 256));
  const m = /encoding=["']([^"']+)["']/i.exec(head);
  return m?.[1]?.toLowerCase() ?? 'utf-8';
};

const decodeBytes = (bytes: Uint8Array): string => {
  try {
    return new TextDecoder(sniffEncoding(bytes)).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
};

const mapNfse = (infNFSe: XmlElement): Result<DocumentReaderResult, DocumentReaderError> => {
  const infDPS = infNFSe.child('DPS')?.child('infDPS');
  const emit = infNFSe.child('emit') ?? infDPS?.child('prest');
  const dpsValores = infDPS?.child('valores');
  const vServ = dpsValores?.child('vServPrest')?.text('vServ');

  const gross = toMoney(decimalToCents(vServ));
  if (!gross.ok) return gross;

  const retentions: Retention.Retention[] = [];
  const tribMun = dpsValores?.child('trib')?.child('tribMun');
  const tpRet = tribMun?.text('tpRetISSQN');
  if (tribMun !== undefined && (tpRet === '2' || tpRet === '3')) {
    const baseCents = decimalToCents(vServ);
    const rateBps = decimalToCents(tribMun.text('pAliq'));
    const valueCents = decimalToCents(tribMun.text('vISSQN'));
    if (baseCents !== undefined && rateBps !== undefined && valueCents !== undefined) {
      const r = Retention.create({ type: 'ISS', baseCents, rateBps, valueCents });
      if (!r.ok) return err('malformed-document');
      retentions.push(r.value);
    }
  }

  const documentNumber = infNFSe.text('nNFSe');
  const supplier = buildSupplier(emit);
  const competence = buildCompetence(infDPS?.text('dCompet'));
  const issueDate = toDate(infDPS?.text('dhEmi'));

  if (documentNumber === undefined && supplier === undefined && gross.value === undefined) {
    return err('malformed-document');
  }
  return ok({
    resolvedVia: 'xml',
    type: 'NFS-e' satisfies DocumentType,
    ...(documentNumber !== undefined ? { documentNumber } : {}),
    ...(competence !== undefined ? { competence } : {}),
    ...(issueDate !== undefined ? { issueDate } : {}),
    ...(supplier !== undefined ? { supplier } : {}),
    ...(gross.value !== undefined ? { grossValue: gross.value } : {}),
    ...(retentions.length > 0 ? { retentions } : {}),
  });
};

const mapNfe = (infNFe: XmlElement): Result<DocumentReaderResult, DocumentReaderError> => {
  const ide = infNFe.child('ide');
  const emit = infNFe.child('emit');
  const vNF = infNFe.child('total')?.child('ICMSTot')?.text('vNF');

  const gross = toMoney(decimalToCents(vNF));
  if (!gross.ok) return gross;

  const documentNumber = ide?.text('nNF');
  const supplier = buildSupplier(emit);
  const issueDate = toDate(ide?.text('dhEmi'));

  if (documentNumber === undefined && supplier === undefined && gross.value === undefined) {
    return err('malformed-document');
  }
  return ok({
    resolvedVia: 'xml',
    type: 'DANFE' satisfies DocumentType,
    ...(documentNumber !== undefined ? { documentNumber } : {}),
    ...(issueDate !== undefined ? { issueDate } : {}),
    ...(supplier !== undefined ? { supplier } : {}),
    ...(gross.value !== undefined ? { grossValue: gross.value } : {}),
  });
};

export const createXmlDocumentReader = (deps: XmlDocumentReaderDeps): DocumentReaderPort => ({
  read: async (input: DocumentReaderInput) => {
    if (input.bytes.length === 0) return err('empty-input');
    if (input.bytes.length > MAX_BYTES) return err('source-too-large');

    const xml = decodeBytes(input.bytes);
    if (/<!DOCTYPE/i.test(xml)) return err('malformed-document');

    const opened = deps.xmlDocuments.open(xml);
    if (!opened.ok) return err('malformed-document');
    const document = opened.value;

    const infNFSe = document.child('NFSe')?.child('infNFSe');
    if (infNFSe !== undefined) return mapNfse(infNFSe);

    const nfe = document.child('nfeProc')?.child('NFe') ?? document.child('NFe');
    const infNFe = nfe?.child('infNFe');
    if (infNFe !== undefined) return mapNfe(infNFe);

    return err('malformed-document');
  },
});
