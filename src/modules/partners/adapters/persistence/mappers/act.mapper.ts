import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import * as Cnpj from '#src/shared/kernel/cnpj.ts';
import * as Period from '#src/shared/kernel/period.ts';
import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import * as ActId from '#src/modules/partners/domain/act/act-id.ts';
import * as ActNumber from '#src/modules/partners/domain/act/act-number.ts';
import * as OccupationArea from '#src/modules/partners/domain/collaborator/occupation-area.ts';
import * as PaymentTarget from '#src/modules/partners/domain/shared/payment-target.ts';
import * as Act from '#src/modules/partners/domain/act/act.ts';
import type { BankAccount, PixKey } from '#src/modules/partners/domain/shared/payment-target.ts';
import type { Act as ActEntity } from '#src/modules/partners/domain/act/types.ts';
import type { ActRow, NewActRow } from '../schemas/mysql.ts';

export type ActMapperInvalidDate = Readonly<{
  tag: 'ActMapperInvalidDate';
  column: 'validityStart' | 'validityEnd';
  reason: PlainDate.PlainDateFromDateError;
}>;

export type ActMapperError =
  | 'act-mapper-invalid-id'
  | 'act-mapper-invalid-act-number'
  | 'act-mapper-invalid-cnpj'
  | 'act-mapper-invalid-enum'
  | 'act-mapper-invalid-validity'
  | ActMapperInvalidDate
  | 'act-mapper-invalid-payment-target'
  | 'act-mapper-invalid-state';

const actMapperInvalidDate = (
  column: ActMapperInvalidDate['column'],
  reason: PlainDate.PlainDateFromDateError,
): ActMapperInvalidDate => ({ tag: 'ActMapperInvalidDate', column, reason });

const toUTCDate = (d: PlainDate.PlainDate): Date => new Date(Date.UTC(d.year, d.month - 1, d.day));

export const actToInsert = (a: ActEntity, now: Date): NewActRow => {
  const bank = a.bankAccount;
  const pix = a.pixKey;
  const start = a.validity.start;
  const end = a.validity.kind === 'Fixed' ? a.validity.end : a.validity.start;
  return {
    id: a.id as unknown as string,
    actNumber: a.actNumber as unknown as string,
    name: a.name,
    email: a.email,
    cnpj: a.cnpj as unknown as string,
    corporateName: a.corporateName,
    fantasyName: a.fantasyName,
    occupationArea: a.occupationArea,
    legalRepresentative: a.legalRepresentative,
    validityStart: toUTCDate(start),
    validityEnd: toUTCDate(end),
    hasFinancialTransfer: a.hasFinancialTransfer,
    bankAccountBank: bank?.bank ?? null,
    bankAccountAgency: bank?.agency ?? null,
    bankAccountNumber: bank?.accountNumber ?? null,
    bankAccountCheckDigit: bank?.checkDigit ?? null,
    pixKeyType: pix?.keyType ?? null,
    pixKey: pix?.key ?? null,
    active: a.status === 'Active',
    deactivatedAt: a.status === 'Inactive' ? a.deactivatedAt : null,
    createdAt: now,
    updatedAt: now,
  };
};

const bankFromRow = (
  row: Readonly<ActRow>,
): Result<BankAccount | null, 'act-mapper-invalid-payment-target'> => {
  if (row.bankAccountBank === null) return ok(null);
  const r = PaymentTarget.createBankAccount({
    bank: row.bankAccountBank,
    agency: row.bankAccountAgency ?? '',
    accountNumber: row.bankAccountNumber ?? '',
    checkDigit: row.bankAccountCheckDigit ?? '',
  });
  return r.ok ? { ok: true, value: r.value } : err('act-mapper-invalid-payment-target');
};

const pixFromRow = (
  row: Readonly<ActRow>,
): Result<PixKey | null, 'act-mapper-invalid-payment-target'> => {
  if (row.pixKey === null) return ok(null);
  const r = PaymentTarget.rehydratePixKey({ keyType: row.pixKeyType ?? '', key: row.pixKey });
  return r.ok ? { ok: true, value: r.value } : err('act-mapper-invalid-payment-target');
};

export const actFromRow = (row: Readonly<ActRow>): Result<ActEntity, ActMapperError> => {
  const id = ActId.rehydrate(row.id);
  if (!id.ok) return err('act-mapper-invalid-id');

  const actNumber = ActNumber.parse(row.actNumber);
  if (!actNumber.ok) return err('act-mapper-invalid-act-number');

  const cnpj = Cnpj.parse(row.cnpj);
  if (!cnpj.ok) return err('act-mapper-invalid-cnpj');

  const occupationArea = OccupationArea.parse(row.occupationArea);
  if (!occupationArea.ok) return err('act-mapper-invalid-enum');

  const validityStart = PlainDate.fromDate(row.validityStart);
  if (!validityStart.ok) return err(actMapperInvalidDate('validityStart', validityStart.error));
  const validityEnd = PlainDate.fromDate(row.validityEnd);
  if (!validityEnd.ok) return err(actMapperInvalidDate('validityEnd', validityEnd.error));
  const validity = Period.create(validityStart.value, validityEnd.value);
  if (!validity.ok) return err('act-mapper-invalid-validity');

  const bank = bankFromRow(row);
  if (!bank.ok) return bank;

  const pix = pixFromRow(row);
  if (!pix.ok) return pix;

  const rehydrated = Act.rehydrate({
    id: id.value,
    actNumber: actNumber.value,
    name: row.name,
    email: row.email,
    cnpj: cnpj.value,
    corporateName: row.corporateName,
    fantasyName: row.fantasyName,
    occupationArea: occupationArea.value,
    legalRepresentative: row.legalRepresentative,
    validity: validity.value,
    hasFinancialTransfer: row.hasFinancialTransfer,
    bankAccount: bank.value,
    pixKey: pix.value,
    status: row.active ? 'Active' : 'Inactive',
    deactivatedAt: row.deactivatedAt,
  });
  if (!rehydrated.ok) return err('act-mapper-invalid-state');
  return rehydrated;
};
