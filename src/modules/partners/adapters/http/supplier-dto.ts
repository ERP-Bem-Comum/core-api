import type { SupplierReadRecord } from '#src/modules/partners/application/ports/supplier-reader.ts';
import { companyNamesOf, documentOf } from '#src/modules/partners/domain/supplier/supplier.ts';
import { pixKeyToReadDto } from './pix-key-read.ts';
import type { SupplierDetailDto } from './supplier-schemas.ts';

export const supplierToDetailDto = (
  record: SupplierReadRecord,
  contractCount: number,
): SupplierDetailDto => {
  const s = record.supplier;
  const document = documentOf(s);
  const names = companyNamesOf(s.identity);
  return {
    id: String(s.id),
    name: s.name,
    email: s.email,
    document,
    cnpj: document,
    personType: s.identity.personType === 'individual' ? 'PF' : 'PJ',
    corporateName: names?.corporateName ?? null,
    fantasyName: names?.fantasyName ?? null,
    serviceCategory: s.serviceCategory,
    bankAccount: s.bankAccount,
    pixKey: pixKeyToReadDto(s.pixKey),
    serviceRating: s.serviceRating,
    ratingComment: s.ratingComment,
    active: s.status === 'Active',
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    contractCount,
  };
};
