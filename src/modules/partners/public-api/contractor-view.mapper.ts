import { documentOf } from '../domain/supplier/supplier.ts';
import type { Supplier } from '../domain/supplier/types.ts';
import type { Financier } from '../domain/financier/types.ts';
import type { Collaborator } from '../domain/collaborator/types.ts';
import type { Act } from '../domain/act/types.ts';
import type { BankAccount, PixKey } from '../domain/shared/payment-target.ts';
import type { ServiceCategory } from '../domain/supplier/service-category.ts';

export type SupplierView = Readonly<{
  type: 'supplier';
  id: string;
  name: string;
  email: string;
  document: string;
  serviceCategory: ServiceCategory;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
  updatedAt: Date;
}>;

export type FinancierView = Readonly<{
  type: 'financier';
  id: string;
  name: string;
  document: string;
  corporateName: string;
  legalRepresentative: string;
  telephone: string;
  address: string;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
  updatedAt: Date;
}>;

export type CollaboratorView = Readonly<{
  type: 'collaborator';
  id: string;
  name: string;
  email: string;
  document: string;
  role: string;
  occupationArea: string;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
  updatedAt: Date;
}>;

export type ActView = Readonly<{
  type: 'act';
  id: string;
  name: string;
  email: string;
  document: string;
  corporateName: string;
  role: string;
  occupationArea: string;
  bankAccount: BankAccount | null;
  pixKey: PixKey | null;
  updatedAt: Date;
}>;

/** União discriminada por `type` — útil para a borda tratar contratados uniformemente. */
export type ContractorView = SupplierView | FinancierView | CollaboratorView | ActView;

export const supplierToView = (supplier: Supplier, updatedAt: Date): SupplierView => ({
  type: 'supplier',
  id: supplier.id as unknown as string,
  name: supplier.name,
  email: supplier.email,
  document: documentOf(supplier),
  serviceCategory: supplier.serviceCategory,
  bankAccount: supplier.bankAccount,
  pixKey: supplier.pixKey,
  updatedAt,
});

export const financierToView = (financier: Financier, updatedAt: Date): FinancierView => ({
  type: 'financier',
  id: financier.id as unknown as string,
  name: financier.name,
  document: financier.cnpj as unknown as string,
  corporateName: financier.corporateName,
  legalRepresentative: financier.legalRepresentative,
  telephone: financier.telephone,
  address: financier.address,
  bankAccount: financier.bankAccount,
  pixKey: financier.pixKey,
  updatedAt,
});

export const collaboratorToView = (
  collaborator: Collaborator,
  updatedAt: Date,
): CollaboratorView => ({
  type: 'collaborator',
  id: collaborator.id as unknown as string,
  name: collaborator.name,
  email: collaborator.email,
  document: collaborator.cpf as unknown as string,
  role: collaborator.role,
  occupationArea: collaborator.occupationArea,
  bankAccount: collaborator.bankAccount,
  pixKey: collaborator.pixKey,
  updatedAt,
});

export const actToView = (act: Act, updatedAt: Date): ActView => ({
  type: 'act',
  id: act.id as unknown as string,
  name: act.name,
  email: act.email,
  document: act.cnpj as unknown as string,
  corporateName: act.corporateName,
  role: act.legalRepresentative,
  occupationArea: act.occupationArea as unknown as string,
  bankAccount: act.bankAccount,
  pixKey: act.pixKey,
  updatedAt,
});
