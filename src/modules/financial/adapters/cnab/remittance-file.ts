import { ok, err, type Result } from '../../../../shared/primitives/result.ts';
import {
  batchKeyFor,
  batchProfileFor,
  clearingHouseFor,
  tedPurposeFor,
  complementPurposeFor,
  fileGroupFor,
  isPixFileGroup,
  pixIdentificationFor,
  type BatchProfileError,
  type CnabBatchProfile,
  type ProfiledPayment,
} from './batch-profile.ts';
import {
  batchHeader,
  batchTrailer,
  fileHeader,
  fileTrailer,
  type CedenteHeaderData,
  type CnabRecordError,
  type CompanyAddress,
} from './multipag-records.ts';
import {
  paymentRecords,
  pixPaymentInfo,
  segmentA,
  segmentBPix,
  segmentJ,
  segmentJ52,
  PIX_ACCOUNT_TYPE_CHECKING,
  PIX_ZEROED_PAYEE_ACCOUNT,
  type BilletParty,
  type CnabSegmentError,
  type Payee,
  type PayeeAddress,
  type PayeeIdentity,
} from './multipag-segments.ts';
import { pixInitiationFor, type PixInitiationError } from './pix-initiation.ts';
import { pixKeyForTransmission } from '../../domain/payout/pix-key.ts';

export const LINE_TERMINATOR = '\r\n';

const terminated = (lines: readonly string[]): string =>
  lines.map((l) => `${l}${LINE_TERMINATOR}`).join('');

export type TransferPayment = Readonly<{
  route: 'transfer';
  payee: Payee;
  paymentDate: Date;
  valueCents: number;
  address?: PayeeAddress;
  message?: string;
}>;

export type BilletPayment = Readonly<{
  route: 'billet';
  barcode: string;
  beneficiaryName: string;
  beneficiaryDocumentType: '1' | '2';
  beneficiaryDocument: string;
  dueDate: Date;
  paymentDate: Date;
  valueCents: number;
  titleValueCents?: number;
  discountCents?: number;
  surchargeCents?: number;
}>;

export type PixPayment = Readonly<{
  route: 'pix';
  payee: PayeeIdentity;
  pixKey: string;
  pixKeyType: string;
  paymentDate: Date;
  valueCents: number;
}>;

export type UnsupportedPayment = Readonly<{
  route: 'tax-guide';
  valueCents: number;
  paymentDate: Date;
}>;

export type RemittancePayment = TransferPayment | BilletPayment | PixPayment | UnsupportedPayment;

export type RemittanceFileInput = Readonly<{
  cedente: CedenteHeaderData;
  bankName: string;
  nsa: number;
  generatedAt: Date;
  companyAddress?: CompanyAddress;
  batchMessage?: string;
  payments: readonly RemittancePayment[];
}>;

export type RemittanceFileError =
  | CnabSegmentError
  | CnabRecordError
  | BatchProfileError
  | 'remittance-without-payments'
  | 'remittance-mixed-file-modalities'
  | 'remittance-pix-requires-exclusive-file'
  | 'remittance-reference-overflow'
  | PixInitiationError;

export type RemittanceFile = Readonly<{
  content: string;
  lineCount: number;
  totalCents: number;
  batchCount: number;
  yourNumbers: readonly string[];
}>;

const CONVENIO_WIDTH = 8;
const NSA_WIDTH = 6;
const SEQUENCE_WIDTH = 6;

const YOUR_NUMBER_WIDTH = CONVENIO_WIDTH + NSA_WIDTH + SEQUENCE_WIDTH;

const fixedWidth = (value: string, width: number): string | null =>
  value.length > width ? null : value.padStart(width, '0');

export const referenceFor = (convenio: string, nsa: number, inputIndex: number): string | null => {
  const c = fixedWidth(convenio.trim(), CONVENIO_WIDTH);
  const n = fixedWidth(String(nsa), NSA_WIDTH);
  const s = fixedWidth(String(inputIndex + 1), SEQUENCE_WIDTH);
  if (c === null || n === null || s === null) return null;

  const reference = `${c}${n}${s}`;
  return reference.length === YOUR_NUMBER_WIDTH ? reference : null;
};

type BatchContext = Readonly<{
  bankCode: string;
  batchNumber: number;
  firstRecordNumber: number;
  launchForm: string;
  payer: BilletParty;
}>;

const detailsOf = (
  payment: RemittancePayment,
  batch: BatchContext,
  yourNumber: string,
): Result<readonly string[], RemittanceFileError> => {
  const { bankCode, batchNumber, firstRecordNumber } = batch;

  switch (payment.route) {
    case 'transfer':
      return paymentRecords({
        bankCode,
        batchNumber,
        firstRecordNumber,
        payee: payment.payee,
        paymentDate: payment.paymentDate,
        valueCents: payment.valueCents,
        clearingHouse: clearingHouseFor(batch.launchForm),
        ...(payment.address !== undefined ? { address: payment.address } : {}),
        yourNumber,
        tedPurpose: tedPurposeFor(batch.launchForm),
        complementPurpose: complementPurposeFor(batch.launchForm),
        ...(payment.message !== undefined ? { message: payment.message } : {}),
      });

    case 'billet': {
      const j = segmentJ({
        bankCode,
        batchNumber,
        recordNumber: firstRecordNumber,
        barcode: payment.barcode,
        beneficiaryName: payment.beneficiaryName,
        dueDate: payment.dueDate,
        titleValueCents: payment.titleValueCents ?? payment.valueCents,
        paymentDate: payment.paymentDate,
        paymentValueCents: payment.valueCents,
        ...(payment.discountCents !== undefined ? { discountCents: payment.discountCents } : {}),
        ...(payment.surchargeCents !== undefined ? { surchargeCents: payment.surchargeCents } : {}),
        yourNumber,
      });
      if (!j.ok) return j;

      const j52 = segmentJ52({
        bankCode,
        batchNumber,
        recordNumber: firstRecordNumber + 1,
        payer: batch.payer,
        beneficiary: {
          documentType: payment.beneficiaryDocumentType,
          document: payment.beneficiaryDocument,
          name: payment.beneficiaryName,
        },
      });
      if (!j52.ok) return j52;

      return ok([j.value, j52.value]);
    }

    case 'pix': {
      const initiation = pixInitiationFor(payment.pixKeyType);
      if (!initiation.ok) return initiation;

      const pixKey = pixKeyForTransmission(payment.pixKeyType, payment.pixKey);
      if (!pixKey.ok) return err('pix-key-unrepresentable');

      const info = pixPaymentInfo({
        payeeDocument: payment.payee.document,
        accountType: PIX_ACCOUNT_TYPE_CHECKING,
      });
      if (!info.ok) return info;

      const a = segmentA({
        bankCode,
        batchNumber,
        recordNumber: firstRecordNumber,
        payee: { ...payment.payee, ...PIX_ZEROED_PAYEE_ACCOUNT },
        paymentDate: payment.paymentDate,
        valueCents: payment.valueCents,
        clearingHouse: clearingHouseFor(batch.launchForm),
        yourNumber,
        tedPurpose: tedPurposeFor(batch.launchForm),
        complementPurpose: complementPurposeFor(batch.launchForm),
        message: info.value,
      });
      if (!a.ok) return a;

      const b = segmentBPix({
        bankCode,
        batchNumber,
        recordNumber: firstRecordNumber + 1,
        payee: payment.payee,
        initiation: initiation.value,
        pixKey: pixKey.value,
      });
      if (!b.ok) return b;

      return ok([a.value, b.value]);
    }

    case 'tax-guide':
      return err('remittance-launch-form-unsupported');
  }
};

type IndexedPayment = Readonly<{ payment: RemittancePayment; inputIndex: number }>;

type Batch = Readonly<{ profile: CnabBatchProfile; payments: readonly IndexedPayment[] }>;

const profiledOf = (payment: RemittancePayment): ProfiledPayment => {
  switch (payment.route) {
    case 'transfer':
      return { route: 'transfer', payeeBankCode: payment.payee.bankCode };
    case 'billet':
      return { route: 'billet', barcode: payment.barcode };
    case 'pix':
      return { route: 'pix' };
    case 'tax-guide':
      return { route: 'tax-guide' };
  }
};

const batchKeyOf = (payment: RemittancePayment, profile: CnabBatchProfile): string =>
  batchKeyFor(
    payment.route === 'transfer',
    profile.launchForm,
    payment.route === 'transfer' ? payment.payee.bankCode : null,
  );

const groupIntoBatches = (
  payments: readonly RemittancePayment[],
  cedenteBankCode: string,
): Result<readonly Batch[], RemittanceFileError> => {
  const order: string[] = [];
  const byKey = new Map<string, { profile: CnabBatchProfile; payments: IndexedPayment[] }>();

  for (const [inputIndex, payment] of payments.entries()) {
    const profile = batchProfileFor(profiledOf(payment), cedenteBankCode);
    if (!profile.ok) return profile;

    const key = batchKeyOf(payment, profile.value);
    const indexed: IndexedPayment = { payment, inputIndex };
    const group = byKey.get(key);
    if (group === undefined) {
      order.push(key);
      byKey.set(key, { profile: profile.value, payments: [indexed] });
    } else {
      group.payments.push(indexed);
    }
  }

  return ok(order.map((key) => byKey.get(key) as Batch));
};

export type RemittanceFilePlan = Readonly<{
  paymentIndices: readonly number[];
}>;

export const planRemittanceFiles = (
  payments: readonly RemittancePayment[],
  cedenteBankCode: string,
): Result<readonly RemittanceFilePlan[], RemittanceFileError> => {
  if (payments.length === 0) return err('remittance-without-payments');

  const order: string[] = [];
  const byGroup = new Map<string, number[]>();

  for (const [inputIndex, payment] of payments.entries()) {
    const profile = batchProfileFor(profiledOf(payment), cedenteBankCode);
    if (!profile.ok) return profile;

    const group = fileGroupFor(profile.value.launchForm);
    const indices = byGroup.get(group);
    if (indices === undefined) {
      order.push(group);
      byGroup.set(group, [inputIndex]);
    } else {
      indices.push(inputIndex);
    }
  }

  if (order.length > 1 && order.some(isPixFileGroup)) {
    return err('remittance-pix-requires-exclusive-file');
  }

  return ok(order.map((group) => ({ paymentIndices: byGroup.get(group) as readonly number[] })));
};

export const buildRemittanceFile = (
  input: RemittanceFileInput,
): Result<RemittanceFile, RemittanceFileError> => {
  if (input.payments.length === 0) return err('remittance-without-payments');

  const batches = groupIntoBatches(input.payments, input.cedente.bankCode);
  if (!batches.ok) return batches;

  const firstBatch = batches.value[0];
  if (firstBatch === undefined) return err('remittance-without-payments');

  const fileGroup = fileGroupFor(firstBatch.profile.launchForm);
  if (batches.value.some((b) => fileGroupFor(b.profile.launchForm) !== fileGroup)) {
    return err('remittance-mixed-file-modalities');
  }

  const header = fileHeader({
    cedente: input.cedente,
    bankName: input.bankName,
    nsa: input.nsa,
    generatedAt: input.generatedAt,
    pixIdentification: pixIdentificationFor(fileGroup),
  });
  if (!header.ok) return header;

  const bodyLines: string[] = [header.value];
  let totalCents = 0;

  const yourNumbers: string[] = new Array<string>(input.payments.length);

  for (const [index, batch] of batches.value.entries()) {
    const batchNumber = index + 1;

    const lotHeader = batchHeader({
      cedente: input.cedente,
      batchNumber,
      profile: batch.profile,
      ...(input.batchMessage !== undefined ? { message: input.batchMessage } : {}),
      ...(input.companyAddress !== undefined ? { address: input.companyAddress } : {}),
    });
    if (!lotHeader.ok) return lotHeader;

    const details: string[] = [];
    let batchCents = 0;

    for (const { payment, inputIndex } of batch.payments) {
      const yourNumber = referenceFor(input.cedente.convenio, input.nsa, inputIndex);
      if (yourNumber === null) return err('remittance-reference-overflow');
      yourNumbers[inputIndex] = yourNumber;

      const emitted = detailsOf(
        payment,
        {
          bankCode: input.cedente.bankCode,
          batchNumber,
          firstRecordNumber: details.length + 1,
          launchForm: batch.profile.launchForm,
          payer: {
            documentType: input.cedente.documentType,
            document: input.cedente.document,
            name: input.cedente.companyName,
          },
        },
        yourNumber,
      );
      if (!emitted.ok) return emitted;

      details.push(...emitted.value);
      batchCents += payment.valueCents;
    }

    const lotTrailer = batchTrailer({
      bankCode: input.cedente.bankCode,
      batchNumber,
      recordCount: details.length + 2,
      totalCents: batchCents,
    });
    if (!lotTrailer.ok) return lotTrailer;

    bodyLines.push(lotHeader.value, ...details, lotTrailer.value);
    totalCents += batchCents;
  }

  const trailer = fileTrailer({
    bankCode: input.cedente.bankCode,
    batchCount: batches.value.length,
    recordCount: bodyLines.length + 1,
  });
  if (!trailer.ok) return trailer;

  const lines = [...bodyLines, trailer.value];

  return ok({
    content: terminated(lines),
    lineCount: lines.length,
    totalCents,
    batchCount: batches.value.length,
    yourNumbers,
  });
};
