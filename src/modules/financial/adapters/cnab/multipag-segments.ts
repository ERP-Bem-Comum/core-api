import { ok, err, type Result } from '../../../../shared/primitives/result.ts';
import { PIX_KEY_MAX_WIDTH } from '../../domain/payout/pix-key.ts';
import {
  alpha,
  blanks,
  cents,
  dateDDMMYYYY,
  digits,
  inscription,
  joinFields,
  num,
  text,
  type PositionalFieldError,
} from './positional.ts';

export type CnabSegmentError =
  | PositionalFieldError
  | 'billet-party-unidentified'
  | 'pix-key-unrepresentable';

const DETAIL_RECORD_TYPE = 3;
const MOVEMENT_INCLUSION = '0';

const MOVEMENT_INSTRUCTION_BLOCKED = '09';

const CURRENCY_BRL = 'BRL';

export type PayeeIdentity = Readonly<{
  name: string;
  documentType: '1' | '2';
  document: string;
}>;

export type PayeeBankAccount = Readonly<{
  bankCode: string;
  agency: string;
  agencyDigit: string;
  accountNumber: string;
  accountDigit: string;
}>;

export type Payee = PayeeIdentity & PayeeBankAccount;

export const PIX_ZEROED_PAYEE_ACCOUNT: PayeeBankAccount = {
  bankCode: '000',
  agency: '00000',
  agencyDigit: '0',
  accountNumber: '000000000000',
  accountDigit: '0',
};

export type PayeeAddress = Readonly<{
  street?: string;
  number?: number;
  complement?: string;
  district?: string;
  city?: string;
  zipCode?: string;
  zipSuffix?: string;
  state?: string;
}>;

export type SegmentAInput = Readonly<{
  bankCode: string;
  batchNumber: number;
  recordNumber: number;
  payee: Payee;
  paymentDate: Date;
  valueCents: number;
  clearingHouse: string;
  yourNumber: string;
  tedPurpose: string | null;
  complementPurpose: string | null;
  message?: string;
}>;

export type SegmentBInput = Readonly<{
  bankCode: string;
  batchNumber: number;
  recordNumber: number;
  payee: PayeeIdentity;
  dueDate: Date;
  titleValueCents: number;
  address?: PayeeAddress;
}>;

export type PaymentRecordsInput = Readonly<{
  bankCode: string;
  batchNumber: number;
  firstRecordNumber: number;
  payee: Payee;
  paymentDate: Date;
  valueCents: number;
  address?: PayeeAddress;
  clearingHouse: string;
  yourNumber: string;
  tedPurpose: string | null;
  complementPurpose: string | null;
  message?: string;
}>;

const TED_PURPOSE_WIDTH = 5;

const isTedPurpose = (raw: string): boolean =>
  new RegExp(`^\\d{${String(TED_PURPOSE_WIDTH)}}$`).test(raw);

const tedPurposeField = (purpose: string | null): Result<string, CnabSegmentError> =>
  purpose === null ? blanks(TED_PURPOSE_WIDTH) : text(purpose, TED_PURPOSE_WIDTH);

const COMPLEMENT_PURPOSE_WIDTH = 2;

const COMPLEMENT_PURPOSES: ReadonlySet<string> = new Set(['CC', 'PP']);

const complementPurposeField = (purpose: string | null): Result<string, CnabSegmentError> =>
  purpose === null ? blanks(COMPLEMENT_PURPOSE_WIDTH) : text(purpose, COMPLEMENT_PURPOSE_WIDTH);

export const segmentA = (input: SegmentAInput): Result<string, CnabSegmentError> => {
  const { payee: p } = input;

  if (input.tedPurpose !== null && !isTedPurpose(input.tedPurpose))
    return err('numeric-field-invalid');

  if (input.complementPurpose !== null && !COMPLEMENT_PURPOSES.has(input.complementPurpose))
    return err('numeric-field-invalid');

  return joinFields([
    num(input.bankCode, 3),
    num(input.batchNumber, 4),
    num(DETAIL_RECORD_TYPE, 1),
    num(input.recordNumber, 5),
    text('A', 1),
    num(MOVEMENT_INCLUSION, 1),
    num(MOVEMENT_INSTRUCTION_BLOCKED, 2),
    num(input.clearingHouse, 3),
    num(p.bankCode, 3),
    digits(p.agency, 5),
    text(p.agencyDigit, 1),
    digits(p.accountNumber, 12),
    text(p.accountDigit, 1),
    blanks(1),
    text(p.name, 30),
    text(input.yourNumber, 20),
    dateDDMMYYYY(input.paymentDate),
    text(CURRENCY_BRL, 3),
    num(0, 15),
    cents(input.valueCents, 15),
    blanks(20),
    num(0, 8),
    num(0, 15),
    text(input.message ?? '', 40),
    blanks(2),
    tedPurposeField(input.tedPurpose),
    complementPurposeField(input.complementPurpose),
    blanks(3),
    num(0, 1),
    blanks(10),
  ]);
};

export const segmentB = (input: SegmentBInput): Result<string, CnabSegmentError> => {
  const { payee: p, address: a } = input;
  return joinFields([
    num(input.bankCode, 3),
    num(input.batchNumber, 4),
    num(DETAIL_RECORD_TYPE, 1),
    num(input.recordNumber, 5),
    text('B', 1),
    blanks(3),
    num(p.documentType, 1),
    inscription(p.document, 14),
    text(a?.street ?? '', 30),
    num(a?.number ?? 0, 5),
    text(a?.complement ?? '', 15),
    text(a?.district ?? '', 15),
    text(a?.city ?? '', 20),
    digits(a?.zipCode ?? '0', 5),
    text(a?.zipSuffix ?? '', 3),
    text(a?.state ?? '', 2),
    dateDDMMYYYY(input.dueDate),
    cents(input.titleValueCents, 15),
    num(0, 15),
    num(0, 15),
    num(0, 15),
    num(0, 15),
    blanks(15),
    num(0, 1),
    num(0, 6),
    num(0, 8),
  ]);
};

export type SegmentBPixInput = Readonly<{
  bankCode: string;
  batchNumber: number;
  recordNumber: number;
  payee: PayeeIdentity;
  initiation: string;
  pixKey: string;
}>;

const PIX_INITIATION_WIDTH = 2;
const isPixInitiation = (raw: string): boolean =>
  new RegExp(`^\\d{${String(PIX_INITIATION_WIDTH)}}$`).test(raw);

const PIX_KEY_WIDTH = PIX_KEY_MAX_WIDTH;

const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;

const PIX_ISPB_ZEROS = '00000000';

export const segmentBPix = (input: SegmentBPixInput): Result<string, CnabSegmentError> => {
  const { payee: p } = input;

  if (!isPixInitiation(input.initiation)) return err('numeric-field-invalid');

  const key = input.pixKey.trim();
  if (key === '' || key.length > PIX_KEY_WIDTH || !PRINTABLE_ASCII.test(key)) {
    return err('pix-key-unrepresentable');
  }

  return joinFields([
    num(input.bankCode, 3),
    num(input.batchNumber, 4),
    num(DETAIL_RECORD_TYPE, 1),
    num(input.recordNumber, 5),
    text('B', 1),
    text(input.initiation, 3),
    num(p.documentType, 1),
    inscription(p.document, 14),
    blanks(35),
    blanks(60),
    ok(key.padEnd(PIX_KEY_WIDTH, ' ')),
    num(0, 6),
    digits(PIX_ISPB_ZEROS, 8),
  ]);
};

export type PixPaymentInfoInput = Readonly<{
  payeeDocument: string;
  accountType: string;
}>;

export const PIX_ACCOUNT_TYPE_CHECKING = '01';

const PIX_INFO_DOCUMENT_WIDTH = 14;
const PIX_INFO_ISPB_WIDTH = 8;
const PIX_INFO_ACCOUNT_TYPE_WIDTH = 2;

export const pixPaymentInfo = (input: PixPaymentInfoInput): Result<string, CnabSegmentError> =>
  joinFields([
    inscription(input.payeeDocument, PIX_INFO_DOCUMENT_WIDTH),
    digits(PIX_ISPB_ZEROS, PIX_INFO_ISPB_WIDTH),
    num(input.accountType, PIX_INFO_ACCOUNT_TYPE_WIDTH),
  ]);

export type SegmentJInput = Readonly<{
  bankCode: string;
  batchNumber: number;
  recordNumber: number;
  barcode: string;
  beneficiaryName: string;
  dueDate: Date;
  titleValueCents: number;
  paymentDate: Date;
  paymentValueCents: number;
  discountCents?: number;
  surchargeCents?: number;
  yourNumber?: string;
}>;

const CURRENCY_REAL = '09';

const BARCODE_LENGTH = 44;
const isBarcode = (raw: string): boolean =>
  new RegExp(`^\\d{${String(BARCODE_LENGTH)}}$`).test(raw);

export const segmentJ = (input: SegmentJInput): Result<string, CnabSegmentError> => {
  if (!isBarcode(input.barcode)) return err('numeric-field-invalid');

  return joinFields([
    num(input.bankCode, 3),
    num(input.batchNumber, 4),
    num(DETAIL_RECORD_TYPE, 1),
    num(input.recordNumber, 5),
    text('J', 1),
    num(MOVEMENT_INCLUSION, 1),
    num(MOVEMENT_INSTRUCTION_BLOCKED, 2),
    num(input.barcode, 44),
    text(input.beneficiaryName, 30),
    dateDDMMYYYY(input.dueDate),
    cents(input.titleValueCents, 15),
    cents(input.discountCents ?? 0, 15),
    cents(input.surchargeCents ?? 0, 15),
    dateDDMMYYYY(input.paymentDate),
    cents(input.paymentValueCents, 15),
    num(0, 15),
    text(input.yourNumber ?? '', 20),
    blanks(20),
    num(CURRENCY_REAL, 2),
    blanks(6),
    blanks(10),
  ]);
};

export type BilletParty = Readonly<{
  documentType: '1' | '2';
  document: string;
  name: string;
}>;

export type SegmentJ52Input = Readonly<{
  bankCode: string;
  batchNumber: number;
  recordNumber: number;
  payer: BilletParty;
  beneficiary: BilletParty;
}>;

const J52_OPTIONAL_RECORD_ID = '52';

const J52_MOVEMENT_CODE = '00';

const J52_NAME_WIDTH = 40;

const identifies = (party: BilletParty): boolean => alpha(party.name, J52_NAME_WIDTH).trim() !== '';

const SACADOR_AVALISTA_ABSENT: readonly Result<string, CnabSegmentError>[] = [
  num(0, 1),
  num(0, 15),
  blanks(J52_NAME_WIDTH),
];

export const segmentJ52 = (input: SegmentJ52Input): Result<string, CnabSegmentError> => {
  if (!identifies(input.payer) || !identifies(input.beneficiary))
    return err('billet-party-unidentified');

  return joinFields([
    num(input.bankCode, 3),
    num(input.batchNumber, 4),
    num(DETAIL_RECORD_TYPE, 1),
    num(input.recordNumber, 5),
    text('J', 1),
    blanks(1),
    num(J52_MOVEMENT_CODE, 2),
    num(J52_OPTIONAL_RECORD_ID, 2),
    num(input.payer.documentType, 1),
    inscription(input.payer.document, 15),
    text(input.payer.name, J52_NAME_WIDTH),
    num(input.beneficiary.documentType, 1),
    inscription(input.beneficiary.document, 15),
    text(input.beneficiary.name, J52_NAME_WIDTH),
    ...SACADOR_AVALISTA_ABSENT,
    blanks(53),
  ]);
};

export const paymentRecords = (
  input: PaymentRecordsInput,
): Result<readonly string[], CnabSegmentError> => {
  const a = segmentA({
    bankCode: input.bankCode,
    batchNumber: input.batchNumber,
    recordNumber: input.firstRecordNumber,
    payee: input.payee,
    paymentDate: input.paymentDate,
    valueCents: input.valueCents,
    complementPurpose: input.complementPurpose,
    clearingHouse: input.clearingHouse,
    yourNumber: input.yourNumber,
    tedPurpose: input.tedPurpose,
    ...(input.message !== undefined ? { message: input.message } : {}),
  });
  if (!a.ok) return a;

  const b = segmentB({
    bankCode: input.bankCode,
    batchNumber: input.batchNumber,
    recordNumber: input.firstRecordNumber + 1,
    payee: input.payee,
    dueDate: input.paymentDate,
    titleValueCents: input.valueCents,
    ...(input.address !== undefined ? { address: input.address } : {}),
  });
  if (!b.ok) return b;

  return ok([a.value, b.value]);
};
