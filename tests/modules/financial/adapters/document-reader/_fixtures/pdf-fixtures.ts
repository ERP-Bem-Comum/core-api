import {
  buildNativePdf,
  buildIdentityHPdf,
  buildEncryptedPdf,
  buildObjStmPdf,
  buildBombPdf,
  buildImageOnlyPdf,
  buildRawContentPdf,
  buildMultiStreamPdf,
  buildQuadraticScanBytes,
  buildHostileToUnicodePdf,
  buildShortLengthFlatePdf,
  buildTruncatedDeflatePdf,
  buildMultiFontIdentityHPdf,
  buildCollidingCMapPdf,
} from './pdf-builder.ts';

type RetentionExpect = Readonly<{
  type: string;
  baseCents: number;
  rateBps: number;
  valueCents: number;
}>;
export type NativeExpect = Readonly<{
  type: 'NFS-e' | 'RPA' | 'Boleto' | 'DANFE';
  documentNumber?: string;
  competence?: Readonly<{ year: number; month: number }>;
  legalName?: string;
  taxId?: string;
  grossValueCents?: number;
  retentions?: readonly RetentionExpect[];
}>;

export const NFSE_NATIVE = {
  bytes: (): Uint8Array =>
    buildNativePdf([
      'PREFEITURA - NOTA FISCAL DE SERVICOS ELETRONICA NFS-e',
      'Numero da Nota: 0000000001234',
      'Competencia: 04/2026',
      'Prestador: PRESTADOR SINTETICO LTDA',
      'CNPJ: 98765432000155',
      'Valor Total dos Servicos: R$ 1.000,00',
      'ISS (5,00%) Retido: R$ 50,00',
    ]),
  expected: {
    type: 'NFS-e',
    documentNumber: '0000000001234',
    competence: { year: 2026, month: 4 },
    legalName: 'PRESTADOR SINTETICO LTDA',
    taxId: '98765432000155',
    grossValueCents: 100000,
    retentions: [{ type: 'ISS', baseCents: 100000, rateBps: 500, valueCents: 5000 }],
  } satisfies NativeExpect,
} as const;

export const RPA_NATIVE = {
  bytes: (): Uint8Array =>
    buildNativePdf([
      'RECIBO DE PAGAMENTO A AUTONOMO - RPA',
      'Numero: 000123',
      'Prestador: JOAO PRESTADOR AUTONOMO',
      'CPF: 12345678901',
      'Valor Bruto: R$ 1.000,00',
      'INSS (11,00%): R$ 110,00',
      'IRRF (7,50%): R$ 75,00',
      'ISS (5,00%): R$ 50,00',
      'Valor Liquido: R$ 765,00',
    ]),
  expected: {
    type: 'RPA',
    documentNumber: '000123',
    legalName: 'JOAO PRESTADOR AUTONOMO',
    taxId: '12345678901',
    grossValueCents: 100000,
    retentions: [
      { type: 'INSS', baseCents: 100000, rateBps: 1100, valueCents: 11000 },
      { type: 'IRRF', baseCents: 100000, rateBps: 750, valueCents: 7500 },
      { type: 'ISS', baseCents: 100000, rateBps: 500, valueCents: 5000 },
    ],
  } satisfies NativeExpect,
  netValueCents: 76500,
} as const;

export const BOLETO_IDENTITY_H = {
  bytes: (): Uint8Array =>
    buildIdentityHPdf([
      'BOLETO BANCARIO DE COBRANCA',
      'Vencimento: 15/05/2024',
      'Valor do Documento: R$ 1.234,56',
    ]),
  expected: {
    type: 'Boleto',
    grossValueCents: 123456,
  } satisfies NativeExpect,
} as const;

export const ENCRYPTED_PDF = { bytes: (): Uint8Array => buildEncryptedPdf() } as const;
export const OBJSTM_PDF = { bytes: (): Uint8Array => buildObjStmPdf() } as const;

export const BOMB_PDF = { bytes: (): Uint8Array => buildBombPdf(12 * 1024 * 1024) } as const;

export const IMAGE_ONLY_PDF = { bytes: (): Uint8Array => buildImageOnlyPdf() } as const;

export const EMPTY_PDF = { bytes: (): Uint8Array => new Uint8Array([]) } as const;
export const GARBAGE = {
  bytes: (): Uint8Array => new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]),
} as const;

export const REDOS_UNBALANCED = {
  bytes: (): Uint8Array => buildRawContentPdf(`BT (${'('.repeat(150000)} Tj ET`),
} as const;

export const QUADRATIC_SCAN = { bytes: (): Uint8Array => buildQuadraticScanBytes(40000) } as const;

export const MULTI_STREAM_BOMB = {
  bytes: (): Uint8Array => buildMultiStreamPdf(3, 6 * 1024 * 1024),
} as const;

export const OVERSIZE_INPUT = {
  bytes: (): Uint8Array => new Uint8Array(8 * 1024 * 1024 + 1),
} as const;

export const HOSTILE_TOUNICODE = {
  bytes: (): Uint8Array => buildHostileToUnicodePdf('FFFFFF'),
} as const;

export const SHORT_LENGTH_FLATE = {
  bytes: (): Uint8Array =>
    buildShortLengthFlatePdf(
      [
        'PREFEITURA - NOTA FISCAL DE SERVICOS ELETRONICA NFS-e',
        'Numero da Nota: 0000000462171',
        'Valor Total dos Servicos: R$ 1.500,00',
      ],
      4,
    ),
  expected: { type: 'NFS-e', documentNumber: '0000000462171', grossValueCents: 150000 },
} as const;

export const ZERO_LENGTH_FLATE = {
  bytes: (): Uint8Array =>
    buildShortLengthFlatePdf(
      [
        'PREFEITURA - NOTA FISCAL DE SERVICOS ELETRONICA NFS-e',
        'Numero da Nota: 0000000999999',
        'Valor Total dos Servicos: R$ 2.000,00',
      ],
      100000,
    ),
  expected: { type: 'NFS-e', documentNumber: '0000000999999', grossValueCents: 200000 },
} as const;

export const TRUNCATED_DEFLATE = {
  bytes: (): Uint8Array =>
    buildTruncatedDeflatePdf(
      [
        'PREFEITURA - NOTA FISCAL DE SERVICOS ELETRONICA NFS-e',
        'Numero da Nota: 0000000777777',
        'Valor Total dos Servicos: R$ 3.000,00',
      ],
      4,
    ),
  expected: { type: 'NFS-e', grossValueCents: 300000 },
} as const;

export const FRAGMENTED_HYPHEN = {
  bytes: (): Uint8Array =>
    buildRawContentPdf(
      'BT /F1 12 Tf 100 700 Td (Documento Auxiliar NFS-) Tj 25 0 Td (e Servico) Tj ' +
        '0 -18 Td (Numero da Nota: 0000000888888) Tj 0 -18 Td (Valor Total: R$ 700,00) Tj ET',
    ),
  expected: { type: 'NFS-e', documentNumber: '0000000888888', grossValueCents: 70000 },
} as const;

export const MULTI_FONT_TYPE0 = {
  bytes: (): Uint8Array =>
    buildMultiFontIdentityHPdf(['NOTA FISCAL DE'], ['SERVICOS NFS-e', 'Valor Total: R$ 400,00']),
  expected: { type: 'NFS-e', grossValueCents: 40000 },
} as const;

export const COLLIDING_CMAP = { bytes: (): Uint8Array => buildCollidingCMapPdf() } as const;

export const TJ_ARRAY_NFSE = {
  bytes: (): Uint8Array =>
    buildRawContentPdf(
      'BT /F1 12 Tf 72 760 Td [(NOTA FISCAL DE SERVICOS ELETRONICA)] TJ ' +
        '0 -18 Td [(Numero da Nota: )-3(9998887776)] TJ ' +
        '0 -18 Td [(Valor Total: R$ )-2(500,00)] TJ ET',
    ),
  expected: { type: 'NFS-e', documentNumber: '9998887776', grossValueCents: 50000 },
} as const;

export const FRAGMENTED_KEYWORD = {
  bytes: (): Uint8Array =>
    buildRawContentPdf(
      'BT /F1 12 Tf 72 760 Td (NOTA FISCAL DE SERVICOS) Tj ' +
        '0 -18 Td (Valor Tot) Tj (al: R$ 700,00) Tj ET',
    ),
  expected: { type: 'NFS-e', grossValueCents: 70000 },
} as const;

export const DANFE_NATIVE = {
  bytes: (): Uint8Array =>
    buildNativePdf([
      'DANFE - Documento Auxiliar da Nota Fiscal Eletronica',
      'Numero: 000000123',
      'Valor Total: R$ 250,00',
    ]),
  expected: { type: 'DANFE', documentNumber: '000000123', grossValueCents: 25000 },
} as const;

export const PENDING_AMPLIFY = {
  bytes: (): Uint8Array => buildRawContentPdf(`BT /F1 12 Tf 72 760 Td ${'() '.repeat(300000)} ET`),
} as const;
