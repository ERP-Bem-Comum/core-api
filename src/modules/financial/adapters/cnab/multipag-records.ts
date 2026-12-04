import { err, type Result } from '../../../../shared/primitives/result.ts';
import {
  blanks,
  cents,
  dateDDMMYYYY,
  digits,
  inscription,
  joinFields,
  num,
  text,
  timeHHMMSS,
} from './positional.ts';
import type { PositionalFieldError } from './positional.ts';
import type { CnabBatchProfile } from './batch-profile.ts';

export type ConvenioFieldError = 'convenio-field-empty' | 'convenio-field-overflow';

export type CnabRecordError = PositionalFieldError | ConvenioFieldError;

const FILE_LAYOUT_VERSION = '089';
const REMITTANCE_CODE = '1';
const BATCH_TRAILER_RESERVED_LOT = '9999';

const RECORDING_DENSITY = '01600';

const CONVENIO_CONTENT_WIDTH = 6;
const CONVENIO_PADDING_WIDTH = 14;

const convenioField = (convenio: string): Result<string, CnabRecordError> => {
  const raw = convenio.trim();
  if (raw === '') return err('convenio-field-empty');
  if (raw.length > CONVENIO_CONTENT_WIDTH) return err('convenio-field-overflow');

  return joinFields([text(raw, CONVENIO_CONTENT_WIDTH), blanks(CONVENIO_PADDING_WIDTH)]);
};

export type CedenteHeaderData = Readonly<{
  bankCode: string;
  documentType: '1' | '2';
  document: string;
  convenio: string;
  agency: string;
  agencyDigit: string;
  accountNumber: string;
  accountDigit: string;
  accountAgencyDigit: string;
  companyName: string;
}>;

export type CompanyAddress = Readonly<{
  street?: string;
  number?: number;
  complement?: string;
  city?: string;
  zipCode?: string;
  zipSuffix?: string;
  state?: string;
}>;

export type FileHeaderInput = Readonly<{
  cedente: CedenteHeaderData;
  bankName: string;
  nsa: number;
  generatedAt: Date;
  pixIdentification: string | null;
}>;

export type BatchHeaderInput = Readonly<{
  cedente: CedenteHeaderData;
  batchNumber: number;
  profile: CnabBatchProfile;
  message?: string;
  address?: CompanyAddress;
}>;

export type BatchTrailerInput = Readonly<{
  bankCode: string;
  batchNumber: number;
  recordCount: number;
  totalCents: number;
}>;

export type FileTrailerInput = Readonly<{
  bankCode: string;
  batchCount: number;
  recordCount: number;
}>;

export const fileHeader = (input: FileHeaderInput): Result<string, CnabRecordError> => {
  const { cedente: c } = input;
  return joinFields([
    num(c.bankCode, 3),
    num(0, 4),
    num(0, 1),
    blanks(9),
    num(c.documentType, 1),
    inscription(c.document, 14),
    convenioField(c.convenio),
    digits(c.agency, 5),
    text(c.agencyDigit, 1),
    digits(c.accountNumber, 12),
    text(c.accountDigit, 1),
    text(c.accountAgencyDigit, 1),
    text(c.companyName, 30),
    text(input.bankName, 30),
    blanks(10),
    num(REMITTANCE_CODE, 1),
    dateDDMMYYYY(input.generatedAt),
    timeHHMMSS(input.generatedAt),
    num(input.nsa, 6),
    num(FILE_LAYOUT_VERSION, 3),
    num(RECORDING_DENSITY, 5),
    text(input.pixIdentification ?? '', 3),
    blanks(17),
    blanks(20),
    blanks(29),
  ]);
};

export const batchHeader = (input: BatchHeaderInput): Result<string, CnabRecordError> => {
  const { cedente: c, address: a, profile: p } = input;
  return joinFields([
    num(c.bankCode, 3),
    num(input.batchNumber, 4),
    num(1, 1),
    text('C', 1),
    num(p.serviceType, 2),
    num(p.launchForm, 2),
    num(p.batchLayoutVersion, 3),
    blanks(1),
    num(c.documentType, 1),
    inscription(c.document, 14),
    convenioField(c.convenio),
    digits(c.agency, 5),
    text(c.agencyDigit, 1),
    digits(c.accountNumber, 12),
    text(c.accountDigit, 1),
    text(c.accountAgencyDigit, 1),
    text(c.companyName, 30),
    text(input.message ?? '', 40),
    text(a?.street ?? '', 30),
    num(a?.number ?? 0, 5),
    text(a?.complement ?? '', 15),
    text(a?.city ?? '', 20),
    digits(a?.zipCode ?? '0', 5),
    text(a?.zipSuffix ?? '', 3),
    text(a?.state ?? '', 2),
    ...(p.paymentIndicator === null ? [blanks(8)] : [num(p.paymentIndicator, 2), blanks(6)]),
    blanks(10),
  ]);
};

export const batchTrailer = (input: BatchTrailerInput): Result<string, CnabRecordError> =>
  joinFields([
    num(input.bankCode, 3),
    num(input.batchNumber, 4),
    num(5, 1),
    blanks(9),
    num(input.recordCount, 6),
    cents(input.totalCents, 18),
    num(0, 18),
    num(0, 6),
    blanks(165),
    blanks(10),
  ]);

export const fileTrailer = (input: FileTrailerInput): Result<string, CnabRecordError> =>
  joinFields([
    num(input.bankCode, 3),
    num(BATCH_TRAILER_RESERVED_LOT, 4),
    num(9, 1),
    blanks(9),
    num(input.batchCount, 6),
    num(input.recordCount, 6),
    num(0, 6),
    blanks(205),
  ]);
