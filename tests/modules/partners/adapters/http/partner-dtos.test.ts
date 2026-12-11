import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { actToDetailDto } from '#src/modules/partners/adapters/http/act-dto.ts';
import { collaboratorToDetailDto } from '#src/modules/partners/adapters/http/collaborator-dto.ts';
import { financierToDetailDto } from '#src/modules/partners/adapters/http/financier-dto.ts';
import { supplierToDetailDto } from '#src/modules/partners/adapters/http/supplier-dto.ts';
import * as Act from '#src/modules/partners/domain/act/act.ts';
import * as ActId from '#src/modules/partners/domain/act/act-id.ts';
import * as Collaborator from '#src/modules/partners/domain/collaborator/collaborator.ts';
import * as CollaboratorId from '#src/modules/partners/domain/collaborator/collaborator-id.ts';
import * as Financier from '#src/modules/partners/domain/financier/financier.ts';
import * as FinancierId from '#src/modules/partners/domain/financier/financier-id.ts';
import * as Supplier from '#src/modules/partners/domain/supplier/supplier.ts';
import * as SupplierId from '#src/modules/partners/domain/supplier/supplier-id.ts';
import {
  type PixKey,
  rehydratePixKey,
} from '#src/modules/partners/domain/shared/payment-target.ts';

const NOW = new Date('2026-01-10T08:00:00.000Z');

const act = () => {
  const r = Act.register({
    id: ActId.generate(),
    actNumber: 'ACT-2026-001',
    name: 'Acordo Ana',
    email: 'ana@bemcomum.org',
    cnpj: '11.222.333/0001-81',
    corporateName: 'Instituição Ana LTDA',
    fantasyName: 'Ana',
    occupationArea: 'PARC',
    legalRepresentative: 'Ana Representante',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    hasFinancialTransfer: false,
    bankAccount: null,
    pixKey: null,
    registeredAt: NOW,
  });
  if (!r.ok) throw new Error(`fixture act: ${r.error}`);
  return r.value.act;
};

const collaborator = () => {
  const r = Collaborator.register({
    id: CollaboratorId.generate(),
    name: 'Maria Silva',
    email: 'maria@bemcomum.org',
    cpf: '11144477735',
    occupationArea: 'PARC',
    role: 'Analista',
    startOfContract: new Date('2026-01-10T00:00:00.000Z'),
    employmentRelationship: 'CLT',
    registeredAt: NOW,
  });
  if (!r.ok) throw new Error(`fixture collaborator: ${r.error}`);
  return r.value.collaborator;
};

const financier = () => {
  const r = Financier.register({
    id: FinancierId.generate(),
    name: 'Banco Apoio',
    corporateName: 'Banco Apoio S.A.',
    legalRepresentative: 'Maria Diretora',
    cnpj: '11222333000181',
    telephone: '+5511999998888',
    address: 'Av. Central, 1000',
    registeredAt: NOW,
  });
  if (!r.ok) throw new Error(`fixture financier: ${r.error}`);
  return r.value.financier;
};

const supplier = () => {
  const r = Supplier.register({
    id: SupplierId.generate(),
    name: 'Alpha',
    email: 'alpha@fornecedor.com.br',
    document: '11.222.333/0001-81',
    corporateName: 'Alpha LTDA',
    fantasyName: 'Alpha',
    serviceCategory: 'INFORMATICA',
    bankAccount: { bank: '001', agency: '0001-2', accountNumber: '123456', checkDigit: '7' },
    pixKey: null,
    registeredAt: NOW,
  });
  if (!r.ok) throw new Error(`fixture supplier: ${r.error}`);
  return r.value.supplier;
};

describe('DTOs de detalhe do partners — o DTO não carrega legacyId', () => {
  it('act', () => {
    const dto = actToDetailDto({ act: act(), createdAt: NOW, updatedAt: NOW }, 0);
    assert.equal('legacyId' in dto, false);
  });

  it('collaborator', () => {
    const dto = collaboratorToDetailDto(
      { collaborator: collaborator(), createdAt: NOW, updatedAt: NOW },
      0,
    );
    assert.equal('legacyId' in dto, false);
  });

  it('financier', () => {
    const dto = financierToDetailDto({ financier: financier(), createdAt: NOW, updatedAt: NOW }, 0);
    assert.equal('legacyId' in dto, false);
  });

  it('supplier', () => {
    const dto = supplierToDetailDto({ supplier: supplier(), createdAt: NOW, updatedAt: NOW }, 0);
    assert.equal('legacyId' in dto, false);
  });
});

describe('DTOs de detalhe do partners — a chave Pix diz se o usuário precisa corrigi-la', () => {
  const legacyLandlineKey = (() => {
    const r = rehydratePixKey({ keyType: 'phone', key: '(85) 3333-4444' });
    if (!r.ok) throw new Error(`fixture pix key: ${r.error}`);
    return r.value;
  })();

  const pixKeysOf = (pixKey: PixKey) => [
    actToDetailDto({ act: { ...act(), pixKey }, createdAt: NOW, updatedAt: NOW }, 0).pixKey,
    collaboratorToDetailDto(
      { collaborator: { ...collaborator(), pixKey }, createdAt: NOW, updatedAt: NOW },
      0,
    ).pixKey,
    financierToDetailDto(
      { financier: { ...financier(), pixKey }, createdAt: NOW, updatedAt: NOW },
      0,
    ).pixKey,
    supplierToDetailDto({ supplier: { ...supplier(), pixKey }, createdAt: NOW, updatedAt: NOW }, 0)
      .pixKey,
  ];

  it('a chave gravada que o cadastro recusaria sai com needsCorrection true nos quatro cadastros', () => {
    assert.deepEqual(
      pixKeysOf(legacyLandlineKey),
      Array.from({ length: 4 }, () => ({
        keyType: 'phone',
        key: '(85) 3333-4444',
        needsCorrection: true,
      })),
    );
  });

  it('a chave válida sai com needsCorrection false nos quatro cadastros', () => {
    assert.deepEqual(
      pixKeysOf({ keyType: 'email', key: 'fulano@exemplo.com' }),
      Array.from({ length: 4 }, () => ({
        keyType: 'email',
        key: 'fulano@exemplo.com',
        needsCorrection: false,
      })),
    );
  });

  it('o cadastro sem chave continua com pixKey null', () => {
    assert.equal(
      supplierToDetailDto({ supplier: supplier(), createdAt: NOW, updatedAt: NOW }, 0).pixKey,
      null,
    );
  });
});
