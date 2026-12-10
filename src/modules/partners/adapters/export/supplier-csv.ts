import { toCsv } from '#src/shared/utils/csv.ts';
import { companyNamesOf, documentOf } from '../../domain/supplier/supplier.ts';
import type { Supplier } from '../../domain/supplier/types.ts';

const HEADER: readonly string[] = [
  'id',
  'name',
  'email',
  'CPF/CNPJ',
  'corporateName',
  'fantasyName',
  'serviceCategory',
  'status',
  'bankAccountBank',
  'bankAccountAgency',
  'bankAccountNumber',
  'bankAccountCheckDigit',
  'pixKeyType',
  'pixKey',
  'deactivatedAt',
];

const supplierToCells = (s: Supplier): readonly string[] => {
  const names = companyNamesOf(s.identity);
  const identity = [
    s.id,
    s.name,
    s.email,
    documentOf(s),
    names?.corporateName ?? '',
    names?.fantasyName ?? '',
    s.serviceCategory,
    s.status,
  ];
  const bank = s.bankAccount;
  const pix = s.pixKey;
  const paymentTarget = [
    bank?.bank ?? '',
    bank?.agency ?? '',
    bank?.accountNumber ?? '',
    bank?.checkDigit ?? '',
    pix?.keyType ?? '',
    pix?.key ?? '',
  ];
  switch (s.status) {
    case 'Active':
      return [...identity, ...paymentTarget, ''];
    case 'Inactive':
      return [...identity, ...paymentTarget, s.deactivatedAt.toISOString()];
  }
};

export const suppliersToCsv = (suppliers: readonly Supplier[]): string =>
  toCsv(HEADER, suppliers.map(supplierToCells));
