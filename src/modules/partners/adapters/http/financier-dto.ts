import type { FinancierReadRecord } from '#src/modules/partners/application/ports/financier-reader.ts';
import type { FinancierDetailDto } from './financier-schemas.ts';
import { pixKeyToReadDto } from './pix-key-read.ts';

export const financierToDetailDto = (
  record: FinancierReadRecord,
  contractCount: number,
): FinancierDetailDto => {
  const f = record.financier;
  return {
    id: String(f.id),
    name: f.name,
    corporateName: f.corporateName,
    legalRepresentative: f.legalRepresentative,
    cnpj: String(f.cnpj),
    telephone: f.telephone,
    address: f.address,
    bankAccount: f.bankAccount,
    pixKey: pixKeyToReadDto(f.pixKey),
    active: f.status === 'Active',
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    contractCount,
  };
};
